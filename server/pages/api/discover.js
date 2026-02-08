import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const scriptPath = path.resolve(__dirname, '../../../scripts/findPatternsByKeyword.js');

/**
 * Run Playwright discovery (uses script from project root).
 * If no results, returns a fallback Mock Pattern so the UI can render.
 */
async function runDiscovery(url, keyword) {
  const { findPatternsByKeyword } = await import(scriptPath);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    const findings = await findPatternsByKeyword(page, keyword || 'log in');
    return findings;
  } finally {
    await browser.close();
  }
}

/** Fallback when no results — never return empty array; UI must show at least one item */
function mockPattern() {
  return [
    {
      id: 'mock-1',
      pattern_type: 'Mock Pattern',
      confidence_score: 0,
      html_snippet: 'Debug Mode: No patterns found on this URL',
      location: 'body',
      screenshot: undefined,
    },
  ];
}

/**
 * POST /api/discover
 * Body: { url: string, keyword?: string }
 * Returns: { findings: Array<{ pattern_type, confidence_score, html_snippet, location, screenshot? }> }
 */
export default async function handler(req, res) {
  console.log('[discover] POST /api/discover — request received');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const url = body.url?.trim();
    const keyword = (body.keyword || 'log in').trim() || 'log in';
    const useMockOnly = body.mock === true;
    console.log('[discover] body:', { url: url || '(empty)', keyword, useMockOnly });

    if (!url && !useMockOnly) {
      console.log('[discover] 400 — missing url');
      return res.status(400).json({ error: 'Missing required field: url' });
    }

    let findings;
    if (useMockOnly) {
      console.log('[discover] using mock only');
      findings = mockPattern();
    } else {
      console.log('[discover] starting Playwright…');
      try {
        findings = await runDiscovery(url, keyword);
        console.log('[discover] Playwright finished. Pattern count:', findings?.length ?? 0);
        if (findings?.length > 0) {
          console.log('[discover] patterns:', findings.map((f) => ({ type: f.pattern_type, location: f.location })));
        }
      } catch (err) {
        console.error('[discover] Playwright error:', err.message);
        findings = mockPattern();
      }

      if (!findings || findings.length === 0) {
        console.log('[discover] 0 patterns — returning Debug Mode fallback');
        findings = mockPattern();
      }
    }

    const withIds = findings.map((f, i) => ({ ...f, id: f.id || `finding-${i}` }));
    console.log('[discover] 200 — returning findings count:', withIds.length);
    res.status(200).json({ findings: withIds });
  } catch (err) {
    console.error('[discover] API error:', err);
    res.status(500).json({
      error: 'Discovery failed',
      findings: mockPattern(),
    });
  }
}
