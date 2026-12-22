/* node image/tests/page.cjs [folder for pictures]     needs playwright and its Chromium
   Uses the app like a person: opens, draws, selects, adjusts, saves, and reads the files again. Nothing is written into the app's folder. */
const { chromium } = require("playwright"), { spawn } = require("child_process"), fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert");
const APP = path.resolve(__dirname, ".."), ROOM = fs.mkdtempSync(path.join(os.tmpdir(), "ahhbode-")), PICS = process.argv[2], PORT = 8431;
const code = `import sys; sys.path.insert(0, sys.argv[1]); import server, pathlib\nroom = pathlib.Path(sys.argv[2]); server.PROJECTS, server.FINISHED = room / "projects", room / "finished"\nserver.ThreadingHTTPServer(("127.0.0.1", ${PORT}), server.Handler).serve_forever()`;
const helper = spawn(process.platform === "win32" ? "python" : "python3", ["-B", "-c", code, APP, ROOM], { stdio: "inherit" });
const checks = [], check = (name, work) => checks.push([name, work]);
let page, errors = [];

/* ---------- small helpers ---------- */
const near = (got, want, by = 6, note = "") => assert(got.every((v, i) => Math.abs(v - want[i]) <= by), `${note} got ${got}, wanted ${want}`);
const color = (x, y) => page.evaluate(([x, y]) => [...ahhbode.picture({ ...ahhbode.state.doc, mode: "rgb" }).getContext("2d").getImageData(x, y, 1, 1).data], [x, y]);
const at = (x, y) => page.evaluate(([x, y]) => { const r = document.getElementById("over").getBoundingClientRect(), v = ahhbode.view; return [r.left + x * v.zoom + v.x, r.top + y * v.zoom + v.y]; }, [x, y]);
async function drag(...points) { await page.mouse.move(...await at(...points[0])); await page.mouse.down(); for (const p of points.slice(1)) await page.mouse.move(...await at(...p), { steps: 8 }); await page.mouse.up(); await calm(); }
async function click(x, y, more) { await page.mouse.click(...await at(x, y), more); await calm(); }
const calm = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => setTimeout(done, 30))));
const tool = async id => { await page.click(`[data-tool=${id}]`); await calm(); };
const set = (id, values) => page.evaluate(([id, values]) => { Object.assign(ahhbode.settings[id], values); ahhbode.use(id); }, [id, values]);
const pane = name => page.locator("#properties").getByRole("button", { name, exact: true });
const slide = async (label, value) => { const box = page.locator("#properties, dialog[open]").getByLabel(label + ", number", { exact: true }); await box.fill(String(value)); await box.press("Enter"); await box.blur(); await calm(); };
const names = () => page.evaluate(() => ahhbode.state.doc.layers.map(n => n.name));
const saved = () => page.waitForFunction(() => document.getElementById("saved").textContent === "Saved", null, { timeout: 20000 });
const shot = name => PICS && page.screenshot({ path: path.join(PICS, name + ".png") });
/** A picture with a red, a green, and a blue field, and a grey one. */
const FIELDS = `(() => { const c = document.createElement("canvas"); c.width = 400; c.height = 300; const d = c.getContext("2d"); [["#c83232", 0, 0], ["#32b450", 200, 0], ["#3250c8", 0, 150], ["#808080", 200, 150]].forEach(([f, x, y]) => { d.fillStyle = f; d.fillRect(x, y, 200, 150); }); return c; })()`;
async function open() { await page.evaluate(`(async () => { const b = await new Promise(r => ${FIELDS}.toBlob(r)); await ahhbode.take([new File([b], "Fields.png", { type: "image/png" })]); })()`); await calm(); }
async function finish(kind, colors) {
  await page.click("#export"); const box = page.locator("dialog"); await box.getByRole("button", { name: kind, exact: true }).click(); if (colors) await box.getByRole("button", { name: colors, exact: true }).click();
  const before = new Set(fs.existsSync(ROOM + "/finished") ? fs.readdirSync(ROOM + "/finished") : []); await box.getByRole("button", { name: "Save to Finished images" }).click(); 
  for (let i = 0; i < 300; i++) { const made = fs.existsSync(ROOM + "/finished") && fs.readdirSync(ROOM + "/finished").find(f => !before.has(f) && !f.endsWith(".part")); if (made) return path.join(ROOM, "finished", made); await page.waitForTimeout(100); }
  throw new Error("no file was made");
}
const reopen = async file => { await page.evaluate(async ([name, text]) => { const raw = Uint8Array.from(atob(text), c => c.charCodeAt(0)); window.opened = ahhbode.take([new File([raw], name)]); }, [path.basename(file), fs.readFileSync(file).toString("base64")]); await calm(); };

