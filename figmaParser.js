/**
 * Figma Parser — fetches a Figma file via REST API and groups layers into "Logic Blocks"
 * using layer properties (size, position, children) and explicit Logic Rules.
 *
 * Usage: FIGMA_ACCESS_TOKEN=xxx FIGMA_FILE_KEY=yyy node figmaParser.js
 */

const FIGMA_API_BASE = 'https://api.figma.com/v1';

// ----- API -----

async function fetchFigmaFile(accessToken, fileKey, options = {}) {
  const url = new URL(`${FIGMA_API_BASE}/files/${fileKey}`);
  if (options.depth != null) url.searchParams.set('depth', String(options.depth));

  const res = await fetch(url.toString(), {
    headers: { 'X-Figma-Token': accessToken },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Figma API error ${res.status}: ${text}`);
  }
  return res.json();
}

// ----- Node property helpers (Figma REST API node shape) -----

function getBounds(node) {
  const b = node?.absoluteBoundingBox;
  if (!b) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: b.x ?? 0, y: b.y ?? 0, width: b.width ?? 0, height: b.height ?? 0 };
}

function getFills(node) {
  const f = node?.fills;
  if (!Array.isArray(f)) return [];
  return f;
}

function hasSolidFill(node) {
  return getFills(node).some((p) => p.type === 'SOLID');
}

function getLayoutMode(node) {
  const mode = node?.layoutMode;
  return mode === 'HORIZONTAL' || mode === 'VERTICAL' ? mode : null;
}

// ----- Text / name helpers -----

function norm(s) {
  return (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function getAllText(node, acc = []) {
  if (!node) return acc;
  if (node.type === 'TEXT' && node.characters) acc.push(norm(node.characters));
  for (const c of node.children || []) getAllText(c, acc);
  return acc;
}

function getAllNames(node, acc = []) {
  if (!node) return acc;
  if (node.name) acc.push(norm(node.name));
  for (const c of node.children || []) getAllNames(c, acc);
  return acc;
}

// ----- Logic Rules: Identity / Secret / Login -----

const LOGIN_INTENT_PHRASES = /sign\s*in|log\s*in|enter\s*workspace|login|signin/i;
const IDENTITY_FIELD = /email|username|e-?mail|user\s*name|account/i;
const SECRET_FIELD = /password|pin|pass\s*word|pwd/i;
const RECOVERY_PHRASES = /forgot\s*password|reset\s*password|recovery|forgot\s*pwd/i;
const SOCIAL_AUTH_PHRASES = /sign\s*in\s*with|continue\s*with|google|apple|github|microsoft|oauth/i;

function isIdentityField(name, textContent) {
  const n = norm(name);
  const t = norm(textContent || '');
  return IDENTITY_FIELD.test(n) || IDENTITY_FIELD.test(t);
}

function isSecretField(name, textContent) {
  const n = norm(name);
  const t = norm(textContent || '');
  return SECRET_FIELD.test(n) || SECRET_FIELD.test(t);
}

function hasRecoveryLink(node) {
  const text = getAllText(node).join(' ');
  const names = getAllNames(node).join(' ');
  return RECOVERY_PHRASES.test(text) || RECOVERY_PHRASES.test(names);
}

function hasSocialAuthSibling(node, parent) {
  const siblings = parent?.children || [];
  for (const s of siblings) {
    const text = getAllText(s).join(' ');
    const names = getAllNames(s).join(' ');
    if (SOCIAL_AUTH_PHRASES.test(text) || SOCIAL_AUTH_PHRASES.test(names)) return true;
  }
  return false;
}

function isLoginIntentLabel(name, textContent) {
  const n = norm(name);
  const t = norm(textContent || '');
  return LOGIN_INTENT_PHRASES.test(n) || LOGIN_INTENT_PHRASES.test(t);
}

/** Neighborhood: path segments (layer names) for Modal/Auth/Login vs Footer */
function pathInNeighborhood(pathNorm, keywords) {
  return keywords.some((k) => pathNorm.includes(k));
}

// ----- Logic Rules: Search -----

function looksLikeSearchIcon(name) {
  const n = norm(name);
  return /search|magnif|magnifying|mag\s*glass|look\s*up|find|icon/.test(n);
}

function hasTextInput(node) {
  const names = getAllNames(node);
  const hasInputName = names.some((n) => /input|placeholder|search|text\s*field|field/.test(n));
  const hasText = (node.children || []).some((c) => c.type === 'TEXT') || (node.type === 'TEXT' && node.characters);
  return hasInputName || (hasText && (node.type === 'FRAME' || node.type === 'GROUP'));
}

function hasSearchIconChild(node) {
  const children = node.children || [];
  return children.some((c) => {
    const n = norm(c.name || '');
    if (c.type === 'COMPONENT' || c.type === 'INSTANCE') return looksLikeSearchIcon(n);
    return looksLikeSearchIcon(n);
  });
}

function inTop20PercentOfFrame(bounds, rootBounds) {
  if (!rootBounds || rootBounds.height <= 0) return false;
  const topThreshold = rootBounds.y + rootBounds.height * 0.2;
  const nodeTop = bounds.y;
  const nodeCenterY = bounds.y + bounds.height / 2;
  return nodeCenterY < topThreshold || nodeTop < topThreshold;
}

// ----- Logic Rules: Primary Action -----

function isButtonLike(node, composition) {
  const nameNorm = norm(node.name || '');
  if (/button|btn|cta|submit|save|buy|action/.test(nameNorm)) return true;
  const { childSummaries, hasText } = composition;
  return hasText && childSummaries.length >= 1 && childSummaries.length <= 4 && childSummaries.some((c) => c.type === 'TEXT');
}

/** Visual weight = area when node has solid fill (else 0). Used to compare siblings. */
function visualWeight(node) {
  if (!hasSolidFill(node)) return 0;
  const b = getBounds(node);
  return b.width * b.height;
}

function hasHighestVisualWeightInContainer(node, siblings) {
  const v = visualWeight(node);
  if (v <= 0) return false;
  for (const s of siblings) {
    if (s.id === node.id) continue;
    if (visualWeight(s) > v) return false;
  }
  return true;
}

// ----- Logic Rules: Filtering -----

function looksLikeCheckboxToggleDropdown(name) {
  const n = norm(name);
  return /checkbox|check\s*box|toggle|dropdown|select|filter|switch/.test(n);
}

function isFilterControlGroup(node, composition) {
  const names = getAllNames(node);
  const childSummaries = composition.childSummaries || [];
  const filterLike = names.some(looksLikeCheckboxToggleDropdown) || childSummaries.some((c) => looksLikeCheckboxToggleDropdown(c.name));
  const hasMultiple = (node.children || []).length >= 1;
  return filterLike && hasMultiple;
}

function inSidebar(bounds, rootBounds) {
  if (!rootBounds || rootBounds.width <= 0) return false;
  const leftThreshold = rootBounds.x + rootBounds.width * 0.25;
  const rightThreshold = rootBounds.x + rootBounds.width * 0.75;
  const isLeft = bounds.x + bounds.width <= leftThreshold;
  const isRight = bounds.x >= rightThreshold;
  const narrow = bounds.width <= rootBounds.width * 0.35;
  return (isLeft || isRight) && narrow;
}

function aboveDataTable(node, parent, sameLevelNodes) {
  const myBounds = getBounds(node);
  const parentChildren = parent?.children || [];
  const myIndex = parentChildren.findIndex((c) => c.id === node.id);
  const below = parentChildren.slice(myIndex + 1);
  for (const s of below) {
    const b = getBounds(s);
    if (b.width * b.height < myBounds.width * myBounds.height * 2) continue;
    if (b.y >= myBounds.y + myBounds.height - 2 && b.width > b.height) return true;
  }
  return false;
}

// ----- Logic Rules: Navigation -----

function isListOfLinksOrButtons(node, composition) {
  const children = node.children || [];
  if (children.length < 2) return false;
  const names = getAllNames(node).join(' ');
  if (!/nav|menu|tab|link|link?s|breadcrumb/.test(names) && !norm(node.name || '').match(/nav|menu|tab|link/)) {
    const textCount = children.filter((c) => c.type === 'TEXT' || (c.type === 'FRAME' && getAllText(c).length)).length;
    const buttonLikeCount = children.filter((c) => c.type === 'FRAME' || c.type === 'COMPONENT' || c.type === 'INSTANCE').length;
    if (textCount < 2 && buttonLikeCount < 2) return false;
  }
  const layout = getLayoutMode(node);
  const horizontal = layout === 'HORIZONTAL' || (getBounds(node).width > getBounds(node).height && children.length >= 2);
  const vertical = layout === 'VERTICAL' || (getBounds(node).height >= getBounds(node).width && children.length >= 2);
  return horizontal || vertical;
}

// ----- Composition (with direct children details for context) -----

function getComposition(node) {
  const types = new Set();
  const names = [];
  let textContent = null;
  const directChildren = node.children || [];

  function add(n) {
    if (!n) return;
    types.add(n.type);
    if (n.name) names.push(n.name);
    if (n.type === 'TEXT' && n.characters) textContent = (textContent ? textContent + ' ' : '') + n.characters;
    if (n.children && Array.isArray(n.children)) for (const c of n.children) add(c);
  }

  add(node);
  const childSummaries = directChildren.map((c) => ({
    type: c.type,
    name: c.name || '(unnamed)',
    bounds: getBounds(c),
    hasSolidFill: hasSolidFill(c),
  }));

  return {
    types: [...types],
    names,
    hasText: types.has('TEXT'),
    textContent: textContent || undefined,
    childSummaries,
  };
}

// ----- Main classification (order matters: most specific first) -----

function classifyLogicBlock(node, composition, context) {
  const { rootBounds, pathSegments, parent, siblings } = context;
  const bounds = getBounds(node);
  const pathNorm = pathSegments.join(' ').toLowerCase();
  const nameNorm = norm(node.name || '');
  const { types, names, hasText, childSummaries } = composition;

  // --- Login Pattern (with Neighborhood rule) ---
  const allNamesInSubtree = getAllNames(node);
  const allTextInSubtree = getAllText(node);
  const hasIdentity = allNamesInSubtree.some((n) => isIdentityField(n, null)) || allTextInSubtree.some((t) => IDENTITY_FIELD.test(t));
  const hasSecret = allNamesInSubtree.some((n) => isSecretField(n, null)) || allTextInSubtree.some((t) => SECRET_FIELD.test(t));
  const hasLoginIntent = allNamesInSubtree.some((n) => isLoginIntentLabel(n, null)) || allTextInSubtree.some((t) => LOGIN_INTENT_PHRASES.test(t));
  const inFooter = pathInNeighborhood(pathNorm, ['footer']);
  const inAuthContext = pathInNeighborhood(pathNorm, ['modal', 'auth', 'login', 'signin', 'sign-in', 'log-in']);

  if (hasIdentity && hasSecret) {
    if (inFooter) return 'Newsletter'; // Neighborhood: in Footer → treat as Newsletter, not Login
    if (inAuthContext || hasLoginIntent || hasRecoveryLink(node) || hasSocialAuthSibling(node, parent)) return 'Login Pattern';
    return 'Login Pattern'; // Identity + Secret = Login intent (Sign In / Log In / Enter Workspace)
  }

  // --- Search Pattern: Text Input + Icon + top 20% of frame ---
  if (hasTextInput(node) && hasSearchIconChild(node) && inTop20PercentOfFrame(bounds, rootBounds)) return 'Search Pattern';
  if (nameNorm.includes('search') && hasTextInput(node) && hasSearchIconChild(node)) return 'Search Pattern';

  // --- Primary Action: Button with solid fill, highest visual weight in container ---
  if (isButtonLike(node, composition) && hasSolidFill(node) && hasHighestVisualWeightInContainer(node, siblings)) return 'Primary Action';
  if (isButtonLike(node, composition) && (nameNorm.match(/submit|save|buy|confirm|primary/) || hasSolidFill(node))) return 'Primary Action';

  // --- Filtering Pattern: Checkboxes/Toggles/Dropdown in sidebar or above data table ---
  if (isFilterControlGroup(node, composition) && (inSidebar(bounds, rootBounds) || aboveDataTable(node, parent, siblings))) return 'Filtering Pattern';
  if (isFilterControlGroup(node, composition)) return 'Filtering Pattern';

  // --- Navigation: horizontal or vertical list of links/buttons ---
  if (isListOfLinksOrButtons(node, composition)) return 'Navigation';

  // --- Legacy / fallback labels ---
  if (looksLikeButton(nameNorm)) return 'Button';
  if (hasText && childSummaries.length >= 1 && childSummaries.length <= 3 && childSummaries.some((c) => c.type === 'TEXT')) return 'Button';

  const hasLabelLike = names.some((n) => /label|title|heading|field/.test(norm(n)));
  const hasInputArea = types.includes('RECTANGLE') || types.includes('FRAME') || names.some((n) => /input|field/.test(norm(n)));
  if (hasLabelLike && hasInputArea && hasText) return 'Form Field';

  const textCount = childSummaries.filter((c) => c.type === 'TEXT').length;
  if (textCount >= 2 && (types.includes('RECTANGLE') || types.includes('ELLIPSE'))) return 'Card';

  return 'Generic Group';
}

// ----- Traversal with root frame and path -----

function findRootFrameBounds(node, parent, parentRootBounds) {
  if (node.type === 'FRAME' && parent?.type === 'PAGE') return getBounds(node);
  if (parentRootBounds) return parentRootBounds;
  return null;
}

function extractLogicBlocks(node, pathSegments = [], parent = null, siblings = [], rootFrameBounds = null) {
  const blocks = [];
  const currentPath = [...pathSegments, node.name || node.id || '?'].filter(Boolean);
  const selfRootBounds = findRootFrameBounds(node, parent, rootFrameBounds) || rootFrameBounds;
  const nextRoot = selfRootBounds || rootFrameBounds;

  if (node.type === 'FRAME' || node.type === 'GROUP') {
    const children = node.children || [];
    if (children.length > 0) {
      const composition = getComposition(node);
      const context = {
        rootBounds: nextRoot,
        pathSegments: currentPath,
        parent,
        siblings,
      };
      const pattern = classifyLogicBlock(node, composition, context);
      blocks.push({
        logicBlock: pattern,
        nodeId: node.id,
        name: node.name || '(unnamed)',
        type: node.type,
        path: currentPath.join(' / '),
        bounds: getBounds(node),
        composition: {
          childTypes: composition.types,
          childNames: composition.names,
          textPreview: composition.textContent ? composition.textContent.slice(0, 80) : undefined,
        },
      });
    }
  }

  const childList = node.children || [];
  for (let i = 0; i < childList.length; i++) {
    const child = childList[i];
    blocks.push(...extractLogicBlocks(child, currentPath, node, childList, nextRoot));
  }

  return blocks;
}

// ----- Main -----

async function main() {
  const accessToken = process.env.FIGMA_ACCESS_TOKEN;
  const fileKey = process.env.FIGMA_FILE_KEY;

  if (!accessToken || !fileKey) {
    console.error('Missing FIGMA_ACCESS_TOKEN or FIGMA_FILE_KEY.');
    console.error('Usage: FIGMA_ACCESS_TOKEN=xxx FIGMA_FILE_KEY=yyy node figmaParser.js');
    process.exit(1);
  }

  console.error('Fetching Figma file...');
  const file = await fetchFigmaFile(accessToken, fileKey);
  const document = file.document;
  if (!document) {
    console.error('No document in response.');
    process.exit(1);
  }

  const logicBlocks = extractLogicBlocks(document);
  const output = {
    file: {
      name: file.name,
      lastModified: file.lastModified,
      key: fileKey,
    },
    logicBlocks,
    summary: {
      total: logicBlocks.length,
      byPattern: logicBlocks.reduce((acc, b) => {
        acc[b.logicBlock] = (acc[b.logicBlock] || 0) + 1;
        return acc;
      }, {}),
    },
  };

  console.log(JSON.stringify(output, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
