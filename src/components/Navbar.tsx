import { Smile } from 'lucide-react'

export function Navbar() {
  return (
    <header className="sticky top-0 z-50 border-b border-slate-800/80 bg-zinc-950/95 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
        <a
          href="/"
          className="flex items-center gap-2.5 text-zinc-100 no-underline transition hover:text-white"
        >
          {/* Pal mascot: friendly face = your Pal */}
          <span
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700/80 bg-gradient-to-br from-slate-800 to-zinc-800 text-amber-400/90 shadow-inner"
            aria-hidden
          >
            <Smile className="h-5 w-5" strokeWidth={1.75} />
          </span>
          <span className="font-semibold tracking-tight text-white">Pattern Pal</span>
          <span className="hidden text-sm text-slate-400 sm:inline">
            — your UX logic sidekick
          </span>
        </a>
      </div>
    </header>
  )
}
