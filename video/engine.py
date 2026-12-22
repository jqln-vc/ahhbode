"""Local video work: probing, previews, analysis, and export. No tokens used."""
import array
import atexit
import ctypes
import json
import math
import os
import re
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from fractions import Fraction
from functools import lru_cache
from pathlib import Path

import extras

# Encoders in order of preference: settings for the light preview, then for the export.
ENCODERS = {
    "h264_nvenc": (["-preset", "p2", "-rc", "vbr", "-cq", "27", "-b:v", "0"],
                   ["-preset", "p5", "-rc", "vbr", "-cq", "19", "-b:v", "0", "-bf", "0"]),
    "h264_amf": (["-quality", "speed", "-rc", "cqp", "-qp_i", "26", "-qp_p", "28"],
                 ["-quality", "quality", "-rc", "cqp", "-qp_i", "18", "-qp_p", "20"]),
    "h264_qsv": (["-preset", "veryfast", "-global_quality", "27"], ["-preset", "medium", "-global_quality", "20", "-bf", "0"]),
    "libx264": (["-preset", "ultrafast", "-crf", "25"], ["-preset", "veryfast", "-crf", "18"]),
    "hevc_nvenc": ([], ["-preset", "p5", "-rc", "vbr", "-cq", "25", "-b:v", "0", "-bf", "0", "-tag:v", "hvc1"]),
    "hevc_amf": ([], ["-quality", "quality", "-rc", "cqp", "-qp_i", "23", "-qp_p", "25", "-tag:v", "hvc1"]),
    "hevc_qsv": ([], ["-preset", "medium", "-global_quality", "25", "-bf", "0", "-tag:v", "hvc1"]),
    "libx265": ([], ["-preset", "veryfast", "-crf", "24", "-x265-params", "log-level=error", "-tag:v", "hvc1"]),
    "prores_ks": ([], ["-profile:v", "3", "-vendor", "apl0"]),
}
CARDS = {"nvenc": "NVIDIA graphics card", "amf": "AMD graphics card", "qsv": "Intel graphics"}
# What an export can be: file ending, encoders (the last one works on every computer), pixel format, and sound.
FORMATS = {
    "mp4": (".mp4", ("h264_nvenc", "h264_amf", "h264_qsv", "libx264"), "yuv420p", ["-c:a", "aac", "-b:a", "320k"]),
    "small": (".mp4", ("hevc_nvenc", "hevc_amf", "hevc_qsv", "libx265"), "yuv420p", ["-c:a", "aac", "-b:a", "192k"]),
    "edit": (".mov", ("prores_ks",), "yuv422p10le", ["-c:a", "pcm_s16le"]),
    "sound": (".mp3", (), "", ["-c:a", "libmp3lame", "-b:a", "192k"]),
}


@lru_cache(maxsize=None)
def encoder(kind="mp4"):
    """The fastest encoder for a format that really works here, found by encoding a few frames with each."""
    names, wanted = FORMATS[kind][1], os.environ.get("EDITOR_ENCODER")
    if not names:
        return ""
    if wanted in ENCODERS:  # the same card, or the processor, for every format
        names = [n for n in names if n.split("_")[-1] == wanted.split("_")[-1]] + [names[-1]]
    for name in names[:-1]:
        try:
            for settings in ENCODERS[name]:
                run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=s=640x360:d=0.2", "-c:v", name, *settings, "-f", "null", "-"])
            return name
        except (RuntimeError, OSError):
            continue
    return names[-1]


def device(kind="mp4"):
    return CARDS.get(encoder(kind).split("_")[-1], "processor")


def run(args, cwd=None, text=False):
    done = subprocess.run([str(a) for a in args], cwd=cwd, capture_output=True, stdin=subprocess.DEVNULL)
    if done.returncode:
        raise RuntimeError(done.stderr.decode("utf-8", "replace").strip()[-400:])
    return done.stderr.decode("utf-8", "replace") if text else done.stdout


RUNNING = set()
atexit.register(lambda: [job.kill() for job in list(RUNNING)])  # nothing keeps working after the editor closes


