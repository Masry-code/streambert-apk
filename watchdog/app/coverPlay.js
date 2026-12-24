// VidSrc's inner page (24 Dec 2026): a picture of the film with a plain Play button over it, and nothing starts until it
// is pressed. He has already pressed Play in the app, and the first tap here was swallowed by an advert, so VidSrc looked
// dead and the app moved on to another server. This presses that button once the page is up.
//
// The page's address changes all the time (cloudnestra.com, then stellarconductornexus.com), so it is known by its path and
// by that one button, not by its host. A page that asks for a human, a box to tick or anything else has no such button
// and is left alone.
//
// Measured on the phone emulator, Interstellar: one press, then 1080p. The PC runs it in the player's inner frames
// (siteTweaks.js); the phone and the TVs get it through public/sb-vidbolt.js (scripts/make-vidbolt-frame.cjs).

const COVER_PATH = "^/embed/(movie|tv)/";

function coverPlayFrame(win, doc, pathRule) {
  try {
    if (!new RegExp(pathRule).test(String((win.location && win.location.pathname) || ""))) return false;
    if (win.__sbCoverPlay) return false;
    win.__sbCoverPlay = true;
    let looks = 0;
    let presses = 0;
    let wait = 0;
    const t = win.setInterval(() => {
      looks += 1;
      // the film's own page or its player is there: nothing left to press
      if (looks > 60 || doc.querySelector("video, iframe")) return win.clearInterval(t);
      if (wait > 0) {
        wait -= 1;
        return;
      }
      const b = doc.querySelector("button#bigPlay.jw-bigplay");
      if (!b || !b.offsetWidth) return;
      if (presses >= 3) return win.clearInterval(t);
      presses += 1;
      wait = 7;
      b.click();
    }, 500);
    return true;
  } catch {
    return false;
  }
}

function isCover(url) {
  try {
    return new RegExp(COVER_PATH).test(new URL(url).pathname);
  } catch {
    return false;
  }
}

function frameJs() {
  return `(${coverPlayFrame.toString()})(window, document, ${JSON.stringify(COVER_PATH)})`;
}

module.exports = { COVER_PATH, coverPlayFrame, isCover, frameJs };
