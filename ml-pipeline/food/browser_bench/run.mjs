// node run.mjs <playwright module path> <channel>
// Serves this folder on localhost, opens Chrome via Playwright, times CLIP q4 vs SigLIP q4 (3 alternating rounds).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const channel = process.argv[3] || "chrome";
const types = { ".html": "text/html", ".jpg": "image/jpeg" };
const server = http.createServer((req, res) => {
  const p = path.join(dir, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!p.startsWith(dir) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": types[path.extname(p)] || "application/octet-stream",
                       "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" });
  fs.createReadStream(p).pipe(res);
}).listen(8765);

const browser = await chromium.launch({ channel, headless: true, args: ["--enable-unsafe-webgpu","--enable-features=Vulkan"] });
const ctx = await browser.newContext();                 // one context = shared HTTP cache (model downloaded once)
const page = await ctx.newPage();
const out = [];
const device = process.argv[4] || "wasm";
for (let round = 0; round < 3; round++) {
  for (const enc of round % 2 ? ["siglip", "clip"] : ["clip", "siglip"]) {
    await page.goto(`http://localhost:8765/auto.html?enc=${enc}&dtype=q4&device=${device}&n=30`);
    await page.waitForFunction(() => window.RESULT, null, { timeout: 600000, polling: 500 });
    const r = await page.evaluate(() => window.RESULT);
    if (r.error) { console.log(enc, "ERROR", r.error); continue; }
    const s = [...r.times].sort((a, b) => a - b);
    const med = s[Math.floor(s.length / 2)], p90 = s[Math.floor(s.length * 0.9)];
    out.push({ round, ...r, median: med, p90, mean: r.times.reduce((a, b) => a + b, 0) / r.times.length });
    console.log(`round ${round} ${enc} q4 ${device}: load ${(r.loadMs / 1000).toFixed(1)} s, median ${med.toFixed(1)} ms, p90 ${p90.toFixed(1)} ms (n=${r.times.length}, cores ${r.cores})`);
  }
}
fs.writeFileSync(path.join(dir, `result_${device}.json`), JSON.stringify(out, null, 1));
await browser.close(); server.close();
