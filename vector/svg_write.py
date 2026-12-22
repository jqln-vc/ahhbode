"""Saves one page as SVG. Layers and groups keep their names. Text becomes shapes, so it looks the same everywhere."""
import base64
import math
from html import escape

from shapes import moved, to_svg

LAYER = 'xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"'


class Svg:
    def __init__(self, keep):
        self.keep, self.defs = keep, []

    def paint(self, name, paint, opacity):
        if not paint:
            return f' {name}="none"'
        value = paint["rgb"]
        if paint.get("kind"):
            value, p = f"url(#g{len(self.defs)})", paint["p"]
            where = f'x1="{p[0]}" y1="{p[1]}" x2="{p[2]}" y2="{p[3]}"' if paint["kind"] == "linear" else f'cx="{p[0]}" cy="{p[1]}" r="{p[2]}" fx="{p[3]}" fy="{p[4]}"'
            stops = "".join(f'<stop offset="{s["at"]}" stop-color="{s["rgb"]}"/>' for s in paint["stops"])
            self.defs.append(f'<{paint["kind"]}Gradient id="g{len(self.defs)}" gradientUnits="userSpaceOnUse" gradientTransform="matrix({" ".join(map(str, paint["m"]))})" {where}>{stops}</{paint["kind"]}Gradient>')
        return f' {name}="{value}"' + (f' {name}-opacity="{opacity}"' if opacity < 1 else "")

    def look(self, node):
        out = f' opacity="{node["opacity"]}"' if node.get("opacity", 1) < 1 else ""
        return out + (f' style="mix-blend-mode:{node["blend"]}"' if node.get("blend", "normal") != "normal" else "")

    def node(self, node):
        if not node.get("visible", True):
            return ""
        kind, name = node["type"], escape(node.get("name", ""), quote=True)
        if kind in ("layer", "group"):
            clip = ""
            if node.get("clip"):
                clip = f' clip-path="url(#g{len(self.defs)})"'
                self.defs.append(f'<clipPath id="g{len(self.defs)}"><path d="{to_svg(node["clip"]["shape"])}" clip-rule="{node["clip"].get("rule", "nonzero")}"/></clipPath>')
            label = f' id="{name}" inkscape:label="{name}"' + (' inkscape:groupmode="layer"' if kind == "layer" else "") if name and kind == "layer" else ""
            return f"<g{label}{clip}{self.look(node)}>" + "".join(map(self.node, node["children"])) + "</g>"
        if kind == "image":
            path = self.keep / node["src"]
            data = base64.b64encode(path.read_bytes()).decode()
            return f'<image width="{node["w"]}" height="{node["h"]}" preserveAspectRatio="none" transform="matrix({" ".join(map(str, node["m"]))})"{self.look(node)} href="data:image/{"jpeg" if path.suffix in (".jpg", ".jpeg") else "png"};base64,{data}"/>'
        d, m = (to_svg(node["shape"]), None) if kind == "path" else (node.get("d", ""), node["m"])
        paint = self.paint("fill", self.local(node.get("fill"), m), node.get("fillOpacity", 1)) + self.paint("stroke", self.local(node.get("stroke"), m), node.get("strokeOpacity", 1))
        if node.get("stroke"):
            paint += f' stroke-width="{node.get("width", 1)}" stroke-linecap="{node.get("cap", "butt")}" stroke-linejoin="{node.get("join", "miter")}" stroke-miterlimit="{node.get("miter", 10)}"'
            paint += f' stroke-dasharray="{" ".join(map(str, node["dash"]))}"' if node.get("dash") else ""
        if node.get("bits"):  # letters with looks of their own
            inner = "".join(self.node({**{k: v for k, v in node.items() if k not in ("bits", "opacity", "blend")}, **{k: v for k, v in bit.items() if k in ("d", "fill", "stroke")}, "width": bit.get("strokeWidth") or node.get("width", 1),
                                       **({"stroke": bit.get("fill") or node.get("fill"), "width": bit["bold"], "join": "round"} if bit.get("bold") and not node.get("stroke") else {})}) for bit in node["bits"])
            return f"<g{self.look(node)}>{inner}</g>"
        place = f' transform="matrix({" ".join(map(str, m))})"' if m else ""
        return f'<path d="{d}"{place}{paint}{" fill-rule=" + chr(34) + "evenodd" + chr(34) if node.get("rule") == "evenodd" else ""}{self.look(node)}/>'

    @staticmethod
    def local(paint, m):
        """A gradient is placed on the page. Inside a text object with its own matrix it needs the way back."""
        if not paint or not paint.get("kind") or not m:
            return paint
        from shapes import inverse, mul
        return {**paint, "m": mul(paint["m"], inverse(m))}


def write(drawing, keep, number=0):
    board, svg = drawing["artboards"][number], Svg(keep)
    body = "".join(map(svg.node, drawing["layers"]))
    size = f'{board["w"]} {board["h"]}'
    return (f'<svg xmlns="http://www.w3.org/2000/svg" {LAYER} width="{board["w"]}pt" height="{board["h"]}pt" viewBox="{board["x"]} {board["y"]} {size}">'
            f'<title>{escape(drawing.get("name") or "Untitled")}</title><defs>{"".join(svg.defs)}</defs>{body}</svg>').encode()
