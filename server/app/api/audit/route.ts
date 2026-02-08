import { chromium } from 'playwright'
import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

/** Debug fallback: never return empty array; always at least one Mock Pattern with this message */
const DEBUG_MOCK_PATTERN = {
  id: 'debug-mock-1',
  pattern_type: 'Mock Pattern',
  confidence_score: 0,
  html_snippet: 'Debug Mode: No patterns found on this URL',
  location: 'body' as const,
  screenshot: undefined,
}

/** Wise-style: scan <a> by href (login/auth/register), follow link, validate form, screenshot viewport, return final URL. */
async function runDiscovery(url: string, _keyword: string) {
  const browser = await chromium.launch({ headless: true })
  const findings: Array<{
    pattern_type: string
    confidence_score: number
    html_snippet: string
    location: string
    loginUrl?: string
    sectionImage?: string
    sectionName?: string
  }> = []
  let fullPageScreenshot: string | undefined
  try {
    const page = await browser.newPage()
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {})

    try {
      fullPageScreenshot = await page.screenshot({ encoding: 'base64', timeout: 10000 }) ?? undefined
    } catch {
      // ignore
    }

    const pageUrl = page.url()
    const anchorHrefs = await page.evaluate(() => {
      const links: string[] = []
      document.querySelectorAll('a[href]').forEach((a) => {
        const href = (a as HTMLAnchorElement).getAttribute('href')
        if (href && href.trim()) links.push(href.trim())
      })
      return links
    })

    const loginAuthRegister = /login|auth|register/i
    const seen = new Set<string>()

    for (const href of anchorHrefs) {
      if (!loginAuthRegister.test(href)) continue
      let fullUrl: string
      try {
        fullUrl = new URL(href, pageUrl).href
      } catch {
        continue
      }
      if (seen.has(fullUrl)) continue
      seen.add(fullUrl)

      const destPage = await browser.newPage()
      try {
        await destPage.goto(fullUrl, { waitUntil: 'domcontentloaded', timeout: 15000 })
        const finalUrl = destPage.url()

        const looksLikeForm = await destPage.evaluate(() => {
          const hasEmail = document.querySelector('input[type="email"], input[name*="email" i], input[id*="email" i]')
          const hasPassword = document.querySelector('input[type="password"], input[name*="password" i], input[id*="password" i]')
          return !!(hasEmail || hasPassword)
        })

        let sectionImage: string | undefined
        try {
          sectionImage = await destPage.screenshot({ encoding: 'base64', timeout: 5000 })
        } catch {
          // ignore
        }

        findings.push({
          pattern_type: 'section',
          confidence_score: looksLikeForm ? 95 : 70,
          html_snippet: '<section>…</section>',
          location: 'body',
          loginUrl: finalUrl,
          sectionImage: sectionImage || undefined,
          sectionName: looksLikeForm ? 'Login/Register page' : 'Auth link',
        })
        console.log('FOUND LOGIN LINK:', finalUrl)
      } catch (err) {
        console.warn('[audit] Failed to follow link:', fullUrl, err)
      } finally {
        await destPage.close().catch(() => {})
      }
    }

    return { findings, fullPageScreenshot }
  } finally {
    await browser.close()
  }
}