def run_progress(args, seconds, progress, cwd=None):
    """Like `run`, for long work: reports how far FFmpeg has come."""
    # Lower priority, so the editor and the rest of the computer stay responsive meanwhile.
    calm = {"creationflags": subprocess.BELOW_NORMAL_PRIORITY_CLASS} if sys.platform == "win32" else {}
    first = args[:1] if sys.platform == "win32" else ["nice", "-n", "10", *args[:1]]
    with subprocess.Popen([str(a) for a in first + ["-progress", "pipe:1", "-nostats"] + args[1:]], stdin=subprocess.DEVNULL, cwd=cwd, **calm,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace") as job:
        RUNNING.add(job)
        for row in job.stdout:
            if row.startswith("out_time_us=") and row[12:].strip().isdigit():
                progress(min(1, int(row[12:]) / 1e6 / max(seconds, 0.1)))
        problem = job.stderr.read()
        RUNNING.discard(job)
    if job.returncode:
        raise RuntimeError(problem.strip()[-400:])


def thumbnails(item, source, out, count):
    """One strip of small pictures. Jumps to each moment, so long videos stay quick."""
    w, h, duration = 128, 72, item["duration"]

    def one(i):
        raw = run(["ffmpeg", "-v", "error", "-threads", "1", "-ss", f"{duration * (i + 0.5) / count:.3f}", "-noaccurate_seek",
                   "-i", source, "-vf", f"{ordinary(item, (w, h))}scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}", "-an",
                   "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], cwd=table_folder(item))
        return raw if len(raw) == w * h * 3 else bytes(w * h * 3)
    with ThreadPoolExecutor(4) as pool:
        tiles = list(pool.map(one, range(count)))
    line = w * 3
    strip = b"".join(t[y * line:(y + 1) * line] for y in range(h) for t in tiles)
    done = subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w * count}x{h}",
                           "-i", "-", "-q:v", "4", str(out)], input=strip, capture_output=True)
    if done.returncode:
        raise RuntimeError(done.stderr.decode("utf-8", "replace")[-400:])


