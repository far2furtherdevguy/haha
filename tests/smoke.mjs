// open the real game in a phone-sized browser, click through it, fail on any error
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { chromium } from "playwright";

const types = { ".html": "text/html", ".js": "text/javascript" };
const server = createServer(async (req, res) => {
  const path = join("www", req.url === "/" ? "index.html" : req.url.split("?")[0]);
  try { res.writeHead(200, { "content-type": types[extname(path)] || "application/octet-stream" }); res.end(await readFile(path)); }
  catch { res.statusCode = 404; res.end(); }
}).listen(8123);
await mkdir("shots", { recursive: true });
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 915, height: 412 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const shot = async (name, wait = 1500) => { await page.waitForTimeout(wait); await page.screenshot({ path: `shots/${name}.png` }); };
const click = (text) => page.getByRole("button", { name: text, exact: true }).click();
try {
  await page.goto("http://localhost:8123/");
  await shot("menu");
  await click("GARAGE"); await shot("garage"); await click("BACK");
  await click("QUICK RACE"); await click("START");
  await shot("race_start", 3000);
  await page.keyboard.down("ArrowUp");
  await shot("race_driving", 12000);
  await page.keyboard.press("KeyC"); await shot("race_far");
} finally {
  if (await page.locator("#fatal").count()) errors.push(await page.locator("#fatal").innerText());
  await browser.close();
  server.close();
}
if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
console.log("smoke test OK");
