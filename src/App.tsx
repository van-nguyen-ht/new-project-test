import { useState } from 'react'
import { Dashboard } from './pages/Dashboard'
import { Entry } from './pages/Entry'
import { Navbar } from './components/Navbar'

type View = 'entry' | 'dashboard'

export type DashboardMode = 'compare' | 'discovery'

export type ScanState = {
  mode: DashboardMode
  figmaUrl?: string
  websiteUrl?: string
  keywords?: string
  /** Optional viewport screenshot for overlay (matches boundingBox coords) */
  fullPageScreenshot?: string
  /** Populated in discovery mode when backend returns results */
  discoveredComponents?: Array<{
    id: string
    pattern_type: string
    confidence_score: number
    html_snippet: string
    location: 'header' | 'body' | 'footer'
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
    /** Parent container screenshot (base64) and exact CSS selector for section cards */
    sectionContext?: { screenshot?: string; cssSelector?: string }
    sectionImage?: string
  }>
}

export default function App() {
  const [view, setView] = useState<View>('entry')
  const [scanState, setScanState] = useState<ScanState | null>(null)

  const handleScanLogic = (state: ScanState) => {
    setScanState(state)
    setView('dashboard')
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 font-sans antialiased">
      <Navbar />
      {view === 'entry' ? (
        <Entry onScanLogic={handleScanLogic} />
      ) : (
        <Dashboard onBack={() => setView('entry')} scanState={scanState} />
      )}
    </div>
  )
}
