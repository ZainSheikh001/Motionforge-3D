// node run_detector.mjs <playwright-core index.mjs> <served dir> <model.onnx in that dir> [channel]
// The served dir holds detector.html (copied from here), the ONNX model and img/img_00..29.jpg (test images,
// never committed). Times WASM and WebGPU, 3 rounds each, and writes detector_timing.json into the served dir.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [pw, dir, model, channel = "chrome"] = process.argv.slice(2);
const { chromium } = await import(pathToFileURL(pw).href);
const types = { ".html": "text/html", ".jpg": "image/jpeg", ".onnx": "application/octet-stream" };
const server = http.createServer((req, res) => {
  const p = path.join(dir, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!p.startsWith(path.resolve(dir)) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": types[path.extname(p)] || "application/octet-stream",
                       "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" });
  fs.createReadStream(p).pipe(res);
}).listen(8766);

const browser = await chromium.launch({ channel, headless: true, args: ["--enable-unsafe-webgpu", "--enable-features=Vulkan"] });
const page = await (await browser.newContext()).newPage();
const out = {};
for (const device of ["wasm", "webgpu"]) {
  const rounds = [];
  for (let round = 0; round < 3; round++) {
    await page.goto(`http://localhost:8766/detector.html?model=${encodeURIComponent(model)}&device=${device}&n=30`);
    await page.waitForFunction(() => window.RESULT, null, { timeout: 600000, polling: 500 });
    const r = await page.evaluate(() => window.RESULT);
    if (r.error) { console.log(device, "ERROR", r.error); break; }
    const s = [...r.times].sort((a, b) => a - b), med = s[Math.floor(s.length / 2)], p90 = s[Math.floor(s.length * 0.9)];
    const pre = [...r.pre].sort((a, b) => a - b)[Math.floor(r.pre.length / 2)];
    rounds.push({ median: med, p90, pre_median: pre, loadMs: r.loadMs, cores: r.cores, ua: r.ua });
    console.log(`${device} round ${round}: load ${(r.loadMs / 1000).toFixed(2)} s, median ${med.toFixed(1)} ms (preprocess ${pre.toFixed(1)}), p90 ${p90.toFixed(1)} ms`);
  }
  if (rounds.length) {
    const meds = rounds.map((x) => x.median).sort((a, b) => a - b);
    out[device] = { rounds, median_ms: +meds[1 % meds.length].toFixed(1), p90_ms: +Math.max(...rounds.map((x) => x.p90)).toFixed(1),
                    first_load_s: +(rounds[0].loadMs / 1000).toFixed(2) };
  } else out[device] = { error: "failed" };
}
out.model = model; out.model_mb = +(fs.statSync(path.join(dir, model)).size / 1e6).toFixed(1);
out.setup = "30 desi_test images, letterbox 640 + inference, outputs read back to the CPU; 3 warm-ups not timed; median of 3 rounds; headless Chrome via Playwright 1.48.2, onnxruntime-web 1.20.1";
fs.writeFileSync(path.join(dir, "detector_timing.json"), JSON.stringify(out, null, 1));
await browser.close(); server.close();
