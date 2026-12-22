"""What lies over the video in an export: captions, pictures, text, and a second video.

The page works out what is shown and when. This file draws it with FFmpeg, for a frame of any size:
places are fractions of the frame, and times are seconds of the finished video.
"""
import re
import shutil
import sys
from array import array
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


def draw(work, name, base, layers, captions, start, frames, rate, width, height, pixels="yuv420p"):
    """Inputs and a filter graph that put the layers over `base`, a filter chain ending at the main picture.

    Returns (inputs, graph). The graph's result is labelled [out]. Every clock inside it runs in finished-video seconds.
    """
    fps, end = float(rate), start + frames / float(rate)
    clocked = f"setpts=N/({rate})/TB+{start:.6f}/TB"
    inputs, graph, last = [], [f"[0:v]{base},{clocked}[v0]"], "v0"
    active = [x for x in layers if x["kind"] in ("video", "picture", "frames") and x["from"] < end - 0.5 / fps and x["to"] > start + 0.5 / fps]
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
        begin = max(start, layer["from"])
        if layer["kind"] == "frames":  # a drawing that moves: transparent pictures in one file, 25 a second
            inputs.extend(["-f", "image2pipe", "-framerate", "25", "-c:v", "png", "-i", layer["source"]])
            chain = (f"[{count}:v]trim=start={begin - layer['from']:.4f},setpts=PTS-STARTPTS,fps={rate},scale=out_color_matrix=bt709:out_range=tv,"
                     f"setpts=N/({rate})/TB+{begin:.6f}/TB,")
        elif layer["kind"] == "video":
            inputs.extend(["-stream_loop", "-1"] if layer.get("loop") else [])
            where, first = engine.reading(layer, layer["source"], (layer["src"] + begin - layer["from"]) % (layer.get("loop") or 1e9), end - begin + 0.5)
            inputs.extend(where)
            clock_in = f"setpts=N/({rate})/TB+{begin:.6f}/TB"
            chain = (f"[{count}:v]{first}fps={rate}:start_time=0,{engine.ordinary(layer, box(layer["box"])[2:])}scale=in_color_matrix={layer['matrix']}:out_color_matrix=bt709:out_range=tv,"
                     f"{engine.VIDEO},{engine.TAGS},{clock_in},")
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
    graph.append(f"[{last}]{text},setpts=N/({rate})/TB,scale=out_color_matrix=bt709:out_range=tv,format={pixels},{engine.TAGS}[out]")
    return inputs, ";".join(graph)


def zoom(layers, start, fps):
    """A filter that moves closer to a point, or nothing. `zoomed` in web/story.js does the same for the preview.

    Only `perspective` moves by parts of a pixel, so slow zooms do not tremble.
    """
    now = [x for x in layers if x["kind"] == "zoom" and x["from"] <= start + 0.4 / fps < x["to"]]
    if not now:
        return ""
    x = max(now, key=lambda x: x["from"])
    p = f"clip((on/{fps:.6f}+{start - x['from']:.5f})/{x['to'] - x['from']:.5f},0,1)"
    k = f"({x['k0']:.4f}+{x['k1'] - x['k0']:.4f}*{p}*{p}*(3-2*{p}))"
    left, top = f"{x['x']:.4f}*W*(1-1/{k})", f"{x['y']:.4f}*H*(1-1/{k})"
    return (f",perspective=x0='{left}':y0='{top}':x1='{left}+W/{k}':y1='{top}':x2='{left}':y2='{top}+H/{k}':"
            f"x3='{left}+W/{k}':y3='{top}+H/{k}':eval=frame:interpolation=cubic")


def write_gain(gain, out):
    """Loudness over time, 20 values a second, as a sound that music is multiplied with."""
    fine = 50  # 1000 samples a second
    points = array("h", (round(32767 * (a + (b - a) * i / fine)) for a, b in zip(gain, gain[1:] + gain[-1:]) for i in range(fine)))
    if sys.byteorder == "big":
        points.byteswap()
    Path(out).write_bytes(points.tobytes())


def mix(layers, work):
    """Music and the sound of videos on top, joined with the main sound. Returns (inputs, graph) or None."""
    heard = [x for x in layers if x["kind"] == "video" and x.get("volume") and x.get("audio")]
    music = [x for x in layers if x["kind"] == "music"]
    if not heard and not music:
        return None
    inputs, graph = [], []
    for n, layer in enumerate(heard, 2):  # inputs 0 and 1 are the finished picture and the main sound
        where, first = engine.reading(layer, layer["source"], layer["src"], layer["to"] - layer["from"], sound=True)
        inputs.extend(where)
        graph.append(f"[{n}:a:0]{first}{engine.STEADY},aresample=48000,aformat=channel_layouts=stereo,volume={layer['volume'] / 100:.3f},"
                     f"afade=t=in:d=0.02,adelay={round(layer['from'] * 1000)}:all=1[a{n}]")
    count = len(heard)
    for i, layer in enumerate(music):
        n, m, seconds = 2 + count, 2 + len(heard) + 2 * i, layer["to"] - layer["from"]
        write_gain(layer["gain"], work / f"gain{i}.raw")
        inputs.extend(["-stream_loop", "-1", "-ss", f"{layer['src']:.4f}", "-t", f"{seconds:.4f}", "-i", layer["source"],
                       "-f", "s16le", "-ar", "1000", "-ac", "1", "-i", f"gain{i}.raw"])
        shape = "aresample=48000,aformat=sample_fmts=fltp"
        graph.append(f"[{m}:a:0]asetpts=N/SR/TB,{shape}:channel_layouts=stereo,volume={layer['volume'] / 100:.3f}[t{i}];[{m + 1}:a]{shape},pan=stereo|c0=c0|c1=c0[g{i}]")
        graph.append(f"[t{i}][g{i}]amultiply,adelay={round(layer['from'] * 1000)}:all=1[a{n}]")
        count += 1
    names = "".join(f"[a{n}]" for n in range(2, 2 + count))
    graph.append(f"[1:a]{names}amix=inputs={count + 1}:duration=first:normalize=0,alimiter=limit=0.95:level=0[sound]")
    return inputs, ";".join(graph)
