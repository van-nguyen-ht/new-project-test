#!/usr/bin/env node
/**
 * CLI: Open a URL, highlight the element at the given cssPath with a pulsing blue glow.
 *
 * Usage:
 *   node scripts/runHighlight.js --url "https://example.com" --path "html > body > div > button"
 *
 * Options:
 *   --url     Target page URL (required).
 *   --path    CSS path from getPath (required).
 *   --duration  How long to keep the glow in ms (default 15000).
 *   --headless  Set to false to see the browser (default true).
 */

import { chromium } from 'playwright';
import { highlightElementByPath } from './highlightElementByPath.js';

function parseArgs() {
  const args = process.argv.slice(2);
  let url = '';
  let path = '';
  let duration = 15000;
  let headless = true;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--url' && args[i + 1]) url = args[++i];
    else if (args[i] === '--path' && args[i + 1]) path = args[++i];
    else if (args[i] === '--duration' && args[i + 1]) duration = parseInt(args[++i], 10) || 15000;
    else if (args[i] === '--headless') headless = args[i + 1] !== 'false';
  }
  return { url, path, duration, headless };
}

async function main() {
  const { url, path: cssPath, duration, headless } = parseArgs();
  if (!url || !cssPath) {
    console.error('Usage: node scripts/runHighlight.js --url <URL> --path "<css path>" [--duration 15000] [--headless false]');
    process.exit(1);
  }

  const browser = await chromium.launch({ headless });
  const page = await browser.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });

  try {
    await highlightElementByPath(page, cssPath, { durationMs: duration, removeAfterMs: duration });
    console.log('Highlight applied for', duration, 'ms, then removed.');
  } catch (err) {
    console.error('Highlight failed:', err.message);
    process.exit(1);
  } finally {
    await browser.close();
  }
}

main();
