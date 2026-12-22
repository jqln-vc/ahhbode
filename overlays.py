"""What lies over the video in an export: captions, pictures, text, and a second video.

The page works out what is shown and when. This file draws it with FFmpeg, for a frame of any size:
places are fractions of the frame, and times are seconds of the finished video.
"""
import re
import shutil
from pathlib import Path

import engine

FONTS = Path(__file__).resolve().parent / "web" / "fonts"
# libass sizes a font by its full line height, the page by its em. These come from the font file (1077 + 300 over 1000).
LINE, DESCENT = 1.377, 0.3
MOVE = 0.35  # seconds an entrance takes, the same as MOVE_TIME in web/layers.js


def pieces(at, frames, fps, layers, step):
    """Cut points for one clip: every `step` frames, and wherever a layer begins or ends."""
    cuts = {0, frames, *range(0, frames, step)}
    for layer in layers:
        for moment in (layer["from"], layer["to"]):
            cuts.add(min(frames, max(0, round(moment * fps) - at)))
    cuts = sorted(cuts)
    return [(a, b - a) for a, b in zip(cuts, cuts[1:])]


def corner(work, w, h, radius):
    """A soft-edged mask for round and rounded pictures. Made once for each size."""
    out = work / f"mask{w}x{h}r{round(radius)}.png"
    if not out.exists():
        x, y = f"max(abs(X+0.5-{w / 2})-{w / 2 - radius},0)", f"max(abs(Y+0.5-{h / 2})-{h / 2 - radius},0)"
        part = out.with_name(f"{out.stem}-{id(object())}.png")
        engine.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=black:s={w}x{h},format=gray", "-vf",
                    f"geq=lum='255*clip({radius}-hypot({x},{y})+0.5,0,1)'", "-frames:v", "1", part], cwd=work)
        part.replace(out)
    return out.name


def color(text):
    """#rrggbb as ASS writes it."""
    return f"&H00{text[5:7]}{text[3:5]}{text[1:3]}"


def clock(seconds):
    cs = max(0, round(seconds * 100))
    return f"{cs // 360000}:{cs // 6000 % 60:02}:{cs // 100 % 60:02}.{cs % 100:02}"


def plain(text):
    """Speech is data: nothing in it may act as a caption command."""
    return re.sub(r"\s+", " ", text.replace("\\", "/").replace("{", "(").replace("}", ")")).strip()


def rounded(x, y, w, h, r):
    """A rounded rectangle in ASS drawing commands."""
    k = r * 0.45
    p = lambda *v: " ".join(f"{n:.1f}" for n in v)
    return (f"m {p(x + r, y)} l {p(x + w - r, y)} b {p(x + w - k, y, x + w, y + k, x + w, y + r)} l {p(x + w, y + h - r)} "
            f"b {p(x + w, y + h - k, x + w - k, y + h, x + w - r, y + h)} l {p(x + r, y + h)} b {p(x + k, y + h, x, y + h - k, x, y + h - r)} "
            f"l {p(x, y + r)} b {p(x, y + k, x + k, y, x + r, y)}")


