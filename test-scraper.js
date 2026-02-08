#!/usr/bin/env node
/**
 * Standalone test script: finds 'Log in' / 'Sign in' on a page and logs resolved URLs.
 * Run: node test-scraper.js [url]
 * Example: node test-scraper.js https://www.atlassian.com
 */
const { chromium } = require('playwright')

const url = process.argv[2] || 'https://www.atlassian.com'

async function main() {
  console.log('Opening:', url)
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage()
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
  const pageUrl = page.url()
  console.log('Page URL:', pageUrl)

  const locator = page.locator('a, button').filter({ hasText: /log.?in|sign.?in/i })
  const count = await locator.count()
  console.log('Found', count, 'element(s) matching Log in / Sign in\n')

  const results = []
  for (let i = 0; i < count; i++) {
    const el = locator.nth(i)
    const href = await el.getAttribute('href').catch(() => null)
    let loginUrl = null
    if (href && href.trim()) {
      try {
        loginUrl = new URL(href.trim(), pageUrl).href
      } catch (_) {}
    }
    const text = (await el.innerText().catch(() => '')).trim().slice(0, 50)
    results.push({ text, href: href || null, loginUrl })
    console.log('FOUND LOGIN LINK:', loginUrl || href || '(button, no href)', '| text:', text)
  }

  console.log('\n--- All results ---')
  console.log(JSON.stringify(results, null, 2))
  await browser.close()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
