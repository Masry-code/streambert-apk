// ── Site tweaks ───────────────────────────────────────────────────────────────
// Per-host CSS that is injected into the player webview (and the pop-out
// window) to strip a streaming site down to just its player.
// From upstream PR truelockmc/streambert#189 (taken 23 Oct 2026).
//
// Add a new entry to SITE_RULES to tweak another site. `hosts` matches the
// hostname itself and all its subdomains. A rule may carry `css`, `js`, or
// both; `js` runs in the page's main world and must be safe to run twice.
//
// Desktop only: the phone shows players in a cross-origin <iframe>, which no
// page can restyle, so KinoHub and Aether show their whole site there. (Aether's
// ad remover, aetherAds.js, reaches the phone through public/sb-vidbolt.js.)

const aetherAds = require("./aetherAds");
const animePlayers = require("./animePlayers");
const vidstuckOwnUi = require("./vidstuckOwnUi");
const coverPlay = require("./coverPlay");

// Builds the CSS that hides the whole page except `selector`, which then fills
// the entire view on a black background.
function onlyElementCss(selector) {
  return `
    html, body {
      overflow: hidden !important;
      background: #000 !important;
    }
    /* Hide everything ... */
    body * {
      visibility: hidden !important;
    }
    /* ... except the target element and its content */
    ${selector},
    ${selector} * {
      visibility: visible !important;
    }
    /* Let the target fill the whole view */
    ${selector} {
      position: fixed !important;
      inset: 0 !important;
      width: 100vw !important;
      height: 100vh !important;
      height: 100dvh !important;
      max-width: none !important;
      margin: 0 !important;
      z-index: 2147483647 !important;
      background: #000 !important;
      overflow: auto !important;
    }
  `;
}

// Builds the CSS that simply hides the given selectors.
function hideCss(...selectors) {
  return `${selectors.join(",\n")} { display: none !important; }`;
}

// Makes a Vidstack player read further ahead (his ask, 23 Oct 2026: "buffer
// more so it wont keep cutting between scenes", quality left alone).
// VidLink's relay sends chunks at about real time for 1080p, so dash.js's
// defaults (12 s, or 60 s at top quality on long episodes) drain on every dip.
// Vidstack fires "dash-instance" / "hls-instance" with the player before it
// loads anything; both are caught here.
//
// It also keeps dash.js from freezing for good (his "its stuck like this",
// 23 Oct). A 1080p segment is ~690 KB, so a relay dip blew dash.js's 20 s
// limit; after 3 quick retries it blacklisted the stream's only base URL and
// stopped fetching until a seek. So slow segments get time to finish, and a
// watchdog seeks to the current spot when nothing has arrived for 10 s.
//
// And it unmutes once: VidLink always starts muted when it autoplays.
const VIDSTACK_BUFFER_JS = `
  (() => {
    if (window.__sbBufferBoost) return;
    window.__sbBufferBoost = true;
    window.__sbStallNudges = 0;

    const STALL_MS = 10000;
    let lastActivity = Date.now();
    let lastNudge = 0;
    let seenVideo = null;
    let seenBuffered = 0;
    let watching = false;
    const touch = () => { lastActivity = Date.now(); };

    const bufferedTotal = (v) => {
      let s = 0;
      for (let i = 0; i < v.buffered.length; i++) s += v.buffered.end(i) - v.buffered.start(i);
      return s;
    };
    const bufferedAhead = (v) => {
      for (let i = 0; i < v.buffered.length; i++)
        if (v.buffered.start(i) <= v.currentTime + 0.5 && v.currentTime < v.buffered.end(i))
          return v.buffered.end(i) - v.currentTime;
      return 0;
    };
    const watch = () => {
      try {
        const v = document.querySelector("video");
        if (!v || v.ended || !(v.duration > 0)) return;
        const total = bufferedTotal(v);
        if (v !== seenVideo) seenVideo = v;
        else if (total !== seenBuffered) touch();
        seenBuffered = total;
        if (bufferedAhead(v) >= 2 || v.duration - v.currentTime < 2) return;
        const now = Date.now();
        if (now - lastActivity < STALL_MS || now - lastNudge < STALL_MS) return;
        lastNudge = now;
        lastActivity = now;
        window.__sbStallNudges++;
        // a seek restarts dash.js's schedulers, play does not
        v.currentTime = v.currentTime;
      } catch {}
    };

    document.addEventListener("dash-instance", (e) => {
      try {
        e.detail.updateSettings({
          streaming: {
            buffer: {
              stableBufferTime: 300,
              bufferTimeAtTopQuality: 300,
              bufferTimeAtTopQualityLongForm: 600,
            },
            fragmentRequestTimeout: 120000,
            fragmentRequestProgressTimeout: 15000,
            retryAttempts: { MediaSegment: 20 },
            retryIntervals: { MediaSegment: 2000 },
          },
        });
      } catch {}
      try {
        touch();
        for (const name of ["fragmentLoadingStarted", "fragmentLoadingProgress", "fragmentLoadingCompleted"])
          e.detail.on(name, touch);
      } catch {}
      if (!watching) {
        watching = true;
        setInterval(watch, 3000);
      }
    }, true);
    document.addEventListener("hls-instance", (e) => {
      try {
        // hls.js controllers read this object live
        e.detail.config.maxBufferLength = 600;
        e.detail.config.maxBufferSize = 150e6;
      } catch {}
    }, true);

    let unmuted = false;
    document.addEventListener("playing", (e) => {
      const v = e.target;
      if (unmuted || !v || v.tagName !== "VIDEO") return;
      unmuted = true;
      try { if (v.muted) v.muted = false; } catch {}
    }, true);
  })();
`;

