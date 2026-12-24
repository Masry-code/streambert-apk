// Is a server check due? "no" only for a scheduled run while the last check from this place is fresh; anything unclear = "yes".
//   node due.mjs <servers.json> <place> <event>
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const FRESH_HOURS = 9;

export function due(list, place, event, now = Date.now()) {
  if (event !== "schedule") return "yes"; // started by hand
  const at = Date.parse(list?.places?.[place]?.at);
  const age = now - at;
  return age >= 0 && age < FRESH_HOURS * 3600 * 1000 ? "no" : "yes";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let list = null;
  try { list = JSON.parse(readFileSync(process.argv[2], "utf8")); } catch {}
  console.log(due(list, process.argv[3], process.argv[4]));
}
