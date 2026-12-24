// ── Aether's ads ──────────────────────────────────────────────────────────────
// His "aether has ads popping up fix that" (20 Nov 2026). Seen live that day on
// aether.ist (Frieren S1E1), over the picture:
//  - a blue strip, "Bookmark https://rentry.co/aetherdomains ..." (Aether's own
//    div, bg-[#126FD3], around a rentry.co link);
//  - "Attention / Please confirm to continue / CANCEL / OK": an ad network's
//    layer, <div data-shb="1"> put straight under <html> next to <body>, z-index
//    2147483647, with a srcdoc <iframe>. OK - and the whole box except CANCEL -
//    calls window.open(ad); CANCEL does nothing (the box stays);
//  - a round blue "18" bubble bottom-right, from the same ad scripts.
// The strip and the layers are hidden by CSS, and the layers are also REMOVED
// (nothing is pressed): anything put straight under <html> that is not
// <head>/<body>, and any <body> child other than Aether's #root with the
// ad networks' top z-index. Aether's own layers sit at z-index 1000.
// Pop-ups stay denied (popupStub.js on the PC, onCreateWindow on the phone).
//
// The PC runs it from siteTweaks.js; the phone gets frameJs() through
// public/sb-vidbolt.js (scripts/make-vidbolt-frame.cjs), which MainActivity
// injects into every frame at document start.

// 20 Nov 2026: the same ad network's layer - straight under <html>, a srcdoc <iframe> reading
// "One more step / Please go to CAPTCHA to access the site / Verify you are human" - covered
// AniWatch's my.1anime.site player (Cyberpunk: Edgerunners 2 E1, seen live in the test copy;
// never pressed). The anime sites' player hosts get the same remover.
const AETHER_HOSTS = ["aether.ist", "1anime.site", "megaplay.buzz", "vhscdn.to"];

const AETHER_AD_CSS = `
html > :not(head):not(body),
[data-shb],
div[class*="bg-["]:has(a[href*="rentry.co"]) {
  display: none !important;
}
`;

// Runs in the page. Safe to run any number of times; does nothing off Aether.
function aetherFrame(win, doc, hosts, css) {
  try {
    const host = String((win.location && win.location.hostname) || "");
    if (!hosts.some((h) => host === h || host.endsWith("." + h))) return false;
    if (win.__sbAetherAds) return false;
    win.__sbAetherAds = true;

    const root = doc.documentElement;
    const KEEP = /^(HEAD|BODY|SCRIPT|STYLE|LINK|META|NOSCRIPT|TEMPLATE)$/;
    const TOP_Z = 2147483000;
    const isAdLayer = (el, parent) => {
      if (!el || el.nodeType !== 1 || KEEP.test(el.tagName)) return false;
      if (/^sb-/.test(el.id || "")) return false;
      if (parent === root) return true;
      if (el.id === "root") return false;
      let z = NaN;
      try { z = parseInt(win.getComputedStyle(el).zIndex, 10); } catch {}
      return z >= TOP_Z;
    };
    const sweep = () => {
      for (const parent of [root, doc.body]) {
        if (!parent) continue;
        for (const el of [...parent.children]) {
          if (isAdLayer(el, parent)) {
            try { el.remove(); } catch {}
          }
        }
      }
    };

    const style = doc.createElement("style");
    style.id = "sb-aether-ads";
    style.textContent = css;
    (doc.head || root).appendChild(style);

    let watchedBody = null;
    const mo = new win.MutationObserver(() => {
      if (doc.body && doc.body !== watchedBody) {
        watchedBody = doc.body;
        mo.observe(watchedBody, { childList: true });
      }
      sweep();
    });
    mo.observe(root, { childList: true });
    if (doc.body) {
      watchedBody = doc.body;
      mo.observe(watchedBody, { childList: true });
    }
    sweep();
    return true;
  } catch {
    return false;
  }
}

function frameJs() {
  return `(${aetherFrame.toString()})(window, document, ${JSON.stringify(AETHER_HOSTS)}, ${JSON.stringify(AETHER_AD_CSS)})`;
}

module.exports = { AETHER_HOSTS, AETHER_AD_CSS, aetherFrame, frameJs };
