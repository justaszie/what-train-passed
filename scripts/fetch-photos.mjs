// Optional. Copies every photo from Wikimedia Commons into photos/ and switches the game to use them,
// so your site no longer depends on Wikimedia being up. Needs Node 18 or newer:
//
//   node scripts/fetch-photos.mjs
//
// Safe to stop and run again: it skips photos it already has. The photos come to about 250 MB.
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const TRAINS = vm.runInNewContext((await readFile(new URL("js/trains.js", root), "utf8")) + "\nTRAINS;");
const HEADERS = { "User-Agent": "what-just-passed/1.0 (train guessing game; one-off photo download)" };  // Wikimedia asks scripts to say who they are
const PAUSE = Number(process.env.PAUSE_MS ?? 400);
const wait = ms => new Promise(done => setTimeout(done, ms));

async function download(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { headers: HEADERS });
      if (res.ok && res.headers.get("content-type")?.startsWith("image/")) return Buffer.from(await res.arrayBuffer());
      if (i === tries || ![429, 500, 502, 503].includes(res.status)) throw new Error("HTTP " + res.status);
      await wait((Number(res.headers.get("retry-after")) || 5 * i) * 1000);
    } catch (e) { if (i === tries || e.message.startsWith("HTTP")) throw e; await wait(2000 * i); }
  }
}

await mkdir(new URL("photos/", root), { recursive: true });
const jobs = TRAINS.flatMap(t => t.photos.map((p, n) => ({ url: p[0], name: `${t.id}-${n}.jpg` })));
const failed = [];
for (const [i, job] of jobs.entries()) {
  const file = new URL("photos/" + job.name, root);
  if (await access(file).then(() => true, () => false)) continue;
  try { await writeFile(file, await download(job.url)); console.log(`${i + 1}/${jobs.length} ${job.name}`); }
  catch (e) { failed.push(job); console.error(`${job.name} failed: ${e.message}\n  ${job.url}`); }
  await wait(PAUSE);
}

if (failed.length) {
  console.error(`\n${failed.length} photos are missing, so the game still loads from Wikimedia. Run this again to retry them.`);
  process.exitCode = 1;
} else {
  const config = new URL("config.js", root), text = await readFile(config, "utf8");
  await writeFile(config, text.replace(/PHOTO_SOURCE = "\w+"/, 'PHOTO_SOURCE = "local"'));
  console.log("\nAll photos saved. The game now uses the copies in photos/.");
}
