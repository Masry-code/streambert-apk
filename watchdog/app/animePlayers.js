// ── The two anime sites' players: start, with sound ─────────────────────────────────────────
// 20 Nov 2026 (src/utils/animeSites.js). Measured that day in the test copy:
//  - AniWatch's my.1anime.site/play page (Plyr, one MP4) never starts by itself: it sat at
//    0:00, paused, with nothing loaded. video.play() from the page starts it.
//  - AniWaves' play.vhscdn.to page (Artplayer) starts by itself but MUTED. Unmuting it keeps
//    it playing.
// (AniWatch's other player, megaplay.buzz, starts with sound by itself: left alone.)
//  - 22 Dec 2026: Laroza's film host vidoba.org (JW Player) sat at 0:00 until a tap, on the phone and in a browser;
//    jwplayer().play() starts it at once. Its other host, Byse, asks for a press "to verify you're a human":
//    that one is the person's to make and must never be added here.
//  - 23 Dec 2026: MyCima's player (liiivideo.com, Playerjs) sat at 0:00 the same way. The hidden server search only takes a
//    film that moves, so it said "No video" for it too: finderPool.js and the phone's finder run this as well (muted there).
//  - 24 Dec 2026: Laroza's second film host (mp5.okhd.site) waited on a plain Play button, seen on The Blue Elephant.
//
// Done once, as the page gets going. A click, tap or key from him first leaves his choice
// alone. Runs in the page; safe to run any number of times; does nothing on any other host.
// The PC runs it from siteTweaks.js; the phone gets frameJs() through public/sb-vidbolt.js
// (scripts/make-vidbolt-frame.cjs), which MainActivity injects into every frame at start.

const START_HOSTS = ["my.1anime.site", "vidoba.org", "liiivideo.com", "okhd.site"];
const UNMUTE_HOSTS = ["vhscdn.to"];

function animePlayersFrame(win, doc, startHosts, unmuteHosts) {
  try {
    const host = String((win.location && win.location.hostname) || "");
    const on = (list) => list.some((h) => host === h || host.endsWith("." + h));
    const start = on(startHosts);
    const unmute = on(unmuteHosts);
    if (!start && !unmute) return false;
    if (win.__sbAnimePlayer) return false;
    win.__sbAnimePlayer = true;
    let his = false;
    const mine = () => {
      his = true;
    };
    win.addEventListener("pointerdown", mine, true);
    win.addEventListener("keydown", mine, true);
    win.addEventListener("touchstart", mine, true);
    let tries = 0;
    let asked = false;
    const t = win.setInterval(() => {
      tries += 1;
      if (his || tries > 60) return win.clearInterval(t);
      const v = doc.querySelector("video");
      if (!v) return;
      if (start && !asked && v.paused && v.currentTime === 0) {
        asked = true;
        v.muted = false;
        const jw = typeof win.jwplayer === "function" ? win.jwplayer() : null;
        const p = jw && typeof jw.play === "function" ? jw.play() : v.play();
        // not ready yet (no film address): asked again on the next look
        if (p && p.catch) p.catch(() => (asked = false));
        return;
      }
      if (v.paused || v.currentTime <= 0) return;
      win.clearInterval(t);
      if (v.muted) v.muted = false;
      if (v.volume === 0) v.volume = 1;
    }, 500);
    return true;
  } catch {
    return false;
  }
}

function frameJs() {
  return `(${animePlayersFrame.toString()})(window, document, ${JSON.stringify(START_HOSTS)}, ${JSON.stringify(UNMUTE_HOSTS)})`;
}

module.exports = { START_HOSTS, UNMUTE_HOSTS, animePlayersFrame, frameJs };
