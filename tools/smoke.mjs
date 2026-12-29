// Smoke test for the built site: `npm run build && npm run test:smoke`.
// Serves dist/ with vite preview, opens it in headless Chrome and checks what a visitor would see:
// nothing throws, the loader clears, and the wheel carries the scene from orbit to the closing frame.
// WebGL runs in software (SwiftShader), so it is slow; every wait below is an upper bound that ends
// as soon as its condition holds, and nothing asserts how long a step took.
//
// Uses the installed Google Chrome (GitHub's runners have it). CHROME_PATH picks another Chromium.
import { mkdir, writeFile } from "node:fs/promises";
import { preview } from "vite";
import { chromium } from "playwright-core";

const WAIT = 5 * 60_000;                 // per step
const OUT = "smoke-output";              // screenshots, uploaded by CI
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];

const server = await preview({ preview: { host: "127.0.0.1", port: 4173, strictPort: true } });
const origin = "http://127.0.0.1:4173";
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }),
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
// Small, to keep software rendering quick, but wide enough for the desktop layout.
const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
page.setDefaultTimeout(WAIT);

// Fonts and the vote tallies come from other hosts: leave them out, so their outages can't fail a pull
// request and a test never reaches the live database.
await page.route((url) => url.origin !== origin && /^https?:$/.test(url.protocol), (route) => route.abort());

page.on("pageerror", (e) => problems.push(`Uncaught error: ${e.stack || e.message}`));
page.on("crash", () => problems.push("The page crashed"));
page.on("console", (m) => {
  if (m.type() !== "error") return;
  const from = m.location().url;
  if (/^https?:/.test(from) && !from.startsWith(origin)) return;   // the hosts left out above
  problems.push(`Console error: ${m.text()}`);
});
// vite preview answers a missing file with index.html and a 200, so look for that as well as for 4xx.
page.on("response", (r) => {
  if (!r.url().startsWith(origin) || r.request().resourceType() === "document") return;
  const html = (r.headers()["content-type"] || "").includes("text/html");
  if (r.status() >= 400 || html) problems.push(`Missing file: ${r.url()}`);
});

function check() {
  if (problems.length) throw new Error(problems.join("\n"));
}
// Polls until fn() is truthy, stopping at once if the page has reported a problem.
async function until(what, fn) {
  const end = Date.now() + WAIT;
  for (;;) {
    check();
    if (await fn()) break;
    if (Date.now() > end) throw new Error(`Timed out waiting until ${what}`);
    await sleep(500);
  }
  check();
  console.log(`ok  ${what}`);
}

// Anything on screen that still says "Loading", or the loader itself, whatever hides it in the end.
const loadingShown = () => page.evaluate(() => {
  const seen = (el) => {
    if (!el.getClientRects().length || getComputedStyle(el).visibility !== "visible") return false;
    for (let e = el; e; e = e.parentElement) if (Number(getComputedStyle(e).opacity) < 0.02) return false;
    return true;
  };
  const text = [...document.body.querySelectorAll("*")].filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && /^\s*loading/i.test(n.data)));
  return [document.getElementById("loader"), ...text].some((el) => el && seen(el));
});

// The canvas alone, without the page's text and veils: a 32x20 thumbnail of its pixels.
async function scene(name) {
  const png = await page.screenshot({ style: "body > :not(canvas) { visibility: hidden !important; } body > :not(canvas) * { visibility: hidden !important; }" });
  await writeFile(`${OUT}/${name}.png`, png);
  return page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = Object.assign(document.createElement("canvas"), { width: 32, height: 20 }).getContext("2d");
    c.drawImage(img, 0, 0, 32, 20);
    return [...c.getImageData(0, 0, 32, 20).data].filter((_, i) => i % 4 < 3);
  }, `data:image/png;base64,${png.toString("base64")}`);
}
const difference = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;   // 0-255
const contrast = (a) => a.reduce((m, v) => Math.max(m, v), 0) - a.reduce((m, v) => Math.min(m, v), 255);

// Turns the wheel, as a visitor would, until the page is this many screens down. Counted in screens, not
// as a share of the page, because the page is shorter until the descent has loaded.
const wheelTo = (what, screens) => until(what, async () => {
  if (await page.evaluate(() => scrollY / innerHeight) >= screens) return true;
  await page.mouse.wheel(0, 300);
  return false;
});

let failed = false;
try {
  await mkdir(OUT, { recursive: true });
  await page.goto(origin, { waitUntil: "domcontentloaded" });
  await page.mouse.move(400, 250);
  await until("the loader clears", async () => !(await loadingShown()));

  const views = [["orbit", await scene("1-orbit")]];
  await wheelTo("scrolling reaches Austin", 3.6);
  views.push(["Austin", await scene("2-austin")]);
  await wheelTo("scrolling reaches the end", 7.9);
  views.push(["the end", await scene("3-end")]);

  for (const [name, pixels] of views) {
    console.log(`    ${name}: contrast ${contrast(pixels)}`);
    if (contrast(pixels) < 20) throw new Error(`The scene is blank at ${name}`);
  }
  for (let i = 1; i < views.length; i++) {
    const d = difference(views[i - 1][1], views[i][1]);
    console.log(`    ${views[i - 1][0]} to ${views[i][0]}: difference ${d.toFixed(1)}`);
    if (d < 15) throw new Error(`Scrolling from ${views[i - 1][0]} to ${views[i][0]} did not move the scene`);
  }
  console.log("ok  the scene moves with the scroll");
  check();
} catch (e) {
  failed = true;
  console.error(`FAILED  ${e.message}`);
  await page.screenshot({ path: `${OUT}/failure.png`, timeout: 60_000 }).catch(() => {});
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
process.exit(failed ? 1 : 0);
