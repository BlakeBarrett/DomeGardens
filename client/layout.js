// Layout decisions shared by the client and the UI tests.
//
// The CSS implements two layouts:
//   - desktop: roomy HUD (labeled action bar, right-side chat, top-right toast)
//   - compact: phones and short windows (icon-only action bar, walk pad above
//     the bottom row, chat collapsed behind its toggle, toast under the basket)
//
// `compact` is decided here and applied as a body class by main.js, so the
// tests in test/layout.test.js verify the exact same numbers the CSS uses.
// Geometry constants are in CSS pixels and mirror the body.compact rules in
// client/style.css (the tests assert they stay in sync).

export const COMPACT_MAX_WIDTH = 760; // narrower than this -> compact
export const COMPACT_MAX_HEIGHT = 520; // shorter than this -> compact (landscape phones)

// Compact-mode geometry (mirrors style.css body.compact rules).
export const GEO = {
  safeBottom: 8,
  safeTop: 8,
  actionBarHeight: 106, // pill rows along the bottom (two 44px rows + gaps on narrow phones; the bar wraps instead of scrolling sideways)
  actionBarMargin: 8,
  walkpadSize: 96,
  walkpadLeft: 12,
  gapAboveActionBar: 12, // space between walk pad row and action bar
  chatToggleSize: 44,
  inventoryMaxWidthFrac: 0.55,
  inventoryHeight: 30, // one row of chips
  toastTop: 56, // below the inventory row
  toastHeight: 30,
  sheetMaxHeightFrac: 0.82,
  minTouch: 44,
};

/** True when the HUD should switch to its compact (phone) layout. */
export function computeLayout(width, height) {
  return {
    compact: width < COMPACT_MAX_WIDTH || height < COMPACT_MAX_HEIGHT,
  };
}

/**
 * Approximate on-screen rectangles for the HUD elements, in CSS pixels.
 * Used by the aspect-ratio tests to prove nothing overlaps and every touch
 * target is big enough. (Real positioning lives in style.css; these numbers
 * are its spec.)
 */
export function rectsFor(width, height) {
  const { compact } = computeLayout(width, height);
  const g = GEO;
  const safeB = g.safeBottom;
  const safeT = g.safeTop;
  if (!compact) {
    const toastW = Math.min(width * 0.4, 380);
    return {
      inventory: { x: 12, y: safeT, w: Math.min(width * 0.5, 520), h: 64 },
      toast: { x: width - 12 - toastW, y: safeT, w: toastW, h: 34 },
      actionBar: {
        x: (width - Math.min(width - 32, 640)) / 2,
        y: height - safeB - 52,
        w: Math.min(width - 32, 640),
        h: 52,
      },
      chatArea: { x: width - 12 - 340, y: height - safeB - 58 - 200, w: 340, h: 200 },
      walkpad: null, // touch devices only; desktop has no pad
    };
  }
  const barY = height - safeB - g.actionBarHeight;
  const padY = barY - g.gapAboveActionBar - g.walkpadSize;
  return {
    inventory: {
      x: g.walkpadLeft - 4,
      y: safeT,
      w: width * g.inventoryMaxWidthFrac,
      h: g.inventoryHeight,
    },
    toast: {
      x: (width - width * 0.88) / 2,
      y: safeT + g.toastTop,
      w: width * 0.88,
      h: g.toastHeight,
    },
    actionBar: {
      x: g.actionBarMargin,
      y: barY,
      w: width - g.actionBarMargin * 2,
      h: g.actionBarHeight,
    },
    walkpad: { x: g.walkpadLeft, y: padY, w: g.walkpadSize, h: g.walkpadSize },
    chatToggle: {
      x: width - g.walkpadLeft - g.chatToggleSize,
      y: barY - g.gapAboveActionBar - g.chatToggleSize,
      w: g.chatToggleSize,
      h: g.chatToggleSize,
    },
  };
}

/** Pairwise rectangle overlap area (0 when disjoint). */
export function overlapArea(a, b) {
  if (!a || !b) return 0;
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