def probe(path):
    data = json.loads(run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", path]))
    video = next((s for s in data["streams"] if s["codec_type"] == "video"
                  and not s.get("disposition", {}).get("attached_pic")), None)
    if not video:
        raise RuntimeError("This file has no video.")
    width, height = video["width"], video["height"]
    guess = "bt709" if height >= 720 else "bt601"
    wide, high = map(int, (video.get("sample_aspect_ratio") or "1:1").split(":"))
    stretch = wide > 0 and high > 0 and wide != high  # pixels that are not square, as in older cameras
    if stretch:
        width = round(width * wide / high / 2) * 2
    turn = next((abs(int(d["rotation"])) for d in video.get("side_data_list", []) if "rotation" in d), 0)
    if turn % 180 == 90:
        width, height = height, width
    sound = next((s["codec_name"] for s in data["streams"] if s["codec_type"] == "audio"), None)
    origin = float(data["format"].get("start_time") or 0)
    space, curve = video.get("color_space"), video.get("color_transfer")
    return {"duration": float(video.get("duration") or data["format"]["duration"]),
            "width": width, "height": height, "fps": steady_rate(video.get("avg_frame_rate"), video.get("r_frame_rate")),
            "audio": bool(sound), "sound_codec": sound,
            "matrix": {"bt709": "bt709", "bt2020nc": "bt2020", "smpte170m": "bt601", "bt470bg": "bt601"}.get(space, guess),
            "codec": video["codec_name"], "pix": video.get("pix_fmt", ""), "stretch": stretch,
            "hdr": {"smpte2084": "pq", "arib-std-b67": "hlg"}.get(curve) or ("wide" if video.get("color_primaries") == "bt2020" else None),
            "interlaced": video.get("field_order") in ("tt", "bb", "tb", "bt"), "stream": data["format"]["format_name"] == "mpegts",
            # What the file's clock shows at its beginning, and the seconds until the first picture, often a part of a frame.
            "origin": origin, "late": max(0.0, round(float(video.get("start_time") or 0) - origin, 5))}


def steady_rate(average, base):
    """Frames per second to work with. Phones vary the time between frames, so their average is an odd number.

    60 is the most: TikTok refuses more, and YouTube lists nothing above it.
    """
    average, base = (float(Fraction(x)) if x and not x.endswith("/0") else 0 for x in (average, base))
    fps = average or base
    if not 1 <= fps <= 1000:
        return 30.0
    usual = [24000 / 1001, 24, 25, 30000 / 1001, 30, 48, 50, 60000 / 1001, 60]
    if abs(average - base) > 0.001 * fps:
        same = next((u for u in usual if abs(u - base) < 0.001), None)
        fps = same if same and fps * 0.98 <= same <= fps * 1.5 else next((u for u in usual if u >= fps * 0.98), fps)
    while fps > 60.01:
        fps /= 2
    return fps


TRAITS = ("matrix", "width", "height", "stretch", "hdr", "interlaced", "stream", "origin")  # what `ordinary` and `reading` need to know
PLAIN = {"matrix": "bt709", "stretch": False, "hdr": None, "interlaced": False, "stream": False, "origin": 0.0, "late": 0.0}  # for clips the editor made itself
VIDEO = "format=" + "|".join(f"yuv{c}p{d}" for d in ("", "10le") for c in (420, 422, 444))  # leaves out the kinds with a color range of their own
COPY = "-copyts"  # see `reading`
TAGS = "setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709"  # without it, a later step converts colors twice


def ordinary(item, near=None):
    """Filters that turn an unusual recording into common video: no interlacing, square pixels, no HDR.

    For HDR, FFmpeg must run in a folder that holds the table: see `table_folder`. The table is slow on large pictures,
    so `near`, the (width, height) that is needed in the end, lets it work on a smaller one.
    """
    steps = ""
    if item.get("interlaced"):
        steps += "bwdif=mode=send_frame:deint=interlaced,"
    if item.get("stretch"):
        steps += f"scale={item['width']}:{item['height']},setsar=1,"
    if item.get("hdr"):
        k = min(1, max(near[0] / item["width"], near[1] / item["height"])) if near else 1
        size = f"{round(item['width'] * k)}:{round(item['height'] * k)}:" if k < 1 else ""
        steps += f"scale={size}in_color_matrix={item['matrix']},format=gbrp10le,lut3d=hdr-{item['hdr']}.cube:interp=tetrahedral,"
    return steps


def reading(item, source, start, seconds, sound=False):
    """Input options, and the filter that must come first, to read a recording from an exact moment.

    The command must also have COPY. Camera files (.mts) have no list of full pictures: FFmpeg may land after one and
    lose the start, so begin earlier there. It would also restart their clock where it lands, so keep the file's own clock.
    """
    early, a = min(start, 5) if item.get("stream") else 0, "a" if sound else ""
    clock = start + (item.get("origin") or 0)
    return (["-ss", f"{start - early:.5f}", "-t", f"{seconds + early:.4f}", "-i", source], f"{a}trim=start={clock:.5f},{a}setpts=PTS-{clock:.5f}/TB,")


def table_folder(item):
    if not item.get("hdr"):
        return None
    folder = extras.DATA / "cache" / "hdr"
    folder.mkdir(parents=True, exist_ok=True)
    write_table(item["hdr"], folder)
    return folder


def write_table(kind, folder, size=33):
    """A table from HDR (PQ or HLG, BT.2020) to ordinary BT.709 colors, for FFmpeg's `lut3d`.

    HDR white is 203 cd/m2 (ITU-R BT.2408). Up to 0.6 of it stays as it is, and what is brighter is compressed up to
    1000 cd/m2, with one factor for all three colors, so skin keeps its hue. "wide" is BT.2020 color without HDR.
    """
    out = Path(folder) / f"hdr-{kind}.cube"
    if out.exists():
        return
    knee, top = 0.6, (1000 / 203 - 0.6) / 0.4

    def light(v):  # code value to light, where 1 is white
        if kind == "wide":
            return v ** 2.4
        if kind == "hlg":  # ITU-R BT.2100; the brightness of the scene is applied below
            return v * v / 3 if v <= 0.5 else (math.exp((v - 0.55991073) / 0.17883277) + 0.28466892) / 12
        p = v ** (1 / 78.84375)
        return (max(p - 0.8359375, 0) / (18.8515625 - 18.6875 * p)) ** (1 / 0.1593017578125) * 10000 / 203
    axis = [light(i / (size - 1)) for i in range(size)]
    rows = [f"LUT_3D_SIZE {size}"]
    for b in axis:
        for g in axis:
            for r in axis:
                k = 1.0
                if kind == "hlg":
                    k = (0.2627 * r + 0.678 * g + 0.0593 * b) ** 0.2 * 1000 / 203
                high = max(r, g, b) * k
                if kind != "wide" and high > knee:
                    t = (high - knee) / 0.4
                    k *= min(1, knee + 0.4 * t * (1 + t / top ** 2) / (1 + t)) / high
                rgb = (1.660491 * r - 0.587641 * g - 0.07285 * b, -0.12455 * r + 1.1329 * g - 0.008349 * b, -0.018151 * r - 0.100579 * g + 1.11873 * b)
                rows.append(" ".join(f"{min(1, max(0, x * k)) ** (1 / 2.4):.5f}" for x in rgb))
    part = out.with_name(f"{os.urandom(4).hex()}.part")
    part.write_text("\n".join(rows) + "\n")
    part.replace(out)


def picture_size(path):
    """Width and height of a still picture. Anything else is refused."""
    try:
        data = json.loads(run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,width,height", "-of", "json", path]))
        stream = data["streams"][0]
        if stream["codec_name"] in ("png", "mjpeg", "webp") and stream["width"] and stream["height"]:
            return {"width": stream["width"], "height": stream["height"]}
    except (RuntimeError, LookupError):
        pass
    raise RuntimeError("This picture could not be opened.")


def frame(item, source, at):
    """One picture, shown while a preview is still being made."""
    where, first = reading(item, source, at, 2)
    return run(["ffmpeg", "-v", "error", COPY, *where, "-frames:v", "1", "-an",
                "-vf", f"{first}{ordinary(item, (1280, 1))}scale='min(1280,iw)':-2", "-q:v", "4", "-f", "mjpeg", "-"], cwd=table_folder(item))


STEADY = "aresample=async=1:first_pts=0"  # sound that begins later than the picture, or has gaps, stays in step


def make_preview(source, info, out, progress):
    """A light copy for recordings the browser cannot play. Uses the graphics card when there is one."""
    def attempt(name, decode):
        run_progress(["ffmpeg", "-v", "error", "-y", *decode, "-i", source, "-map", "0:v:0", "-map", "0:a:0?",
                      "-vf", f"{ordinary(info, (1280, 1))}scale='min(1280,iw)':-2:in_color_matrix={info['matrix']}:out_color_matrix=bt709:out_range=tv,format=yuv420p,{TAGS}", "-c:v", name, *ENCODERS[name][0], "-g", "30",
                      "-af", STEADY, "-c:a", "aac", "-movflags", "+faststart", "-f", "mp4", part], info["duration"], progress, table_folder(info))
    part = out.with_suffix(".part").resolve()
    try:
        attempt(encoder(), ["-hwaccel", "auto"])
    except RuntimeError:
        attempt("libx264", [])
    part.replace(out)


def waveform(source, duration, progress):
    """Loudest level in each twentieth of a second, from 0 to 1."""
    peaks = []
    with subprocess.Popen(["ffmpeg", "-v", "quiet", "-i", str(source), "-map", "0:a:0", "-vn", "-af", STEADY, "-ac", "1", "-ar", "8000",
                           "-f", "s16le", "-"], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE) as job:
        while block := job.stdout.read(800 * 1200):  # one minute
            raw = array.array("h", block[:len(block) // 2 * 2])
            peaks += [round(max(max(c), -min(c)) / 32768, 3) for c in (raw[i:i + 400] for i in range(0, len(raw), 400))]
            progress(min(1, len(peaks) / 20 / duration))
    return peaks


def find_silence(source, threshold=-35, minimum=0.6, padding=0.12):
    log = run(["ffmpeg", "-hide_banner", "-i", source, "-vn", "-af",
               f"silencedetect=noise={threshold}dB:d={minimum}", "-f", "null", "-"], text=True)
    starts = [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", log)]
    ends = [float(x) for x in re.findall(r"silence_end: (-?[\d.]+)", log)]
    if len(ends) < len(starts):
        ends.append(probe(source)["duration"])
    spans = [(max(0, a) + (padding if a > 0.05 else 0), b - padding) for a, b in zip(starts, ends)]
    return [[round(a, 3), round(b, 3)] for a, b in spans if b - a > 0.2]


def white_balance(item, source):
    """Gray-world estimate: the average of a balanced picture is close to neutral."""
    duration = item["duration"]
    raw = b"".join(run(["ffmpeg", "-v", "error", "-ss", f"{duration * (i + 0.5) / 8:.3f}", "-i", source, "-vf",
                        f"{ordinary(item, (64, 36))}scale=64:36", "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], cwd=table_folder(item)) for i in range(8))
    total, n = [0, 0, 0], 0
    for i in range(0, len(raw) - 2, 3):
        r, g, b = raw[i], raw[i + 1], raw[i + 2]
        if max(r, g, b) < 245 and max(r, g, b) > 20:
            total[0] += r; total[1] += g; total[2] += b; n += 1
    if n < 100 or min(total) == 0:
        return {"temperature": 0, "tint": 0}
    r, g, b = (t / n for t in total)
    ratio = b / r  # red gain divided by blue gain that would make them equal
    temp = (ratio - 1) / (ratio + 1) / 0.25
    red, blue = 1 + 0.25 * temp, 1 - 0.25 * temp
    green = (r * red + b * blue) / 2 / g
    # Correct 60 percent: a full gray-world fix drains scenes that are meant to be warm.
    limit = lambda v: max(-40, min(40, round(v * 60)))
    return {"temperature": limit(temp), "tint": limit((1 - green) / 0.15)}


def loudness_gain(source, target=-16.0):
    log = run(["ffmpeg", "-hide_banner", "-i", source, "-vn", "-af", "ebur128", "-f", "null", "-"], text=True)
    found = re.findall(r"I:\s+(-?[\d.]+) LUFS", log)
    if not found or float(found[-1]) <= -69:
        return 100
    return max(0, min(200, round(100 * 10 ** ((target - float(found[-1])) / 20))))


def color_matrix(c):
    """The 3x4 matrix the preview also uses (see `colorMatrix` in web/app.js)."""
    t, n = c.get("temperature", 0) / 100, c.get("tint", 0) / 100
    gains = [1 + 0.25 * t, 1 - 0.15 * n, 1 - 0.25 * t]
    s, k = 1 + c.get("saturation", 0) / 100, 1 + c.get("contrast", 0) / 200
    offset = 0.5 * (1 - k) + c.get("brightness", 0) / 400
    luma = [0.2126, 0.7152, 0.0722]
    return [[k * ((1 - s) * luma[j] + (s if i == j else 0)) * gains[j] for j in range(3)] + [offset]
            for i in range(3)]


def write_lut(path, color, size=17):
    m = color_matrix(color)
    rows = [f"LUT_3D_SIZE {size}"]
    axis = [i / (size - 1) for i in range(size)]
    for b in axis:
        for g in axis:
            for r in axis:
                rows.append(" ".join(f"{min(1, max(0, x[0] * r + x[1] * g + x[2] * b + x[3])):.6f}" for x in m))
    Path(path).write_text("\n".join(rows) + "\n")


def contact_sheet(shots, out):
    """Nine or fewer frames in one 960x540 image. shots = [(recording, path, seconds)]"""
    args, tables = ["ffmpeg", "-v", "error", "-y"], None
    for item, _, _ in shots:
        tables = table_folder(item) or tables  # one folder holds them all
    for _, path, at in shots:
        args += ["-ss", f"{at:.3f}", "-i", path]
    scale = "".join(f"[{i}:v]{ordinary(item, (320, 180))}scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:-1:-1,setsar=1,"
                    f"trim=end_frame=1[v{i}];" for i, (item, _, _) in enumerate(shots))
    joined = "".join(f"[v{i}]" for i in range(len(shots)))
    run(args + ["-filter_complex", f"{scale}{joined}concat=n={len(shots)},tile=3x3[o]", "-map", "[o]",
                "-frames:v", "1", "-q:v", "4", out], cwd=tables)
    return Path(out).read_bytes()


def whisper_model(language):
    """The model for a language. See `transcribe` for the reason."""
    return os.environ.get("EDITOR_WHISPER_MODEL") or ("small" if language in ("en", "pt") else "turbo")


def transcribe(source, duration, language, progress):
    """Speech to timed words, on this computer.

    Whisper's small model is much weaker in Ukrainian than in English or Portuguese
    (19.3, 6.1, and 7.3 percent word errors on Fleurs, arXiv:2212.04356), so
    Ukrainian and automatic detection use the larger turbo model.
    """
    from faster_whisper import WhisperModel
    name = whisper_model(language)

    def attempt(device):
        lines = []
        model = WhisperModel(extras.model_path(name) or name, device=device, compute_type="auto")
        options = {"language": language or None, "word_timestamps": True, "vad_filter": True}
        if device == "cuda":  # several passages at once
            from faster_whisper import BatchedInferencePipeline
            segments, facts = BatchedInferencePipeline(model=model).transcribe(str(source), batch_size=8, **options)
        else:
            segments, facts = model.transcribe(str(source), **options)
        for s in segments:  # the model works while this loop runs
            lines.append({"start": round(s.start, 2), "end": round(s.end, 2),
                          "words": [[round(w.start, 2), round(w.end, 2), w.word.strip()] for w in s.words]})
            progress(min(1, s.end / duration))
        return lines, facts.language
    if whisper_card():
        try:
            return attempt("cuda")
        except Exception as error:  # for example, too little graphics memory
            print("Transcribing on the processor instead:", error)
    return attempt("cpu")


@lru_cache(maxsize=1)
def whisper_card():
    """Whether Whisper can use an NVIDIA card. A missing library would stop the whole program, so look first."""
    try:
        import ctranslate2
        if not ctranslate2.get_cuda_device_count():
            return False
        names = ("libcublas.so.12", "libcudnn.so.9")
        if sys.platform == "win32":
            names = ("cublas64_12.dll", "cudnn64_9.dll")
            for extra in (extras.ROOT / "gpu", extras.GPU):
                if extra.is_dir():
                    os.add_dll_directory(str(extra))
                    os.environ["PATH"] = f"{extra}{os.pathsep}{os.environ['PATH']}"
        for library in names:
            ctypes.CDLL(library)
        return True
    except (ImportError, OSError, AttributeError):
        return False


# FFmpeg's speech cleaner (RNNoise) with a model made for speech over the noise of a recording. It works 10 ms late.
VOICE_MODEL = Path(__file__).resolve().parent / "assets" / "voice.rnnn"
VOICE = "aformat=sample_fmts=fltp:sample_rates=48000,arnndn=m=voice.rnnn,atrim=start_sample=480,asetpts=PTS-STARTPTS"


def voice_sample(source, start, seconds=6):
    """A few seconds of cleaned sound, to hear the difference before an export."""
    return run(["ffmpeg", "-v", "error", "-ss", f"{start:.3f}", "-t", seconds, "-i", source, "-vn", "-af", VOICE, "-c:a", "pcm_s16le", "-f", "wav", "-"], cwd=VOICE_MODEL.parent)


def sound_length(path):
    """Seconds of a sound file. Fails if it holds no sound."""
    found = json.loads(run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=index:format=duration", "-of", "json", path]))
    if not found.get("streams") or float(found["format"].get("duration", 0)) < 0.1:
        raise ValueError("This file has no sound that can be played.")
    return float(found["format"]["duration"])


def crop_filter(path, shift, info, size, start, seconds):
    """Cut a frame of another shape out of the picture, moving along `path` = [[second in the recording, centre 0 to 1], ...].

    Must place the frame like `aim` in web/shorts.js, so preview and export match.
    """
    width, height = info["width"], info["height"]
    w, h = min(width, round(height * size[0] / size[1] / 2) * 2), min(height, round(width * size[1] / size[0] / 2) * 2)
    room = width - w

    def left(centre):
        return max(0, min(room, (centre + shift) * width - w / 2))
    points = [(t - start, left(c)) for t, c in path or [(0, 0.5)]]
    # Only the moves inside this piece. The one before and the one after give the slope at its edges.
    first = max((i for i, p in enumerate(points) if p[0] <= 0), default=0)
    last = min((i for i, p in enumerate(points) if p[0] >= seconds), default=len(points) - 1)
    points = points[first:max(first, last) + 1]

    def moves(part):  # halves, because FFmpeg refuses deeply nested conditions
        if len(part) == 1:
            return f"{part[0][1]:.1f}"
        if len(part) == 2:
            (a, x), (b, y) = part
            return f"({x:.1f}+({y - x:.1f})*clip((t-({a:.3f}))/{max(0.001, b - a):.3f},0,1))"
        half = len(part) // 2
        return f"if(lt(t,{part[half][0]:.3f}),{moves(part[:half + 1])},{moves(part[half:])})"
    return f"crop={w}:{h}:x='{moves(points)}':y=(ih-oh)/2,"


def export(segments, media, work, out, progress, layers=(), captions=None, size=None, kind="mp4", scaled=None):
    """Render, with the graphics card when it works, otherwise with the processor.

    size = (width, height) cuts a frame of another shape out of the picture. Without it, the first clip decides, and
    scaled = (width, height) makes it smaller. kind is one of FORMATS.
    """
    spare = FORMATS[kind][1][-1:]
    try:
        return render(segments, media, work, out, progress, encoder(kind), layers, captions, size, kind, scaled)
    except RuntimeError as error:
        if encoder(kind) in ("", *spare):
            raise
        print("Exporting on the processor instead:", error)
        progress(0)
        return render(segments, media, work, out, progress, spare[0], layers, captions, size, kind, scaled)


def render(segments, media, work, out, progress, codec, layers=(), captions=None, size=None, kind="mp4", scaled=None):
    """Pictures in pieces of up to 30 seconds with exact frame counts, sound per clip, then join.

    Short pieces let several run at once, also in an uncut hour. Sound is not split, so no clicks appear.
    """
    import looks
    import overlays
    if any(seg.get("denoise") for seg in segments):
        shutil.copyfile(VOICE_MODEL, work / "voice.rnnn")
    first = media[segments[0]["m"]]
    width, height = size or scaled or (first["width"] // 2 * 2, first["height"] // 2 * 2)
    for item in [media[seg["m"]] for seg in segments] + list(layers):
        if item.get("hdr"):
            write_table(item["hdr"], work)
    rate = Fraction(first["fps"]).limit_denominator(1001)
    fps, cubes, jobs, begin = float(rate), {}, [], 0  # begin: where this clip starts, in frames of the finished video
    for i, seg in enumerate(segments):
        key = json.dumps(seg["color"], sort_keys=True)
        if any(seg["color"].values()) and key not in cubes:
            cubes[key] = f"look{len(cubes)}.cube"
            write_lut(work / cubes[key], seg["color"])
        frames, step = max(1, round((seg["out"] - seg["in"]) * fps)), round(30 * fps)
        jobs.append(("sound", f"s{i:04d}.wav", seg, 0, frames))
        parts = overlays.pieces(begin, frames, fps, layers, step)
        jobs += [] if kind == "sound" else [("picture", f"p{i:04d}_{k:04d}.mov", dict(seg, begin=begin), at, count) for k, (at, count) in enumerate(parts)]
        begin += frames

    def picture(name, seg, at, frames):
        item = media[seg["m"]]
        cube = cubes.get(json.dumps(seg["color"], sort_keys=True))
        look = f"format=gbrp,lut3d={cube}," if cube else ""  # untouched color skips two conversions
        # Start on a real frame of the recording, a tenth early, so no frame is skipped or repeated where pieces meet.
        late = item.get("late", 0)
        near = round((seg["in"] - late) * item["fps"])
        near = 0 if near < 0 and late < 1 / item["fps"] else near
        start = max(0, near / item["fps"] + late + at / fps - 0.1 / item["fps"])
        crop = crop_filter(seg.get("crop"), seg.get("shift", 0), item, size, start, frames / fps) if size else ""
        moment = (seg["begin"] + at) / fps
        cover = looks.of(layers, moment)
        if cover:  # these frames are redrawn around the speaker first, then treated like the recording
            item, zero = looks.full(item, item["source"], start, frames / fps + 0.5, cover, work / f"look-{name}")
            start = max(0, start - zero)
        where, begin = reading(item, item["source"], start, frames / fps + 0.5)
        # "start_time" repeats the first picture when a recording's picture begins later than its sound.
        base = (f"{begin}fps={rate}:start_time=0,{ordinary(item, None if size else (width, height))}{crop}scale={width}:{height}:force_original_aspect_ratio=decrease:"
                f"in_color_matrix={item['matrix']}:out_color_matrix=bt709:out_range=tv,{VIDEO},{TAGS},"
                f"pad={width}:{height}:-1:-1,setsar=1,{look}tpad=stop_mode=clone:stop=5{overlays.zoom(layers, moment, fps)}")
        inputs, graph = overlays.draw(work, name, base, layers, captions, moment, frames, rate, width, height, FORMATS[kind][2])
        run(["ffmpeg", "-v", "error", "-y", COPY, *where, *inputs, "-an",
             "-filter_complex", graph, "-map", "[out]", "-frames:v", frames, "-c:v", codec, *ENCODERS[codec][1], "-video_track_timescale", "90000",
             "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", name], cwd=work)
        if cover:
            Path(item["source"]).unlink()  # large, and no longer needed

    def sound(name, seg, at, frames):
        item, length = media[seg["m"]], frames / fps
        source, first = ["-f", "lavfi", "-t", "1", "-i", "anullsrc=r=48000:cl=stereo"], ""
        if item["audio"]:
            source, first = reading(item, item["source"], seg["in"], length + 0.5, sound=True)
            source += ["-map", "0:a:0"]
        clean = f"{VOICE}," if seg.get("denoise") else ""
        fade = min(0.008, length / 4)  # avoids clicks at cuts
        run(["ffmpeg", "-v", "error", "-y", COPY, *source, "-vn",
             "-af", f"{first}{STEADY},{clean}volume={seg['volume'] / 100:.3f},alimiter=limit=0.95:level=0,"
                    f"aresample=48000,aformat=channel_layouts=stereo,apad,atrim=end_sample={round(length * 48000)},"
                    f"afade=t=in:d={fade},afade=t=out:st={length - fade}:d={fade}", "-c:a", "pcm_s16le", name], cwd=work)

    total, done, cores = sum(j[4] for j in jobs), 0, os.cpu_count() or 1
    with ThreadPoolExecutor(max(1, min(4 if codec == "h264_nvenc" else 2, cores // 2))) as pool:
        waiting = [pool.submit(sound if kind == "sound" else picture, name, seg, at, frames) for kind, name, seg, at, frames in jobs]
        try:
            for task, job in zip(waiting, jobs):
                task.result()
                done += job[4]
                progress(0.97 * done / total)
        except BaseException:
            pool.shutdown(cancel_futures=True)
            raise
    for track in ("sound", "picture"):
        (work / f"{track}.txt").write_text("".join(f"file '{j[1]}'\nduration {j[4] / fps:.6f}\n" for j in jobs if j[0] == track))
    extra, graph = overlays.mix(layers, work) or ([], None)
    tracks = (["sound"] if kind == "sound" else ["picture", "sound"])
    lists = [x for name in tracks for x in ("-f", "concat", "-safe", "0", "-i", f"{name}.txt")]
    pictures = [] if kind == "sound" else ["-map", "0:v", "-c:v", "copy", *(["-tag:v", "hvc1"] if kind == "small" else [])]
    run(["ffmpeg", "-v", "error", "-y", COPY, *(lists if pictures or not graph else ["-f", "lavfi", "-i", "anullsrc", *lists]), *extra,  # `mix` counts on the sound being input 1
         *(["-filter_complex", graph] if graph else []), *pictures, "-map", "[sound]" if graph else f"{len(tracks) - 1}:a", *FORMATS[kind][3],
         *(["-movflags", "+faststart"] if pictures else []), out], cwd=work)
