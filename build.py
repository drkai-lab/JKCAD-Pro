#!/usr/bin/env python3
"""Build JKCAD-Pro.html: upstream single-file JKCAD, slimmed + Pro extension.

Slimming (the upstream file is 2.81 MB, 57% of it three background photos):
  * perspective background JPEGs (1672px, 1.20 MB) -> WebP 1280px q62
  * PNG icons (137 KB) -> 128-colour quantized PNG (same pixels, ~14 KB)
Everything else is byte-identical except the title/version strings, one
restoreFeatures patch so Pro settings round-trip in .jkcad files, and the
injected src/pro.js inside the app IIFE.
"""
import base64
import gzip
import hashlib
import io
import re
import sys
import urllib.request
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent
UPSTREAM = ROOT / "upstream" / "JK_CAD.html"
PRO_JS = ROOT / "src" / "pro.js"
OUT = ROOT / "dist" / "JKCAD-Pro.html"

# The upstream file is not vendored in this repository (it is 2.81 MB on its
# own). The build fetches the exact revision this extension was made against
# and verifies it, so a clean clone stays small and reproducible.
UPSTREAM_COMMIT = "5708d0b67f0fe03aaf29a3fc9001f4e6fd879bc1"
UPSTREAM_SHA256 = "4be004fbbb42a420a8af6fc326181067c3d6b4d9f007d50b7a5a5303c42ebfd4"
UPSTREAM_URL = ("https://raw.githubusercontent.com/jkawamata/JKCAD/"
                f"{UPSTREAM_COMMIT}/JK_CAD.html")


def ensure_upstream() -> None:
    if UPSTREAM.exists():
        digest = hashlib.sha256(UPSTREAM.read_bytes()).hexdigest()
        if digest == UPSTREAM_SHA256:
            return
        print(f"warning: upstream/JK_CAD.html hash {digest} does not match "
              f"the pinned {UPSTREAM_SHA256}; building against it anyway",
              file=sys.stderr)
        return
    print(f"fetching upstream JKCAD {UPSTREAM_COMMIT[:7]} ...")
    with urllib.request.urlopen(UPSTREAM_URL, timeout=60) as response:
        data = response.read()
    digest = hashlib.sha256(data).hexdigest()
    if digest != UPSTREAM_SHA256:
        raise SystemExit(f"upstream hash mismatch: {digest} != {UPSTREAM_SHA256}")
    UPSTREAM.parent.mkdir(parents=True, exist_ok=True)
    UPSTREAM.write_bytes(data)


def slim_images(html: str) -> tuple[str, list[str]]:
    notes = []

    def repl(m: re.Match) -> str:
        fmt, b64 = m.group(1), m.group(2)
        raw = base64.b64decode(b64)
        im = Image.open(io.BytesIO(raw))
        buf = io.BytesIO()
        if fmt == "jpeg":
            if im.width > 1280:
                im = im.resize((1280, round(im.height * 1280 / im.width)),
                               Image.LANCZOS)
            im.convert("RGB").save(buf, "WEBP", quality=62, method=6)
            mime = "image/webp"
        else:
            im.convert("RGBA").quantize(colors=128, method=Image.FASTOCTREE) \
              .save(buf, "PNG", optimize=True)
            mime = "image/png"
        data = buf.getvalue()
        notes.append(f"{fmt} {im.size} {len(raw):,}B -> {mime} {len(data):,}B")
        return f"data:{mime};base64," + base64.b64encode(data).decode()

    html = re.sub(r"data:image/(jpeg|png);base64,([A-Za-z0-9+/=]+)", repl, html)
    return html, notes


def main() -> int:
    ensure_upstream()
    html = UPSTREAM.read_text(encoding="utf-8")
    original = len(html.encode())
    html, notes = slim_images(html)
    for n in notes:
        print("slim:", n)

    # Branding: keep the upstream version visible, mark the Pro build.
    html = html.replace("<title>JKCAD V5.38</title>",
                        "<title>JKCAD Pro V5.38+1</title>", 1)
    html = html.replace("3D‐CAD Version 5.38", "3D‐CAD Pro Version 5.38+1")
    html = html.replace("JKCAD　情報・技術科のための　3D‐CAD Version 5.38",
                        "JKCAD Pro　情報・技術科のための　3D‐CAD Pro Version 5.38+1")

    # Let Pro settings (material/unit/infill) round-trip through .jkcad
    # extensions without tripping the unknown-extension warning. Files stay
    # readable by unmodified JKCAD (it warns about the extra info, as designed).
    old = ("const {[ceramicKey]:ceramics,[finishKey]:rows,[grainKey]:backs,"
           "[acrylicKey]:acrylic,[listKey]:lists,...rest}=extras;")
    new = ("const {[ceramicKey]:ceramics,[finishKey]:rows,[grainKey]:backs,"
           "[acrylicKey]:acrylic,[listKey]:lists,'jkcad.pro.v1':proSettings,...rest}=extras;")
    assert old in html, "restoreFeatures destructure not found"
    html = html.replace(old, new, 1)
    old = " data.extraFeatures=rest;\n if(Object.keys(rest).length)data.loadWarning=true;"
    new = (" data.extraFeatures={...rest};\n"
           " if(proSettings&&typeof proSettings==='object'&&!Array.isArray(proSettings))"
           "data.extraFeatures['jkcad.pro.v1']=proSettings;\n"
           " if(Object.keys(rest).length)data.loadWarning=true;")
    assert old in html, "restoreFeatures tail not found"
    html = html.replace(old, new, 1)

    pro = PRO_JS.read_text(encoding="utf-8")
    assert "</script" not in pro, "pro.js must not contain a script close tag"
    marker = "resize();\n})();\n</script></html>\n"
    assert html.endswith(marker), "unexpected upstream tail"
    html = html[: -len(marker)] + pro + "\nresize();\n})();\n</script></html>\n"

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(html, encoding="utf-8")
    size = len(html.encode())
    gz = len(gzip.compress(html.encode(), 9))
    print(f"upstream {original:,} B -> pro {size:,} B "
          f"({size/original:.1%}), gzip {gz:,} B")
    print("wrote", OUT)
    return 0


if __name__ == "__main__":
    sys.exit(main())