// Fetches VidLink's next chunks in parallel (his "look how small the buffer
// is", 24 Oct 2026). Measured that day: dash.js asks for ONE chunk at a time
// per stream and the relay gives each request about real time (two ~4 s chunks
// back to back at 128 KB/s), so the 300 s target above could never fill; six
// at once ran 446 KB/s. So when the player asks for chunk N, the next AHEAD
// chunks of that stream are fetched, PARALLEL at a time across all streams,
// nearest first, and its own request for one of them is pointed at a blob: URL
// of the bytes already here. Same relay, same URLs, same quality.
// A chunk still on its way is waited for up to WAIT_MS, then the player asks
// the relay itself; a 404 marks the end of the stream; a seek or quality
// change drops what was fetched for the old spot.
const SEGMENT_PREFETCH_JS = `
  (() => {
    if (window.__sbPrefetch || typeof XMLHttpRequest !== "function") return;
    const AHEAD = 8;
    const PARALLEL = 4;
    const WAIT_MS = 8000;
    const STALE_MS = 60000;
    const SEG = /^(.*chunk-stream\\d+-)(\\d+)(\\.m4s(?:\\?.*)?)$/;

    const stats = { hits: 0, waited: 0, misses: 0, fetched: 0, failed: 0 };
    window.__sbPrefetch = stats;
    const entries = new Map(); // url -> chunk fetched (or to fetch) ahead
    const heads = new Map();   // stream -> { n, at } of the player's last ask
    const ends = new Map();    // stream -> first chunk number that is missing
    let active = 0;

    const parse = (url) => {
      const m = SEG.exec(url);
      return m && { key: m[1] + "|" + m[3], pre: m[1], post: m[3], n: Number(m[2]), w: m[2].length };
    };
    const urlFor = (s, n) => s.pre + String(n).padStart(s.w, "0") + s.post;

    const drop = (e) => {
      entries.delete(e.url);
      if (e.state === "queued" || e.state === "loading") {
        try { e.ctl.abort(); } catch {}
        if (e.state === "queued") e.resolve(null);
      }
    };
    const dropWhere = (fn) => {
      for (const e of [...entries.values()]) if (fn(e)) drop(e);
    };

    const pump = () => {
      const dist = (e) => e.n - (heads.get(e.key)?.n ?? e.n);
      const queued = [...entries.values()]
        .filter((e) => e.state === "queued")
        .sort((x, y) => dist(x) - dist(y));
      for (const e of queued) {
        if (active >= PARALLEL) break;
        start(e);
      }
    };

    const start = (e) => {
      if (e.state !== "queued") return;
      e.state = "loading";
      active++;
      stats.fetched++;
      fetch(e.url, { signal: e.ctl.signal })
        .then((r) => {
          if (r.status === 404 || r.status === 410) {
            const end = ends.get(e.key);
            if (end === undefined || e.n < end) ends.set(e.key, e.n);
            dropWhere((x) => x.key === e.key && x.n > e.n);
          }
          return r.ok ? r.blob() : null;
        })
        .catch(() => null)
        .then((blob) => {
          active--;
          e.state = blob ? "done" : "failed";
          e.blob = blob;
          if (!blob) stats.failed++;
          e.resolve(blob);
          pump();
        });
    };

    // The player asked for this chunk: forget what is behind it, far off or
    // of a stream it stopped asking for, line up the next AHEAD, and hand
    // back the entry for this one if it was fetched ahead.
    const note = (url) => {
      const s = parse(url);
      if (!s) return null;
      const now = Date.now();
      heads.set(s.key, { n: s.n, at: now });
      dropWhere((e) =>
        e.key === s.key
          ? e.n < s.n || e.n > s.n + AHEAD
          : now - (heads.get(e.key)?.at ?? 0) > STALE_MS,
      );
      const end = ends.get(s.key);
      for (let n = s.n + 1; n <= s.n + AHEAD; n++) {
        if (end !== undefined && n >= end) break;
        const u = urlFor(s, n);
        if (entries.has(u)) continue;
        const e = { url: u, key: s.key, n, state: "queued", ctl: new AbortController() };
        e.p = new Promise((r) => (e.resolve = r));
        entries.set(u, e);
      }
      const mine = entries.get(url) || null;
      if (mine) {
        entries.delete(url);
        start(mine);
      }
      pump();
      return mine;
    };

    const proto = XMLHttpRequest.prototype;
    const open = proto.open;
    const send = proto.send;
    const abort = proto.abort;
    proto.open = function (method, url) {
      this.__sbSeg = null;
      try {
        const u = String(url);
        if (String(method).toUpperCase() === "GET" && SEG.test(u)) this.__sbSeg = { method, url: u };
      } catch {}
      return open.apply(this, arguments);
    };
    proto.abort = function () {
      this.__sbGone = true;
      return abort.apply(this, arguments);
    };
    proto.send = function () {
      const seg = this.__sbSeg;
      this.__sbSeg = null;
      this.__sbGone = false;
      let e = null;
      try { if (seg) e = note(seg.url); } catch {}
      if (!e || e.state === "failed") {
        if (seg) stats.misses++;
        return send.apply(this, arguments);
      }
      const xhr = this;
      const args = arguments;
      const fromMemory = (blob) => {
        const b = URL.createObjectURL(blob);
        xhr.addEventListener("loadend", () => URL.revokeObjectURL(b), { once: true });
        open.call(xhr, seg.method, b, true);
        send.call(xhr);
      };
      if (e.state === "done") {
        stats.hits++;
        return fromMemory(e.blob);
      }
      let timer;
      const late = new Promise((r) => (timer = setTimeout(() => r(undefined), WAIT_MS)));
      Promise.race([e.p, late]).then((blob) => {
        clearTimeout(timer);
        if (xhr.__sbGone) return;
        if (blob) {
          stats.waited++;
          fromMemory(blob);
        } else {
          stats.misses++;
          send.apply(xhr, args);
        }
      });
    };
  })();
`;

