/* StreamBERT phone probe (APK plan phase 2, 5 Nov 2026). Android injects this
   into EVERY frame at document start (MainActivity). It only reads: in a
   player frame with a <video> it posts the time to the app once a second, and
   it obeys { __sbSeek: t } from its parent frame. See src/android/frame-progress.js. */
(function () {
  if (window.top === window || window.__sbProbe) return;
  window.__sbProbe = 1;
  var seekAt = 0, seekTo = null;
  /* L90: a jump is his own when a finger, a key or the app's own seek buttons came just before it and the film was
     running. A player that starts again by itself (VidBolt) has neither. */
  var handAt = 0, hand = false, ran = 0, lastT = -1, still = 0;
  function byHand(e) { if (!e || e.isTrusted !== false) handAt = Date.now(); }
  function pick() {
    var vs = document.getElementsByTagName("video"), best = null;
    for (var i = 0; i < vs.length; i++) {
      var v = vs[i];
      if (!v.duration || !isFinite(v.duration)) continue;
      if (!best || (best.paused && !v.paused) || v.duration > best.duration) best = v;
    }
    return best;
  }
  function track(v) {
    if (v.__sbSeekTracked) return;
    v.__sbSeekTracked = 1;
    v.addEventListener("seeked", function () { seekAt = Date.now(); seekTo = v.currentTime; hand = ran >= 2 && seekAt - handAt < 2500; });
  }
  setInterval(function () {
    var v = pick();
    if (!v) return;
    track(v);
    if (!v.paused && v.currentTime > lastT && v.currentTime - lastT < 3) ran += 1;
    /* L98: some players load nothing until play is pressed and stood at 0 for good (Vidrift): one press, unless he
       touched it, the app holds it, or it is an advert. */
    if (!v.__sbPressed && !ran && !handAt && v.paused && v.currentTime === 0 && v.duration >= 60 && ++still >= 5) {
      v.__sbPressed = 1;
      try { var go = v.play(); if (go && go.catch) go.catch(function () {}); } catch (e) {}
    }
    lastT = v.currentTime;
    /* + the TV control bar's state: volume, mute and the levels Quality can set. */
    var q = sbQuality(jwNow(), hlsNow());
    try {
      var say = { __sbVideo: 1, href: (typeof location !== "undefined" ? String(location.href) : "").slice(0, 400), t: v.currentTime, d: v.duration, paused: v.paused, seekAt: seekAt, seekTo: seekTo, hand: hand, h: v.videoHeight || 0,
        vol: v.volume, muted: !!v.muted, q: q ? q.levels : null, qi: q ? q.current : -1 };
      /* L97: one plain film file (VidBolt): its link, for Download */
      if (/^https:.+\.(mp4|m4v|webm|mkv)([?#]|$)/i.test(v.currentSrc || "")) say.src = String(v.currentSrc).slice(0, 3000);
      window.top.postMessage(say, "*");
    } catch (e) {}
  }, 1000);
  /* Parental 18+ (7 Nov 2026, his pick "Lists + picture check"): on request,
     a small JPEG of the picture for the app's detector, and hide / mute. The
     detector runs in the app's own page - this only draws and hides. */
  var canvas = null;
  function grab(v, m) {
    var out = { __sbFrame: 1, req: m.__sbGrab, t: v.currentTime, d: v.duration, paused: v.paused, seeking: !!v.seeking, frame: null };
    if (!m.noFrame && v.readyState >= 2 && v.videoWidth > 0) {
      try {
        canvas = canvas || document.createElement("canvas");
        canvas.width = m.w;
        canvas.height = Math.max(32, Math.round(m.w * v.videoHeight / v.videoWidth));
        canvas.getContext("2d").drawImage(v, 0, 0, canvas.width, canvas.height);
        out.frame = canvas.toDataURL("image/jpeg", 0.85);
      } catch (err) {
        out.frame = "tainted";
      }
    }
    try { window.top.postMessage(out, "*"); } catch (err) {}
  }
  function hide(h) {
    var vs = document.getElementsByTagName("video");
    for (var i = 0; i < vs.length; i++) {
      var v = vs[i];
      /* the fade of sceneGuard.js hideJs (L10): 150 ms to black, 700 ms back */
      if (h.picture) {
        clearTimeout(v.__sbFade);
        v.style.setProperty("transition", "opacity 150ms linear", "important");
        v.style.setProperty("opacity", "0", "important");
        v.__sbHid = true;
      } else if (v.__sbHid) {
        v.__sbHid = false;
        v.style.setProperty("transition", "opacity 700ms ease-in", "important");
        v.style.removeProperty("opacity");
        v.__sbFade = setTimeout(function (x) { x.style.removeProperty("transition"); }, 800, v);
      }
      if (h.sound) {
        if (v.__sbGuardMuted == null) v.__sbGuardMuted = v.muted;
        v.muted = true;
      } else if (v.__sbGuardMuted != null) {
        v.muted = v.__sbGuardMuted;
        v.__sbGuardMuted = null;
      }
    }
  }
  /* Some servers start muted (TV tester, 3 Dec 2026). The WebView already lets a
     player autoplay with sound (MainActivity), so these players mute THEMSELVES
     (an embed mute option, JW Player's remembered mute). When a video first starts
     playing muted or at volume 0 it is un-muted once - not if he touched the player
     a moment before, not a short clip (an ad), not while the 18+ guard holds it.
     Once per element: a later mute is his. tests/tv-auto-unmute-tests.mjs */
  function sbUnmuteDecision(s) {
    if (!s || s.done) return "none";
    if (s.guardMuted || !s.connected) return "wait";
    if (!s.muted && s.volume > 0) return "done";
    if (s.sinceGesture < 1500) return "leave";
    if (isFinite(s.duration) && s.duration > 0 && s.duration < 60) return "leave";
    return "unmute";
  }
  /* TV control bar (TCL Google TV tester, 3 Dec 2026: the player's own volume and
     resolution icons cannot be reached with a remote). The app draws its own buttons
     and sends { __sbCmd: { op, by, index } }; this obeys it on the <video>, or through
     jwplayer() on a JW Player page, or a page's hls.js levels for quality. Pure - it
     only touches what it is handed. Never undoes the 18+ guard's mute; a volume or mute
     press is his choice, so the one-time auto-unmute is marked done.
     tests/tv-remote-controls-tests.mjs */
  function sbCommand(c, v, jw, hls) {
    if (!c || typeof c !== "object") return "ignored";
    var has = function (o, names) {
      if (!o) return false;
      for (var i = 0; i < names.length; i++) if (typeof o[names[i]] !== "function") return false;
      return true;
    };
    var guarded = !!v && v.__sbGuardMuted != null;
    var clamp = function (x, lo, hi) { return Math.max(lo, Math.min(hi, x)); };
    try {
      if (c.op === "toggle") {
        if (has(jw, ["getState", "play", "pause"])) {
          var st = jw.getState();
          if (st === "playing" || st === "buffering") jw.pause(); else jw.play();
          return "toggle:jw";
        }
        if (!v) return "ignored";
        if (v.paused) { var p = v.play(); if (p && p.catch) p.catch(function () {}); } else v.pause();
        return "toggle:video";
      }
      if (c.op === "seek" && typeof c.by === "number" && isFinite(c.by)) {
        if (has(jw, ["getPosition", "seek"])) {
          var pos = Number(jw.getPosition()) || 0;
          var dur = has(jw, ["getDuration"]) ? Number(jw.getDuration()) : 0;
          var to = pos + c.by;
          jw.seek(Math.max(0, dur > 0 && isFinite(dur) ? Math.min(to, dur - 1) : to));
          return "seek:jw";
        }
        if (!v) return "ignored";
        var t = v.currentTime + c.by;
        v.currentTime = Math.max(0, Math.min(t, (v.duration || t) - 1));
        return "seek:video";
      }
      if (c.op === "volume" && typeof c.by === "number" && isFinite(c.by)) {
        if (v) v.__sbUnmuted = 1;
        if (guarded && c.by > 0) v.__sbGuardMuted = false;
        if (has(jw, ["getVolume", "setVolume"])) {
          var nv = clamp(Math.round(Number(jw.getVolume()) + c.by * 100), 0, 100);
          jw.setVolume(nv);
          if (!guarded && nv > 0 && has(jw, ["getMute", "setMute"]) && jw.getMute()) jw.setMute(false);
          return "volume:jw";
        }
        if (!v) return "ignored";
        v.volume = clamp(Math.round((Number(v.volume) + c.by) * 100) / 100, 0, 1);
        if (!guarded && c.by > 0 && v.muted) v.muted = false;
        return "volume:video";
      }
      if (c.op === "mute") {
        if (v) v.__sbUnmuted = 1;
        if (guarded) { v.__sbGuardMuted = !v.__sbGuardMuted; return "mute:guard"; }
        if (has(jw, ["getMute", "setMute"])) { jw.setMute(!jw.getMute()); return "mute:jw"; }
        if (!v) return "ignored";
        v.muted = !v.muted;
        return "mute:video";
      }
      if (c.op === "quality" && typeof c.index === "number" && c.index >= 0 && Math.floor(c.index) === c.index) {
        if (has(jw, ["getQualityLevels", "setCurrentQuality"])) {
          var lv = jw.getQualityLevels();
          if (!lv || c.index >= lv.length) return "ignored";
          jw.setCurrentQuality(c.index);
          return "quality:jw";
        }
        if (hls && hls.levels && typeof hls.levels.length === "number") {
          if (c.index > hls.levels.length) return "ignored";
          hls.currentLevel = c.index === 0 ? -1 : c.index - 1;
          return "quality:hls";
        }
        return "ignored";
      }
    } catch (err) {
      return "failed";
    }
    return "ignored";
  }
  /* The quality levels this frame can really set: JW Player's own list, or hls.js
     (Auto first, then each level). null = none, and the app hides Quality. */
  function sbQuality(jw, hls) {
    try {
      if (jw && typeof jw.getQualityLevels === "function" && typeof jw.setCurrentQuality === "function") {
        var lv = jw.getQualityLevels();
        if (lv && lv.length > 1) {
          var out = [];
          for (var i = 0; i < lv.length; i++) out.push(String((lv[i] && (lv[i].label || (lv[i].height ? lv[i].height + "p" : ""))) || "Level " + (i + 1)));
          var cur = typeof jw.getCurrentQuality === "function" ? Number(jw.getCurrentQuality()) : -1;
          return { levels: out, current: cur >= 0 && cur < out.length ? cur : -1 };
        }
      }
      if (hls && hls.levels && hls.levels.length > 1 && typeof hls.currentLevel === "number") {
        var labels = ["Auto"];
        for (var j = 0; j < hls.levels.length; j++) {
          var l = hls.levels[j] || {};
          labels.push(l.height ? l.height + "p" : l.bitrate ? Math.round(l.bitrate / 1000) + " kbps" : "Level " + (j + 1));
        }
        return { levels: labels, current: hls.autoLevelEnabled || hls.currentLevel < 0 ? 0 : hls.currentLevel + 1 };
      }
    } catch (err) {}
    return null;
  }
  function jwNow() {
    try {
      var j = typeof window.jwplayer === "function" ? window.jwplayer() : null;
      return j && typeof j.getState === "function" ? j : null;
    } catch (err) { return null; }
  }
  function hlsNow() {
    try {
      var h = window.hls;
      return h && h.levels && typeof h.levels.length === "number" && typeof h.currentLevel === "number" ? h : null;
    } catch (err) { return null; }
  }
  /* The server finder (3 Dec 2026, plan 2026-11-27-server-finder.md Task 9): a "cinezo:zendaya" winner
     plays in this visible player, which opens on Cinezo's own default server, so the app sends
     { __sbInner: "Zendaya", req } and this picks that server in the player's own menu - the SAME steps as
     the PC's src/ipc/finderPool.js innerPickJs (tests/finder-phone-tests.mjs runs both on one fake menu).
     "done" | "offline" | "wait" (controls hidden / no such menu here). */
  async function sbInnerPick(NAME, document, wait) {
    var nameOf = function (b) { var l = b.querySelector(".cz-7m-ol"); return (l ? l.textContent : b.textContent || "").trim(); };
    var rowOf = function () {
      return Array.from(document.querySelectorAll("button.cz-7m-opt")).find(function (b) { return nameOf(b) === NAME; })
        || Array.from(document.querySelectorAll("button")).find(function (b) { return (b.textContent || "").trim().startsWith(NAME); });
    };
    var row = rowOf();
    var q = null;
    if (!row) {
      q = Array.from(document.querySelectorAll("button")).find(function (b) { return !b.classList.contains("cz-7m-opt") && /quality/i.test(b.textContent || ""); });
      if (!q) return "wait";
      q.click();
      for (var i = 0; i < 10 && !(row = rowOf()); i++) await wait(100);
      if (!row) return "wait";
    }
    var tag = row.querySelector(".cz-7m-tag");
    if (row.disabled || (tag && /offline/i.test(tag.textContent || ""))) { if (q && rowOf()) q.click(); return "offline"; }
    if (row.getAttribute("aria-pressed") !== "true") row.click();
    if (q) { await wait(150); if (rowOf()) q.click(); }
    return "done";
  }
  var lastGesture = 0;
  function gesture() { lastGesture = Date.now(); }
  try {
    ["pointerdown", "pointerup", "touchend", "keydown"].forEach(function (n) { window.addEventListener(n, byHand, true); });
    window.addEventListener("pointerdown", gesture, true);
    window.addEventListener("touchstart", gesture, true);
    window.addEventListener("keydown", gesture, true);
    if (document.addEventListener) document.addEventListener("playing", function (e) {
      var v = e && e.target;
      if (!v || v.tagName !== "VIDEO") return;
      var d = sbUnmuteDecision({
        done: !!v.__sbUnmuted, guardMuted: v.__sbGuardMuted != null, muted: !!v.muted,
        volume: v.volume, duration: v.duration, connected: v.isConnected !== false,
        sinceGesture: Date.now() - lastGesture
      });
      if (d === "none" || d === "wait") return;
      v.__sbUnmuted = 1;
      if (d !== "unmute") return;
      try { v.muted = false; if (v.volume === 0) v.volume = 1; } catch (err) {}
      try {
        var jw = typeof window.jwplayer === "function" ? window.jwplayer() : null;
        if (jw && jw.getMute && jw.getMute()) jw.setMute(false);
        if (jw && jw.getVolume && jw.setVolume && jw.getVolume() === 0) jw.setVolume(100);
      } catch (err) {}
    }, true);
  } catch (err) {}
  /* Double tap jumps, triple tap zooms (N110, 11 Dec 2026). His words: "i feel it doesnt have the double tap
     feature", then "double tap enlarge the show and unlarge it so it conflicts with jump", then "make zoom triple
     tap". On a phone, in ANY server's player: two quick taps on the left third go back 10 s, on the right third
     forward 10 s; three quick taps anywhere go full screen or back (N112, his words: "the triple tap actually
     zoom in the player not full screen so fix that" - it used to switch fit / fill). The 2nd and 3rd taps never
     reach the server (its own double-tap zoom is what clashed). The jump waits 300 ms for a possible 3rd tap. The
     play / pause the server's own single tap may do is put back. TV boxes and the PC have no touch. */
  function sbSameSpot(prev, cur) {
    if (!prev || !cur) return false;
    return cur.t - prev.t <= 350 && Math.abs(cur.x - prev.x) <= 90 && Math.abs(cur.y - prev.y) <= 90;
  }
  function sbSide(cur) {
    if (!cur || !(cur.w > 0)) return 0;
    if (cur.x < cur.w / 3) return -10;
    if (cur.x > (cur.w * 2) / 3) return 10;
    return 0;
  }
  var tapLast = null, tapCount = 0, tapPaused = null, tapFire = 0;
  /* N112: triple tap = full screen in / out, the same way the server's own button does it (the frame asks for
     full screen inside the tap, so the WebView's native full screen takes it - the N109 path). */
  function tapFullscreen() {
    try {
      var d = document;
      var inFs = d.fullscreenElement || d.webkitFullscreenElement;
      if (inFs) {
        var ex = d.exitFullscreen || d.webkitExitFullscreen;
        if (ex) { var q = ex.call(d); if (q && q.catch) q.catch(function () {}); }
        return;
      }
      var el = d.documentElement;
      var rq = el.requestFullscreen || el.webkitRequestFullscreen;
      if (rq) { var r = rq.call(el); if (r && r.catch) r.catch(function () {}); }
    } catch (err) {}
  }
  var tapSum = 0, tapSumAt = 0, tapBubble = null, tapTimer = 0, tapOwnedAt = 0;
  function tapShow(text, side) {
    try {
      if (!tapBubble) {
        tapBubble = document.createElement("div");
        tapBubble.style.cssText = "position:fixed;top:50%;z-index:2147483647;pointer-events:none;" +
          "padding:14px 22px;border-radius:999px;background:rgba(0,0,0,.55);color:#fff;font:600 20px/1 system-ui,sans-serif;transition:opacity .25s";
      }
      (document.fullscreenElement || document.body || document.documentElement).appendChild(tapBubble);
      tapBubble.textContent = text;
      tapBubble.style.left = side > 0 ? "auto" : side < 0 ? "12%" : "50%";
      tapBubble.style.right = side > 0 ? "12%" : "auto";
      tapBubble.style.transform = side ? "translateY(-50%)" : "translate(-50%,-50%)";
      tapBubble.style.opacity = "1";
      clearTimeout(tapTimer);
      tapTimer = setTimeout(function () { tapBubble.style.opacity = "0"; }, 700);
    } catch (err) {}
  }
  function tapRestore(v, wasPaused) {
    try {
      if (wasPaused === false && v.paused) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
      else if (wasPaused === true && !v.paused) v.pause();
    } catch (err) {}
  }
  function tapRestoreSoon(v, was) {
    setTimeout(function () { tapRestore(v, was); }, 90);
    setTimeout(function () { tapRestore(v, was); }, 400);
  }
  function tapStop(e) {
    try { e.preventDefault(); e.stopImmediatePropagation(); } catch (err) {}
  }
  /* The 2nd / 3rd touch of a run, and the clicks the browser makes from them, are kept from the server. */
  function tapGuard(e) {
    var now = Date.now();
    /* Mouse events and clicks come AFTER our touchend: only the ones from a run we used are stopped. */
    if (/^(mouse|click|dblclick)/.test(e.type)) { if (now - tapOwnedAt < 600) tapStop(e); return; }
    var p = e.touches && e.touches[0] ? e.touches[0] : e.changedTouches && e.changedTouches[0] ? e.changedTouches[0] : e;
    if (p && typeof p.clientX === "number" && sbSameSpot(tapLast, { t: now, x: p.clientX, y: p.clientY })) tapStop(e);
  }
  try {
    if (window.addEventListener) {
      ["touchstart", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick"].forEach(function (n) {
        window.addEventListener(n, tapGuard, true);
      });
    }
    if (document.addEventListener) document.addEventListener("touchend", function (e) {
      var tch = e.changedTouches && e.changedTouches[0];
      if (!tch || (e.touches && e.touches.length)) return;
      var v = pick();
      if (!v) return;
      var cur = { t: Date.now(), x: tch.clientX, y: tch.clientY, w: window.innerWidth || 0 };
      if (!sbSameSpot(tapLast, cur)) { tapLast = cur; tapCount = 1; tapPaused = v.paused; return; }
      tapLast = cur;
      tapCount += 1;
      tapOwnedAt = cur.t;
      tapStop(e);
      clearTimeout(tapFire);
      var was = tapPaused;
      if (tapCount >= 3) {
        tapCount = 0;
        tapLast = null;
        tapFullscreen();
        tapRestoreSoon(v, was);
        return;
      }
      var step = sbSide(cur);
      tapFire = setTimeout(function () {
        if (step) {
          try { v.currentTime = Math.max(0, Math.min(v.currentTime + step, (v.duration || v.currentTime + step + 1) - 1)); } catch (err) {}
          tapSum = Date.now() - tapSumAt < 1500 && tapSum > 0 === step > 0 ? tapSum + step : step;
          tapSumAt = Date.now();
          tapShow((tapSum > 0 ? "+" : "−") + Math.abs(tapSum) + " s", step);
        }
        tapRestoreSoon(v, was);
      }, 300);
    }, true);
  } catch (err) {}
  window.addEventListener("message", function (e) {
    var m = e.data;
    if (!m || e.source !== window.parent) return;
    var seek = typeof m.__sbSeek === "number";
    var wantGrab = typeof m.__sbGrab === "number" && m.w > 0;
    var wantHide = !!m.__sbHide && typeof m.__sbHide === "object";
    /* TV remote (Fable #33, 20 Nov 2026): OK = play / pause, Left / Right = a relative seek. */
    var toggle = m.__sbToggle === 1;
    /* Play only plays, Pause only pauses (TV audit 27 Nov #14). */
    var setPlay = typeof m.__sbPlay === "boolean";
    var seekBy = typeof m.__sbSeekBy === "number";
    /* TV control bar (3 Dec 2026): sbCommand above. */
    var cmd = !!m.__sbCmd && typeof m.__sbCmd === "object";
    /* The server finder's inner-server pick (sbInnerPick above). Only a frame that did it answers. */
    var inner = typeof m.__sbInner === "string" && !!m.__sbInner;
    if (!seek && !wantGrab && !wantHide && !toggle && !setPlay && !seekBy && !cmd && !inner) return;
    if (inner) {
      var innerReq = m.req;
      sbInnerPick(m.__sbInner, document, function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); })
        .then(function (r) {
          if (r !== "done" && r !== "offline") return;
          try { window.top.postMessage({ __sbInnerPicked: innerReq, r: r }, "*"); } catch (err) {}
        }, function () {});
    }
    var v = pick();
    if (seekBy || (cmd && m.__sbCmd.op === "seek")) byHand();
    if (cmd) sbCommand(m.__sbCmd, v, jwNow(), hlsNow());
    if (seek && v) { try { v.currentTime = m.__sbSeek; } catch (err) {} }
    if (toggle && v) {
      try {
        if (v.paused) { var pp = v.play(); if (pp && pp.catch) pp.catch(function () {}); } else v.pause();
      } catch (err) {}
    }
    if (setPlay && v) {
      v.__sbPressed = 1;
      try {
        if (m.__sbPlay && v.paused) { var p2 = v.play(); if (p2 && p2.catch) p2.catch(function () {}); }
        else if (!m.__sbPlay && !v.paused) v.pause();
      } catch (err) {}
    }
    if (seekBy && v) {
      try {
        var to = v.currentTime + m.__sbSeekBy;
        v.currentTime = Math.max(0, Math.min(to, (v.duration || to) - 1));
      } catch (err) {}
    }
    if (wantGrab && v) grab(v, m);
    if (wantHide) hide(m.__sbHide);
    for (var i = 0; i < window.frames.length; i++) {
      try { window.frames[i].postMessage(m, "*"); } catch (err) {}
    }
  });
})();