def write_captions(captions, out, width, height, start, end):
    """Captions between two moments, as an ASS file. `paintCaption` in web/layers.js draws the same for the preview."""
    px, style = captions["px"], captions["style"]
    accent, white, edge = color(captions["color"]), color("#fbf7f2"), color("#8c2540")
    rows = []

    def add(a, b, name, text, layer=1):
        if b > a:
            rows.append(f"Dialogue: {layer},{clock(a)},{clock(b)},{name},,0,0,0,,{text}")
    for line in captions["lines"]:
        a, b = line["from"], line["to"]
        if b <= start or a >= end:
            continue
        words = [(w[0], plain(w[2])) for w in line["words"]]
        place = f"{{\\pos({width / 2:.1f},{line['y']:.1f})}}"
        ends = [w[0] for w in words[1:]] + [line["words"][-1][1]]
        if style == "fill":
            text = "".join(f"{{\\kf{max(1, round((until - max(a, begin)) * 100))}}}{word} " for (begin, word), until in zip(words, ends))
            add(a, b, "Fill", place + text.strip())
        elif style == "word":
            for i, (begin, _) in enumerate(words):
                text = " ".join(f"{{\\1c{accent}&}}{word}{{\\1c{white}&}}" if j == i else word for j, (_, word) in enumerate(words))
                add(begin, words[i + 1][0] if i + 1 < len(words) else b, "Plain", place + text)
        elif style == "build":
            for i, (begin, _) in enumerate(words):
                shown = " ".join(word for _, word in words[:i + 1])
                rest = " ".join(word for _, word in words[i + 1:])
                add(begin, words[i + 1][0] if i + 1 < len(words) else b, "Plain", place + shown + (f"{{\\alpha&HFF&}} {rest}" if rest else ""))
        else:
            wide = line["wide"]
            box = rounded(width / 2 - wide / 2 - px * .45, line["y"] - px * 1.42, wide + px * .9, px * 1.5, px * .4)
            add(a, b, "Box", f"{{\\an7\\pos(0,0)\\p1}}{box}", 0)
            add(a, b, "Quiet", place + " ".join(word for _, word in words))
        for row in line["rows"]:
            add(a, b, "Second", f"{{\\pos({width / 2:.1f},{row['y']:.1f})}}{plain(row['text'])}")
    look = lambda name, size, first, second, line: f"Style: {name},Editor Text,{size * LINE:.2f},{first},{second},{edge},{line:.2f}"
    Path(out).write_text("\n".join([
        "[Script Info]", "ScriptType: v4.00+", f"PlayResX: {width}", f"PlayResY: {height}", "WrapStyle: 2", "ScaledBorderAndShadow: yes",
        "[V4+ Styles]", "Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,Outline,BorderStyle,Shadow,Alignment",
        *(row + ",1,0,2" for row in (look("Fill", px, accent, white, px * .075), look("Plain", px, white, white, px * .075), look("Quiet", px, white, white, 0),
                                     look("Second", px * .58, white, white, px * .58 * .075), look("Box", px, "&H6B140E14", white, 0))),
        "[Events]", "Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text", *rows]) + "\n", encoding="utf-8")
    return bool(rows)


def move_text(layer, axis):
    """How far an entrance still has to go, as an FFmpeg expression in frame sizes."""
    away = f"pow(1-clip((t-{layer['from']:.4f})/{MOVE},0,1),2)"
    return {"slide": f"-0.06*W*{away}", "rise": f"0.05*H*{away}"}[layer["move"]] if (layer["move"], axis) in (("slide", "x"), ("rise", "y")) else "0"


