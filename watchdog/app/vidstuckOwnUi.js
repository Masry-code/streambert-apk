// ── Vidstuck's own Next Episode box + its own Skip buttons ───────────────────────────────────
// N120 (11 Dec 2026, chat -184). His screenshot (Animal Control S5 E9 credits on Vidstuck) showed Vidstuck's
// own "Next Episode · S5 E10 / <name>" box with an "(18s) x" countdown and an arrow, bottom middle. Asked
// "Should I hide Vidstuck's own Next Episode box and Skip Credits button?" he said: "Yes hide them".
// The SKIP CREDITS button in that screenshot is OURS (components/SkipButton.jsx: "SKIP" over "CREDITS"), so it
// stays; Vidstuck's own skip buttons read "Skip Intro" / "Skip Outro" (read from its player script 11 Dec).
//
// Read from vidstuck.cc's player bundle (/_next/static/chunks/2591l_y2xrd05.js, 11 Dec 2026):
//  - the box is a motion.div with className "absolute  inset-0 right-0 z-40 flex  items-end justify-center
//    md:p-12 p-4  bg-linear-to-b from-transparent to-black cursor-default" (the only bg-linear-to-b +
//    from-transparent + to-black in all 18 chunks); inside, "Next Episode · S<s> E<e>", an arrow button (play
//    next) and a button "(<n>s)" + x that sets its "dismissed" state - while not dismissed its countdown runs
//    and moves the frame to the next episode by itself (W57).
//  - the skip button is a Button labelled "Skip Intro" / "Skip Outro" inside a motion.div.
// What this does: hides the box at once by CSS (no flash), and presses its own "(Ns) x" once so its countdown
// stops - our Up Next (TVPage) is the only one that moves to the next episode; and hides its Skip buttons.
// Self-contained: frameJs() goes into the PC webview (siteTweaks.js) and the phone's sb-vidbolt.js
// (scripts/make-vidbolt-frame.cjs). Does nothing off vidstuck.cc. tests/vidstuck-own-ui-tests.mjs.

const VIDSTUCK_HOSTS = ["vidstuck.cc"];

const NEXT_BOX_SELECTOR =
  'div[class*="inset-0"][class*="z-40"][class*="bg-linear-to-b"][class*="from-transparent"][class*="to-black"]';

const VIDSTUCK_OWN_CSS = `${NEXT_BOX_SELECTOR} { display: none !important; }`;

/** Vidstuck's own skip button label ("Skip Intro" / "Skip Outro"), not ours. */
function isOwnSkipLabel(text) {
  return /^\s*Skip\s+(Intro|Outro)\s*$/i.test(String(text || ""));
}

/** The box's dismiss button: "(18s)" + an x icon. */
function isDismissLabel(text) {
  return /^\s*\(\d+s\)\s*$/.test(String(text || ""));
}

function vidstuckFrame(win, doc, hosts, css, ownSkipRe, dismissRe, NEXT_BOX) {
  try {
    const host = String((win.location && win.location.hostname) || "");
    if (!hosts.some((h) => host === h || host.endsWith("." + h))) return false;
    if (win.__sbVidstuckOwnUi) return false;
    win.__sbVidstuckOwnUi = true;
    const OWN_SKIP = new RegExp(ownSkipRe, "i");
    const DISMISS = new RegExp(dismissRe);
    const root = doc.documentElement;

    const addStyle = () => {
      if (doc.getElementById("sb-vidstuck-own")) return;
      const style = doc.createElement("style");
      style.id = "sb-vidstuck-own";
      style.textContent = css;
      (doc.head || root).appendChild(style);
    };

    const pressed = new WeakSet();
    const sweep = () => {
      addStyle();
      // the Next Episode box: press its own "(Ns) x" once, so its countdown never moves the frame on
      const boxes = doc.querySelectorAll ? doc.querySelectorAll(NEXT_BOX) : [];
      for (const box of boxes) {
        for (const b of box.querySelectorAll("button")) {
          if (!pressed.has(b) && DISMISS.test(b.textContent || "")) {
            pressed.add(b);
            try { b.click(); } catch {}
          }
        }
      }
      // its own Skip Intro / Skip Outro (ours is drawn by the app, outside this frame), and its control-bar
      // "Next Episode" button (it offers unaired episodes too; the app has its own Next above the player)
      for (const b of doc.querySelectorAll ? doc.querySelectorAll("button") : []) {
        if (b.getAttribute && b.getAttribute("aria-label") === "Next Episode" && b.style) {
          if (b.style.display !== "none") b.style.setProperty("display", "none", "important");
          continue;
        }
        if (OWN_SKIP.test(b.textContent || "")) {
          const wrap = b.parentElement || b;
          if (wrap.style && wrap.style.display !== "none") wrap.style.setProperty("display", "none", "important");
        }
      }
    };

    // Its own jump at the end (read 11 Dec: the video's "ended" listener sets its ended state, and an effect then
    // router.replace()s to episode + 1 while episode < the season's episode_count - unaired ones included; seen live
    // in the test copy: S5 E9 ended -> frame on the empty /5/10). Stop "ended" before it reaches Vidstuck's own
    // listener on the video (window capture runs first), so our Up Next is the only thing that moves on. Our pause
    // screen also listened for "ended" (on document, after this): hide it ourselves so it never shows at the end.
    win.addEventListener("ended", (e) => {
      const t = e && e.target;
      if (!t || t.tagName !== "VIDEO") return;
      e.stopImmediatePropagation();
      try { if (typeof win.__sbPauseHide === "function") win.__sbPauseHide(); } catch {}
    }, true);

    let queued = false;
    const later = () => {
      if (queued) return;
      queued = true;
      (win.requestAnimationFrame || win.setTimeout)(() => {
        queued = false;
        sweep();
      });
    };
    const mo = new win.MutationObserver(later);
    mo.observe(root, { childList: true, subtree: true });
    sweep();
    return true;
  } catch {
    return false;
  }
}

function frameJs() {
  return `(${vidstuckFrame.toString()})(window, document, ${JSON.stringify(VIDSTUCK_HOSTS)}, ${JSON.stringify(
    VIDSTUCK_OWN_CSS,
  )}, ${JSON.stringify("^\\s*Skip\\s+(Intro|Outro)\\s*$")}, ${JSON.stringify("^\\s*\\(\\d+s\\)\\s*$")}, ${JSON.stringify(
    NEXT_BOX_SELECTOR,
  )})`;
}

module.exports = {
  VIDSTUCK_HOSTS,
  NEXT_BOX_SELECTOR,
  VIDSTUCK_OWN_CSS,
  isOwnSkipLabel,
  isDismissLabel,
  vidstuckFrame,
  frameJs,
};
