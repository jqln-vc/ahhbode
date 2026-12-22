"""Fonts inside PDF files: which letters the codes stand for, how wide they are, and their outlines."""
import io
import os
import re
import tempfile

import pikepdf
from fontTools import agl
from fontTools.cffLib import CFFFontSet
from fontTools.encodings.MacRoman import MacRoman
from fontTools.encodings.StandardEncoding import StandardEncoding
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont

import fonts
from shapes import Pen


JOINED = {"\ufb00": "ff", "\ufb01": "fi", "\ufb02": "fl", "\ufb03": "ffi", "\ufb04": "ffl", "\u00a0": " "}  # letters that share one drawing


class Unsupported(Exception):
    """The caller keeps this text as a picture instead."""


def _win():
    names = [".notdef"] * 256
    for code in range(32, 256):
        try:
            names[code] = agl.UV2AGL.get(ord(bytes([code]).decode("cp1252")), ".notdef")
        except UnicodeDecodeError:
            names[code] = "bullet"
    names[0xA0], names[0xAD] = "space", "hyphen"
    return names


ENCODINGS = {"/WinAnsiEncoding": _win(), "/MacRomanEncoding": MacRoman, "/StandardEncoding": StandardEncoding}


def read_cmap(raw):
    """The letters for each code, and the number of bytes per code, from a ToUnicode table."""
    text, out, sizes = raw.decode("latin-1"), {}, set()
    word = lambda h: bytes.fromhex(re.sub(r"\s", "", h).ljust(4, "0") if len(h) < 4 else re.sub(r"\s", "", h)).decode("utf-16-be", "ignore")
    for block in re.findall(r"begincodespacerange(.*?)endcodespacerange", text, re.S):
        sizes |= {len(h) // 2 for h in re.findall(r"<([0-9A-Fa-f]+)>", block)}
    for block in re.findall(r"beginbfchar(.*?)endbfchar", text, re.S):
        for code, letters in re.findall(r"<\s*([0-9A-Fa-f]+)\s*>\s*<([0-9A-Fa-f\s]*)>", block):
            out[int(code, 16)] = word(letters)
    for block in re.findall(r"beginbfrange(.*?)endbfrange", text, re.S):
        for low, high, many, one in re.findall(r"<\s*([0-9A-Fa-f]+)\s*>\s*<\s*([0-9A-Fa-f]+)\s*>\s*(?:\[(.*?)\]|<([0-9A-Fa-f\s]*)>)", block, re.S):
            low, high = int(low, 16), min(int(high, 16), int(low, 16) + 65535)
            if many:
                for i, letters in enumerate(re.findall(r"<([0-9A-Fa-f\s]*)>", many)):
                    out[low + i] = word(letters)
            else:
                first = word(one)
                for i in range(high - low + 1):
                    if first:
                        out[low + i] = first[:-1] + chr(min(ord(first[-1]) + i, 0x10FFFF))
    return out, sizes


class PdfFont:
    def __init__(self, obj):
        self.obj = obj
        self.kind = str(obj.Subtype)
        if self.kind == "/Type3":
            raise Unsupported("letters that are drawings")
        self.wide = self.kind == "/Type0"
        inner = obj.DescendantFonts[0] if self.wide else obj
        self.name = str(inner.get("/BaseFont", obj.get("/BaseFont", "/Unknown")))[1:]
        about = inner.get("/FontDescriptor")
        self.symbolic = bool(about and int(about.get("/Flags", 0)) & 4)
        self.letters, sizes = {}, set()
        if isinstance(obj.get("/ToUnicode"), pikepdf.Stream):
            try:
                self.letters, sizes = read_cmap(obj.ToUnicode.read_bytes())
            except ValueError:
                pass
        self.cids = None
        self.missing = float(about.get("/MissingWidth", 0)) if about else 0
        self.widths, self.gids, self.names = {}, None, None
        if self.wide:
            self._read_wide(inner)
        else:
            first = int(obj.get("/FirstChar", 0))
            self.widths = {first + i: float(w) for i, w in enumerate(obj.get("/Widths", []))}
            self._read_encoding(obj)
        self.font = self.cff = self.type1 = self.system = None
        self.cache = {}
        self._read_program(about)

    def _read_wide(self, inner):
        way = self.obj.Encoding
        if not isinstance(way, pikepdf.Name) or str(way) != "/Identity-H":
            raise Unsupported("an unusual letter table")
        self.missing = float(inner.get("/DW", 1000))
        w, i = list(inner.get("/W", [])), 0
        while i < len(w):
            first = int(w[i])
            if isinstance(w[i + 1], pikepdf.Array):
                for j, v in enumerate(w[i + 1]):
                    self.widths[first + j] = float(v)
                i += 2
            else:
                for c in range(first, min(int(w[i + 1]), first + 65535) + 1):
                    self.widths[c] = float(w[i + 2])
                i += 3
        table = inner.get("/CIDToGIDMap")
        if isinstance(table, pikepdf.Stream):
            raw = table.read_bytes()
            self.gids = [raw[j] << 8 | raw[j + 1] for j in range(0, len(raw) - 1, 2)]

    def _read_encoding(self, obj):
        way = obj.get("/Encoding")
        base = None
        if isinstance(way, pikepdf.Name):
            base = ENCODINGS.get(str(way))
        elif isinstance(way, pikepdf.Dictionary):
            base = ENCODINGS.get(str(way.get("/BaseEncoding", "")))
        self.told = base is not None
        self.names = list(base) if base else [None] * 256
        if isinstance(way, pikepdf.Dictionary) and "/Differences" in way:
            code = 0
            for item in way.Differences:
                if str(item).startswith("/"):
                    if code < 256:
                        self.names[code] = str(item)[1:]
                    code += 1
                else:
                    code = int(item)

    def _read_program(self, about):
        try:
            if about and "/FontFile2" in about:
                self.font = TTFont(io.BytesIO(about.FontFile2.read_bytes()), lazy=True)
                self.em = self.font["head"].unitsPerEm
                self.set = self.font.getGlyphSet()
                self.order = self.font.getGlyphOrder()
            elif about and "/FontFile3" in about:
                raw = about.FontFile3.read_bytes()
                if raw[:4] in (b"OTTO", b"\0\1\0\0", b"true"):
                    font = TTFont(io.BytesIO(raw), lazy=True)
                    if "CFF " not in font:
                        self.font, self.em, self.set, self.order = font, font["head"].unitsPerEm, font.getGlyphSet(), font.getGlyphOrder()
                        return
                    self.cff = font["CFF "].cff.topDictIndex[0]
                else:
                    pack = CFFFontSet()
                    pack.decompile(io.BytesIO(raw), None)
                    self.cff = pack.topDictIndex[0]
                self.set = self.cff.CharStrings
                self.order = self.cff.charset
                self.em = 1 / (self.cff.FontMatrix[0] or .001)
                if self.names is not None and not self.told:
                    own = self.cff.Encoding if not hasattr(self.cff, "ROS") else "StandardEncoding"
                    own = StandardEncoding if isinstance(own, str) else own
                    self.names = [n or own[i] for i, n in enumerate(self.names)]
            elif about and "/FontFile" in about:
                from fontTools import t1Lib
                handle, path = tempfile.mkstemp(suffix=".pfa")
                try:
                    os.write(handle, about.FontFile.read_bytes())
                    os.close(handle)
                    self.type1 = t1Lib.T1Font(path)
                    self.type1.parse()
                finally:
                    os.unlink(path)
                self.set, self.em = self.type1.getGlyphSet(), 1 / (self.type1.font["FontMatrix"][0] or .001)
                if not self.told:
                    own = self.type1.font["Encoding"]
                    own = StandardEncoding if isinstance(own, str) else own
                    self.names = [n or own[i] for i, n in enumerate(self.names)]
        except Unsupported:
            raise
        except Exception as error:
            print("Font inside the file could not be read:", self.name, repr(error))
            self.font = self.cff = self.type1 = None
        if not (self.font or self.cff or self.type1):
            if self.names is not None:
                self.names = [n or StandardEncoding[i] for i, n in enumerate(self.names)]
            self.system, exact = fonts.find(self.name)
            self.exact = exact
            if self.system is None:
                raise Unsupported("a font that is not here")

    @property
    def embedded(self):
        return self.system is None

    def codes(self, raw):
        if self.wide:
            return [raw[i] << 8 | raw[i + 1] for i in range(0, len(raw) - 1, 2)]
        return list(raw)

    def unicode(self, code):
        if code in self.letters:
            return JOINED.get(self.letters[code], self.letters[code])
        if self.names and self.names[code] and self.names[code] != ".notdef":
            return agl.toUnicode(self.names[code].split(".")[0]) or ""
        if self.system and self.wide:
            return ""
        return chr(code) if not self.wide and code >= 32 else ""

    def width(self, code):
        if code in self.widths:
            return self.widths[code] / 1000
        if not self.widths and self.system:
            glyph = self._system_glyph(code)
            font, _, em = fonts.load(self.system)
            return font["hmtx"][glyph][0] / em if glyph else .5
        return self.missing / 1000

    def _system_glyph(self, code):
        letters = self.unicode(code)
        return (fonts.load(self.system)[0].getBestCmap() or {}).get(ord(letters[0])) if letters else None

    def _glyph(self, code):
        if self.system:
            return self._system_glyph(code)
        if self.wide:
            if self.cff is not None:
                if hasattr(self.cff, "ROS"):
                    name = f"cid{code:05d}"
                    return name if name in self.set else None
                return self.order[code] if code < len(self.order) else None
            gid = self.gids[code] if self.gids is not None and code < len(self.gids) else code
            return self.order[gid] if gid < len(self.order) else None
        name = self.names[code]
        if self.font is None:
            return name if name in self.set else None
        tables = {(t.platformID, t.platEncID): t.cmap for t in self.font["cmap"].tables} if "cmap" in self.font else {}
        if name and not (self.symbolic and (3, 0) in tables):
            letters = agl.toUnicode(name.split(".")[0])
            if (3, 1) in tables and letters and ord(letters[0]) in tables[3, 1]:
                return tables[3, 1][ord(letters[0])]
            if (1, 0) in tables and name in MacRoman and MacRoman.index(name) in tables[1, 0]:
                return tables[1, 0][MacRoman.index(name)]
            if name in self.set:
                return name
        for table in tables.values():
            for offset in (0, 0xF000, 0xF100):
                if code + offset in table:
                    return table[code + offset]
        return self.order[code] if not tables and code < len(self.order) else None

    def outline(self, code):
        """Outline of one letter for a size of 1, y upward."""
        if code not in self.cache:
            glyph = self._glyph(code)
            if glyph is None:
                self.cache[code] = []
            elif self.system:
                em = fonts.load(self.system)[2]
                self.cache[code] = [{"closed": p["closed"], "p": [[v / em for v in a] for a in p["p"]]} for p in fonts.outline(self.system, glyph)]
            else:
                pen = Pen((1 / self.em, 0, 0, 1 / self.em, 0, 0))
                try:
                    record = DecomposingRecordingPen(self.set)
                    self.set[glyph].draw(record)
                    record.replay(pen)
                except Exception as error:
                    print("Letter left out:", self.name, glyph, repr(error))
                for part in pen.parts:
                    part["closed"] = True
                self.cache[code] = pen.parts
        return self.cache[code]