/* ---------- what is tried ---------- */
check("opens a picture and keeps it by itself", async () => { await open(); near(await color(50, 50), [200, 50, 50, 255]); await saved(); assert(fs.readdirSync(ROOM + "/projects").length === 1); });
check("brush, undo, redo", async () => {
  await page.keyboard.press("b"); await set("brush", { size: 40, soft: 0, opacity: 100 }); await page.evaluate(() => { ahhbode.state.color = "#000000"; });
  await drag([40, 40], [160, 40]); near(await color(100, 40), [0, 0, 0, 255]); near(await color(100, 75), [200, 50, 50, 255]);
  await page.keyboard.press("Control+z"); near(await color(100, 40), [200, 50, 50, 255]); await page.keyboard.press("Control+Shift+z"); near(await color(100, 40), [0, 0, 0, 255]); await page.keyboard.press("Control+z");
});
check("magic wand and erase", async () => {
  await tool("wand"); await click(300, 60); await page.keyboard.press("Delete"); await calm(); assert.equal((await color(300, 60))[3], 0); near(await color(100, 60), [200, 50, 50, 255]); assert.equal((await color(300, 200))[3], 255);
  await shot("wand"); await page.keyboard.press("Control+d"); await page.keyboard.press("Control+z"); await page.keyboard.press("Control+z"); await page.keyboard.press("Control+d");
});
check("eraser, blur brush, dodge and burn", async () => {
  await open(); await set("eraser", { size: 40, soft: 0 }); await drag([50, 250], [120, 250]); assert((await color(80, 250))[3] < 5);
  await set("blur", { size: 80, strength: 100, soft: 0 }); await drag([200, 40], [200, 110]); const mixed = await color(199, 75); assert(mixed[1] > 65 && mixed[1] < 170, `blur ${mixed}`);
  await set("tone", { kind: "burn", range: "midtones", size: 60, soft: 0, strength: 60 }); await drag([260, 220], [320, 220]); const burned = await color(290, 220); assert(burned[0] < 110, `burn ${burned}`);
  await set("tone", { kind: "dodge" }); await drag([340, 260], [380, 260]); const dodged = await color(360, 260); assert(dodged[0] > 145, `dodge ${dodged}`); await shot("tones");
});
check("clone stamp", async () => { await open(); await set("clone", { size: 40, soft: 0, opacity: 100 }); await page.keyboard.down("Alt"); await click(300, 75); await page.keyboard.up("Alt"); await drag([100, 75], [110, 75]); near(await color(100, 75), [50, 180, 80, 255]); });
check("selection keeps the brush inside", async () => {
  await open(); await set("marquee", { shape: "box", how: "new" }); await drag([20, 20], [80, 80]); await set("brush", { size: 60, soft: 0 }); await page.evaluate(() => { ahhbode.state.color = "#ffffff"; }); await drag([40, 50], [150, 50]);
  near(await color(60, 50), [255, 255, 255, 255]); near(await color(120, 50), [200, 50, 50, 255]); await shot("selection"); await page.keyboard.press("Control+d");
});
check("fill and gradient", async () => { await open(); await set("fill", { kind: "bucket" }); await page.evaluate(() => { ahhbode.state.color = "#112233"; }); await click(300, 200); near(await color(350, 280), [17, 34, 51, 255]); near(await color(100, 50), [200, 50, 50, 255]); await page.click("#layers [title='New layer']"); await set("fill", { kind: "linear", fade: false }); await drag([0, 150], [400, 150]); near(await color(2, 10), [17, 34, 51, 255], 8); near(await color(398, 10), [255, 255, 255, 255], 8); });
check("adjustment layers: brightness, hue, selective color", async () => {
  await open(); await pane("Brightness and contrast").click(); await calm(); await slide("Brightness", 60); assert((await color(300, 220))[0] > 145); await page.keyboard.press("Control+z"); await calm(); near(await color(300, 220), [128, 128, 128, 255], 2);
  await page.click("#layers .layer:last-child .title"); await pane("Hue and saturation").click(); await calm(); await slide("Hue", 120); near(await color(100, 50), [50, 200, 50, 255], 3, "hue"); await page.click("#layers .layer.on [title=Hide]"); near(await color(100, 50), [200, 50, 50, 255], 2);
  await page.click("#layers .layer:last-child .title"); await pane("Selective color").click(); await calm(); await slide("Cyan", 100); const less = await color(100, 50); assert(less[0] < 175, `selective ${less}`); near(await color(100, 220), [50, 80, 200, 255], 3, "blue stays"); await shot("selective");
});
check("blend mode, opacity, merge", async () => {
  await open(); await page.keyboard.press("Control+j"); await calm(); await page.selectOption("#layers .mixing select", "multiply"); near(await color(100, 50), [157, 10, 10, 255], 2); const layer = await color(300, 200); near(layer, [64, 64, 64, 255], 2);
  await page.keyboard.press("Control+e"); await calm(); assert.equal((await names()).length, 1); near(await color(100, 50), [157, 10, 10, 255], 2);
});
check("filters with preview", async () => {
  await open(); await pane("Shadows and highlights").click(); await page.locator("dialog").waitFor(); await calm(); await slide("Lighter shadows", 100); await shot("filter"); await page.locator("dialog").getByRole("button", { name: "Cancel" }).click(); await calm(); near(await color(100, 200), [50, 80, 200, 255], 1);
  await pane("Gaussian blur").click(); await page.locator("dialog").waitFor(); await slide("Radius", 10); await page.locator("dialog").getByRole("button", { name: "Apply" }).click(); await calm(); const m = await color(199, 50); assert(m[1] > 80 && m[1] < 150, `blur ${m}`); near(await color(0, 0), [200, 50, 50, 255], 2, "edge");
});
check("drop shadow and outline", async () => {
  await open(); await page.click("#layers [title='New layer']"); await set("shape", { shape: "box" }); await page.evaluate(() => { ahhbode.state.color = "#ffffff"; }); await drag([80, 80], [160, 130]); near(await color(120, 100), [255, 255, 255, 255]);
  await pane("Effects").click(); await page.locator("#properties").getByText("Shadow", { exact: true }).click(); await calm(); await shot("effects"); const s = await color(170, 136); assert(s[0] < 190, `shadow ${s}`);
});
check("text can be written again", async () => {
  await tool("text"); await click(210, 240); await page.locator("#words").fill("Olá Привіт"); await page.locator("#words").blur(); await calm(); assert.equal(await page.evaluate(() => { const n = ahhbode.state.doc.layers.at(-1); return n.text?.text || JSON.stringify(ahhbode.state.doc.layers.map(l => l.name)); }), "Olá Привіт"); await shot("text");
});
check("mask hides and shows again", async () => {
  await open(); await page.click("#layers [title^='Mask']"); await set("brush", { size: 60, soft: 0, opacity: 100 }); await page.evaluate(() => { ahhbode.state.color = "#000000"; }); await drag([100, 60], [140, 60]); assert((await color(120, 60))[3] < 5); await page.keyboard.press("x"); await page.evaluate(() => { ahhbode.state.color = "#ffffff"; }); await drag([100, 60], [140, 60]); near(await color(120, 60), [200, 50, 50, 255]);
});
check("move, resize, and crop", async () => {
  await open(); await tool("move"); await drag([100, 100], [150, 120]); assert.deepEqual(await page.evaluate(() => { const n = ahhbode.state.doc.layers[0]; return [n.x, n.y]; }), [50, 20]); await page.keyboard.press("Control+z"); await calm();
  await drag([400, 300], [200, 150]); const w = await page.evaluate(() => ahhbode.state.doc.layers[0].canvas.width); assert(Math.abs(w - 200) < 4, `width ${w}`); await page.keyboard.press("Control+z");
  await tool("crop"); await drag([400, 300], [200, 150]); await shot("crop"); await page.keyboard.press("Enter"); await calm(); const size = await page.evaluate(() => [ahhbode.state.doc.width, ahhbode.state.doc.height]); near(size, [200, 150], 2); near(await color(100, 50), [200, 50, 50, 255]);
});
for (const colors of ["RGB", "CMYK", "Grayscale"]) check(`Photoshop file in ${colors}, and back`, async () => {
  await open(); await pane("Selective color").click(); const file = await finish("Photoshop", colors), raw = fs.readFileSync(file); assert.equal(raw.readUInt16BE(24), { RGB: 3, CMYK: 4, Grayscale: 1 }[colors]);
  await reopen(file); await page.evaluate(() => window.opened); assert.equal((await names()).length, 2); if (colors === "CMYK") await page.locator("dialog .primary").click(); await calm(); near(await color(300, 220), [128, 128, 128, 255], 4, colors); assert.equal(await page.evaluate(() => ahhbode.state.doc.mode), { RGB: "rgb", CMYK: "cmyk", Grayscale: "grey" }[colors]);
});
for (const colors of ["RGB", "CMYK", "Grayscale"]) check(`PDF in ${colors}, and back with its layers`, async () => {
  await open(); await page.click("#layers [title='New layer']"); await set("shape", { shape: "ellipse" }); await page.evaluate(() => { ahhbode.state.color = "#000000"; }); await drag([220, 170], [300, 230]); const file = await finish("PDF", colors); assert(fs.readFileSync(file).includes({ RGB: "/DeviceRGB", CMYK: "/ICCBased", Grayscale: "/DeviceGray" }[colors]));
  await reopen(file); await page.locator("dialog").waitFor({ timeout: 15000 }); await calm(); await page.locator("dialog").getByRole("button", { name: "Screen, 72" }).click(); await page.waitForTimeout(400); await shot("pdf " + colors); await page.locator("dialog").getByRole("button", { name: "Open", exact: true }).click(); await page.waitForFunction(() => ahhbode.state.doc.layers.length === 3, null, { timeout: 15000 }); const dot = await color(260, 200); assert(dot[0] < 60, `dot ${dot}`); near(await color(380, 280), [128, 128, 128, 255], 14, colors);
});
check("PNG and JPEG with their size on paper", async () => { await open(); const png = fs.readFileSync(await finish("PNG")); assert(png.includes("pHYs")); const jpg = fs.readFileSync(await finish("JPEG")); assert.equal(jpg.readUInt16BE(14), 72); });
check("a project opens again as it was", async () => {
  await open(); await pane("Hue and saturation").click(); await calm(); await slide("Hue", 120); await saved(); await page.reload(); await page.waitForTimeout(500); await page.locator("#recent .card").first().click(); await page.waitForFunction(() => ahhbode.state.doc?.layers.length === 2); await calm(); near(await color(100, 50), [50, 200, 50, 255], 3);
});
check("light and dark, and the colors for print", async () => {
  await page.click("#pictureMenu"); await page.getByRole("menuitem", { name: "Size and colors" }).click(); await page.locator("dialog").getByRole("button", { name: "CMYK" }).click(); await page.locator("dialog").getByRole("button", { name: "Apply" }).click(); await page.waitForFunction(() => ahhbode.view.ink); await calm(); await shot("light");
  await page.click("[title='Colors of the app']"); await shot("looks"); await page.locator("dialog").getByRole("button", { name: "Dark", exact: true }).click(); await page.locator("dialog").getByRole("button", { name: "Waves" }).click(); await shot("looks dark"); await page.locator("dialog").getByRole("button", { name: "Icons and words" }).click(); await page.keyboard.press("Escape"); await calm(); await shot("dark large"); await page.click("[title^='Icons, small']"); await calm(); await shot("dark"); await page.click("[title^='Icons, small']"); await calm(); await shot("dark words"); await page.keyboard.press("Control+Backslash"); assert(!await page.locator("#tools").isVisible()); await page.keyboard.press("Control+Backslash"); await page.click("[title='Colors of the app']"); await page.locator("dialog").getByRole("button", { name: "Stitched leather" }).click(); await page.keyboard.press("Escape"); await calm(); await shot("leather"); await page.click("#projects"); await page.locator("dialog .card").first().waitFor(); await page.waitForTimeout(200); await shot("projects"); await page.keyboard.press("Escape");
});