const SITE_RULES = [
  {
    // KinoHub: player picker + player only
    hosts: ["on.kinohub.vip"],
    css: onlyElementCss("section.player_section"),
  },
  {
    hosts: ["aether.ist"],
    css: hideCss(
      "div:has(> .top-content)",
      // top bar
      ".top-content",
      // Episode selector
      '[id="__overlayRouter::episodes"]',
      '[id="__overlayRouter::episodes"] + button',
      // Back to home button
      'a.tabbable[class*="cancelHover"]',
      // Skip to next episode button
      'button.tabbable.p-2.rounded-full:has(> span.text-xl > svg[width="18"][height="18"])',
    ) + aetherAds.AETHER_AD_CSS,
    // The rentry.co strip, the "Attention / Please confirm" ad box and the
    // ad bubble (his "aether has ads popping up", 20 Nov 2026)
    js: aetherAds.frameJs(),
  },
  {
    hosts: ["vidlink.pro"],
    js: VIDSTACK_BUFFER_JS + SEGMENT_PREFETCH_JS,
  },
  // N120 (11 Dec 2026, "Yes hide them"): Vidstuck's own Next Episode box (and its countdown) + its own Skip
  // Intro / Skip Outro - our Up Next and SkipButton are the only ones (vidstuckOwnUi.js).
  {
    hosts: ["vidstuck.cc"],
    css: vidstuckOwnUi.VIDSTUCK_OWN_CSS,
    js: vidstuckOwnUi.frameJs(),
  },
  // Pop-up ad layers (upstream #190, 35708d3 / 1b4b8e9 - "doesnt really work"
  // upstream, the blocked hosts do most of it)
  {
    hosts: ["vidnest.fun"],
    css: hideCss(".popup-selector", "#overlay-id"),
  },
  {
    hosts: ["frembed.uno"],
    css: hideCss(".popup-selector"),
  },
  // AniWatch's megaplay page (1anime.site/megaplay, 20 Nov 2026) is 4 px taller than the view,
  // so a scroll bar sat down the right edge of the player. Its my.1anime.site player never
  // started by itself, and AniWaves' play.vhscdn.to one started muted: animePlayers.js starts /
  // unmutes them once (it checks the host itself, so both rules carry the same script).
  // A fake "Verify you are human" ad layer covered the my.1anime.site player (20 Nov 2026):
  // Aether's ad remover (aetherAds.js) takes it off these hosts too.
  {
    hosts: ["1anime.site"],
    css: "html, body { overflow: hidden !important; margin: 0 !important; }" + aetherAds.AETHER_AD_CSS,
    js: aetherAds.frameJs() + ";\n" + animePlayers.frameJs(),
  },
  {
    hosts: ["vhscdn.to"],
    css: aetherAds.AETHER_AD_CSS,
    js: aetherAds.frameJs() + ";\n" + animePlayers.frameJs(),
  },
  // Laroza's films (22 Dec 2026) and MyCima (23 Dec): their players waited for a tap (animePlayers.js starts them).
  { hosts: ["vidoba.org", "liiivideo.com", "okhd.site"], css: "", js: animePlayers.frameJs() },
];

