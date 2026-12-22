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
  page.setDefaultTimeout(9000);
  const get = (fn, arg) => page.evaluate(fn, arg), pause = ms => page.waitForTimeout(ms), shot = async name => { if (shots) await page.screenshot({ path: path.join(shots, name + ".png") }); };
  try {
    for (let i = 0; i < 40; i++) { try { await page.goto(`http://127.0.0.1:${port}/`); break; } catch { await pause(250); } }
    await page.waitForSelector(".card"); await page.click(".card >> nth=0"); await pause(200);
    /** Points of the page to places on the screen. */
    const spot = p => get(p => { const r = $("canvas").getBoundingClientRect(), [x, y] = toScreen(...p); return [x + r.left, y + r.top]; }, p);
    const drag = async (from, ...to) => { await page.mouse.move(...await spot(from)); await page.mouse.down(); for (const t of to) await page.mouse.move(...await spot(t), { steps: 6 }); await page.mouse.up(); await pause(60); };
    const click = async (p, more) => { await page.mouse.click(...await spot(p), more); await pause(60); };
    const menu = async (...names) => { await page.click(`#menus >> text="${names[0]}"`); for (const n of names.slice(1)) await page.click(`.menu:not([hidden]) >> text="${n}"`); await pause(120); }, tab = async name => { await page.click(`#right [role=tab] >> text="${name}"`); await pause(80); }, key = async k => { await page.keyboard.press(k); await pause(80); };
    const only = () => get(() => picked()[0]), kids = () => get(() => doc.layers[0].children), box = () => get(() => pickedBox().map(v => Math.round(v)));

    // shapes, moving, sizes
    await page.keyboard.press("m"); await drag([100, 100], [200, 160]); let n = await only();
    check("rectangle", n.rect && Math.abs(n.rect.w - 100) < 2, n);
    await page.keyboard.press("v"); await drag([150, 130], [250, 230]); check("move", (await box())[0] > 195, await box());
    await page.keyboard.press("Control+z"); check("undo", Math.abs((await box())[0] - 100) < 3, await box()); await page.keyboard.press("Control+Shift+z"); check("redo", (await box())[0] > 195, await box());
    let b = await box(); await drag([b[2], b[3]], [b[2] + 50, b[3] + 60]); check("stretch keeps a rectangle", (await only()).rect && (await box())[2] > b[2] + 40, await box());
    await page.fill('.pane .field:has-text("W") input >> nth=0', "50"); await page.keyboard.press("Enter"); await pause(80); check("width by number, in millimeters", Math.abs((b = await box())[2] - b[0] - 142) < 3, b);
    await page.fill('.pane .field:has-text("Corners") input', "5"); await page.keyboard.press("Enter"); await pause(80); check("round corners", (await only()).shape[0].p.length === 8, await only());
    await page.keyboard.press("ArrowRight"); await page.keyboard.press("Shift+ArrowDown"); await pause(60); const b2 = await box(); check("arrow keys", b2[0] === b[0] + 1 && b2[1] === b[1] + 10, [b, b2]);
    await page.keyboard.down("Alt"); await drag([b2[0] + 40, b2[1] + 40], [b2[0] + 80, b2[1] + 40]); await page.keyboard.up("Alt"); await key("Control+d"); let all = await kids();
    check("Alt and drag copies, Ctrl+D does it again", all.length === 3 && Math.abs(all[2].rect.x - all[0].rect.x - 80) < 3, all.map(n => n.rect)); await key("Delete"); await key("Control+z"); await key("Control+z"); await key("Control+z"); await get(() => { choose([doc.layers[0].children[0].id]); draw(); }); check("delete and undo", (await kids()).length === 1);

    // menus, dialogs, exact transforms
    b = await box(); await menu("Object", "Transform", "Rotate..."); await shot("dialog"); await page.keyboard.type("90"); await key("Enter"); const turned = await box(); check("rotate by number", Math.abs((turned[2] - turned[0]) - (b[3] - b[1])) < 3, [b, turned]); await key("Control+z");
    await key("Enter"); await page.fill("#f-x", "10"); await page.fill("#f-y", "0"); await page.click('dialog[open] >> text="Copy"'); await pause(80); all = await kids(); check("move a copy by number", all.length === 2 && Math.abs((await box())[0] - b[0] - 28.3) < 2, await box()); await key("Control+z");
    await get(() => { choose([doc.layers[0].children[0].id]); draw(); }); await key("Enter"); await page.fill("#f-x", "50"); await key("Escape"); check("a dialog that is cancelled changes nothing", (await kids()).length === 1 && Math.abs((await get(() => { choose([doc.layers[0].children[0].id]); draw(); return pickedBox()[0]; })) - b[0]) < 1.5);
    await key("l"); await click([480, 700]); await page.fill("#f-w", "20"); await page.fill("#f-h", "20"); await key("Enter"); await key("v"); check("a click makes a shape of an exact size", Math.abs((b = await box())[2] - b[0] - 56.7) < 2, b);
    await key("Shift+x"); n = await only(); check("swap fill and stroke", n.stroke?.rgb === "#ffffff" && n.fill?.rgb === "#000000", n); await key("d"); await menu("Object", "Path", "Outline Stroke"); await pause(300); n = await only(); check("outline a stroke", n.children?.length === 2 && n.children[1].shape.length === 2, n); await key("Delete");
    await key("r"); await get(() => { choose([doc.layers[0].children[0].id]); draw(); }); b = await box(); await drag([b[2], (b[1] + b[3]) / 2], [b[2], b[3] + 200]); check("rotate tool", Math.abs((await box())[3] - (await box())[1] - (b[3] - b[1])) > 5, [b, await box()]); await key("Control+z"); await key("v");
    await get(() => { const r = $("rulerY").getBoundingClientRect(); window.fromRuler = [r.left + 8, r.top + 300]; }); await page.mouse.move(...await get(() => window.fromRuler)); await page.mouse.down(); await page.mouse.move(...await spot([300, 300]), { steps: 4 }); await page.mouse.up(); await pause(80); check("a guide out of the ruler", Math.abs((await get(() => doc.guides))?.[0]?.[1] - 300) < 2, await get(() => doc.guides)); await menu("View", "Guides", "Clear Guides"); check("clear guides", !(await get(() => doc.guides.length)));
    await key("Control+2"); check("lock", (await kids())[0].locked && !(await get(() => sel.size))); await key("Control+Alt+2"); check("unlock", !(await kids())[0].locked); await key("Control+y"); await shot("outline"); await key("Control+y");

    // points
    await page.keyboard.press("p"); for (const p of [[60, 500], [160, 420], [260, 500]]) await click(p); await click([60, 500]); n = (await kids())[1];
    check("pen closes a shape", n.shape[0].closed && n.shape[0].p.length === 3, n);
    await page.keyboard.press("a"); await pause(60); await drag([160, 420], [160, 380]); n = (await kids())[1]; check("a point moves alone", Math.abs(n.shape[0].p[1][1] - 380) < 3 && Math.abs(n.shape[0].p[0][1] - 500) < 3, n);
    await page.click('#bar [title$="to Smooth"]'); await pause(80); n = (await kids())[1]; check("a corner becomes smooth", n.shape[0].p[1][2] !== n.shape[0].p[1][0], n);
    const h = n.shape[0].p[1]; await drag([h[4], h[5]], [h[4], h[5] - 40]); const h2 = (await kids())[1].shape[0].p[1]; check("a handle bends both sides", h2[5] < h[5] - 30 && h2[3] > h[3] + 15, [h, h2]); await shot("points");
    const low = await get(() => { const s = doc.layers[0].children[1].shape[0].p; return [(s[0][0] + s[2][0]) / 2, (s[0][1] + s[2][1]) / 2]; });
    await page.mouse.dblclick(...await spot(low)); await pause(80); check("double-click adds a point", (await kids())[1].shape[0].p.length === 4, (await kids())[1]);
    await page.keyboard.press("Delete"); await pause(80); check("delete takes a point away", (await kids())[1].shape[0].p.length === 3, (await kids())[1]);
    await key("c"); await click([60, 500]); n = (await kids())[1]; check("scissors open a shape", !n.shape[0].closed && n.shape[0].p.length === 4, n.shape); await key("Control+z");

    // freehand
    await page.keyboard.press("n"); await drag([300, 400], [340, 360], [380, 420], [420, 380], [460, 420]); n = (await kids())[2]; check("freehand becomes few points", !n.shape[0].closed && n.shape[0].p.length < 14 && n.stroke, n.shape);

    // text
    await page.keyboard.press("t"); await click([80, 620]); await pause(150); await page.keyboard.type("Olá Привіт"); await pause(500); n = await only(); check("text is drawn", n.type === "text" && n.text === "Olá Привіт" && n.d.length > 200, n);
    await key("Control+a"); await page.keyboard.type("Olá, Привіт"); await pause(400); check("typed on the page itself", (await only()).text === "Olá, Привіт" && await get(() => !!$("over").querySelector(".caret"))); await shot("typing");
    const wide = (await box())[2]; await page.fill('.pane .field:has-text("Tracking") input', "200"); await page.keyboard.press("Enter"); await pause(400); check("space between letters", (await box())[2] > wide + 20, [wide, await box()]);
    await page.keyboard.press("Escape"); await get(() => { setTool("select"); draw(); }); await pause(80); await key("Control+Shift+o"); await pause(400); n = await only(); check("letters become shapes, holes stay inside", n.type === "group" && n.children.length >= 9 && n.children[0].shape.length === 2, n.children?.map(c => c.shape.length)); await shot("letters");
    await page.keyboard.press("Control+Shift+g"); await pause(80); check("ungroup", (await get(() => sel.size)) >= 9); await page.keyboard.press("Control+g"); await pause(60);
    await get(async () => { await newText(300, 600, 150); $("typing").value = "Many words that do not fit into one single line at all"; await retype(typing, { text: $("typing").value }); stopTyping(); }); await pause(100); n = await only(); check("a text frame breaks lines", n.box[3] > n.size * 2, n.box);

    // combine, clip, order, layers
    await get(() => { const make = (x, y, rgb) => ({ id: newId(), type: "path", shape: rectShape(x, y, 80, 80), fill: { rgb }, stroke: null, opacity: 1 }), a = make(400, 100, "#ff0000"), c = make(440, 140, "#00ff00"); choose([a.id, c.id]); commit(withNew([a, c])); }); await pause(80);
    await menu("Object", "Pathfinder", "Unite"); await pause(300); n = await only(); check("unite", n.shape.length === 1 && n.shape[0].p.length === 8, n); await page.keyboard.press("Control+z"); await pause(80);
    await menu("Object", "Pathfinder", "Minus Front"); await pause(300); n = await only(); check("cut out", n.shape[0].p.length === 6 && n.fill.rgb === "#ff0000", n); await page.keyboard.press("Control+z"); await pause(80);
    await key("Control+7"); n = await only(); check("clip", n.clip && n.children.length === 1, n); await key("Control+Alt+7"); check("release the clip", (await get(() => sel.size)) === 2);
    await tab("Layers"); await page.click('[title="Create New Layer"]'); await pause(80); check("new layer", (await get(() => doc.layers.length)) === 2); await shot("layers");
    await page.dragAndDrop(".row1 >> nth=2", ".row1 >> nth=0"); await pause(150); check("drag into another layer", (await get(() => doc.layers[1].children.length)) === 1, await get(() => doc.layers.map(l => l.children.length)));
    await tab("Properties");

    // colors
    await get(() => { choose([doc.layers[0].children[0].id]); draw(); }); await pause(60); await key("."); n = await only(); check("gradient", n.fill.kind === "linear" && n.fill.stops.length === 2, n.fill);
    await page.keyboard.press("g"); b = await box(); await drag([b[0], b[1]], [b[2], b[3]]); n = await only(); check("place a gradient", Math.abs(n.fill.p[3] - b[3]) < 3, n.fill); await shot("gradient"); await page.keyboard.press("v");
    await menu("File", "Document Color Mode", "CMYK Color"); await key(","); await page.locator('[data-panel=color] input[type=range][aria-label="Cyan"]').fill("100"); await pause(100); n = await only(); check("exact ink", n.fill.cmyk?.[0] === 1, n.fill);

    // files
    const file = (name, mimeType, buffer) => get(() => { filesFor = "place"; }).then(() => page.setInputFiles("#files", { name, mimeType, buffer }));
    await file("a.svg", "image/svg+xml", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient></defs><script>window.bad=1</script><g transform="translate(10 10)" onclick="window.bad=1"><circle cx="20" cy="20" r="20" fill="url(#g)"/><path d="M50 50a10 10 0 0 1 20 0z" style="fill:#0a0;stroke:#000;stroke-width:2"/><text x="5" y="80" font-size="10">Hi</text></g></svg>'));
    await pause(900); n = await only(); const inner = n?.children?.[0]?.children || []; check("SVG", inner.length === 3 && inner[0].fill.kind === "linear" && inner[1].stroke.rgb === "#000000" && inner[2].text === "Hi" && !(await get(() => window.bad)), n);
    const picture = Buffer.from((await get(() => { const c = document.createElement("canvas"); c.width = 300; c.height = 200; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 300, 200); g.fillStyle = "#c03"; g.beginPath(); g.arc(100, 100, 60, 0, 7); g.fill(); g.fillStyle = "#036"; g.fillRect(190, 40, 70, 120); return c.toDataURL(); })).split(",")[1], "base64");
    await file("p.png", "image/png", picture); await pause(500); n = await only(); check("place a picture", n.type === "image" && n.pixels === 300, n); b = await box();
await menu("Object", "Image Trace", "Make"); await page.waitForFunction(() => picked()[0]?.trace && !$("note").textContent, null, { timeout: 60000 }); n = await only(); let t = await get(() => boxOf({ ...picked()[0], children: picked()[0].children.slice(1) }).map(Math.round)); check("trace", n.children?.length === 3 && n.trace.colors === 3 && n.children[1].shape[0].p.length === 4, n.children?.map(c => [c.fill, c.shape[0].p.length]));
    await page.locator('[data-panel=trace] label:has-text("Ignore White") input').check(); await page.waitForFunction(() => picked()[0]?.children?.length === 2 && !$("note").textContent, null, { timeout: 60000 }); check("trace again without white", true); await shot("trace"); await page.click('[data-panel=trace] >> text="Release"'); check("the picture comes back", (await only()).type === "image" && (await box()).join() === b.join()); await key("Control+z"); await page.click('[data-panel=trace] >> text="Expand"'); check("Expand", !(await only()).trace && (await only()).children.length === 2);
    const psd = Buffer.from(await get(async () => { const { writePsd, newCanvas } = await import("/shared/files/psd.js"); const c = newCanvas(200, 100), g = c.getContext("2d"); g.fillStyle = "#0a5"; g.fillRect(20, 20, 100, 50); return [...await writePsd({ width: 200, height: 100, dpi: 144, mode: "rgb", layers: [{ name: "Green", kind: "pixels", x: 0, y: 0, canvas: c, opacity: 1, fill: 1, blend: "multiply", visible: true }, { name: "Set", kind: "group", x: 0, y: 0, canvas: null, opacity: .5, fill: 1, blend: "normal", visible: true, open: true, children: [{ name: "In", kind: "pixels", x: 5, y: 5, canvas: c, opacity: 1, fill: 1, blend: "normal", visible: true }] }] })]; }));
    await file("a.psd", "image/vnd.adobe.photoshop", psd); await page.waitForFunction(() => /^Open\. /.test($("note").textContent), null, { timeout: 15000 }); await pause(200); let d = await get(() => doc);
    check("PSD", d.artboards[0].w === 100 && d.layers[0].children.length === 2 && d.layers[0].children[0].blend === "multiply" && d.layers[0].children[1].children?.length === 1 && Math.abs(d.layers[0].children[1].opacity - .5) < .01, d); await shot("psd");

    // cutting, joining, brushes
    const circles = async () => { await get(() => { const c = (x, y, rgb) => ({ id: newId(), type: "path", opacity: 1, fill: { rgb }, stroke: null, shape: ellipseShape(x - 70, y - 70, 140, 140) }); stopTyping(); commit(withLayers([{ ...doc.layers[0], children: [c(130, 130, "#6e1a2d"), c(210, 130, "#1d3557")] }])); chooseAll(); setTool("select"); }); await pause(80); };
    await menu("File", "New..."); await key("Enter"); await pause(300);
    await circles(); await key("Shift+M"); await drag([170, 130], [240, 130]); await pause(300); all = await kids(); check("Shape Builder joins areas", all.length === 2 && all.at(-1).fill.rgb === "#1d3557" && (await get(() => Math.round(shapeBox(doc.layers[0].children.at(-1).shape)[0]))) === 140, all);
    await circles(); await key("Shift+M"); await page.keyboard.down("Alt"); await click([170, 130]); await page.keyboard.up("Alt"); await pause(300); all = await kids(); check("and takes an area away", all.length === 2 && all.every(n => n.shape[0].p.length > 4), all);
    for (const [name, count] of [["Divide", 3], ["Trim", 2], ["Crop", 1], ["Minus Back", 1]]) { await circles(); await menu("Object", "Pathfinder", name); await pause(250); n = await get(() => leavesOf(picked()).length); check("Pathfinder " + name, n === count, n); }
    await circles(); await key("Escape"); await get(() => { choose([]); draw(); }); await key("Shift+E"); await drag([40, 130], [310, 130]); await pause(300); check("Eraser", (await kids()).length === 4, (await kids()).length); await key("]"); check("its size", (await get(() => tips.eraser)) === 12);
    await circles(); await get(() => setTool("knife")); await drag([100, 40], [100, 220]); await pause(300); check("Knife", (await kids()).length === 3, (await kids()).length);
    await get(() => { choose([]); draw(); }); await key("b"); await drag([60, 300], [120, 260], [200, 330], [300, 290]); n = await only(); check("Paintbrush", n.brush?.name && n.shape[0].p.length < 9 && (await page.locator("#art g > path").count()) >= 2, n); await key("F5"); await page.click('.brush:has-text("Ink Pen")'); check("another brush", (await only()).brush.name === "Ink Pen");
    const own = await get(async () => { await settled(); const r = await api("export", { drawing: finished(doc), whole: doc, key, format: "ai", mode: "rgb" }), o = await api("open?name=own.ai", null, r.bytes), p = await api("export", { drawing: finished(doc), key, format: "ai", mode: "rgb" }), q = await api("open?name=own.ai", null, p.bytes); return [o, q].map(x => [...walk(x.drawing.layers)].filter(n => n.type === "path").map(n => n.brush?.name || "")); }); check("brushes stay editable in a saved file", own[0].at(-1) === "Ink Pen" && own[1].length === own[0].length && !own[1].at(-1), own);
    await menu("Object", "Expand Appearance"); await pause(250); n = await only(); check("Expand Appearance", !n.brush && n.fill && n.shape[0].closed, n);
    await get(() => { choose([]); draw(); }); await get(() => { style.stroke = { rgb: "#66733f" }; }); await key("Shift+B"); await drag([60, 400], [160, 400]); await pause(250); await drag([110, 360], [110, 440]); await pause(250); check("Blob Brush joins its strokes", (await kids()).filter(n => n.fill?.rgb === "#66733f").length === 1);
    await get(() => { choose([]); setTool("curvature"); }); for (const p of [[60, 500], [120, 460], [180, 520]]) await click(p); await key("Escape"); n = await only(); check("Curvature", n.shape[0].p.length === 3 && n.shape[0].p[1][4] !== n.shape[0].p[1][0], n);
    await get(() => setTool("patheraser")); await drag([120, 460], [150, 488], [180, 520]); n = await only(); check("Path Eraser", n.shape[0].p.length === 2, n);
    await circles(); await menu("Object", "Path", "Offset Path..."); await page.fill("#f-d", "5 mm"); await key("Enter"); await pause(300); check("Offset Path", (await kids()).length === 4 && (await get(() => Math.round(boxOf(doc.layers[0].children[0])[0]))) === 46, await get(() => doc.layers[0].children.map(boxOf)));
    await circles(); await menu("Object", "Path", "Add Anchor Points"); check("Add Anchor Points", (await only()).shape[0].p.length === 8); await menu("Object", "Path", "Simplify..."); await key("Enter"); await pause(100); check("Simplify", (await only()).shape[0].p.length < 8, (await only()).shape[0].p.length); await shot("paths");

    // text from the clipboard of the image app
    await get(() => { const t = new DataTransfer(); t.setData("text/plain", '<svg xmlns="http://www.w3.org/2000/svg" data-ahhbode="image" width="200pt" height="100pt" viewBox="0 0 200 100"><path d="M10 20L60 20L60 70Z" fill="none" stroke="#000000" stroke-width="1"/></svg>'); pasteInPlace = true; dispatchEvent(new ClipboardEvent("paste", { clipboardData: t, bubbles: true })); }); await pause(400); n = await only(); check("a path from the image app keeps its place", n.shape && !n.fill && Math.abs((await box())[0] - 10) < 2, n);
    await page.click(".doctab >> nth=1 >> [title^=\"Close\"]"); await pause(200);

    // a zine, and back again from its own PDF
    await menu("File", "Home"); await page.waitForSelector(".cards img"); await shot("start"); await page.click('.card:has-text("Zine")'); await pause(200); check("zine", (await get(() => doc.artboards.length)) === 8 && (await get(() => doc.mode)) === "cmyk");
    await get(() => { showBoard(doc.artboards[2]); }); await page.keyboard.press("m"); const x = await get(() => board().x); await drag([x + 30, 40], [x + 200, 300]); await page.click("#export"); await pause(100); await page.click('text="Crop marks"'); await page.click("text=Booklet order"); await shot("save");
    await get(() => { window.showSaveFilePicker = undefined; }); await page.click("#saveNow"); await page.waitForFunction(() => /^Saved in/.test($("note").textContent), null, { timeout: 15000 }); check("a file is saved in the app's folder", fs.readdirSync(path.join(home, "Finished drawings")).includes("Zine.pdf"));
    const back = await get(async () => { const r = await api("export", { drawing: doc, key, format: "pdf", mode: "cmyk" }); const o = await api("open?name=back.pdf", null, r.bytes); return [o.drawing.artboards.length, [...walk(o.drawing.layers)].filter(n => n.type === "path").map(n => n.fill)]; }); check("a saved PDF opens again", back[0] === 8 && back[1].length === 1 && back[1][0].cmyk, back);
    await menu("Object", "Artboards", "Duplicate Artboard"); d = await get(() => doc); check("a copied page has its objects", d.artboards.length === 9 && d.layers[0].children.length === 2, d.layers[0].children.length); check("and comes right after it", d.artboards.every((b, i, all) => !i || b.x > all[i - 1].x) && d.artboards[3].name === "Artboard 9", d.artboards.map(b => [b.name, b.x])); await menu("Object", "Artboards", "Delete Artboard"); d = await get(() => doc); check("delete a page", d.artboards.length === 8 && d.layers[0].children.length === 1); await shot("zine");
    await pause(1200); await page.reload(); await page.waitForFunction(() => doc); check("everything is there after a restart", (await get(() => doc.artboards.length)) === 8 && (await kids()).length === 1);
    for (const f of ["eps", "bad.pdf"]) { await file("x." + f, "", Buffer.from("%!PS nothing")); await pause(500); } check("a bad file gives a plain sentence", /not made by|not a PDF/.test(await get(() => $("note").textContent)), await get(() => $("note").textContent)); check("and the drawing stays", (await get(() => doc.name)) === "Zine");
    await get(() => document.activeElement.blur()); await key("Tab"); check("the page alone", !(await page.isVisible("#right")) && !(await page.isVisible("#left"))); await key("Tab"); await key("Shift+Tab"); check("only the panels go", !(await page.isVisible("#right")) && await page.isVisible("#left")); await key("Shift+Tab");

    // several drawings, one file saved again
    await file("p.png", "image/png", picture); await pause(500); await get(async () => { choose([(await newText(30, 60), picked()[0]).id]); }); await get(async () => { $("typing").value = "Hi"; await retype(typing, { text: "Hi" }); stopTyping(); setTool("select"); chooseAll(); copy(); });
    await key("Control+n"); await page.fill("#f-name", "Second"); await key("Enter"); await pause(300); check("a second drawing in its own tab", (await page.locator(".doctab").count()) === 2 && (await get(() => doc.name)) === "Second"); await key("Control+Shift+v"); await pause(900); all = await kids();
    const seen = await get(async () => { const n = [...walk(doc.layers)].find(n => n.type === "image"); return n && (await fetch(`/drawings/${key}/${n.src}`)).status; }); check("pictures come along to another drawing", all.length === 3 && seen === 200, [all.length, seen]);
    await get(() => { window.showSaveFilePicker = undefined; }); await key("Control+s"); await page.click("#saveNow"); await page.waitForFunction(() => /^Saved in/.test($("note").textContent), null, { timeout: 15000 }); const saved = path.join(home, "Finished drawings", fs.readdirSync(path.join(home, "Finished drawings")).find(f => /^Second/.test(f))), first = fs.statSync(saved).mtimeMs; await key("Control+a"); await key("ArrowRight"); check("a star for a changed drawing", /Second\*/.test(await page.textContent(".doctab[aria-selected=true]"))); await key("Control+s"); await pause(1200); check("Ctrl+S writes the same file again", fs.statSync(saved).mtimeMs > first && !/\*/.test(await page.textContent(".doctab[aria-selected=true]")), await page.textContent(".doctab[aria-selected=true]"));
    await page.click(".doctab >> nth=0"); await pause(400); check("back to the first, with its undo", (await get(() => doc.name)) === "Zine" && (await get(() => past.length)) > 0); await page.click('.doctab >> nth=1 >> [title^="Close"]'); await pause(200); check("close a tab", (await page.locator(".doctab").count()) === 1);
    for (const w of ["Page Layout", "Simple", "Studio"]) { await menu("Window", "Workspace", w); await shot("workspace-" + w); check("workspace " + w, (await get(() => space2)) === w && await page.isVisible("#right")); }
    await tab("Layers"); check("a tab opens its panel", await page.isVisible('[data-panel="layers"]')); await tab("Layers"); check("and folds it", !(await page.isVisible('[data-panel="layers"]'))); await tab("Properties"); await menu("Help", "Keyboard Shortcuts..."); await shot("keys"); await key("Escape");
    for (const icons of ["large", "hidden"]) { await get(icons => setLook({ icons }), icons); await pause(100); await shot("icons-" + icons); check("words beside the tools", await page.isVisible('#left >> text="Rectangle"')); } await get(() => setLook({ icons: "small" }));
    await get(() => theme("light")); await pause(150); await shot("light");
    const real = errors.filter(e => !/status of 400/.test(e)); check("no errors in the page", !real.length, real);
  } catch (e) { check("the run", false, e.stack + JSON.stringify(errors)); await shot("broken"); } finally { await browser.close(); app.kill(); }
  console.log(failed ? `${failed} failed` : "all passed"); process.exit(failed ? 1 : 0);
})();