(async () => {
  let bad = 0; const browser = await chromium.launch();
  try {
    page = await browser.newPage({ viewport: { width: 1440, height: 860 }, colorScheme: "light", deviceScaleFactor: PICS ? 2 : 1 });
    page.on("pageerror", e => errors.push(e.stack.slice(0, 500))); page.on("console", m => m.type() === "error" && errors.push(m.text().slice(0, 300))); page.on("dialog", d => d.accept());
    for (let i = 0; i < 50; i++) try { await page.goto(`http://127.0.0.1:${PORT}/`); break; } catch { await new Promise(r => setTimeout(r, 100)); }
    const only = process.env.ONLY;
    for (const [name, work] of checks) {
      if (only && !new RegExp(only).test(name)) continue; const began = Date.now();
      try { page.setDefaultTimeout(8000); await work(); if (errors.length) throw new Error("page error: " + errors.join("\n")); console.log("ok  ", name, Date.now() - began, "ms"); }
      catch (error) { bad++; console.log("FAIL", name, "\n    ", error.message.slice(0, 700)); if (PICS) await shot("fail " + name.replace(/\W+/g, " ")); errors = []; await page.keyboard.press("Escape"); }
    }
  } finally { await browser.close(); helper.kill(); fs.rmSync(ROOM, { recursive: true, force: true }); }
  process.exit(bad ? 1 : 0);
})();
