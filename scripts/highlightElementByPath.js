/**
 * Given a Playwright page and a cssPath (unique CSS path from getPath), finds the element,
 * scrolls it into the center of the viewport, and applies a pulsing blue glow.
 *
 * Usage:
 *   const { highlightElementByPath } = await import('./scripts/highlightElementByPath.js');
 *   await highlightElementByPath(page, 'html > body > div:nth-of-type(2) > button');
 *
 * @param {import('playwright').Page} page - Playwright page (already navigated).
 * @param {string} cssPath - Unique CSS path (e.g. from findPatternsByKeyword result).
 * @param {object} options - Optional: { durationMs: number } glow duration (default 10000), { removeAfterMs: number } remove glow after (default same as duration).
 */
export async function highlightElementByPath(page, cssPath, options = {}) {
  const durationMs = options.durationMs ?? 10000;
  const removeAfterMs = options.removeAfterMs ?? durationMs;

  const locator = page.locator(cssPath).first();

  const count = await locator.count();
  if (count === 0) {
    throw new Error(`No element found for cssPath: ${cssPath}`);
  }

  await locator.scrollIntoViewIfNeeded();

  await locator.evaluate((el) => {
    el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' });
  });

  const styleId = 'pattern-pal-pulse-style';
  await page.evaluate(
    ({ id }) => {
      if (document.getElementById(id)) return;
      const style = document.createElement('style');
      style.id = id;
      style.textContent = `
        @keyframes pattern-pal-pulse {
          0%, 100% { box-shadow: 0 0 8px 4px rgba(59, 130, 246, 0.9), 0 0 24px 8px rgba(59, 130, 246, 0.5); outline: 2px solid rgba(59, 130, 246, 0.8); outline-offset: 2px; }
          50%       { box-shadow: 0 0 24px 12px rgba(59, 130, 246, 1), 0 0 48px 16px rgba(59, 130, 246, 0.7); outline: 3px solid rgba(59, 130, 246, 1); outline-offset: 4px; }
        }
        .pattern-pal-pulse-glow {
          animation: pattern-pal-pulse 0.8s ease-in-out infinite !important;
          z-index: 2147483647 !important;
          position: relative !important;
        }
      `;
      document.head.appendChild(style);
    },
    { id: styleId }
  );

  await locator.evaluate((el) => {
    el.classList.add('pattern-pal-pulse-glow');
  });

  if (removeAfterMs > 0) {
    await new Promise((r) => setTimeout(r, removeAfterMs));
    await locator.evaluate((el) => {
      el.classList.remove('pattern-pal-pulse-glow');
    });
  }
}
