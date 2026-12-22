/* Uses the page like a person: draws, edits points, writes, opens files, saves. Only made-up files.
   Needs Node with Playwright. Run: node tests/page.js [python] [folder for pictures] */
const { chromium } = require("playwright"), { spawn } = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const python = process.argv[2] || "python", shots = process.argv[3], port = 8447;
let failed = 0;
const check = (name, ok, more = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : " " + JSON.stringify(more)}`); if (!ok) failed++; };

(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "vector-"));
  const run = `import sys; sys.path.insert(0, ${JSON.stringify(path.resolve(__dirname, ".."))}); import server; from pathlib import Path; server.DATA = Path(${JSON.stringify(home)}) / "data"; server.DRAWINGS = server.DATA / "drawings"; server.FINISHED = Path(${JSON.stringify(home)}) / "Finished drawings"; server.start(${port}).serve_forever()`;
  const app = spawn(python, ["-c", run], { stdio: ["ignore", "ignore", "inherit"] });
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1440, height: 860 } }), errors = [];
  page.on("pageerror", e => errors.push(e.message + (e.stack || "").split("\n")[1])); page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  const get = (fn, arg) => page.evaluate(fn, arg), pause = ms => page.waitForTimeout(ms), shot = async name => { if (shots) await page.screenshot({ path: path.join(shots, name + ".png") }); };
  try {
    for (let i = 0; i < 40; i++) { try { await page.goto(`http://127.0.0.1:${port}/`); break; } catch { await pause(250); } }
    await page.waitForSelector(".card"); await page.click(".card >> nth=0"); await pause(200);
    /** Points of the page to places on the screen. */
    const spot = p => get(p => { const r = $("canvas").getBoundingClientRect(), [x, y] = toScreen(...p); return [x + r.left, y + r.top]; }, p);
    const drag = async (from, ...to) => { await page.mouse.move(...await spot(from)); await page.mouse.down(); for (const t of to) await page.mouse.move(...await spot(t), { steps: 6 }); await page.mouse.up(); await pause(60); };
    const click = async (p, more) => { await page.mouse.click(...await spot(p), more); await pause(60); };
    const only = () => get(() => picked()[0]), kids = () => get(() => doc.layers[0].children), box = () => get(() => pickedBox().map(v => Math.round(v)));

    // shapes, moving, sizes
    await page.keyboard.press("m"); await drag([100, 100], [200, 160]); let n = await only();
    check("rectangle", n.rect && Math.abs(n.rect.w - 100) < 2, n);
    await page.keyboard.press("v"); await drag([150, 130], [250, 230]); check("move", (await box())[0] > 195, await box());
    await page.keyboard.press("Control+z"); check("undo", Math.abs((await box())[0] - 100) < 3, await box()); await page.keyboard.press("Control+Shift+z"); check("redo", (await box())[0] > 195, await box());
    let b = await box(); await drag([b[2], b[3]], [b[2] + 50, b[3] + 60]); check("stretch keeps a rectangle", (await only()).rect && (await box())[2] > b[2] + 40, await box());
    await page.fill(".field input >> nth=2", "50"); await page.keyboard.press("Enter"); await pause(80); check("width by number, in millimeters", Math.abs((b = await box())[2] - b[0] - 142) < 2, b);
    await page.fill('.field:has-text("Corners") input', "5"); await page.keyboard.press("Enter"); await pause(80); check("round corners", (await only()).shape[0].p.length === 8, await only());
    await page.keyboard.press("ArrowRight"); await page.keyboard.press("Shift+ArrowDown"); await pause(60); const b2 = await box(); check("arrow keys", b2[0] === b[0] + 1 && b2[1] === b[1] + 10, [b, b2]);
    await page.keyboard.press("Control+d"); await pause(60); check("duplicate", (await kids()).length === 2); await page.keyboard.press("Delete"); await pause(60); check("delete", (await kids()).length === 1);

    // points
    await page.keyboard.press("p"); for (const p of [[60, 500], [160, 420], [260, 500]]) await click(p); await click([60, 500]); n = (await kids())[1];
    check("pen closes a shape", n.shape[0].closed && n.shape[0].p.length === 3, n);
    await page.keyboard.press("a"); await pause(60); await drag([160, 420], [160, 380]); n = (await kids())[1]; check("a point moves alone", Math.abs(n.shape[0].p[1][1] - 380) < 3 && Math.abs(n.shape[0].p[0][1] - 500) < 3, n);
    await page.click('text="Smooth"'); await pause(80); n = (await kids())[1]; check("a corner becomes smooth", n.shape[0].p[1][2] !== n.shape[0].p[1][0], n);
    const h = n.shape[0].p[1]; await drag([h[4], h[5]], [h[4], h[5] - 40]); const h2 = (await kids())[1].shape[0].p[1]; check("a handle bends both sides", h2[5] < h[5] - 30 && h2[3] > h[3] + 15, [h, h2]); await shot("points");
    const low = await get(() => { const s = doc.layers[0].children[1].shape[0].p; return [(s[0][0] + s[2][0]) / 2, (s[0][1] + s[2][1]) / 2]; });
    await page.mouse.dblclick(...await spot(low)); await pause(80); check("double-click adds a point", (await kids())[1].shape[0].p.length === 4, (await kids())[1]);
    await page.keyboard.press("Delete"); await pause(80); check("delete takes a point away", (await kids())[1].shape[0].p.length === 3, (await kids())[1]);

    // freehand
    await page.keyboard.press("n"); await drag([300, 400], [340, 360], [380, 420], [420, 380], [460, 420]); n = (await kids())[2]; check("freehand becomes few points", !n.shape[0].closed && n.shape[0].p.length < 14 && n.stroke, n.shape);

    // text
    await page.keyboard.press("t"); await click([80, 620]); await pause(150); await page.keyboard.type("Olá Привіт"); await pause(500); n = await only(); check("text is drawn", n.type === "text" && n.text === "Olá Привіт" && n.d.length > 200, n);
    const wide = (await box())[2]; await page.fill('.field:has-text("Letters") input', "200"); await page.keyboard.press("Enter"); await pause(400); check("space between letters", (await box())[2] > wide + 20, [wide, await box()]);
    await page.keyboard.press("Escape"); await get(() => { setTool("select"); draw(); }); await pause(80); await page.click('.pane >> text="Turn into shapes"'); await pause(400); n = await only(); check("letters become shapes, holes stay inside", n.type === "group" && n.children.length >= 9 && n.children[0].shape.length === 2, n.children?.map(c => c.shape.length)); await shot("letters");
    await page.keyboard.press("Control+Shift+g"); await pause(80); check("ungroup", (await get(() => sel.size)) >= 9); await page.keyboard.press("Control+g"); await pause(60);
    await get(async () => { await newText(300, 600, 150); $("typing").value = "Many words that do not fit into one single line at all"; await retype(typing, { text: $("typing").value }); stopTyping(); }); await pause(100); n = await only(); check("a text frame breaks lines", n.box[3] > n.size * 2, n.box);

    // combine, clip, order, layers
    await get(() => { const make = (x, y, rgb) => ({ id: newId(), type: "path", shape: rectShape(x, y, 80, 80), fill: { rgb }, stroke: null, opacity: 1 }), a = make(400, 100, "#ff0000"), c = make(440, 140, "#00ff00"); choose([a.id, c.id]); commit(withNew([a, c])); }); await pause(80);
    await page.click('[title="Unite"]'); await pause(300); n = await only(); check("unite", n.shape.length === 1 && n.shape[0].p.length === 8, n); await page.keyboard.press("Control+z"); await pause(80);
    await page.click('[title^="Cut the front"]'); await pause(300); n = await only(); check("cut out", n.shape[0].p.length === 6 && n.fill.rgb === "#ff0000", n); await page.keyboard.press("Control+z"); await pause(80);
    await page.click('text="Clip"'); await pause(100); n = await only(); check("clip", n.clip && n.children.length === 1, n); await page.keyboard.press("Control+Shift+g"); await pause(80); check("release the clip", (await get(() => sel.size)) === 2);
    await page.click('[title="New layer"]'); await pause(80); check("new layer", (await get(() => doc.layers.length)) === 2); await shot("layers");
    await page.dragAndDrop(".row1 >> nth=2", ".row1 >> nth=0"); await pause(150); check("drag into another layer", (await get(() => doc.layers[1].children.length)) === 1, await get(() => doc.layers.map(l => l.children.length)));
    await page.click('#tabs >> text="Properties"');

    // colors
    await get(() => { choose([doc.layers[0].children[0].id]); draw(); }); await pause(60); await page.click('.picker >> text="Linear"'); await pause(80); n = await only(); check("gradient", n.fill.kind === "linear" && n.fill.stops.length === 2, n.fill);
    await page.keyboard.press("g"); b = await box(); await drag([b[0], b[1]], [b[2], b[3]]); n = await only(); check("place a gradient", Math.abs(n.fill.p[3] - b[3]) < 3, n.fill); await shot("gradient"); await page.keyboard.press("v");
    await page.selectOption("#modes", "cmyk"); await pause(100); await page.click('.picker >> text="Color"'); await pause(150); await page.locator('.slider:has-text("Cyan") input').fill("100"); await pause(100); n = await only(); check("exact ink", n.fill.cmyk?.[0] === 1, n.fill);

    // files
    const file = (name, mimeType, buffer) => get(() => { filesFor = "place"; }).then(() => page.setInputFiles("#files", { name, mimeType, buffer }));
    await file("a.svg", "image/svg+xml", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient></defs><script>window.bad=1</script><g transform="translate(10 10)" onclick="window.bad=1"><circle cx="20" cy="20" r="20" fill="url(#g)"/><path d="M50 50a10 10 0 0 1 20 0z" style="fill:#0a0;stroke:#000;stroke-width:2"/><text x="5" y="80" font-size="10">Hi</text></g></svg>'));
    await pause(900); n = await only(); const inner = n?.children?.[0]?.children || []; check("SVG", inner.length === 3 && inner[0].fill.kind === "linear" && inner[1].stroke.rgb === "#000000" && inner[2].text === "Hi" && !(await get(() => window.bad)), n);
    const picture = Buffer.from((await get(() => { const c = document.createElement("canvas"); c.width = 300; c.height = 200; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 300, 200); g.fillStyle = "#c03"; g.beginPath(); g.arc(100, 100, 60, 0, 7); g.fill(); g.fillStyle = "#036"; g.fillRect(190, 40, 70, 120); return c.toDataURL(); })).split(",")[1], "base64");
    await file("p.png", "image/png", picture); await pause(500); n = await only(); check("place a picture", n.type === "image" && n.pixels === 300, n); b = await box();
    await page.click('text="Turn into vector shapes"'); await pause(700); n = await only(); const t = await box(); check("trace", n.children?.length >= 2 && Math.abs(t[0] - b[0]) < 4 && Math.abs(t[2] - b[2]) < 4, [n.children?.length, b, t]); await shot("trace");
    const psd = Buffer.from(await get(async () => { const { writePsd, newCanvas } = await import("/shared/files/psd.js"); const c = newCanvas(200, 100), g = c.getContext("2d"); g.fillStyle = "#0a5"; g.fillRect(20, 20, 100, 50); return [...await writePsd({ width: 200, height: 100, dpi: 144, mode: "rgb", layers: [{ name: "Green", kind: "pixels", x: 0, y: 0, canvas: c, opacity: 1, fill: 1, blend: "multiply", visible: true }, { name: "Set", kind: "group", x: 0, y: 0, canvas: null, opacity: .5, fill: 1, blend: "normal", visible: true, open: true, children: [{ name: "In", kind: "pixels", x: 5, y: 5, canvas: c, opacity: 1, fill: 1, blend: "normal", visible: true }] }] })]; }));
    await file("a.psd", "image/vnd.adobe.photoshop", psd); await page.waitForFunction(() => /^Open\. /.test($("note").textContent), null, { timeout: 15000 }); await pause(200); let d = await get(() => doc);
    check("PSD", d.artboards[0].w === 100 && d.layers[0].children.length === 2 && d.layers[0].children[0].blend === "multiply" && d.layers[0].children[1].children?.length === 1 && Math.abs(d.layers[0].children[1].opacity - .5) < .01, d); await shot("psd");

    // a zine, and back again from its own PDF
    await page.click("#openStart"); await page.waitForSelector(".cards img"); await shot("start"); await page.click('.card:has-text("Zine")'); await pause(200); check("zine", (await get(() => doc.artboards.length)) === 8 && (await get(() => doc.mode)) === "cmyk");
    await get(() => { showBoard(doc.artboards[2]); }); await page.keyboard.press("m"); const x = await get(() => board().x); await drag([x + 30, 40], [x + 200, 300]); await page.click("#export"); await pause(100); await page.click('text="Crop marks"'); await page.click("text=Booklet order"); await shot("save");
    await get(() => { window.showSaveFilePicker = undefined; }); await page.click("#saveNow"); await page.waitForFunction(() => /^Saved in/.test($("note").textContent), null, { timeout: 15000 }); check("a file is saved in the app's folder", fs.readdirSync(path.join(home, "Finished drawings")).includes("Zine.pdf"));
    const back = await get(async () => { const r = await api("export", { drawing: doc, key, format: "pdf", mode: "cmyk" }); const o = await api("open?name=back.pdf", null, r.bytes); return [o.drawing.artboards.length, [...walk(o.drawing.layers)].filter(n => n.type === "path").map(n => n.fill)]; }); check("a saved PDF opens again", back[0] === 8 && back[1].length === 1 && back[1][0].cmyk, back);
    await page.click('#tabs >> text="Page"'); await page.click('text="Duplicate"'); await pause(80); d = await get(() => doc); check("a copied page has its objects", d.artboards.length === 9 && d.layers[0].children.length === 2, d.layers[0].children.length); check("and comes right after it", d.artboards.every((b, i, all) => !i || b.x > all[i - 1].x) && d.artboards[3].name === "Page 9", d.artboards.map(b => [b.name, b.x])); await page.click('text="Delete page"'); await pause(80); d = await get(() => doc); check("delete a page", d.artboards.length === 8 && d.layers[0].children.length === 1); await shot("zine");
    await pause(1200); await page.reload(); await page.waitForFunction(() => doc); check("everything is there after a restart", (await get(() => doc.artboards.length)) === 8 && (await kids()).length === 1);
    for (const f of ["eps", "bad.pdf"]) { await file("x." + f, "", Buffer.from("%!PS nothing")); await pause(500); } check("a bad file gives a plain sentence", /cannot be|not a PDF|older kind/.test(await get(() => $("note").textContent)), await get(() => $("note").textContent)); check("and the drawing stays", (await get(() => doc.name)) === "Zine");
    await page.keyboard.press("Control+\\"); await pause(100); check("the page alone", !(await page.isVisible("#right"))); await page.keyboard.press("Control+\\");
    for (const icons of ["large", "hidden"]) { await get(icons => setLook({ icons }), icons); await pause(100); await shot("icons-" + icons); check("words beside the tools", await page.isVisible('#left >> text="Rectangle"')); } await get(() => setLook({ icons: "small" }));
    await get(() => theme("light")); await pause(150); await shot("light");
    const real = errors.filter(e => !/status of 400/.test(e)); check("no errors in the page", !real.length, real);
  } catch (e) { check("the run", false, e.stack + JSON.stringify(errors)); await shot("broken"); } finally { await browser.close(); app.kill(); }
  console.log(failed ? `${failed} failed` : "all passed"); process.exit(failed ? 1 : 0);
})();
