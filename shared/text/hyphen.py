"""Where words may be divided. Franklin M. Liang, "Word Hy-phen-a-tion by Com-put-er", 1983, with the word patterns of the
project hyph-utf8 (https://www.hyphenation.org/tex). The license of each language stands at the top of its file."""
import re
from functools import lru_cache
from pathlib import Path

FILES = {"uk": ("uk.tex", 2, 2), "pt": ("pt.tex", 2, 3), "en": ("en.tex", 2, 3)}


@lru_cache
def patterns(language):
    text = re.sub(r"%.*", "", (Path(__file__).parent / "hyphens" / FILES[language][0]).read_text(encoding="utf-8"))
    block = lambda name: (re.search(r"\\" + name + r"\{(.*?)\}", text, re.S) or ["", ""])[1].split()
    found = {}
    for p in block("patterns"):
        letters = re.sub(r"\d", "", p)
        points, i = [0] * (len(letters) + 1), 0
        for c in p:
            if c.isdigit():
                points[i] = int(c)
            else:
                i += 1
        found[letters] = points
    words = {w.replace("-", ""): [i - n for n, i in enumerate(m.start() for m in re.finditer("-", w))] for w in block("hyphenation")}
    return found, words, max(map(len, found))


@lru_cache(maxsize=20000)
def places(word, language, before=2, after=2):
    """Numbers of letters after which the word may be divided."""
    language = (language or "").split("-")[0].lower()
    if language not in FILES:
        return ()
    found, words, long = patterns(language)
    low = word.lower().replace("’", "'")
    before, after = max(before, FILES[language][1]), max(after, FILES[language][2])
    if low in words:
        cuts = words[low]
    else:
        w = f".{low}."
        points = [0] * (len(w) + 1)
        for i in range(len(w)):
            for j in range(i + 1, min(i + long, len(w)) + 1):
                if p := found.get(w[i:j]):
                    for k, v in enumerate(p):
                        points[i + k] = max(points[i + k], v)
        cuts = [i - 1 for i in range(2, len(w) - 1) if points[i] % 2]
    return tuple(c for c in cuts if before <= c <= len(word) - after)