function findRule(url) {
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  return (
    SITE_RULES.find((rule) =>
      rule.hosts.some((h) => host === h || host.endsWith("." + h)),
    ) ?? null
  );
}

/**
 * Attach the tweaks to a player webContents (webview or pop-out window).
 * CSS and scripts are (re)applied after every navigation of the main frame.
 */
function attach(wc) {
  if (!wc || wc.isDestroyed()) return;

  const apply = () => {
    try {
      if (wc.isDestroyed()) return;
      const rule = findRule(wc.getURL());
      if (!rule) return;
      // "user" origin: !important beats the site's own !important rules
      if (rule.css)
        wc.insertCSS(rule.css, { cssOrigin: "user" }).catch(() => {});
      if (rule.js) wc.executeJavaScript(rule.js).catch(() => {});
    } catch {}
  };

  // Early (right after the navigation committed) to avoid a visible flash,
  // plus dom-ready / in-page navigation as fallbacks (SPA route changes).
  wc.on("did-frame-navigate", (_e, _url, _code, _text, isMainFrame) => {
    if (isMainFrame) apply();
  });
  wc.on("dom-ready", apply);
  wc.on("did-navigate-in-page", apply);
  // VidSrc's Play button sits in an inner frame whose host keeps changing (coverPlay.js knows it by its path).
  wc.on("frame-created", (_e, details) => {
    const frame = details && details.frame;
    if (!frame || typeof frame.on !== "function") return;
    frame.on("dom-ready", () => {
      try {
        if (coverPlay.isCover(frame.url)) frame.executeJavaScript(coverPlay.frameJs(), true).catch(() => {});
      } catch {}
    });
  });
}

module.exports = { attach, findRule, SITE_RULES };