/** Next.js App Router POST handler: receives { url, keyword }, runs Playwright scraper, returns { findings, fullPageScreenshot }. */
export async function POST(request: Request) {
  console.log('[audit] POST /api/audit — request received')

  try {
    const body = await request.json().catch(() => ({}))
    const url = typeof body?.url === 'string' ? body.url.trim() : ''
    const keyword = typeof body?.keyword === 'string' ? body.keyword.trim() || 'log in' : 'log in'
    const useMockOnly = body?.mock === true

    console.log('[audit] body:', { url: url || '(empty)', keyword, useMockOnly })

    if (!url && !useMockOnly) {
      console.log('[audit] 400 — missing url')
      return NextResponse.json({ error: 'Missing required field: url' }, { status: 400 })
    }

    let findings: Array<{
      id?: string
      pattern_type: string
      confidence_score: number
      html_snippet: string
      location: string
      screenshot?: string
      boundingBox?: { x: number; y: number; width: number; height: number }
      visibleText?: string
      positionBadge?: string
      cssSelector?: string
      cssPath?: string
      textFragmentPrefix?: string
      textFragmentSuffix?: string
      gatewayUrl?: string
      destinationUrl?: string
      destinationFormScreenshot?: string
      hasEmail?: boolean
      hasPassword?: boolean
      isStep1?: boolean
      hasContinueNext?: boolean
      stepLabel?: string
      brokenPattern?: boolean
      hasSubmit?: boolean
      multiStepAuth?: boolean
      entryPointUrl?: string
      sectionScreenshot?: string
      sectionId?: string
      sectionCssSelector?: string
      sectionName?: string
      sectionTagName?: string
      directLink?: string
      destinationUrl?: string
      finalDestinationUrl?: string
      loginUrl?: string
      destinationLabel?: string
      sectionContext?: { screenshot?: string; cssSelector?: string }
      sectionImage?: string
    }>

    let fullPageScreenshot: string | undefined
    if (useMockOnly) {
      console.log('[audit] using mock only (no Playwright)')
      findings = [DEBUG_MOCK_PATTERN]
    } else {
      console.log('[audit] starting Playwright…')
      try {
        const discoveryResult = await runDiscovery(url, keyword)
        findings = discoveryResult.findings
        fullPageScreenshot = discoveryResult.fullPageScreenshot
        console.log('[audit] Playwright finished. Raw pattern count:', findings?.length ?? 0)
        if (findings && findings.length > 0) {
          console.log('[audit] patterns found:', findings.map((f) => ({ type: f.pattern_type, location: f.location, confidence: f.confidence_score })))
        }
      } catch (err) {
        console.error('[audit] Playwright error:', err)
        findings = [DEBUG_MOCK_PATTERN]
      }
      if (!findings || findings.length === 0) {
        console.log('[audit] 0 patterns — returning Debug Mode fallback')
        findings = [DEBUG_MOCK_PATTERN]
      }
    }

    const withIds = findings.map((f, i) => {
      const visibleText = (f as { visibleText?: string }).visibleText?.trim() || 'Log in'
      const prefix = (f as { textFragmentPrefix?: string }).textFragmentPrefix?.trim() || ''
      const suffix = (f as { textFragmentSuffix?: string }).textFragmentSuffix?.trim() || ''
      let deepLink: string | undefined
      if (url && (f as { pattern_type?: string }).pattern_type !== 'Mock Pattern') {
        const base = url.replace(/#.*$/, '')
        const fragmentPart = prefix || suffix ? `${prefix}-,${visibleText},-${suffix}` : visibleText
        const fragment = `#:~:text=${encodeURIComponent(fragmentPart)}`
        deepLink = `${base}${fragment}`
      }
      const cssPath = (f as { cssPath?: string }).cssPath ?? (f as { cssSelector?: string }).cssSelector
      const gatewayUrl =
        (f as { loginUrl?: string }).loginUrl ??
        (f as { gatewayUrl?: string }).gatewayUrl ??
        (f as { finalDestinationUrl?: string }).finalDestinationUrl ??
        (f as { destinationUrl?: string }).destinationUrl
      const directLink = (f as { directLink?: string }).directLink
      const sectionScreenshot = (f as { sectionScreenshot?: string }).sectionScreenshot
      const sectionCssSelector = (f as { sectionCssSelector?: string }).sectionCssSelector ?? cssPath
      const sectionContext =
        sectionScreenshot || sectionCssSelector
          ? { screenshot: sectionScreenshot ?? undefined, cssSelector: sectionCssSelector ?? undefined }
          : undefined
      const finalDestinationUrl =
        (f as { finalDestinationUrl?: string }).finalDestinationUrl ?? gatewayUrl
      const loginUrl = (f as { loginUrl?: string }).loginUrl ?? gatewayUrl
      return {
        ...f,
        id: f.id ?? `finding-${i}`,
        deepLink: directLink || deepLink,
        cssPath,
        entryPointUrl: url || undefined,
        gatewayUrl: gatewayUrl || undefined,
        directLink: directLink || undefined,
        finalDestinationUrl: finalDestinationUrl || undefined,
        loginUrl: loginUrl || undefined,
        sectionContext,
      }
    })
    console.log('[audit] 200 — returning findings count:', withIds.length)

    return NextResponse.json({
      findings: withIds,
      fullPageScreenshot: fullPageScreenshot ?? undefined,
    })
  } catch (err) {
    console.error('[audit] API error:', err)
    return NextResponse.json(
      { error: 'Discovery failed', findings: [DEBUG_MOCK_PATTERN] },
      { status: 500 }
    )
  }
}
