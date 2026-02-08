/**
 * Match Figma frame to live website: extract hierarchy, scrape page, compare functional logic via GPT-4o.
 *
 * Usage:
 *   node scripts/matchFigmaToWebsite.js --figma "https://www.figma.com/file/ABC123/Design?node-id=1-2" --website "https://example.com"
 *
 * Env: FIGMA_ACCESS_TOKEN, OPENAI_API_KEY
 */

import { chromium } from 'playwright';
import OpenAI from 'openai';

const FIGMA_API_BASE = 'https://api.figma.com/v1';

// ----- CLI -----

function parseArgs() {
  const args = process.argv.slice(2);
  let figmaUrl = '';
  let websiteUrl = '';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--figma' && args[i + 1]) figmaUrl = args[++i];
    else if (args[i] === '--website' && args[i + 1]) websiteUrl = args[++i];
  }
  return { figmaUrl, websiteUrl };
}

// ----- Figma URL -----

/** Parse Figma file URL → { fileKey, nodeId? }. node-id in URL uses hyphens (1-2), API uses colons (1:2). */
function parseFigmaUrl(url) {
  const u = new URL(url);
  const pathParts = u.pathname.split('/').filter(Boolean);
  const fileKey = pathParts[1] || null;
  const nodeIdParam = u.searchParams.get('node-id');
  const nodeId = nodeIdParam ? nodeIdParam.replace(/-/g, ':') : null;
  return { fileKey, nodeId };
}

// ----- Figma API -----

async function fetchFigmaFile(accessToken, fileKey, nodeId = null) {
  const url = new URL(`${FIGMA_API_BASE}/files/${fileKey}`);
  if (nodeId) url.searchParams.set('ids', nodeId);

  const res = await fetch(url.toString(), {
    headers: { 'X-Figma-Token': accessToken },
  });
  if (!res.ok) throw new Error(`Figma API ${res.status}: ${await res.text()}`);
  return res.json();
}

/** Get the single target frame: from nodes[nodeId] if requested, else first frame under first page. */
function getTargetFrame(file, nodeId) {
  if (nodeId && file.nodes && file.nodes[nodeId]) {
    const node = file.nodes[nodeId].document;
    if (node && (node.type === 'FRAME' || node.type === 'GROUP')) return node;
    if (node?.children?.length) return node.children[0];
    return node;
  }
  const doc = file.document;
  if (!doc?.children?.length) return null;
  const page = doc.children[0];
  const frame = page.children?.find((c) => c.type === 'FRAME' || c.type === 'GROUP');
  return frame || page.children?.[0] || null;
}

/** Flatten a Figma node into a text hierarchy (type, name, text, children). */
function flattenFigmaToText(node, indent = 0) {
  if (!node) return '';
  const prefix = '  '.repeat(indent);
  const type = node.type || 'NODE';
  const name = (node.name || '').trim();
  const text = node.type === 'TEXT' && node.characters ? ` "${node.characters}"` : '';
  const line = `${prefix}[${type}] ${name}${text}`.trim();
  const children = (node.children || [])
    .map((c) => flattenFigmaToText(c, indent + 1))
    .filter(Boolean)
    .join('\n');
  return children ? `${line}\n${children}` : line;
}

// ----- Playwright: accessibility tree -----

/** Recursively flatten a11y snapshot to text (role, name, value, children). */
function flattenA11yToText(node, indent = 0) {
  if (!node) return '';
  const prefix = '  '.repeat(indent);
  const role = node.role || 'unknown';
  const name = (node.name || '').trim();
  const value = node.value != null ? ` value=${JSON.stringify(node.value)}` : '';
  const line = `${prefix}[${role}] ${name}${value}`.trim();
  const children = (node.children || [])
    .map((c) => flattenA11yToText(c, indent + 1))
    .filter(Boolean)
    .join('\n');
  return children ? `${line}\n${children}` : line;
}

async function scrapePageA11y(websiteUrl) {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(websiteUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    const snapshot = await page.accessibility.snapshot({ interestingOnly: false });
    return flattenA11yToText(snapshot);
  } finally {
    await browser.close();
  }
}

// ----- OpenAI -----

