// results.json + the last servers.json -> the new servers.json, which every StreamBERT app reads.
//   node judge.mjs results.json old.json new.json [github]
// Two places check: a job on GitHub twice a day, and the laptop at every release. Each keeps its own count, because a
// server may refuse a data centre and still play at home.
import dns from "node:dns/promises";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const DAY = 24 * 3600 * 1000;
const REFUSED = [401, 403, 429, 451, 503]; // "not from here": says nothing about people at home

/**
 * One place calls a server dead when it played nothing several runs in a row (laptop 2, GitHub 4) after it did play there,
 * or when its name no longer exists (2 runs). It is hidden for everybody unless the other place saw it play in the last two
 * days. A run in which most of the servers that do play there are silent is a broken run and changes nothing.
 * First run on GitHub, 24 Dec 2026: VidBolt, VidFast, Cinezo and Vidrift play there; the others refuse its computers.
 */
export function judge(old, runs, gone, now, where = "laptop") {
  const places = structuredClone(old?.places || (old?.state ? { laptop: { at: old.at, state: old.state, down: old.down || [] } } : {}));
  const me = (places[where] ||= { at: now, state: {}, down: [] });
  const ids = [...new Set(runs.map((r) => r.id))];
  const plays = (id) => runs.some((r) => r.id === id && r.ok);
  const refused = (id) => where === "github" && runs.filter((r) => r.id === id).every((r) => REFUSED.includes(r.status));
  const known = ids.filter((id) => me.state[id]?.played && !me.down.includes(id));
  const good = ids.filter(plays).length >= (known.length ? Math.max(2, Math.ceil(known.length / 2)) : 3);
  if (good) {
    for (const id of ids) {
      const s = (me.state[id] ||= { played: null, missed: 0 });
      if (plays(id)) Object.assign(s, { played: now, missed: 0 });
      else if (!refused(id) || gone.includes(id)) s.missed++;
    }
    const runsNeeded = where === "github" ? 4 : 2;
    me.at = now;
    me.down = ids.filter((id) => {
      const s = me.state[id];
      return gone.includes(id) ? s.missed >= 2 : s.missed >= runsNeeded && !!s.played;
    });
  }
  const t = Date.parse(now);
  const fresh = Object.values(places).filter((p) => t - Date.parse(p.at) < 14 * DAY);
  const alive = (id) => fresh.some((p) => !p.down.includes(id) && t - Date.parse(p.state[id]?.played) < 2 * DAY);
  const down = [...new Set(fresh.flatMap((p) => p.down))].filter((id) => !alive(id)).sort();
  return { at: now, down, note: good ? "" : `${where}: too few servers played in this run, nothing changed`, places };
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const [, , a, b, c, where] = process.argv;
  const read = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
  // a folder: every results-*.json in it
  const files = fs.statSync(a).isDirectory() ? fs.readdirSync(a).filter((f) => /^results.*\.json$/.test(f)).map((f) => a + "/" + f) : [a];
  const runs = files.flatMap((f) => read(f) || []);
  const gone = [];
  for (const r of runs) {
    if (r.ok || gone.includes(r.id)) continue;
    const host = new URL(r.url).hostname;
    let dead = 0;
    for (const server of ["1.1.1.1", "8.8.8.8", "9.9.9.9"]) {
      const res = new dns.Resolver({ timeout: 4000, tries: 2 });
      res.setServers([server]);
      try { await res.resolve4(host); } catch (e) { if (["ENOTFOUND", "ESERVFAIL", "ENODATA"].includes(e.code)) dead++; }
    }
    if (dead === 3) gone.push(r.id);
  }
  const out = judge(read(b), runs, gone, new Date().toISOString(), where || "laptop");
  fs.writeFileSync(c, JSON.stringify(out, null, 1) + "\n");
  console.log("dead:", out.down.join(", ") || "none", "| no name:", gone.join(", ") || "none", "|", out.note);
}
