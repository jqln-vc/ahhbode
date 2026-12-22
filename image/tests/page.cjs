/* node image/tests/page.cjs [folder for pictures]     needs playwright and its Chromium
   Uses the app like a person: opens, draws, selects, adjusts, saves, and reads the files again. Nothing is written into the app's folder. */
const { chromium } = require("playwright"), { spawn } = require("child_process"), fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert");
const APP = path.resolve(__dirname, ".."), ROOM = fs.mkdtempSync(path.join(os.tmpdir(), "ahhbode-")), PICS = process.argv[2], PORT = 8431;
const code = `import sys; sys.path.insert(0, sys.argv[1]); import server, pathlib\nroom = pathlib.Path(sys.argv[2]); server.PROJECTS, server.FINISHED, server.BRUSHES = room / "projects", room / "finished", room / "brushes"\nserver.ThreadingHTTPServer(("127.0.0.1", ${PORT}), server.Handler).serve_forever()`;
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
const tool = async name => { await page.click(`#tools [aria-label="${name}"]`); await calm(); };
const set = (id, values) => page.evaluate(([id, values]) => { Object.assign(ahhbode.settings[id], values); ahhbode.use(id); }, [id, values]);
/** Opens a menu and goes to its entry, also in a list to the side. */
async function go(first, ...rest) { await page.locator("#menus").getByText(first, { exact: true }).click(); for (const [i, name] of rest.entries()) { const b = page.locator(".menu").nth(i).getByRole("menuitem", { name: new RegExp("^" + name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&") + "( |$|\\.\\.\\.|Ctrl|Shift|F\\d)") }).or(page.locator(".menu").nth(i).getByRole("menuitemcheckbox", { name })).first(); await (i === rest.length - 1 ? b.click() : b.hover()); } await calm(); }
const adjust = async name => { await page.evaluate(() => ahhbode.showPanel("adjustments")); await page.locator("#adjustments").getByRole("button", { name, exact: true }).click(); await calm(); };
const box = () => page.locator("dialog[open]").last(), ok = async (name = "OK") => { await box().getByRole("button", { name, exact: true }).click(); await calm(); };
const slide = async (label, value) => { const i = page.locator("#properties, dialog[open]").getByLabel(label + ", number", { exact: true }); await i.fill(String(value)); await i.press("Tab"); await calm(); };
const field = async (label, value) => { const i = page.locator("#options, #layers").getByLabel(label, { exact: true }); await i.click(); await i.fill(String(value)); await i.press("Enter"); await calm(); };
const first = () => page.evaluate(() => { const n = ahhbode.state.doc.layers[0]; return [n.x, n.y, n.canvas.width, n.canvas.height]; });
const names = () => page.evaluate(() => ahhbode.state.doc.layers.map(n => n.name));
const saved = () => page.waitForFunction(() => document.getElementById("saved").textContent === "Saved", null, { timeout: 20000 });
const shot = name => PICS && page.screenshot({ path: path.join(PICS, name + ".png") });
/** A picture with a red, a green, and a blue field, and a grey one. */
const FIELDS = `(() => { const c = document.createElement("canvas"); c.width = 400; c.height = 300; const d = c.getContext("2d"); [["#c83232", 0, 0], ["#32b450", 200, 0], ["#3250c8", 0, 150], ["#808080", 200, 150]].forEach(([f, x, y]) => { d.fillStyle = f; d.fillRect(x, y, 200, 150); }); return c; })()`;
async function open() { await page.evaluate(`(async () => { const b = await new Promise(r => ${FIELDS}.toBlob(r)); await ahhbode.take([new File([b], "Fields.png", { type: "image/png" })]); })()`); await calm(); }
async function finish(kind, colors) {
  await page.click("#export"); await box().getByLabel("Format").selectOption({ label: kind }); if (colors) await box().getByLabel("Color", { exact: true }).selectOption({ label: colors });
  const before = new Set(fs.existsSync(ROOM + "/finished") ? fs.readdirSync(ROOM + "/finished") : []); await box().getByRole("button", { name: "Put in Finished images" }).click();
  for (let i = 0; i < 300; i++) { const made = fs.existsSync(ROOM + "/finished") && fs.readdirSync(ROOM + "/finished").find(f => !before.has(f) && !f.endsWith(".part")); if (made) return path.join(ROOM, "finished", made); await page.waitForTimeout(100); }
  throw new Error("no file was made");
}
const reopen = async file => { await page.evaluate(async ([name, text]) => { const raw = Uint8Array.from(atob(text), c => c.charCodeAt(0)); window.opened = ahhbode.take([new File([raw], name)]); }, [path.basename(file), fs.readFileSync(file).toString("base64")]); await calm(); };

const NAMES = { RGB: "RGB Color", CMYK: "CMYK Color", Grayscale: "Grayscale" };

/* ---------- what is tried ---------- */
check("opens a picture and keeps it by itself", async () => { await open(); near(await color(50, 50), [200, 50, 50, 255]); await saved(); assert(fs.readdirSync(ROOM + "/projects").length === 1); });
check("brush, undo, redo", async () => {
  await page.keyboard.press("b"); await set("brush", { size: 40, soft: 0, opacity: 100 }); await page.evaluate(() => { ahhbode.state.color = "#000000"; });
  await drag([40, 40], [160, 40]); near(await color(100, 40), [0, 0, 0, 255]); near(await color(100, 75), [200, 50, 50, 255]);
  await page.keyboard.press("Control+z"); near(await color(100, 40), [200, 50, 50, 255]); await page.keyboard.press("Control+Shift+z"); near(await color(100, 40), [0, 0, 0, 255]); await page.keyboard.press("Control+z");
});
check("magic wand and erase", async () => {
  await tool("Magic Wand Tool"); await click(300, 60); await page.keyboard.press("Delete"); await calm(); assert.equal((await color(300, 60))[3], 0); near(await color(100, 60), [200, 50, 50, 255]); assert.equal((await color(300, 200))[3], 255);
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
check("fill and gradient", async () => { await open(); await set("fill", { kind: "bucket" }); await page.evaluate(() => { ahhbode.state.color = "#112233"; }); await click(300, 200); near(await color(350, 280), [17, 34, 51, 255]); near(await color(100, 50), [200, 50, 50, 255]); await page.click("#layers [title='Create a new layer']"); await set("fill", { kind: "linear", fade: false }); await drag([0, 150], [400, 150]); near(await color(2, 10), [17, 34, 51, 255], 8); near(await color(398, 10), [255, 255, 255, 255], 8); });
check("adjustment layers: brightness, hue, selective color", async () => {
  await open(); await adjust("Brightness/Contrast"); await slide("Brightness", 60); assert((await color(300, 220))[0] > 145); await page.keyboard.press("Control+z"); await calm(); near(await color(300, 220), [128, 128, 128, 255], 2);
  await page.click("#layers .layer:last-of-type .title"); await adjust("Hue/Saturation"); await slide("Hue", 120); near(await color(100, 50), [50, 200, 50, 255], 3, "hue"); await page.click("#layers .layer.on [title=Hide]"); near(await color(100, 50), [200, 50, 50, 255], 2);
  await page.click("#layers .layer:last-of-type .title"); await adjust("Selective Color"); await slide("Cyan", 100); const less = await color(100, 50); assert(less[0] < 175, `selective ${less}`); near(await color(100, 220), [50, 80, 200, 255], 3, "blue stays"); await shot("selective");
});
check("adjustments on the pixels, from the menu and by key", async () => {
  await open(); await page.keyboard.press("Control+i"); await calm(); near(await color(100, 50), [55, 205, 205, 255], 1); await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+u"); await slide("Hue", 120); near(await color(100, 50), [50, 200, 50, 255], 3); await shot("hue window"); await ok("Cancel"); near(await color(100, 50), [200, 50, 50, 255], 1); assert.equal((await names()).length, 1);
  await go("Image", "Adjustments", "Hue/Saturation"); await slide("Hue", 120); await ok(); near(await color(100, 50), [50, 200, 50, 255], 3); assert.equal((await names()).length, 1); await page.keyboard.press("Control+Shift+u"); await calm(); const g = await color(100, 50); assert(g[0] === g[1] && g[1] === g[2], `grey ${g}`); await page.keyboard.press("Control+Shift+l"); await calm(); assert.equal((await color(0, 0))[3], 255);
});
check("blend mode, opacity, merge", async () => {
  await open(); await page.keyboard.press("Control+j"); await calm(); await page.selectOption("#layers .mixing select", "multiply"); near(await color(100, 50), [157, 10, 10, 255], 2); const layer = await color(300, 200); near(layer, [64, 64, 64, 255], 2);
  await page.keyboard.press("Control+e"); await calm(); assert.equal((await names()).length, 1); near(await color(100, 50), [157, 10, 10, 255], 2);
  await page.keyboard.press("v"); await page.keyboard.press("5"); await calm(); near(await color(100, 50), [157, 10, 10, 128], 2); await field("Opacity:", 100); near(await color(100, 50), [157, 10, 10, 255], 2); await field("Fill:", 40); near(await color(100, 50), [157, 10, 10, 102], 2);
});
check("filters with preview", async () => {
  await open(); await go("Image", "Adjustments", "Shadows/Highlights"); await slide("Shadows", 100); await shot("filter"); await ok("Cancel"); near(await color(100, 200), [50, 80, 200, 255], 1);
  await go("Filter", "Blur", "Gaussian Blur"); await slide("Radius", 10); await ok(); const m = await color(199, 50); assert(m[1] > 80 && m[1] < 150, `blur ${m}`); near(await color(0, 0), [200, 50, 50, 255], 2, "edge");
});
check("layer style: drop shadow and stroke", async () => {
  await open(); await page.click("#layers [title='Create a new layer']"); await set("shape", { shape: "box" }); await page.evaluate(() => { ahhbode.state.color = "#ffffff"; }); await drag([80, 80], [160, 130]); near(await color(120, 100), [255, 255, 255, 255]);
  await go("Layer", "Layer Style", "Drop Shadow"); await slide("Distance", 20); await shot("layer style"); await ok(); const s = await color(170, 146); assert(s[0] < 190, `shadow ${s}`); assert.equal(await page.locator("#layers .effect").count(), 1); await page.click("#layers .effect .eye"); near(await color(170, 146), [200, 50, 50, 255], 2);
  await page.click("#layers [title='Add a layer style']"); await page.locator(".menu").getByText("Stroke...").click(); await ok("Cancel"); assert.equal(await page.locator("#layers .effect").count(), 1);
});
check("free transform, moving selected pixels, copying with Alt", async () => {
  await open(); await page.keyboard.press("Control+t"); await drag([400, 300], [200, 150]); await shot("free transform"); near(await first(), [0, 0, 200, 150], 1); await field("Angle:", 90); near(await first(), [25, -25, 150, 200], 2, "turned"); await page.keyboard.press("Escape"); await calm(); near(await first(), [0, 0, 400, 300], 0, "cancelled");
  await page.keyboard.press("Control+t"); await drag([400, 300], [200, 150]); await page.keyboard.press("Enter"); await calm(); near(await first(), [0, 0, 200, 150], 1); await page.keyboard.press("Control+z"); await calm();
  await set("marquee", { shape: "box", how: "new" }); await drag([20, 20], [60, 60]); await tool("Move Tool"); await drag([40, 40], [240, 40]); near(await color(240, 40), [200, 50, 50, 255], 1); assert.equal((await color(40, 40))[3], 0); await drag([240, 40], [240, 100]); near(await color(240, 40), [50, 180, 80, 255], 1, "nothing is lost below"); near(await color(240, 100), [200, 50, 50, 255], 1);
  await set("marquee", { shape: "box", how: "new" }); await drag([240, 100], [250, 200]); near(await color(240, 100), [200, 50, 50, 255], 1, "only the selection moved"); await page.keyboard.press("Control+d"); await tool("Move Tool"); await page.keyboard.down("Alt"); await drag([350, 250], [330, 250]); await page.keyboard.up("Alt"); assert.equal((await names()).length, 2);
});
check("lasso with corners, magic eraser, feather, fill, stroke", async () => {
  await open(); await page.keyboard.press("l"); await page.keyboard.press("Shift+L"); await calm(); for (const p of [[20, 20], [120, 20], [120, 120], [20, 120]]) await click(...p); await page.keyboard.press("Enter"); await calm(); await page.evaluate(() => { ahhbode.state.color = "#ffffff"; }); await page.keyboard.press("Alt+Backspace"); await calm(); near(await color(60, 60), [255, 255, 255, 255], 0); near(await color(150, 60), [200, 50, 50, 255], 0);
  await go("Edit", "Stroke"); await slide("Width", 10); await ok(); near(await color(122, 60), [255, 255, 255, 255], 3); await go("Select", "Modify", "Feather"); await ok(); await page.keyboard.press("Control+d"); await tool("Eraser Tool"); await page.keyboard.press("Shift+E"); await calm(); await click(300, 60); assert.equal((await color(300, 100))[3], 0);
});
check("typing on the picture", async () => {
  await open(); await tool("Horizontal Type Tool"); await click(210, 240); await page.keyboard.type("Olá Привіт"); await calm(); await shot("typing"); await page.keyboard.press("Control+Enter"); await calm(); const text = () => page.evaluate(() => ahhbode.state.doc.layers.at(-1).text?.text); assert.equal(await text(), "Olá Привіт"); assert.equal((await names())[1], "Olá Привіт");
  await click(225, 236); await page.keyboard.press("Control+a"); await page.keyboard.type("Oi"); await page.keyboard.press("Escape"); await calm(); assert.equal(await text(), "Oi"); assert.equal((await names()).length, 2); await field("Set the font size", "30"); assert.equal(await page.evaluate(() => ahhbode.state.doc.layers.at(-1).text.size), 30); await shot("text");
  await click(50, 50); await page.keyboard.press("Escape"); await calm(); assert.equal((await names()).length, 2, "an empty text leaves nothing behind");
});
const letters = () => page.evaluate(async () => { const { layout } = await import("./letters.js"), t = ahhbode.state.doc.layers.at(-1).text, { lines } = layout(t); return { text: t.text, runs: t.styleRuns, paras: t.paragraphRuns, matrix: t.matrix, box: t.box, xs: lines.map(l => l.xs), ys: lines.map(l => l.y) }; });
const lettering = async (label, value) => { const i = page.locator("#properties, #character, #paragraph").getByLabel(label, { exact: true }); await i.fill(String(value)); await i.press("Enter"); await calm(); };
const close = (a, b, far = .02) => assert(Math.abs(a - b) < far, `${a} is not ${b}`);
check("Character and Paragraph with exact numbers, for all and for some letters", async () => {
  await open(); await tool("Horizontal Type Tool"); await click(40, 100); await lettering("Set the font size", 40); await page.keyboard.type("AVAVAV\nsecond"); await page.keyboard.press("Control+Enter"); await calm(); const before = await letters();
  await lettering("Set the tracking for the selected characters", 100); let now = await letters(); close(now.xs[0][6] - before.xs[0][6], 6 * 4); await lettering("Set the leading", 50); now = await letters(); close(now.ys[1] - now.ys[0], 50); await lettering("Set the leading", "auto"); now = await letters(); close(now.ys[1] - now.ys[0], 48); await lettering("Set the tracking for the selected characters", 0);
  await lettering("Horizontally scale", 200); now = await letters(); close(now.xs[0][6], before.xs[0][6] * 2, .05); assert.equal(now.runs.length, 1); await page.keyboard.press("Control+z"); await calm(); close((await letters()).xs[0][6], before.xs[0][6]);
  await click(42, 95); await page.keyboard.press("Home"); await page.keyboard.down("Shift"); for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowRight"); await page.keyboard.up("Shift"); await calm(); // two letters
  await lettering("Set the baseline shift", 5); await lettering("Vertically scale", 150); await lettering("Set the tracking for the selected characters", 50); now = await letters(); assert.deepEqual(now.runs.map(r => [r.length, r.style.baselineShift, r.style.verticalScale, r.style.tracking]), [[2, 5, 1.5, 50], [11, 0, 1, 0]]);
  await page.keyboard.press("ArrowRight"); for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowRight"); const kept = await letters(); await page.keyboard.press("Alt+ArrowRight"); await calm(); now = await letters(); assert.deepEqual(now.runs.filter(r => !r.style.autoKerning).map(r => [r.length, r.style.kerning]), [[1, 20]]); assert.equal(now.text, kept.text);
  const wide = now.xs[0][4] - now.xs[0][3]; await lettering("Set the kerning between two characters", 500); now = await letters(); close(now.xs[0][4] - now.xs[0][3], wide + .48 * 40); await page.keyboard.press("Control+a"); await calm(); assert.equal(await page.locator("#properties").getByLabel("Set the baseline shift").inputValue(), "", "different values leave the field empty"); await page.keyboard.press("Control+Shift+KeyC"); await shot("letters"); await page.keyboard.press("Control+Enter"); await calm(); now = await letters(); assert.equal(now.paras[0].style.justification, "center");
  await reopen(await finish("Photoshop (PSD)")); await page.evaluate(() => window.opened); const back = await letters(); assert.equal(back.text, now.text); const facts = l => l.map(r => [r.length, r.style.tracking, r.style.kerning, r.style.autoKerning, +r.style.baselineShift.toFixed(3), r.style.verticalScale]); assert.deepEqual(facts(back.runs), facts(now.runs)); assert.equal(back.paras[0].style.justification, "center"); back.xs[0].forEach((x, i) => close(x, now.xs[0][i], .1));
});
check("a text in a box", async () => {
  await open(); await tool("Horizontal Type Tool"); await drag([40, 40], [240, 200]); await lettering("Set the font size", 20); await page.keyboard.type("Words go to the next line by themselves when the box is full."); await calm(); let now = await letters(); assert(now.ys.length >= 3); for (const l of now.xs.slice(0, -1)) assert(l.at(-2) <= 200.02, `a line ends at ${l.at(-2)}`); await page.keyboard.press("Control+Shift+KeyF"); await calm(); now = await letters(); assert.equal(now.paras[0].style.justification, "justify-all"); close(now.xs[1].at(-2), 200, .05); await shot("box");
  await drag([240, 120], [340, 120]); const wide = await letters(); assert(wide.ys.length < now.ys.length, "a wider box has fewer lines"); await page.keyboard.press("Control+Enter"); await calm(); await lettering("Indent first line", 30); now = await letters(); assert.deepEqual([now.paras[0].style.justification, now.xs[0][0]], ["justify-all", 30], JSON.stringify([now.paras, now.xs[0][0], now.box])); await go("Type", "Convert to Point Text"); await calm(); now = await letters(); assert.equal(now.box, null); assert.equal(now.text.split("\n").length, wide.ys.length);
});
const paths = () => page.evaluate(() => ahhbode.state.doc.paths.map(p => ({ name: p.name, work: p.work, paths: p.paths.map(q => ({ open: q.open, n: q.knots.length, at: q.knots.map(k => k.points.slice(2, 4).map(v => Math.round(v))) })) })));
const face = name => page.evaluate(async name => { const t = await import("./tools.js"); t.wear(t.STRIP.flatMap(p => p?.faces || []).find(f => f[1] === name)); }, name);
check("pen: corners, curves, more and fewer points, selection from a path", async () => {
  await open(); await page.keyboard.press("p"); await page.evaluate(() => { Object.assign(ahhbode.settings.pen, { face: "pen", mode: "path", how: "combine" }); ahhbode.use("pen"); }); for (const p of [[50, 50], [150, 50], [150, 130], [50, 130], [50, 50]]) await click(...p); let now = await paths(); assert.deepEqual(now, [{ name: "Work Path", work: true, paths: [{ open: false, n: 4, at: [[50, 50], [150, 50], [150, 130], [50, 130]] }] }]);
  await click(100, 50); assert.equal((await paths())[0].paths[0].n, 5); await click(100, 50); assert.equal((await paths())[0].paths[0].n, 4); await page.keyboard.press("Control+z"); await page.keyboard.press("Control+z"); await calm(); assert.equal((await paths())[0].paths[0].n, 4);
  await face("Direct Selection Tool"); await drag([150, 130], [180, 140]); assert.deepEqual((await paths())[0].paths[0].at[2], [180, 140]); await page.keyboard.press("ArrowLeft"); await calm(); assert.deepEqual((await paths())[0].paths[0].at[2], [179, 140]); await page.waitForTimeout(400);
  await face("Path Selection Tool"); await drag([100, 90], [120, 100]); assert.deepEqual((await paths())[0].paths[0].at[0], [70, 60]); await page.evaluate(() => ahhbode.showPanel("paths")); await shot("paths"); await page.keyboard.press("Control+Enter"); await calm(); assert(await page.evaluate(() => { const d = ahhbode.state.sel.getContext("2d"); return d.getImageData(100, 100, 1, 1).data[3] === 255 && d.getImageData(60, 100, 1, 1).data[3] === 0; }));
  await page.locator("#paths [title^='Make work path']").click(); await calm(); now = await paths(); assert.equal(now.length, 1); assert(now[0].paths[0].n <= 8, "few points: " + now[0].paths[0].n); await page.locator("#paths .title").dblclick(); await box().getByLabel("Name").fill("Mine"); await ok(); assert.deepEqual((await paths()).map(p => [p.name, p.work]), [["Mine", false]]);
  await page.evaluate(() => { ahhbode.state.color = "#000000"; Object.assign(ahhbode.settings.brush, { size: 8, soft: 0, opacity: 100, flow: 100 }); }); await page.keyboard.press("b"); await page.locator("#paths [title^='Stroke path']").click(); await calm(); const [x, y] = (await paths())[0].paths[0].at[0]; near(await color(x, y), [0, 0, 0, 255], 40); await page.evaluate(() => { ahhbode.state.color = "#ffffff"; }); await page.locator("#paths [title^='Fill path']").click(); await calm(); near(await color(110, 100), [255, 255, 255, 255], 2);
  await reopen(await finish("Photoshop (PSD)")); await page.evaluate(() => window.opened); const back = await paths(); assert.deepEqual(back.map(p => [p.name, p.work, p.paths[0].n]), [["Mine", false, now[0].paths[0].n]]);
});
check("shapes with a stroke, freeform pen, vector mask", async () => {
  await open(); await page.evaluate(() => { ahhbode.state.color = "#ffffff"; }); await set("shape", { shape: "box", mode: "shape", how: "new", filled: true, lined: true, line: "#000000", width: 10, place: "center" }); await drag([50, 50], [150, 130]); near(await color(100, 90), [255, 255, 255, 255], 0); near(await color(47, 90), [0, 0, 0, 255], 0); near(await color(42, 90), [200, 50, 50, 255], 0); await shot("shape");
  await page.locator("#options").getByLabel("Stroke position").selectOption("inside"); await calm(); near(await color(47, 90), [200, 50, 50, 255], 0); near(await color(57, 90), [0, 0, 0, 255], 0);
  await page.evaluate(() => { ahhbode.settings.shape.how = "subtract"; }); await drag([80, 70], [120, 110]); near(await color(100, 90), [200, 50, 50, 255], 0); assert.equal((await names()).length, 2); await reopen(await finish("Photoshop (PSD)")); await page.evaluate(() => window.opened); near(await color(100, 90), [200, 50, 50, 255], 0); assert.equal(await page.evaluate(() => ahhbode.state.doc.layers[1].line.lineAlignment), "inside");
  await open(); await face("Freeform Pen Tool"); await page.evaluate(() => { ahhbode.settings.pen.mode = "path"; }); const round = [...Array(33)].map((_, i) => [200 + 80 * Math.cos(i / 16 * Math.PI), 150 + 80 * Math.sin(i / 16 * Math.PI)]); await drag(...round); const n = (await paths())[0].paths[0]; assert(!n.open && n.n < 14, JSON.stringify(n));
  await go("Layer", "Vector Mask", "Current Path"); await calm(); assert.equal((await color(20, 20))[3], 0); near(await color(180, 130), [200, 50, 50, 255], 0); assert.equal((await names()).length, 1); await shot("vectormask"); await reopen(await finish("Photoshop (PSD)")); await page.evaluate(() => window.opened); assert.equal((await color(20, 20))[3], 0); near(await color(180, 130), [200, 50, 50, 255], 0); await go("Layer", "Vector Mask", "Delete"); await calm(); near(await color(20, 20), [200, 50, 50, 255], 0);
});
/** A small brush file, written by the rules that ag-psd reads: one brush from a picture of 20 × 10 pixels, whose left half paints. Real files come from Photoshop. */
function brushFile() {
  const four = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; }, two = n => { const b = Buffer.alloc(2); b.writeInt16BE(n); return b; }, real = n => { const b = Buffer.alloc(8); b.writeDoubleBE(n); return b; }, key = k => k.length === 4 ? Buffer.concat([four(0), Buffer.from(k)]) : Buffer.concat([four(k.length), Buffer.from(k)]);
  const words = t => Buffer.concat([four(t.length + 1), Buffer.from(t + "\0", "utf16le").swap16()]), thing = (kind, parts) => Buffer.concat([words(""), key(kind), four(Object.keys(parts).length), ...Object.entries(parts).flatMap(([k, v]) => [key(k), v])]);
  const text = t => Buffer.concat([Buffer.from("TEXT"), words(t)]), yes = v => Buffer.concat([Buffer.from("bool"), Buffer.from([v ? 1 : 0])]), whole = n => Buffer.concat([Buffer.from("long"), four(n)]), unit = (u, n) => Buffer.concat([Buffer.from("UntF" + u), real(n)]), part = n => unit("#Prc", n), object = (kind, parts) => Buffer.concat([Buffer.from("Objc"), thing(kind, parts)]), list = (...all) => Buffer.concat([Buffer.from("VlLs"), four(all.length), ...all]);
  const moves = (way, jitter) => object("brVr", { bVTy: whole(way), fStp: whole(25), jitter: part(jitter), "Mnm ": part(0) }), section = (name, data) => Buffer.concat([Buffer.from("8BIM" + name), four(data.length), data, Buffer.alloc((4 - data.length % 4) % 4)]);
  const id = "$11112222-3333", rows = Buffer.concat(Array.from({ length: 10 }, () => Buffer.concat([Buffer.alloc(10, 255), Buffer.alloc(10, 0)]))), bits = Buffer.concat([Buffer.from([id.length]), Buffer.from(id), Buffer.alloc(264), four(0), four(0), four(10), four(20), two(8), Buffer.from([0]), rows]), sample = Buffer.concat([four(bits.length), bits, Buffer.alloc((4 - bits.length % 4) % 4)]);
  const brush = object("brushPreset", { "Nm  ": text("Half Brush"), Brsh: object("sampledBrush", { Dmtr: unit("#Pxl", 40), Angl: unit("#Ang", 0), Rndn: part(100), "Nm  ": text("Half"), Spcn: part(50), Intr: yes(true), flipX: yes(false), flipY: yes(false), sampledData: text(id) }), Spcn: part(50), useTipDynamics: yes(true), szVr: moves(2, 30), angleDynamics: moves(0, 0), roundnessDynamics: moves(0, 0), minimumDiameter: part(10), useScatter: yes(false) });
  return Buffer.concat([two(10), two(2), section("samp", sample), section("desc", Buffer.concat([four(16), thing("null", { Brsh: list(brush) })]))]);
}
check("brushes: ready ones, settings, own ones, Photoshop's files", async () => {
  await open(); await page.evaluate(() => { ahhbode.state.color = "#000000"; }); await page.keyboard.press("b"); await page.locator("#options [aria-label='Brush Preset picker']").click(); await page.locator(".menu").getByRole("button", { name: "Hard Round", exact: true }).click(); await page.keyboard.press("Escape");
  const now = () => page.evaluate(() => { const { size, soft, tip } = ahhbode.settings.brush; return { size, soft, sample: tip.sample?.w, spacing: tip.spacing, shape: tip.shape, scatter: tip.scatter }; }); let s = await now(); assert.deepEqual([s.size, s.soft], [20, 0]); await drag([50, 50], [150, 50]); near(await color(100, 58), [0, 0, 0, 255], 2); near(await color(100, 62), [200, 50, 50, 255], 0);
  await page.keyboard.press("F5"); const set = async (name, v) => { const i = page.locator("#tips").getByLabel(name + ", number", { exact: true }); await i.fill(String(v)); await i.press("Tab"); await calm(); }; await set("Size", 30); await set("Roundness", 20); await set("Angle", 90); await click(300, 50); near(await color(300, 62), [0, 0, 0, 255], 4); near(await color(306, 50), [50, 180, 80, 255], 4); assert.equal(await page.locator("#options").getByLabel("Size:").inputValue(), "30 px");
  await page.locator("#tips").getByLabel("Use Scattering").check(); await set("Scatter", 300); await set("Count", 4); s = await now(); assert.deepEqual([s.scatter.on, s.scatter.amount, s.scatter.count], [true, 3, 4]); await shot("brush settings");
  await page.locator("#tips").getByLabel("Create new brush").click(); await box().getByLabel("Name").fill("Mine"); await ok(); const list = () => page.locator("#brushes .brushrow span").allTextContents(); await page.locator("#group-brush").getByRole("tab", { name: "Brushes" }).click(); await page.waitForFunction(() => /Mine/.test(document.getElementById("brushes").textContent));
  await open(); await page.evaluate(async text => { await ahhbode.take([new File([Uint8Array.from(atob(text), c => c.charCodeAt(0))], "Halves.abr")]); }, brushFile().toString("base64")); await page.waitForFunction(() => /Half Brush/.test(document.getElementById("brushes").textContent)); await page.locator("#brushes").getByRole("button", { name: "Half Brush" }).click();
  s = await now(); assert.deepEqual([s.size, s.sample, s.spacing, s.shape.on, s.shape.size.control, Math.round(s.shape.size.jitter * 100), s.shape.least, s.scatter.on], [40, 20, .5, true, "pen pressure", 30, .1, false]); await page.evaluate(() => { ahhbode.settings.brush.tip.shape.on = false; }); await click(100, 50); near(await color(90, 50), [0, 0, 0, 255], 4); near(await color(110, 50), [200, 50, 50, 255], 4); await shot("brushes");
  await page.click("#menus >> text=Edit"); await page.keyboard.press("Escape"); await go("Edit", "Define Brush Preset"); await box().getByLabel("Name").fill("Whole picture"); await ok(); await page.waitForFunction(() => /Whole picture/.test(document.getElementById("brushes").textContent)); s = await now(); assert.deepEqual([s.size, s.sample], [400, 400]);
  const files = fs.readdirSync(ROOM + "/brushes").filter(f => f.endsWith(".json")).map(f => JSON.parse(fs.readFileSync(path.join(ROOM, "brushes", f)))); assert.deepEqual(files.map(f => [f.name, f.brushes.map(b => b.name)]).sort(), [["Halves", ["Half Brush"]], ["My Brushes", ["Mine", "Whole picture"]]]);
  await page.locator("#brushes .band", { hasText: "Halves" }).click({ button: "right" }); await page.locator(".menu").getByText("Delete Group...").click(); await ok("Delete"); await page.waitForFunction(() => !/Half Brush/.test(document.getElementById("brushes").textContent)); assert.equal(fs.readdirSync(ROOM + "/brushes").length, 1); assert((await list()).includes("Mine"));
  await page.keyboard.press("F5"); await page.keyboard.press("F5"); assert(!await page.locator("#group-brush").isVisible()); await page.evaluate(() => { Object.assign(ahhbode.settings.brush, { tip: ahhbode.settings.eraser.tip, size: 40, soft: 40 }); });
});
check("paths to and from the vector app", async () => {
  await open(); await page.evaluate(() => { const d = new DataTransfer(); d.setData("text/plain", `<svg xmlns="http://www.w3.org/2000/svg" data-ahhbode="vector" width="100pt" height="50pt" viewBox="0 0 100 50"><path d="M0 0L100 0L100 50L0 50Z" fill="#00ff00"/></svg>`); document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, cancelable: true, bubbles: true })); }); await calm(); await ok(); near(await color(200, 150), [0, 255, 0, 255], 0); assert.deepEqual(await page.evaluate(() => { const n = ahhbode.state.doc.layers.at(-1); return [n.kind, n.canvas.width, n.canvas.height]; }), ["shape", 100, 50]);
  const svg = await page.evaluate(async () => (await import("./paths.js")).shapeText()); assert.match(svg, /data-ahhbode="image"/); assert.match(svg, /M150 125/); assert.match(svg, /fill="#00ff00"/);
  await page.evaluate(() => ahhbode.showPanel("layers"));
});
check("mask hides and shows again", async () => {
  await open(); await page.click("#layers [title='Add layer mask']"); await set("brush", { size: 60, soft: 0, opacity: 100 }); await page.evaluate(() => { ahhbode.state.color = "#000000"; }); await drag([100, 60], [140, 60]); assert((await color(120, 60))[3] < 5); await page.keyboard.press("x"); await page.evaluate(() => { ahhbode.state.color = "#ffffff"; }); await drag([100, 60], [140, 60]); near(await color(120, 60), [200, 50, 50, 255]);
});
check("move and crop", async () => {
  await open(); await tool("Move Tool"); await drag([100, 100], [150, 120]); near(await first(), [50, 20, 400, 300], 0); await page.keyboard.press("Control+z"); await calm();
  await tool("Crop Tool"); await drag([400, 300], [200, 150]); await shot("crop"); await page.keyboard.press("Enter"); await calm(); const size = await page.evaluate(() => [ahhbode.state.doc.width, ahhbode.state.doc.height]); near(size, [200, 150], 2); near(await color(100, 50), [200, 50, 50, 255]); await go("Image", "Reveal All"); near(await page.evaluate(() => [ahhbode.state.doc.width, ahhbode.state.doc.height]), [400, 300], 0);
});
check("image size, canvas size, rotation", async () => {
  const size = () => page.evaluate(() => [ahhbode.state.doc.width, ahhbode.state.doc.height]); await open(); await page.keyboard.press("Control+Alt+i"); await box().getByLabel("Width").fill("200"); await shot("image size"); await ok(); assert.deepEqual(await size(), [200, 150]);
  await page.keyboard.press("Control+Alt+c"); await box().getByLabel("Height").fill("170"); await box().getByLabel("Top center").click(); await shot("canvas size"); await ok(); assert.deepEqual(await size(), [200, 170]); assert.equal((await color(10, 160))[3], 0); near(await color(10, 10), [200, 50, 50, 255], 2); await go("Image", "Image Rotation", "90° Clockwise"); assert.deepEqual(await size(), [170, 200]);
});
check("tabs: each picture has its own way back", async () => {
  const tabs = page.locator("#tabs .doc"), before = await tabs.count(); await open(); await page.keyboard.press("Control+i"); await calm(); await open(); assert.equal(await tabs.count(), before + 2); near(await color(100, 50), [200, 50, 50, 255], 0); await tabs.nth(before).getByRole("tab").click(); await calm(); near(await color(100, 50), [55, 205, 205, 255], 1); await page.keyboard.press("Control+z"); await calm(); near(await color(100, 50), [200, 50, 50, 255], 0); await shot("tabs");
  await page.evaluate(() => ahhbode.showPanel("history")); await page.locator("#history button").nth(1).click(); await calm(); near(await color(100, 50), [55, 205, 205, 255], 1); await page.keyboard.press("Control+w"); await page.waitForFunction(n => document.querySelectorAll("#tabs .doc").length === n, before + 1);
});
check("Save writes the same file again", async () => {
  await open(); await page.evaluate(() => { window.asked = 0; window.showSaveFilePicker = async o => { asked++; return (await navigator.storage.getDirectory()).getFileHandle(o.suggestedName, { create: true }); }; }); await page.keyboard.press("Control+s"); await box().getByLabel("File name").fill("Mine"); await ok("Save"); await page.waitForFunction(() => document.querySelector("#tabs .on").textContent.startsWith("Mine @") && !document.querySelector("#tabs .on").textContent.includes("*"));
  await page.keyboard.press("Control+i"); await calm(); assert((await page.locator("#tabs .on").textContent()).includes("*")); await page.keyboard.press("Control+s"); await page.waitForFunction(() => !document.querySelector("#tabs .on").textContent.includes("*")); const got = await page.evaluate(async () => { const f = await (await (await navigator.storage.getDirectory()).getFileHandle("Mine.psd")).getFile(); return [asked, String.fromCharCode(...new Uint8Array(await f.slice(0, 4).arrayBuffer())), f.size]; }); assert.equal(got[0], 1); assert.equal(got[1], "8BPS");
});
check("new document, and the color picker", async () => {
  await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press("Control+n"); await box().getByRole("button", { name: "Print", exact: true }).click(); await box().getByRole("button", { name: /^A6/ }).click(); await shot("new document"); await ok("Create"); assert.deepEqual(await page.evaluate(() => { const d = ahhbode.state.doc; return [d.width, d.height, d.dpi, d.mode]; }), [1240, 1748, 300, "cmyk"]); await page.waitForFunction(() => ahhbode.view.ink); await shot("cmyk");
  await page.click("#tools .pair .first"); await box().getByLabel("Hex code").fill("2ba7ab"); await shot("color picker"); await ok(); assert.equal(await page.evaluate(() => ahhbode.state.color), "#2ba7ab"); await page.keyboard.press("d"); assert.equal(await page.evaluate(() => ahhbode.state.color), "#000000");
});
for (const colors of ["RGB", "CMYK", "Grayscale"]) check(`Photoshop file in ${colors}, and back`, async () => {
  await open(); await adjust("Selective Color"); const file = await finish("Photoshop (PSD)", NAMES[colors]), raw = fs.readFileSync(file); assert.equal(raw.readUInt16BE(24), { RGB: 3, CMYK: 4, Grayscale: 1 }[colors]);
  await reopen(file); await page.evaluate(() => window.opened); assert.equal((await names()).length, 2); if (colors === "CMYK") await page.locator("dialog .primary").click(); await calm(); near(await color(300, 220), [128, 128, 128, 255], 4, colors); assert.equal(await page.evaluate(() => ahhbode.state.doc.mode), { RGB: "rgb", CMYK: "cmyk", Grayscale: "grey" }[colors]);
});
for (const colors of ["RGB", "CMYK", "Grayscale"]) check(`PDF in ${colors}, and back with its layers`, async () => {
  await open(); await page.click("#layers [title='Create a new layer']"); await set("shape", { shape: "ellipse" }); await page.evaluate(() => { ahhbode.state.color = "#000000"; }); await drag([220, 170], [300, 230]); const file = await finish("PDF", NAMES[colors]); assert(fs.readFileSync(file).includes({ RGB: "/DeviceRGB", CMYK: "/ICCBased", Grayscale: "/DeviceGray" }[colors]));
  await reopen(file); await page.locator("dialog").waitFor({ timeout: 15000 }); await calm(); await page.locator("dialog").getByRole("button", { name: "Screen, 72" }).click(); await page.waitForTimeout(400); await shot("pdf " + colors); await page.locator("dialog").getByRole("button", { name: "Open", exact: true }).click(); await page.waitForFunction(() => ahhbode.state.doc.layers.length === 3, null, { timeout: 15000 }); const dot = await color(260, 200); assert(dot[0] < 60, `dot ${dot}`); near(await color(380, 280), [128, 128, 128, 255], 14, colors);
});
check("PNG and JPEG with their size on paper", async () => { await open(); const png = fs.readFileSync(await finish("PNG")); assert(png.includes("pHYs")); const jpg = fs.readFileSync(await finish("JPEG")); assert.equal(jpg.readUInt16BE(14), 72); });
check("a project opens again as it was", async () => {
  await open(); await adjust("Hue/Saturation"); await slide("Hue", 120); await saved(); await page.reload(); await page.waitForTimeout(500); await page.locator("#recent .card").first().click(); await page.waitForFunction(() => ahhbode.state.doc?.layers.length === 2); await calm(); near(await color(100, 50), [50, 200, 50, 255], 3);
});
check("layouts, icons, light and dark, hidden panels", async () => {
  await shot("dark"); await go("Window", "Colors", "Light"); await shot("light"); await page.keyboard.press("Control+k"); await shot("interface"); await box().getByRole("button", { name: "Cards" }).click(); await box().getByRole("button", { name: "Quiet blue into turquoise" }).click(); await box().getByRole("button", { name: "Color blocks" }).click(); await box().getByRole("button", { name: "Waves" }).click(); await page.keyboard.press("Escape"); await calm(); await shot("cards light"); await go("Window", "Colors", "Dark"); await shot("cards dark");
  await page.keyboard.press("Control+k"); await box().getByRole("button", { name: "Back to the usual look" }).click(); await box().getByRole("button", { name: "Icons and words" }).click(); await page.keyboard.press("Escape"); await calm(); await shot("icons and words"); await go("Window", "Icons", "Words only"); await shot("words"); await go("Window", "Icons", "Small icons");
  await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press("Tab"); assert(!await page.locator("#tools").isVisible()); await page.keyboard.press("Tab"); assert(await page.locator("#tools").isVisible()); await page.keyboard.press("Shift+Tab"); assert(!await page.locator("#layers").isVisible() && await page.locator("#tools").isVisible()); await page.keyboard.press("Shift+Tab");
  await go("Window", "Color"); assert(!await page.locator("#color").isVisible()); await go("Window", "Workspace", "Reset Studio"); assert(await page.locator("#color").isVisible()); await go("Help", "Keyboard Shortcuts"); await shot("shortcuts"); await page.keyboard.press("Escape"); await go("File", "All Pictures in This App"); await page.locator("dialog .card").first().waitFor(); await shot("projects"); await page.keyboard.press("Escape");
});

(async () => {
  let bad = 0; const browser = await chromium.launch();
  try {
    page = await browser.newPage({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: PICS ? 2 : 1 });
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