async function findMatchingRegion(openai, figmaHierarchy, fullPageA11y) {
  const res = await openai.chat.completions.create({
    model: 'gpt-4o',
    messages: [
      {
        role: 'system',
        content: 'You are an expert at matching UI designs to live web pages. Given a Figma UI hierarchy and a full-page accessibility tree, identify the part of the page that is most semantically similar (e.g. if Figma has a search bar, find the search bar on the page). Reply with ONLY that subtree in the same text hierarchy format (role/name, indented). If the whole page is one coherent region, you may return it. If nothing clearly matches, return a short note and the most likely region.',
      },
      {
        role: 'user',
        content: `FIGMA UI HIERARCHY:\n${figmaHierarchy}\n\nFULL PAGE ACCESSIBILITY TREE:\n${fullPageA11y.slice(0, 28000)}\n\nOutput the subtree of the page that best corresponds to the Figma design (same indented format).`,
      },
    ],
    max_tokens: 4096,
  });
  return res.choices?.[0]?.message?.content?.trim() || fullPageA11y.slice(0, 6000);
}

async function compareFunctionalLogic(openai, figmaDescription, websiteDescription) {
  const res = await openai.chat.completions.create({
    model: 'gpt-4o',
    messages: [
      {
        role: 'system',
        content: 'You compare UI designs and live implementations by functional logic only. Ignore CSS, colors, fonts, spacing. Focus on: same inputs, same actions, same navigation, same intent. Reply in JSON with exactly: matchPercentage (0-100 number), logicDiff (string, e.g. "Figma has X; site has Y"), insight (short, playful, non-judgmental advice).',
      },
      {
        role: 'user',
        content: `FIGMA (functional intent):\n${figmaDescription}\n\nLIVE SITE (corresponding area):\n${websiteDescription}\n\nCompare only functional logic. Output JSON: { "matchPercentage": number, "logicDiff": string, "insight": string }`,
      },
    ],
    max_tokens: 1024,
  });
  const text = res.choices?.[0]?.message?.content?.trim() || '{}';
  try {
    const match = text.match(/\{[\s\S]*\}/);
    return JSON.parse(match ? match[0] : '{}');
  } catch {
    return { matchPercentage: null, logicDiff: text, insight: '' };
  }
}

// ----- Main -----

async function main() {
  const { figmaUrl, websiteUrl } = parseArgs();
  if (!figmaUrl || !websiteUrl) {
    console.error('Usage: node scripts/matchFigmaToWebsite.js --figma <Figma file URL> --website <Live website URL>');
    process.exit(1);
  }

  const figmaToken = process.env.FIGMA_ACCESS_TOKEN;
  const openaiKey = process.env.OPENAI_API_KEY;
  if (!figmaToken || !openaiKey) {
    console.error('Set FIGMA_ACCESS_TOKEN and OPENAI_API_KEY in the environment (or .env).');
    process.exit(1);
  }

  const { fileKey, nodeId } = parseFigmaUrl(figmaUrl);
  if (!fileKey) {
    console.error('Could not parse Figma file key from URL.');
    process.exit(1);
  }

  const openai = new OpenAI({ apiKey: openaiKey });

  console.error('Fetching Figma file...');
  const file = await fetchFigmaFile(figmaToken, fileKey, nodeId);
  const frame = getTargetFrame(file, nodeId);
  if (!frame) {
    console.error('No target frame found. Use ?node-id=... in the Figma URL to point to a frame.');
    process.exit(1);
  }

  const figmaHierarchy = flattenFigmaToText(frame);
  console.error('Figma hierarchy extracted.');

  console.error('Scraping website...');
  const fullPageA11y = await scrapePageA11y(websiteUrl);
  console.error('Page accessibility tree captured.');

  console.error('Finding semantically similar region...');
  const websiteRegion = await findMatchingRegion(openai, figmaHierarchy, fullPageA11y);

  console.error('Comparing functional logic with GPT-4o...');
  const comparison = await compareFunctionalLogic(openai, figmaHierarchy, websiteRegion);

  const output = {
    figma: { url: figmaUrl, fileKey, nodeId, hierarchyPreview: figmaHierarchy.slice(0, 500) + (figmaHierarchy.length > 500 ? '...' : '') },
    website: { url: websiteUrl, matchedRegionPreview: websiteRegion.slice(0, 500) + (websiteRegion.length > 500 ? '...' : '') },
    comparison: {
      matchPercentage: comparison.matchPercentage,
      logicDiff: comparison.logicDiff,
      insight: comparison.insight,
    },
  };
  console.log(JSON.stringify(output, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
