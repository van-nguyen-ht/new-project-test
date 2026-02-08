'use client'

import { useEffect, useState } from 'react'
import type { ScanState } from '../App'
import { ArrowLeft, Copy, ExternalLink, FileCode, Globe, LayoutGrid, MapPin, Smile } from 'lucide-react'

type Box = { x: number; y: number; width: number; height: number }

/** Mini-map showing where on the page this pattern lives (red dot). */
function MiniMap({
  boundingBox,
  viewport,
}: {
  boundingBox: Box
  viewport?: { width: number; height: number }
}) {
  const vw = viewport?.width ?? 1920
  const vh = viewport?.height ?? 1080
  const x = Math.max(0, Math.min(100, (boundingBox.x + boundingBox.width / 2) / vw * 100))
  const y = Math.max(0, Math.min(100, (boundingBox.y + boundingBox.height / 2) / vh * 100))
  return (
    <div className="relative h-20 w-full overflow-hidden rounded-lg border border-slate-700/80 bg-slate-800/50">
      <div
        className="absolute h-2 w-2 rounded-full bg-red-500 shadow-[0_0_6px_2px_rgba(239,68,68,0.8)]"
        style={{ left: `${x}%`, top: `${y}%`, transform: 'translate(-50%, -50%)' }}
        title="Pattern location on page"
      />
    </div>
  )
}

function PageScreenshotWithOverlay({
  screenshotBase64,
  boundingBoxes,
}: {
  screenshotBase64: string
  boundingBoxes: Box[]
}) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const src =
    typeof screenshotBase64 === 'string' && screenshotBase64.startsWith('data:')
      ? screenshotBase64
      : `data:image/png;base64,${screenshotBase64}`

  return (
    <div className="relative inline-block max-w-full overflow-hidden rounded-xl border border-slate-700/80">
      <img
        src={src}
        alt=""
        className="block max-w-full"
        onLoad={(e) => {
          const img = e.currentTarget
          setSize({ w: img.naturalWidth, h: img.naturalHeight })
        }}
      />
      {size &&
        boundingBoxes.map((box, i) => (
          <div
            key={i}
            className="absolute border-2 border-red-500 bg-red-500/20 pointer-events-none"
            style={{
              left: `${(box.x / size.w) * 100}%`,
              top: `${(box.y / size.h) * 100}%`,
              width: `${(box.width / size.w) * 100}%`,
              height: `${(box.height / size.h) * 100}%`,
            }}
            aria-hidden
          />
        ))}
    </div>
  )
}

type DashboardProps = {
  onBack: () => void
  scanState: ScanState | null
}

/** Placeholder when discovery hasn't run yet — shows structure for "log in" */
const discoveryPlaceholders: NonNullable<ScanState['discoveredComponents']> = [
  { id: '1', pattern_type: 'text', confidence_score: 70, html_snippet: '<button>Log in</button>', location: 'header', positionBadge: 'Top Right' },
  { id: '2', pattern_type: 'auth-form', confidence_score: 100, html_snippet: '<form>…</form>', location: 'body', positionBadge: 'Center' },
  { id: '3', pattern_type: 'text', confidence_score: 70, html_snippet: '<a href="/login">Sign in</a>', location: 'body', positionBadge: 'Bottom Left' },
]

function getInitialResults(scanState: ScanState | null): NonNullable<ScanState['discoveredComponents']> {
  if (scanState?.mode === 'discovery' && scanState?.discoveredComponents?.length) {
    return scanState.discoveredComponents
  }
  return discoveryPlaceholders
}

