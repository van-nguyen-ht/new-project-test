/**
 * Universal Login Pattern Discovery — Senior QA style.
 * Semantic search: text=/(log.?in|sign.?in|access|account|portal)/i.
 * Captures: boundingBox, visibleText (innerText), screenshot; only returns visible elements with width > 0.
 *
 * @param {import('playwright').Page} page - Playwright page (already navigated).
 * @param {string} keyword - Ignored for text; fixed regex used.
 * @returns {Promise<Array<{ pattern_type, confidence_score, html_snippet, location, screenshot?, boundingBox?, visibleText?, positionBadge? }>>}
 */
export async function findPatternsByKeyword(page, keyword) {
  await page.waitForLoadState('networkidle');

  const results = [];
  const seen = new Set();

  const viewport = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));

  function getPositionBadge(box) {
    if (!box || box.width <= 0) return 'Unknown';
    const thirdW = viewport.w / 3;
    const thirdH = viewport.h / 3;
    const col = box.x < thirdW ? 'Left' : box.x < 2 * thirdW ? 'Center' : 'Right';
    const row = box.y < thirdH ? 'Top' : box.y < 2 * thirdH ? 'Center' : 'Bottom';
    if (row === 'Center' && col === 'Center') return 'Center';
    return `${row} ${col}`;
  }

  async function getLocation(locator) {
    return locator.evaluate((el) => {
      const header = document.querySelector('header');
      const footer = document.querySelector('footer');
      if (header && header.contains(el)) return 'header';
      if (footer && footer.contains(el)) return 'footer';
      return 'body';
    });
  }

  async function getHtmlSnippet(locator, maxLength = 200) {
    return locator.evaluate((el, len) => {
      const html = el.outerHTML || '';
      return html.length > len ? html.slice(0, len) + '…' : html;
    }, maxLength);
  }

  async function getElementKey(locator) {
    return locator.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return `${el.tagName}-${rect.top.toFixed(0)}-${rect.left.toFixed(0)}`;
    });
  }

  /** Unique CSS path via element.evaluate() — user script. */
  async function getCssSelector(locator) {
    return locator.evaluate((el) => {
      let path = [];
      while (el.nodeType === Node.ELEMENT_NODE) {
        let selector = el.nodeName.toLowerCase();
        if (el.id) {
          selector += '#' + el.id;
          path.unshift(selector);
          break;
        } else {
          let sib = el, nth = 1;
          while (sib = sib.previousElementSibling) {
            if (sib.nodeName.toLowerCase() == selector) nth++;
          }
          if (nth != 1) selector += `:nth-of-type(${nth})`;
        }
        path.unshift(selector);
        el = el.parentNode;
      }
      return path.join(' > ');
    });
  }

  /** Get prefix/suffix context around element text for robust text fragment. */
  async function getTextFragmentContext(locator, textStart) {
    if (!textStart || textStart.length > 200) return { prefix: '', suffix: '' };
    return locator.evaluate((el, start) => {
      const parent = el.closest('p, div, section, main, article, form, header, footer, nav') || el.parentElement;
      if (!parent) return { prefix: '', suffix: '' };
      const full = (parent.innerText || parent.textContent || '').replace(/\s+/g, ' ').trim();
      const idx = full.indexOf(start);
      if (idx === -1) return { prefix: '', suffix: '' };
      const prefix = full.slice(Math.max(0, idx - 40), idx).trim().slice(-30);
      const suffix = full.slice(idx + start.length, idx + start.length + 40).trim().slice(0, 30);
      return { prefix, suffix };
    }, textStart).catch(() => ({ prefix: '', suffix: '' }));
  }

  /** Capture metadata for one element; returns null if not visible or width <= 0. */
  async function captureElementMeta(locator, defaults = {}) {
    try {
      const visible = await locator.isVisible();
      if (!visible) return null;
      const box = await locator.boundingBox();
      if (!box || box.width <= 0) return null;
      const visibleText = (await locator.innerText()).trim();
      const html_snippet = await getHtmlSnippet(locator);
      const location = await getLocation(locator);
      const cssSelector = await getCssSelector(locator).catch(() => undefined);
      const { prefix: textFragmentPrefix, suffix: textFragmentSuffix } = await getTextFragmentContext(locator, visibleText);
      const linkHref = await locator.evaluate((el) => {
        if (el.tagName !== 'A') return undefined;
        const h = el.getAttribute('href');
        return h ? (el.href || null) : undefined;
      }).catch(() => undefined);
      let screenshot = null;
      try {
        screenshot = await locator.screenshot({ encoding: 'base64', timeout: 5000 });
      } catch {}
      const positionBadge = getPositionBadge(box);
      return {
        boundingBox: { x: box.x, y: box.y, width: box.width, height: box.height },
        viewport: { width: viewport.w, height: viewport.h },
        visibleText: visibleText || undefined,
        html_snippet,
        location,
        screenshot: screenshot || undefined,
        positionBadge,
        cssPath: cssSelector || undefined,
        cssSelector: cssSelector || undefined,
        textFragmentPrefix: textFragmentPrefix || undefined,
        textFragmentSuffix: textFragmentSuffix || undefined,
        linkHref: linkHref || undefined,
        ...defaults,
      };
    } catch {
      return null;
    }
  }

  // —— 1) Text Discovery: text=/(log.?in|sign.?in|access|account|portal)/i, prioritize role=button / role=link ——
  const loginRegex = 'text=/(log.?in|sign.?in|access|account|portal)/i';
  const interactiveSelector = '[role="button"], [role="link"], button, a';
  const prioritizedLocator = page.locator(interactiveSelector).locator(loginRegex);
  const prioritizedCount = await prioritizedLocator.count();
  for (let i = 0; i < prioritizedCount; i++) {
    const loc = prioritizedLocator.nth(i);
    const key = await getElementKey(loc).catch(() => `text-prio-${i}`);
    if (seen.has(key)) continue;
    seen.add(key);
    const meta = await captureElementMeta(loc, { pattern_type: 'text', confidence_score: 80 });
    if (meta) results.push(meta);
  }

  // —— 1b) If 0 elements with exact text "Log in", search header zone: role=button or type=submit in top 20% ——
  const exactLogIn = page.locator('text="Log in"');
  const exactLogInCount = await exactLogIn.count();
  if (exactLogInCount === 0) {
    const headerThreshold = viewport.h * 0.2;
    const headerCandidates = page.locator('[role="button"], button[type="submit"], input[type="submit"]');
    const headerCount = await headerCandidates.count();
    for (let i = 0; i < headerCount; i++) {
      const loc = headerCandidates.nth(i);
      const inTop20 = await loc.evaluate((el, thresh) => el.getBoundingClientRect().top < thresh, headerThreshold);
      if (!inTop20) continue;
      const key = await getElementKey(loc).catch(() => `header-btn-${i}`);
      if (seen.has(key)) continue;
      seen.add(key);
      const meta = await captureElementMeta(loc, { pattern_type: 'header-button', confidence_score: 60 });
      if (meta) results.push(meta);
    }
  }

  // —— 2) Role Discovery: role=button or role=link with aria-label or id containing login|auth ——
  const roleCandidates = page.locator('[role="button"], [role="link"], button, a');
  const roleCount = await roleCandidates.count();
  for (let i = 0; i < roleCount; i++) {
    const loc = roleCandidates.nth(i);
    const hasLoginAuth = await loc.evaluate((el) => {
      const aria = (el.getAttribute('aria-label') || '').toLowerCase();
      const id = (el.getAttribute('id') || '').toLowerCase();
      return /login|auth/.test(aria) || /login|auth/.test(id);
    }).catch(() => false);
    if (!hasLoginAuth) continue;
    const key = await getElementKey(loc).catch(() => `role-${i}`);
    if (seen.has(key)) continue;
    seen.add(key);
    const meta = await captureElementMeta(loc, { pattern_type: 'role-button', confidence_score: 85 });
    if (meta) results.push(meta);
  }

  // —— 3) Input Discovery: form with exactly one input[type="password"] = 100% Login Pattern ——
  const formWithPassword = page.locator('form:has(input[type="password"])');
  const formCount = await formWithPassword.count();
  for (let i = 0; i < formCount; i++) {
    const formLoc = formWithPassword.nth(i);
    const key = await getElementKey(formLoc).catch(() => `form-${i}`);
    if (seen.has(key)) continue;
    seen.add(key);
    const nPw = await formLoc.locator('input[type="password"]').count();
    const meta = await captureElementMeta(formLoc, {
      pattern_type: 'auth-form',
      confidence_score: nPw === 1 ? 100 : 80,
    });
    if (meta) {
      if (!meta.visibleText) meta.visibleText = 'Log in';
      results.push(meta);
    }
  }

  // —— 4) Interaction: hover over login-like elements to reveal modals/dropdowns, then rescan ——
  const hoverLocator = page.locator(interactiveSelector).locator(loginRegex).first();
  if ((await hoverLocator.count()) > 0) {
    await hoverLocator.hover();
    await page.waitForTimeout(400);
    const afterLocator = page.locator(interactiveSelector).locator(loginRegex);
    const afterCount = await afterLocator.count();
    for (let i = 0; i < afterCount; i++) {
      const loc = afterLocator.nth(i);
      const key = await getElementKey(loc).catch(() => `hover-text-${i}`);
      if (seen.has(key)) continue;
      seen.add(key);
      const meta = await captureElementMeta(loc, { pattern_type: 'text-revealed', confidence_score: 75 });
      if (meta) results.push(meta);
    }
    const afterForms = page.locator('form:has(input[type="password"])');
    const afterFormCount = await afterForms.count();
    for (let i = 0; i < afterFormCount; i++) {
      const formLoc = afterForms.nth(i);
      const key = await getElementKey(formLoc).catch(() => `hover-form-${i}`);
      if (seen.has(key)) continue;
      seen.add(key);
      const nPw = await formLoc.locator('input[type="password"]').count();
      const meta = await captureElementMeta(formLoc, {
        pattern_type: 'auth-form',
        confidence_score: nPw === 1 ? 100 : 80,
      });
      if (meta) {
        if (!meta.visibleText) meta.visibleText = 'Log in';
        results.push(meta);
      }
    }
  }

  return results;
}

