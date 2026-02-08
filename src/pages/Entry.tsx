import { Figma, Globe, Loader2, ScanSearch, Tags } from 'lucide-react'
import { useState } from 'react'
import type { ScanState } from '../App'

// Same port as the app (Vite 5173); Vite proxy forwards /api to the backend so no connection error.
const AUDIT_API = '/api/audit'

type EntryProps = {
  onScanLogic: (state: ScanState) => void
}

const inputBase =
  'w-full rounded-lg border border-slate-700/80 bg-slate-800/40 px-3.5 py-2.5 text-zinc-100 placeholder-slate-500 outline-none transition focus:border-slate-500 focus:ring-1 focus:ring-slate-500/50'

export function Entry({ onScanLogic }: EntryProps) {
  const [figmaUrl, setFigmaUrl] = useState('')
  const [websiteUrl, setWebsiteUrl] = useState('')
  const [keywords, setKeywords] = useState('')
  const [loading, setLoading] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)

  const handleScan = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmedKeywords = keywords.trim().toLowerCase()
    const noFigma = !figmaUrl.trim()
    if (noFigma && trimmedKeywords === 'log in') {
      const url = websiteUrl.trim()
      const keyword = keywords.trim() || 'log in'
      const baseState: ScanState = {
        mode: 'discovery',
        websiteUrl: url || undefined,
        keywords: keyword || undefined,
      }
      if (url) {
        setLoading(true)
        setFetchError(null)
        console.log('[Entry] fetch /api/audit (relative), body:', { url, keyword })
        try {
          const res = await fetch(AUDIT_API, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url, keyword }),
          })
          const data = await res.json().catch(() => ({}))
          const findings = data.findings ?? []
          const fullPageScreenshot = data.fullPageScreenshot
          console.log('[Entry] response ok:', res.ok, 'findings count:', findings.length, 'raw:', data)
          const components = findings.map(
            (
              f: {
                id?: string
                pattern_type: string
                confidence_score: number
                html_snippet: string
                location: string
                screenshot?: string
                boundingBox?: { x: number; y: number; width: number; height: number }
                viewport?: { width: number; height: number }
                visibleText?: string
                deepLink?: string
                positionBadge?: string
                cssSelector?: string
                cssPath?: string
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
              },
              i: number
            ) => ({
              id: f.id ?? `finding-${i}`,
              pattern_type: f.pattern_type,
              confidence_score: f.confidence_score,
              html_snippet: f.html_snippet,
              location: (f.location ?? 'body') as 'header' | 'body' | 'footer',
              screenshot: f.screenshot,
              boundingBox: f.boundingBox,
              viewport: f.viewport,
              visibleText: f.visibleText,
              deepLink: f.directLink ?? f.deepLink,
              positionBadge: f.positionBadge,
              cssSelector: f.cssSelector ?? f.cssPath ?? f.sectionCssSelector,
              cssPath: f.cssPath ?? f.cssSelector ?? f.sectionCssSelector,
              gatewayUrl: f.gatewayUrl ?? f.loginUrl ?? f.finalDestinationUrl ?? f.destinationUrl,
              destinationUrl: f.destinationUrl ?? f.finalDestinationUrl ?? f.loginUrl,
              finalDestinationUrl: f.finalDestinationUrl ?? f.destinationUrl ?? f.loginUrl,
              loginUrl: f.loginUrl ?? f.finalDestinationUrl ?? f.destinationUrl,
              destinationFormScreenshot: f.destinationFormScreenshot,
              hasEmail: f.hasEmail,
              hasPassword: f.hasPassword,
              isStep1: f.isStep1,
              hasContinueNext: f.hasContinueNext,
              stepLabel: f.stepLabel,
              brokenPattern: f.brokenPattern,
              hasSubmit: f.hasSubmit,
              multiStepAuth: f.multiStepAuth,
              entryPointUrl: f.entryPointUrl,
              sectionScreenshot: f.sectionScreenshot,
              sectionId: f.sectionId,
              sectionCssSelector: f.sectionCssSelector,
              sectionName: f.sectionName,
              sectionTagName: f.sectionTagName,
              directLink: f.directLink,
              destinationUrl: f.destinationUrl ?? f.finalDestinationUrl,
              destinationLabel: f.destinationLabel,
              sectionContext: f.sectionContext ?? (f.sectionScreenshot || f.sectionCssSelector ? { screenshot: f.sectionImage ?? f.sectionScreenshot, cssSelector: f.sectionCssSelector ?? f.cssPath ?? f.cssSelector } : undefined),
              sectionImage: f.sectionImage ?? f.sectionScreenshot,
            })
          )
          console.log('[Entry] calling onScanLogic with discoveredComponents length:', components.length)
          onScanLogic({
            ...baseState,
            discoveredComponents: components,
            fullPageScreenshot,
          })
        } catch (err) {
          console.error('[Entry] fetch error:', err)
          setFetchError('Server connection failed. Make sure the backend is running.')
          onScanLogic(baseState)
        } finally {
          setLoading(false)
        }
      } else {
        onScanLogic(baseState)
      }
    } else {
      onScanLogic({
        mode: 'compare',
        figmaUrl: figmaUrl.trim() || undefined,
        websiteUrl: websiteUrl.trim() || undefined,
        keywords: keywords.trim() || undefined,
      })
    }
  }

  return (
    <main className="flex min-h-[calc(100vh-3.5rem)] flex-col items-center justify-center px-4 py-16">
      {/* Hero */}
      <div className="mb-12 text-center">
        <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
          Audit UX logic between Figma and live URLs
        </h1>
        <p className="mt-3 text-slate-400 sm:text-base">
          Compare design intent with implementation. No CSS nitpicking — just functional logic.
        </p>
      </div>

      {/* Input Card — Vercel/Linear style: minimal border, subtle depth */}
      <form
        onSubmit={handleScan}
        className="w-full max-w-lg rounded-2xl border border-slate-800/90 bg-slate-900/60 p-6 shadow-2xl shadow-black/20 ring-1 ring-white/[0.03] sm:p-8"
      >
        <div className="space-y-5">
          {/* Field A: Figma Frame URL */}
          <label className="block">
            <span className="mb-1.5 flex items-center gap-2 text-sm font-medium text-slate-300">
              <Figma className="h-4 w-4 text-slate-500" aria-hidden />
              Paste Figma Frame URL
            </span>
            <input
              type="url"
              value={figmaUrl}
              onChange={(e) => setFigmaUrl(e.target.value)}
              placeholder="https://www.figma.com/file/..."
              className={inputBase}
              aria-label="Figma frame URL"
            />
          </label>

          {/* Field B: Target Website URL */}
          <label className="block">
            <span className="mb-1.5 flex items-center gap-2 text-sm font-medium text-slate-300">
              <Globe className="h-4 w-4 text-slate-500" aria-hidden />
              Target Website URL
            </span>
            <input
              type="url"
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              placeholder="https://example.com"
              className={inputBase}
              aria-label="Target website URL"
            />
          </label>

          {/* Field C: Pattern Keywords */}
          <label className="block">
            <span className="mb-1.5 flex items-center gap-2 text-sm font-medium text-slate-300">
              <Tags className="h-4 w-4 text-slate-500" aria-hidden />
              Pattern Keywords
            </span>
            <input
              type="text"
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder='e.g. "Login", "Search", "Mobile Filter"'
              className={inputBase}
              aria-label="Pattern keywords"
            />
          </label>
        </div>

        {fetchError && (
          <div
            className="mb-4 rounded-lg border border-amber-800/80 bg-amber-950/40 px-4 py-3 text-sm text-amber-200"
            role="alert"
          >
            {fetchError}
          </div>
        )}
        <button
          type="submit"
          disabled={loading}
          className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-white px-4 py-3 font-medium text-zinc-900 transition hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-zinc-950 disabled:opacity-60"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <ScanSearch className="h-4 w-4" aria-hidden />
          )}
          {loading ? 'Scanning…' : 'Scan Logic'}
        </button>
      </form>
    </main>
  )
}