export function Dashboard({ onBack, scanState }: DashboardProps) {
  const [results, setResults] = useState<NonNullable<ScanState['discoveredComponents']>>(() =>
    getInitialResults(scanState)
  )

  const isDiscovery = scanState?.mode === 'discovery'
  const keyword = scanState?.keywords ?? 'log in'
  const websiteUrl = scanState?.websiteUrl ?? ''
  const fromApi = scanState?.discoveredComponents
  const fullPageScreenshot = scanState?.fullPageScreenshot

  /** View Live: use result.loginUrl from the API only — do not use the search input URL. */
  const viewLiveUrl = (item: (typeof results)[0]) => item.loginUrl || ''

  useEffect(() => {
    if (fromApi && fromApi.length > 0) {
      console.log('[Dashboard] updating results from API, count:', fromApi.length)
      setResults(fromApi)
    } else if (isDiscovery) {
      console.log('[Dashboard] discovery mode but no API results, using placeholders')
      setResults(discoveryPlaceholders)
    } else {
      setResults([])
    }
  }, [isDiscovery, fromApi])

  const components = isDiscovery ? results : []
  /** Group by destination URL for "Full Journey"; items without destination stay as single-card groups. */
  const journeyGroups = (() => {
    const map = new Map<string, (typeof results)[0][]>()
    for (const item of components) {
      const key = item.loginUrl || item.finalDestinationUrl || item.gatewayUrl || item.destinationUrl || `single-${item.id}`
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(item)
    }
    return Array.from(map.entries()).map(([url, items]) => ({
      key: url,
      gatewayUrl: url.startsWith('http') ? url : undefined,
      steps: items.sort((a, b) => (a.isStep1 ? -1 : 0) - (b.isStep1 ? -1 : 0)),
    }))
  })()
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const copySelector = async (item: (typeof results)[0]) => {
    const sel = item.sectionContext?.cssSelector || item.cssPath || item.cssSelector || ''
    if (!sel) return
    try {
      await navigator.clipboard.writeText(sel)
      setCopiedId(item.id)
      setTimeout(() => setCopiedId(null), 2000)
    } catch {}
  }

  console.log('[Dashboard] render — isDiscovery:', isDiscovery, 'components.length:', components.length)

  return (
    <main className="min-h-[calc(100vh-3.5rem)] px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <button
          type="button"
          onClick={onBack}
          className="mb-6 flex items-center gap-2 rounded-lg border border-slate-700/80 bg-slate-800/40 px-3 py-2 text-sm font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-700/50 hover:text-white focus:outline-none focus:ring-1 focus:ring-slate-500 focus:ring-offset-2 focus:ring-offset-zinc-950"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back
        </button>

        {isDiscovery ? (
          <>
            <div className="mb-6 flex items-center gap-2">
              <LayoutGrid className="h-5 w-5 text-slate-400" aria-hidden />
              <h1 className="text-xl font-semibold text-white">
                Discovered components for &ldquo;{keyword}&rdquo;
              </h1>
            </div>
            {fullPageScreenshot && results.some((r) => r.boundingBox) && (
              <div className="mb-6">
                <p className="mb-2 text-sm text-slate-400">Page overview (pattern locations)</p>
                <PageScreenshotWithOverlay
                  screenshotBase64={fullPageScreenshot}
                  boundingBoxes={results.filter((r): r is typeof r & { boundingBox: NonNullable<typeof r.boundingBox> } => !!r.boundingBox).map((r) => r.boundingBox!)}
                />
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {journeyGroups.map((group) => (
                <div key={group.key} className={group.steps.length > 1 ? 'sm:col-span-2 lg:col-span-3' : ''}>
                  {group.steps.length > 1 && group.gatewayUrl && (
                    <div className="mb-2 flex items-center gap-2 rounded-lg border border-slate-700/80 bg-slate-800/40 px-3 py-2">
                      <span className="text-sm font-medium text-slate-200">Full Journey</span>
                      <a
                        href={group.gatewayUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="truncate text-xs text-emerald-400 hover:underline"
                      >
                        {group.gatewayUrl}
                      </a>
                    </div>
                  )}
                  {group.steps.map((item) => (
                    <article
                      key={item.id}
                      className={`rounded-xl border p-4 shadow-lg ring-1 ring-white/[0.03] ${item.loginUrl ? 'bg-red-900/40 border-red-500/50' : 'border-slate-800 bg-slate-900/60'}`}
                    >
                      {(item.sectionImage || item.sectionContext?.screenshot || item.sectionScreenshot) && (
                        <div className="mb-3 overflow-hidden rounded-lg border border-slate-700/80">
                          <img
                            src={
                              (() => {
                                const src = item.sectionImage || item.sectionContext?.screenshot || item.sectionScreenshot
                                if (typeof src === 'string' && src.startsWith('data:')) return src
                                return `data:image/png;base64,${src}`
                              })()
                            }
                            alt={item.sectionName ? `Section: ${item.sectionName}` : 'Section screenshot'}
                            className="w-full object-cover"
                            title="Screenshot of header/footer where the login control was found"
                          />
                        </div>
                      )}
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <span className="rounded-md bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-300">
                          {item.pattern_type}
                        </span>
                        {item.sectionName && (
                          <span className="rounded-md bg-sky-900/60 px-2 py-0.5 text-xs font-medium text-sky-200" title="Section where the login control was found">
                            Found in {item.sectionName}
                          </span>
                        )}
                        {item.destinationLabel && (
                          <span className="rounded-md bg-emerald-900/50 px-2 py-0.5 text-xs font-medium text-emerald-200" title="Destination after redirect">
                            {item.destinationLabel}
                          </span>
                        )}
                        {item.pattern_type === 'section' && (
                          <span className="rounded-md bg-slate-600/60 px-2 py-0.5 text-[10px] font-medium text-slate-400 uppercase tracking-wider">
                            Section Card
                          </span>
                        )}
                        {(item.stepLabel || item.multiStepAuth) && (
                          <span className="rounded-md bg-slate-700/80 px-2 py-0.5 text-xs font-medium text-slate-300">
                            {item.stepLabel || 'Multi-step Auth'}
                          </span>
                        )}
                        {item.brokenPattern && (
                          <span className="rounded-md bg-amber-900/60 px-2 py-0.5 text-xs font-medium text-amber-200">
                            Broken Pattern
                          </span>
                        )}
                        <span className="text-xs font-medium text-emerald-400/90">
                          {item.confidence_score}%
                        </span>
                        {(item.positionBadge || item.location) && (
                          <span className="flex w-full items-center gap-1 text-xs text-slate-500 sm:w-auto" title="Element position on page">
                            <MapPin className="h-3 w-3 shrink-0" aria-hidden />
                            {item.positionBadge ?? item.location}
                          </span>
                        )}
                      </div>
                      {(item.entryPointUrl || websiteUrl || item.loginUrl || item.finalDestinationUrl || item.gatewayUrl || item.destinationUrl) && (
                        <div className="mb-2 space-y-1.5">
                          <p className="text-xs font-medium text-slate-500">Login Journey</p>
                          {(item.entryPointUrl || websiteUrl) && (
                            <div>
                              <span className="text-[10px] uppercase tracking-wider text-slate-500">Entry Point</span>
                              <a
                                href={(item.entryPointUrl || websiteUrl).replace(/#.*$/, '')}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="block truncate text-xs text-slate-300 hover:text-white hover:underline"
                              >
                                {item.entryPointUrl || websiteUrl}
                              </a>
                            </div>
                          )}
                          {(item.loginUrl || item.finalDestinationUrl || item.gatewayUrl || item.destinationUrl) && (
                            <div>
                              <span className="text-[10px] uppercase tracking-wider text-slate-500">Login URL</span>
                              <a
                                href={item.loginUrl || item.finalDestinationUrl || item.gatewayUrl || item.destinationUrl || '#'}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="block truncate text-xs text-emerald-400 hover:underline break-all"
                                title={item.loginUrl || item.finalDestinationUrl || item.gatewayUrl || item.destinationUrl}
                              >
                                {item.loginUrl || item.finalDestinationUrl || item.gatewayUrl || item.destinationUrl}
                              </a>
                            </div>
                          )}
                        </div>
                      )}
                      {item.positionBadge && (
                        <span className="mb-2 inline-flex items-center rounded-full bg-slate-700/80 px-2 py-0.5 text-xs font-medium text-slate-300">
                          Location: {item.positionBadge}
                        </span>
                      )}
                      {!(item.sectionImage || item.sectionContext?.screenshot || item.sectionScreenshot) && (item.destinationFormScreenshot || item.screenshot) && (
                        <div className="mb-3 overflow-hidden rounded-lg border border-slate-700/80">
                          <img
                            src={
                              (() => {
                                const src = item.destinationFormScreenshot || item.screenshot
                                if (typeof src === 'string' && src.startsWith('data:')) return src
                                return `data:image/png;base64,${src}`
                              })()
                            }
                            alt="Screenshot"
                            className="w-full object-cover"
                          />
                        </div>
                      )}
                      {!(item.sectionImage || item.sectionContext?.screenshot || item.sectionScreenshot || item.destinationFormScreenshot || item.screenshot) && (
                        <div className="mb-3 flex min-h-[120px] items-center justify-center rounded-lg border border-slate-700/80 bg-slate-800/30 text-slate-500">
                          No screenshot
                        </div>
                      )}
                      {item.boundingBox && (
                        <div className="mb-3">
                          <p className="mb-1 text-xs text-slate-500">Mini-Map</p>
                          <MiniMap boundingBox={item.boundingBox} viewport={item.viewport} />
                        </div>
                      )}
                      {item.loginUrl && (
                        <a
                          href={item.loginUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mb-2 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-600 bg-slate-800/60 px-3 py-2 text-sm font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-700/60 hover:text-white"
                          title="Open the actual login page"
                        >
                          <ExternalLink className="h-4 w-4 shrink-0" aria-hidden />
                          View Live
                        </a>
                      )}
                      {(item.sectionContext?.cssSelector || item.cssPath || item.cssSelector) && (
                        <button
                          type="button"
                          onClick={() => copySelector(item)}
                          className="mb-2 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-600 bg-slate-800/40 px-3 py-2 text-sm font-medium text-slate-300 transition hover:border-slate-500 hover:bg-slate-700/40 hover:text-white"
                        >
                          <Copy className="h-4 w-4 shrink-0" aria-hidden />
                          {copiedId === item.id ? 'Copied!' : 'Copy Selector'}
                        </button>
                      )}
                      {(item.sectionContext?.cssSelector || item.cssPath || item.cssSelector) && (
                        <div className="mb-3 flex gap-2 rounded-lg border border-amber-900/50 bg-amber-950/30 p-2">
                          <Smile className="h-4 w-4 shrink-0 text-amber-500/90" aria-hidden />
                          <p className="text-xs text-amber-200/90">
                            <strong>Pal Tip:</strong> If the auto-scroll fails, paste this into the Browser Console to find it instantly:{' '}
                            <code className="mt-1 block rounded bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                              document.querySelector(selector).scrollIntoView()
                            </code>
                            — use the selector from Copy Selector above as <code className="text-[10px]">selector</code>.
                          </p>
                        </div>
                      )}
                      <details className="group">
                        <summary className="cursor-pointer text-sm text-slate-400 hover:text-slate-300">
                          HTML snippet
                        </summary>
                        <pre className="mt-2 max-h-24 overflow-auto rounded bg-slate-800/80 p-2 text-xs text-slate-400">
                          {item.html_snippet}
                        </pre>
                      </details>
                    </article>
                  ))}
                </div>
              ))}
            </div>
          </>
        ) : (
          /* Side-by-side audit view (compare mode) */
          <div className="grid gap-4 md:grid-cols-2">
            <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 sm:p-6">
              <div className="mb-4 flex items-center gap-2 text-zinc-300">
                <FileCode className="h-5 w-5 text-zinc-500" aria-hidden />
                <h2 className="font-semibold">Figma logic</h2>
              </div>
              <div className="min-h-[200px] rounded-lg border border-dashed border-zinc-700 bg-zinc-800/30 p-6 text-center text-zinc-500">
                Audit results will appear here (hierarchy + logic blocks).
              </div>
            </section>

            <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 sm:p-6">
              <div className="mb-4 flex items-center gap-2 text-zinc-300">
                <Globe className="h-5 w-5 text-zinc-500" aria-hidden />
                <h2 className="font-semibold">Live site logic</h2>
              </div>
              <div className="min-h-[200px] rounded-lg border border-dashed border-zinc-700 bg-zinc-800/30 p-6 text-center text-zinc-500">
                Matched region + comparison (match %, logic diff, insight).
              </div>
            </section>
          </div>
        )}
      </div>
    </main>
  )
}