def draw(work, name, base, layers, captions, start, frames, rate, width, height):
    """Inputs and a filter graph that put the layers over `base`, a filter chain ending at the main picture.

    Returns (inputs, graph). The graph's result is labelled [out]. Every clock inside it runs in finished-video seconds.
    """
    fps, end = float(rate), start + frames / float(rate)
    clocked = f"setpts=N/({rate})/TB+{start:.6f}/TB"
    inputs, graph, last = [], [f"[0:v]{base},{clocked}[v0]"], "v0"
    active = [x for x in layers if x["kind"] != "look" and x["from"] < end - 0.5 / fps and x["to"] > start + 0.5 / fps]
    count = 1

    def box(b):
        x, y, w, h = round(b[0] * width), round(b[1] * height), max(2, round(b[2] * width)), max(2, round(b[3] * height))
        return x, y, w, h

    def shaped(chain, b, label):
        """Fit the picture to its box, with round corners if wanted."""
        nonlocal count
        _, _, w, h = box(b)
        graph.append(f"{chain}scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},setsar=1,format=yuva444p[{label}]")
        if b[4]:
            inputs.extend(["-loop", "1", "-framerate", str(rate), "-i", corner(work, w, h, b[4] * min(w, h))])
            graph.append(f"[{count}:v]format=gray,{clocked}[{label}k]")
            graph.append(f"[{label}][{label}k]alphamerge[{label}m]")
            count += 1
            return label + "m"
        return label

    for n, layer in enumerate(active):
        speaker = layer.get("speaker")
        if layer["kind"] == "video":
            begin = max(start, layer["from"])
            inputs.extend(["-ss", f"{layer['src'] + begin - layer['from']:.4f}", "-t", f"{end - begin + 0.5:.4f}", "-i", layer["source"]])
            clock_in = f"setpts=N/({rate})/TB+{begin:.6f}/TB"
            chain = (f"[{count}:v]fps={rate},scale=in_color_matrix={layer['matrix']}:out_color_matrix=bt709:out_range=tv,{clock_in},")
        else:
            inputs.extend(["-loop", "1", "-framerate", str(rate), "-i", layer["source"]])
            chain = f"[{count}:v]scale=out_color_matrix=bt709:out_range=tv,{clocked},"
        count += 1
        x, y, _, _ = box(layer["box"])
        top = shaped(chain, layer["box"], f"l{n}")
        if layer["move"] != "none":
            graph.append(f"[{top}]fade=t=in:st={layer['from']:.4f}:d={MOVE}:alpha=1,fade=t=out:st={layer['to'] - MOVE:.4f}:d={MOVE}:alpha=1[l{n}f]")
            top = f"l{n}f"
        when = f"enable='between(t,{layer['from'] - 0.5 / fps:.5f},{layer['to'] - 0.5 / fps:.5f})'"
        if speaker:
            graph.append(f"[{last}]split[b{n}][s{n}]")
            small = shaped(f"[s{n}]", speaker, f"p{n}")
            sx, sy, _, _ = box(speaker)
            last = f"b{n}"
        graph.append(f"[{last}][{top}]overlay=x='{x}+{move_text(layer, 'x')}':y='{y}+{move_text(layer, 'y')}':format=auto:eof_action=repeat:{when}[v{n + 1}]")
        last = f"v{n + 1}"
        if speaker:
            graph.append(f"[{last}][{small}]overlay=x={sx}:y={sy}:format=auto:{when}[v{n + 1}s]")
            last += "s"
    text = "null"
    if captions and write_captions(captions, work / f"{name}.ass", width, height, start, end):
        fonts = work / "fonts"
        if not fonts.exists():
            shutil.copytree(FONTS, fonts, ignore=lambda _, names: [x for x in names if not x.endswith(".ttf")], dirs_exist_ok=True)
        text = f"subtitles={name}.ass:fontsdir=fonts"
    graph.append(f"[{last}]{text},setpts=N/({rate})/TB,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[out]")
    return inputs, ";".join(graph)


def mix(layers):
    """Sound of the videos on top, joined with the main sound. Returns (inputs, graph) or None."""
    heard = [x for x in layers if x["kind"] == "video" and x.get("volume") and x.get("audio")]
    if not heard:
        return None
    inputs, graph = [], []
    for n, layer in enumerate(heard, 2):  # inputs 0 and 1 are the finished picture and the main sound
        inputs.extend(["-ss", f"{layer['src']:.4f}", "-t", f"{layer['to'] - layer['from']:.4f}", "-i", layer["source"]])
        graph.append(f"[{n}:a:0]aresample=48000,aformat=channel_layouts=stereo,volume={layer['volume'] / 100:.3f},"
                     f"afade=t=in:d=0.02,adelay={round(layer['from'] * 1000)}:all=1[a{n}]")
    names = "".join(f"[a{n}]" for n in range(2, 2 + len(heard)))
    graph.append(f"[1:a]{names}amix=inputs={len(heard) + 1}:duration=first:normalize=0,alimiter=limit=0.95:level=0[sound]")
    return inputs, ";".join(graph)
