// Plays a film and an episode on every direct server of StreamBERT, muted and out of sight, and writes what happened.
//   electron check.js results.json [--group=0/3]   the servers are split over several of these, run at the same time
// list.json, blocked.json and app/ are copied from the app (its servers, its block list, its player helpers).
const { app, BrowserWindow, session } = require("electron");
const fs = require("fs");
const http = require("http");
const path = require("path");

const [out, only, kinds] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
app.setPath("userData", path.join(__dirname, "health-profile", path.basename(out || "x", ".json")));
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
app.commandLine.appendSwitch("mute-audio");
if (process.platform === "linux") app.disableHardwareAcceleration();
const read = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, f), "utf8"));
const [part, parts] = (process.argv.find((a) => a.startsWith("--group="))?.slice(8) || "0/1").split("/").map(Number);
const LIST = read("list.json").filter((_, i) => i % parts === part);
const BLOCKED = read("blocked.json");
const tweaks = require("./app/siteTweaks.js");
const LIMIT = 40000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FIND = `(() => { const v = [...document.querySelectorAll('video')].sort((a, b) => (b.duration || 0) - (a.duration || 0))[0];
  return { v: v ? [v.currentTime, v.duration || 0, v.paused, v.videoWidth, v.videoHeight, v.readyState] : null, text: (document.body?.innerText || '').replace(/\\s+/g, ' ').slice(0, 160) }; })()`;

let port = 0;
const page = http.createServer((q, r) => {
  r.setHeader("content-type", "text/html");
  r.end(`<body style="margin:0;background:#000"><iframe src="${(new URL(q.url, "http://x").searchParams.get("u") || "").replace(/"/g, "&quot;")}" style="border:0;width:100vw;height:100vh" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen></iframe>`);
});

async function look(win) {
  const got = [];
  for (const f of win.webContents.mainFrame.framesInSubtree) {
    try {
      const r = await Promise.race([f.executeJavaScript(FIND), sleep(2500).then(() => null)]);
      if (r) got.push({ url: f.url.slice(0, 90), ...r });
    } catch {}
  }
  return got;
}

async function one(s, kind, url) {
  const res = { id: s.id, kind, url, popups: [], jumps: [], hosts: {}, status: null };
  const ses = session.fromPartition("health-" + s.id + kind + Date.now());
  ses.setUserAgent(ses.getUserAgent().replace(/ (streambert[\w-]*|Electron)\/\S+/gi, ""));
  const host = (u) => { try { return new URL(u).hostname; } catch { return "?"; } };
  ses.webRequest.onBeforeRequest({ urls: BLOCKED }, (_, cb) => { res.blocked = (res.blocked || 0) + 1; cb({ cancel: true }); });
  const page1 = (d) => res.status === null && /Frame$/.test(d.resourceType) && host(d.url) === host(url);
  ses.webRequest.onCompleted((d) => {
    const h = host(d.url);
    res.hosts[h] = (res.hosts[h] || 0) + 1;
    if (page1(d)) res.status = d.statusCode;
  });
  ses.webRequest.onErrorOccurred((d) => { if (page1(d)) res.status = d.error; });
  const win = new BrowserWindow({ show: false, width: 1100, height: 640, webPreferences: { session: ses, backgroundThrottling: false, offscreen: true } });
  win.webContents.setAudioMuted(true);
  tweaks.attach(win.webContents);
  const deny = (c) => c.setWindowOpenHandler((d) => { res.popups.push(d.url.slice(0, 120)); return { action: "deny" }; });
  deny(win.webContents);
  win.webContents.on("will-navigate", (e, u) => { if (new URL(String(u || e.url)).hostname === new URL(url).hostname) return; res.jumps.push(String(u || e.url).slice(0, 120)); e.preventDefault(); });
  const t0 = Date.now();
  // --direct: the player page itself, as the app opens every server that does not insist on a frame (src/utils/frameWrap.js)
  win.loadURL((process.argv.includes("--direct") || (!process.argv.includes("--framed") && !/vidbolt\.xyz|videasy\.to|vidly\.pro/.test(url))) ? url : `http://127.0.0.1:${port}/?u=${encodeURIComponent(url)}`).catch(() => {});
  let first = null, presses = 0, last = [];
  while (Date.now() - t0 < LIMIT) {
    await sleep(2000);
    last = await look(win);
    const v = last.filter((x) => x.v && x.v[1] > 60).sort((a, b) => b.v[1] - a.v[1])[0]; // a real film or episode, not a loop of an ad
    if (v && v.v[0] > 0.2) {
      if (first && v.v[0] > first.t + 0.8) { res.ok = true; res.secs = Math.round((first.at - t0) / 1000); res.minutes = Math.round(v.v[1] / 60); res.size = v.v[3] + "x" + v.v[4]; break; }
      if (!first) first = { t: v.v[0], at: Date.now() };
    } else if (presses < 4 && Date.now() - t0 > 9000 + presses * 8000) {
      presses++;
      if (presses === 2) { // the press did nothing: ask the player itself, as the app does
        for (const f of win.webContents.mainFrame.framesInSubtree) f.executeJavaScript("(() => { const v = document.querySelector('video'); if (v && v.paused) v.play().catch(() => {}); })()", true).catch(() => {});
        continue;
      }
      for (const type of ["mouseDown", "mouseUp"]) win.webContents.sendInputEvent({ type, x: 550, y: 320, button: "left", clickCount: 1 });
    }
  }
  res.presses = presses;
  if (!res.ok) res.seen = last.map((x) => [x.url, x.v, x.text]).slice(0, 4);
  else { // two more presses on the picture while it plays: that is when ads open
    for (let i = 0; i < 2; i++) { for (const type of ["mouseDown", "mouseUp"]) win.webContents.sendInputEvent({ type, x: 550, y: 200, button: "left", clickCount: 1 }); await sleep(1200); }
  }
  win.destroy();
  await ses.clearStorageData().catch(() => {});
  return res;
}

app.on("window-all-closed", () => {});
app.whenReady().then(async () => {
  await new Promise((r) => page.listen(0, "127.0.0.1", r));
  port = page.address().port;
  const all = [];
  for (const s of LIST) {
    if (only && only !== "all" && !only.split(",").includes(s.id)) continue;
    for (const [kind, url] of Object.entries(s.urls)) {
      if (kinds && !kinds.split(",").includes(kind)) continue;
      const r = await one(s, kind, url);
      all.push(r);
      fs.writeFileSync(out, JSON.stringify(all, null, 1));
      console.log((r.ok ? "PLAYS " : "silent ") + s.id.padEnd(12) + kind.padEnd(6) + (r.ok ? `${r.secs}s ${r.size} ${r.minutes} min` : `status ${r.status} ${JSON.stringify(r.seen).slice(0, 330)}`) + ` | presses ${r.presses} | blocked ${r.blocked || 0} | pop-ups ${r.popups.length} ${[...new Set(r.popups.map((p) => p.split("/")[2]))].join(" ")} | jumps ${r.jumps.length}`);
    }
  }
  app.exit(0);
});
