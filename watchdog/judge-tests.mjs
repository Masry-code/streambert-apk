import assert from "node:assert/strict";
import { judge } from "./judge.mjs";
import { due } from "./due.mjs";

let n = 0;
const is = (got, want, why) => { assert.deepEqual(got, want, why); n++; };
const day = (d) => new Date(Date.UTC(2026, 11, 1) + d * 24 * 3600 * 1000).toISOString();
const run = (o) => Object.entries(o).map(([id, ok]) => ({ id, ok: ok === 1, status: ok > 1 ? ok : 200 }));
const good = { a: 1, b: 1, c: 1, d: 1 };

// the laptop: two missed runs after it did play
let s = judge(null, run({ ...good, x: 1, y: 0 }), [], day(0));
is(s.down, [], "first run");
s = judge(s, run({ ...good, x: 0, y: 0 }), [], day(1));
is(s.down, [], "one miss is not dead");
s = judge(s, run({ ...good, x: 0, y: 0 }), [], day(2));
is(s.down, ["x"], "two misses after it did play: dead; y never played here: unknown");
is(judge(s, run({ ...good, x: 0, y: 0 }), ["y"], day(3)).down, ["x", "y"], "its name is gone: dead");
is(judge(s, run({ a: 0, b: 0, c: 0, d: 0, x: 1 }), [], day(3)).down, ["x"], "a broken run changes nothing");
is(judge(s, run({ ...good, x: 1, y: 0 }), [], day(3)).down, [], "it plays again: back");
is(judge(null, [{ id: "a", ok: false }, { id: "a", ok: true }, ...run({ b: 1, c: 1, d: 1 })], [], day(0)).places.laptop.state.a.missed, 0, "a film or an episode is enough");

// GitHub: four missed runs, and a refusal is not a miss
let g = judge(null, run({ ...good, x: 1, r: 1 }), [], day(0), "github");
for (let i = 1; i <= 3; i++) g = judge(g, run({ ...good, x: 0, r: 403 }), [], day(i / 2), "github");
is(g.down, [], "three misses in a data centre are not enough");
g = judge(g, run({ ...good, x: 0, r: 403 }), [], day(2), "github");
is(g.down, ["x"], "the fourth is; r only refuses data centres and stays");
is(judge(judge(null, run({ ...good, z: 0 }), ["z"], day(0), "github"), run({ ...good, z: 0 }), ["z"], day(0.5), "github").down, ["z"], "no name twice: dead, even if it never played there");

// only four servers play on GitHub: one of them dying is news, not a broken run; three of them silent is a broken run
let four = judge(null, run({ ...good, w: 403 }), [], day(0), "github");
for (let i = 1; i <= 4; i++) four = judge(four, run({ ...good, d: 0, w: 403 }), [], day(i / 2), "github");
is(four.down, ["d"], "one of the four is dead");
is(judge(four, run({ a: 1, b: 0, c: 0, d: 0, w: 403 }), [], day(3), "github").note.length > 0, true, "three silent at once: a broken run");

// two places
is(judge(g, run({ ...good, x: 1, r: 1 }), [], day(2.1)).down, [], "it plays on the laptop: GitHub is only refused");
let two = judge(g, run({ ...good, x: 1, r: 1 }), [], day(2.1));
two = judge(two, run({ ...good, x: 0, r: 1 }), [], day(5), "github");
is(two.down, ["x"], "the laptop's word is older than two days: GitHub counts again");
is(judge(s, run({ ...good, x: 1 }), [], day(3), "github").down, [], "dead for the laptop, plays on GitHub: alive");
is(judge(s, run({ ...good }), [], day(20), "github").down, [], "a two week old opinion no longer counts");
// the file as 1.1.125 wrote it, before there were places
is(judge({ at: day(0), down: ["x"], state: { x: { played: day(0), missed: 2 } } }, run(good), [], day(1), "github").down, ["x"], "the old file is the laptop's");
is(Array.isArray(g.down) && Date.parse(g.at) > 0, true, "what the apps read is still there");
// when a scheduled run has work to do
const last = (at) => ({ at: day(5), places: { github: { at }, laptop: { at: day(5) } } });
const T = Date.parse(day(5));
is(due(last(day(5)), "github", "schedule", T + 8.9 * 3600e3), "no", "checked under 9 hours ago");
is(due(last(day(5)), "github", "schedule", T + 9 * 3600e3), "yes", "9 hours ago");
is(due(last(day(5)), "github", "workflow_dispatch", T + 60e3), "yes", "by hand: always");
is(due(last(day(4)), "github", "schedule", T + 60e3), "yes", "a check on the laptop does not count for GitHub");
is(due(null, "github", "schedule", T), "yes", "no list to read");
is(due(last("junk"), "github", "schedule", T), "yes", "a time that is no time");
is(due(last(day(9)), "github", "schedule", T), "yes", "a time in the future does not stop it for ever");
console.log(`judge: ${n} passed`);