/**
 * Deep Pattern Discovery (Multi-Step Audit): for each unique linkHref, open a new tab,
 * navigate with networkidle, scan for email/password/Submit, capture final URL and form screenshot.
 * Labels "Multi-step Auth" when email but no password + Continue/Next (so we don't mark as broken).
 * Returns a Map of normalizedHref -> deep data; then we attach that data to every finding with that href.
 */
async function runDeepDiscovery(browser, homepageUrl, findings, keyword) {
  const keywordLower = (keyword || '').toLowerCase();
  const isLoginKeyword = /log\s*in|login|sign\s*in|signin/.test(keywordLower);
  const homepageNorm = homepageUrl.replace(/#.*$/, '').trim();

  const uniqueHrefs = [];
  const seen = new Set();
  for (const r of findings) {
    const href = r.linkHref;
    if (!href) continue;
    const norm = (href || '').replace(/#.*$/, '').trim();
    if (!norm || norm === homepageNorm || seen.has(norm)) continue;
    seen.add(norm);
    uniqueHrefs.push(norm);
  }

  const hrefToData = new Map();
  for (const normalizedHref of uniqueHrefs) {
    let destPage = null;
    try {
      destPage = await browser.newPage();
      await destPage.goto(normalizedHref, { waitUntil: 'networkidle', timeout: 20000 });
      const destinationUrl = destPage.url();

      const emailSelector = 'input[type="email"], input[name*="email" i], input[id*="email" i], input[placeholder*="email" i], input[name*="username" i]';
      const hasEmail = (await destPage.locator(emailSelector).count()) > 0;
      const hasPassword = (await destPage.locator('input[type="password"]').count()) > 0;
      const hasSubmit = (await destPage.locator('button[type="submit"], input[type="submit"]').count()) > 0;
      const hasContinueNext = (await destPage.locator('text=/continue|next/i').count()) > 0;
      const isStep1 = hasEmail && !hasPassword;
      let stepLabel = '';
      if (isStep1 && hasContinueNext) {
        stepLabel = 'Multi-step Auth';
      } else if (isStep1) {
        stepLabel = 'Login Step 1 (Identification)';
      } else if (hasEmail && hasPassword) {
        stepLabel = 'Login form';
      } else if (hasPassword) {
        stepLabel = 'Password step';
      }

      let destinationFormScreenshot = undefined;
      const formLoc = destPage.locator('form:has(input[type="email"]), form:has(input[type="password"]), form:has(input[name*="email" i]), form:has(input[placeholder*="email" i]), form:has(input[name*="username" i])').first();
      if ((await formLoc.count()) > 0) {
        try {
          destinationFormScreenshot = await formLoc.screenshot({ encoding: 'base64', timeout: 5000 });
        } catch {}
      }
      if (!destinationFormScreenshot && (hasEmail || hasPassword)) {
        const container = destPage.locator('form').first();
        if ((await container.count()) > 0) {
          try {
            destinationFormScreenshot = await container.screenshot({ encoding: 'base64', timeout: 5000 });
          } catch {}
        }
      }

      const brokenPattern = isLoginKeyword && !hasEmail && (hasPassword || destinationUrl !== homepageUrl);
      const multiStepAuth = isStep1 && hasContinueNext;

      hrefToData.set(normalizedHref, {
        gatewayUrl: destinationUrl,
        destinationUrl,
        destinationFormScreenshot,
        hasEmail,
        hasPassword,
        hasSubmit: hasSubmit || undefined,
        isStep1,
        hasContinueNext,
        stepLabel: stepLabel || undefined,
        brokenPattern: brokenPattern || undefined,
        multiStepAuth: multiStepAuth || undefined,
      });
    } catch (err) {
      hrefToData.set(normalizedHref, null);
    } finally {
      if (destPage) await destPage.close().catch(() => {});
    }
  }

  return findings.map((r) => {
    const href = r.linkHref;
    if (!href) return { ...r };
    const norm = (href || '').replace(/#.*$/, '').trim();
    if (!norm || norm === homepageNorm) return { ...r };
    const data = hrefToData.get(norm);
    if (!data) return { ...r };
    return { ...r, ...data };
  });
}

/**
 * Same as findPatternsByKeyword but also captures a viewport screenshot and runs Deep Pattern Discovery.
 * Returns { findings (enriched with destinationUrl, form screenshot, step labels), fullPageScreenshot }.
 */
export async function findPatternsByKeywordWithFullPage(browser, page, keyword, homepageUrl) {
  const findings = await findPatternsByKeyword(page, keyword);
  const enriched = await runDeepDiscovery(browser, homepageUrl, findings, keyword);
  let fullPageScreenshot = null;
  try {
    fullPageScreenshot = await page.screenshot({ encoding: 'base64', timeout: 10000 });
  } catch {}
  return { findings: enriched, fullPageScreenshot: fullPageScreenshot || undefined };
}

// —— Form-First Pattern Audit (ux-patterns.mdc) ——
const FORM_INPUT_SELECTOR = 'input[type="password"], input[type="email"], input[name*="email" i], input[name*="username" i], input[id*="email" i], input[placeholder*="email" i]';
const ENTRY_KEYWORDS = /log\s*in|sign\s*in|login|signin|account|portal/i;

function getFormContainerLocator(pg) {
  return pg.locator('form:has(input[type="password"]), form:has(input[type="email"]), form:has(input[name*="email" i]), form:has(input[placeholder*="email" i]), form:has(input[name*="username" i])').first();
}

function getModalFormLocator(pg) {
  return pg.locator('[role="dialog"]:has(input[type="password"]), [role="dialog"]:has(input[type="email"]), [role="dialog"]:has(input[name*="email" i]), [aria-modal="true"]:has(input[type="password"]), [aria-modal="true"]:has(input[type="email"])').first();
}

async function waitForFormVisible(pg, timeoutMs = 15000) {
  const loc = pg.locator(FORM_INPUT_SELECTOR).first();
  try {
    await loc.waitFor({ state: 'visible', timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

async function captureFormContainerMeta(pg, entryPointUrl, entryVisibleText, patternType = 'login-gateway') {
  const formLoc = getFormContainerLocator(pg);
  const hasForm = (await formLoc.count()) > 0;
  let containerLoc = formLoc;
  if (!hasForm) {
    const modalLoc = getModalFormLocator(pg);
    if ((await modalLoc.count()) > 0) containerLoc = modalLoc;
    else return null;
  }
  try {
    const visible = await containerLoc.isVisible();
    if (!visible) return null;
    const box = await containerLoc.boundingBox();
    if (!box || box.width <= 0) return null;
    const html_snippet = await containerLoc.evaluate((el, len) => {
      const html = (el && el.outerHTML) || '';
      return html.length > len ? html.slice(0, len) + '…' : html;
    }, 300).catch(() => '');
    const cssSelector = await containerLoc.evaluate((el) => {
      if (!el) return '';
      let path = [];
      let node = el;
      while (node && node.nodeType === Node.ELEMENT_NODE) {
        let selector = node.nodeName.toLowerCase();
        if (node.id) {
          selector += '#' + node.id;
          path.unshift(selector);
          break;
        }
        let sib = node, nth = 1;
        while ((sib = sib.previousElementSibling)) {
          if (sib.nodeName.toLowerCase() === selector) nth++;
        }
        if (nth !== 1) selector += `:nth-of-type(${nth})`;
        path.unshift(selector);
        node = node.parentNode;
      }
      return path.join(' > ');
    }).catch(() => '');
    let screenshot = null;
    try {
      screenshot = await containerLoc.screenshot({ encoding: 'base64', timeout: 5000 });
    } catch {}
    const viewport = await pg.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
    const hasEmail = (await pg.locator('input[type="email"], input[name*="email" i], input[name*="username" i]').count()) > 0;
    const hasPassword = (await pg.locator('input[type="password"]').count()) > 0;
    const hasContinueNext = (await pg.locator('text=/continue|next/i').count()) > 0;
    const isStep1 = hasEmail && !hasPassword;
    let stepLabel = '';
    if (isStep1 && hasContinueNext) stepLabel = 'Multi-step Auth';
    else if (isStep1) stepLabel = 'Login Step 1 (Identification)';
    else if (hasEmail && hasPassword) stepLabel = 'Login form';
    else if (hasPassword) stepLabel = 'Password step';
    return {
      pattern_type: patternType,
      confidence_score: 100,
      html_snippet: html_snippet || '<form>…</form>',
      location: 'body',
      screenshot: screenshot || undefined,
      destinationFormScreenshot: screenshot || undefined,
      boundingBox: { x: box.x, y: box.y, width: box.width, height: box.height },
      viewport: { width: viewport.w, height: viewport.h },
      visibleText: entryVisibleText || 'Log in',
      positionBadge: 'Gateway',
      cssPath: cssSelector || undefined,
      cssSelector: cssSelector || undefined,
      gatewayUrl: pg.url(),
      entryPointUrl,
      hasEmail,
      hasPassword,
      isStep1,
      hasContinueNext,
      stepLabel: stepLabel || undefined,
      multiStepAuth: isStep1 && hasContinueNext,
    };
  } catch {
    return null;
  }
}

/**
 * Find 'Log in' / 'Sign in' → get destination (href, resolved to absolute; follow redirect for final URL) → screenshot container.
 * Result link: return destinationUrl as primary link. Label: "Redirects to: <hostname>".
 */
function sectionDisplayName(tagName) {
  const tag = (tagName || '').toLowerCase();
  if (tag === 'header') return 'Page Header';
  if (tag === 'nav') return 'Header Navigation';
  if (tag === 'footer') return 'Page Footer';
  if (tag === 'section') return 'Section';
  return tag ? tag.charAt(0).toUpperCase() + tag.slice(1) : 'Section';
}

function resolveUrl(href, baseUrl) {
  if (!href || !href.trim()) return null;
  try {
    if (/^https?:\/\//i.test(href.trim())) return new URL(href.trim()).href;
    const base = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
    return new URL(href.trim(), base).href;
  } catch {
    return null;
  }
}

function destinationLabel(destinationUrl) {
  if (!destinationUrl) return undefined;
  try {
    const host = new URL(destinationUrl).hostname;
    return `Redirects to: ${host}`;
  } catch {
    return undefined;
  }
}

export async function runSectionAudit(page, homepageUrl, browser) {
  const baseUrl = (homepageUrl || '').replace(/#.*$/, '').trim();
  const findings = [];
  let fullPageScreenshot = null;
  try {
    fullPageScreenshot = await page.screenshot({ encoding: 'base64', timeout: 10000 });
  } catch {}

  await page.waitForLoadState('domcontentloaded').catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

  const loginRe = /log.?in|sign.?in/i;
  const buttons = page.getByRole('button', { name: loginRe });
  const links = page.getByRole('link', { name: loginRe });
  const totalButtons = await buttons.count();
  const totalLinks = await links.count();
  const seenKeys = new Set();

  async function getFinalUrl(url) {
    if (!browser || !url) return url;
    let destPage = null;
    try {
      destPage = await browser.newPage();
      await destPage.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 });
      return destPage.url();
    } catch {
      return url;
    } finally {
      if (destPage) await destPage.close().catch(() => {});
    }
  }

  const pageUrl = page.url();

  async function processEntry(loc, index, kind) {
    let containerHandle = null;
    try {
      const href = kind === 'link' ? await loc.getAttribute('href').catch(() => null) : null;
      const loginUrl = href ? (() => {
        try { return new URL(href, pageUrl).href; } catch { return null; }
      })() : null;
      const finalDestinationUrl = loginUrl ? await getFinalUrl(loginUrl) : undefined;

      containerHandle = await loc.evaluateHandle((el) => el.closest('header, nav, footer, section') || el.parentElement);
      const containerEl = containerHandle.asElement();
      if (!containerEl) return;

      const rect = await containerEl.boundingBox().catch(() => null);
      if (!rect || rect.width <= 0 || rect.height <= 0) return;

      const buttonText = (await loc.innerText().catch(() => '')).trim().replace(/\s+/g, ' ').slice(0, 50) || 'Log in';
      const sectionTagName = await containerEl.evaluate((el) => el && el.tagName ? el.tagName : 'section').catch(() => 'section');
      const key = `${kind}-${index}-${sectionTagName}-${rect.x}-${rect.y}-${finalDestinationUrl || ''}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);

      let sectionImage = null;
      try {
        sectionImage = await containerEl.screenshot({ encoding: 'base64', timeout: 5000 });
      } catch (e) {
        try {
          sectionImage = await page.screenshot({ encoding: 'base64', clip: rect, timeout: 5000 });
        } catch {}
      }

      const directLink = `${baseUrl}#:~:text=${encodeURIComponent(buttonText)}`;
      const sectionName = sectionDisplayName(sectionTagName);
      const redirectLabel = finalDestinationUrl ? destinationLabel(finalDestinationUrl) : undefined;

      findings.push({
        pattern_type: 'section',
        confidence_score: 90,
        html_snippet: `<section>…</section>`,
        location: 'body',
        screenshot: sectionImage || undefined,
        sectionScreenshot: sectionImage || undefined,
        sectionImage: sectionImage || undefined,
        boundingBox: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        sectionName,
        sectionTagName: (sectionTagName || 'section').toLowerCase(),
        directLink,
        loginUrl: finalDestinationUrl || loginUrl || undefined,
        link: finalDestinationUrl || loginUrl || undefined,
        destinationUrl: finalDestinationUrl || undefined,
        finalDestinationUrl: finalDestinationUrl || undefined,
        destinationLabel: redirectLabel,
        visibleText: buttonText,
        entryPointUrl: baseUrl,
        positionBadge: sectionName,
      });
    } finally {
      if (containerHandle) await containerHandle.dispose().catch(() => {});
    }
  }

  for (let i = 0; i < totalButtons; i++) {
    await processEntry(buttons.nth(i), i, 'button');
  }
  for (let i = 0; i < totalLinks; i++) {
    await processEntry(links.nth(i), i, 'link');
  }

  return { findings, fullPageScreenshot: fullPageScreenshot || undefined };
}

/**
 * Credential Gateway audit: do NOT return results from the initial URL.
 * Phase 1: Discovery — find every element on the homepage matching 'Log in' or 'Sign in'.
 * Phase 2: Interaction — for each element, open a new browser page and click it.
 * Phase 3: Identification — wait for the new page to load; if it has email/password, capture gatewayUrl and form.
 * Phase 4: Mapping — return only these Destination States (gatewayUrl = page.url() after navigation).
 */
export async function runPatternAudit(browser, page, keyword, homepageUrl) {
  const entryUrl = (homepageUrl || '').replace(/#.*$/, '').trim();
  const findings = [];
  let fullPageScreenshot = null;
  try {
    fullPageScreenshot = await page.screenshot({ encoding: 'base64', timeout: 10000 });
  } catch {}

  await page.waitForLoadState('domcontentloaded').catch(() => {});

  const loginText = page.locator('text=/(log.?in|sign.?in)/i');
  const buttonSelector = '[role="button"], [role="link"], button, a';
  const entryPointsLocator = page.locator(buttonSelector).filter({ has: loginText });
  const entryCount = await entryPointsLocator.count();
  if (entryCount === 0) {
    return { findings: [], fullPageScreenshot: fullPageScreenshot || undefined };
  }

  const seenGatewayUrls = new Set();

  for (let i = 0; i < entryCount; i++) {
    let workerPage = null;
    try {
      workerPage = await browser.newPage();
      await workerPage.goto(entryUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
      const entryLocator = workerPage.locator(buttonSelector).filter({ has: loginText }).nth(i);
      if ((await entryLocator.count()) === 0) continue;
      await entryLocator.click({ timeout: 8000 }).catch(() => {});
      await workerPage.waitForTimeout(800);
      await workerPage.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});

      const hasGateway = await waitForFormVisible(workerPage, 12000);
      if (!hasGateway) {
        const modalForm = getModalFormLocator(workerPage);
        if ((await modalForm.count()) > 0) {
          await modalForm.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
          await workerPage.waitForTimeout(400);
        }
      }

      const hasCredentialGateway = await waitForFormVisible(workerPage, 5000);
      if (!hasCredentialGateway) {
        await workerPage.close().catch(() => {});
        continue;
      }

      const gatewayUrl = workerPage.url();
      if (seenGatewayUrls.has(gatewayUrl)) {
        await workerPage.close().catch(() => {});
        continue;
      }
      seenGatewayUrls.add(gatewayUrl);

      const entryText = await entryPointsLocator.nth(i).innerText().catch(() => 'Log in');
      const meta = await captureFormContainerMeta(workerPage, entryUrl, entryText.trim().slice(0, 80));
      if (meta) {
        meta.gatewayUrl = gatewayUrl;
        meta.entryPointUrl = entryUrl;
        findings.push(meta);
      }
    } catch (err) {
      // skip this entry point
    } finally {
      if (workerPage) await workerPage.close().catch(() => {});
    }
  }

  return { findings, fullPageScreenshot: fullPageScreenshot || undefined };
}
