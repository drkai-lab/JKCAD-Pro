#!/usr/bin/env python3
"""Render assets/screenshot.webp from the built app.

The screenshot is generated rather than committed: it always matches the
current build, and the repository stays free of binary files.
Usage: python3 scripts/screenshot.py [chrome-binary] [output.webp]
"""
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
CHROME = sys.argv[1] if len(sys.argv) > 1 else "google-chrome"
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "assets" / "screenshot.webp"

DEMO = """<script>
setTimeout(() => {
  const P = window.JKCADPro;
  P.addStandard('gear', {module: 2, teeth: 20, thickness: 8, bore: 6});
  P.addStandard('bolt', {d: 6, length: 30, nut: true});
  P.addStandard('spring', {wire: 2, coil: 20, pitch: 8, turns: 6});
  P.openPanel();
}, 300);
</script>"""


def main() -> int:
    html = (ROOT / "dist" / "JKCAD-Pro.html").read_text(encoding="utf-8")
    demo = html.replace("</script></html>", "</script>" + DEMO + "</html>")
    with tempfile.TemporaryDirectory() as tmp:
        page = Path(tmp) / "demo.html"
        shot = Path(tmp) / "shot.png"
        page.write_text(demo, encoding="utf-8")
        subprocess.run(
            [CHROME, "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
             "--enable-unsafe-swiftshader", "--use-gl=angle",
             "--use-angle=swiftshader", f"--user-data-dir={tmp}/profile",
             "--virtual-time-budget=8000", "--window-size=1400,900",
             f"--screenshot={shot}", page.as_uri()],
            check=True, capture_output=True, timeout=120)
        im = Image.open(shot).convert("RGB")
        im.thumbnail((1280, 1280), Image.LANCZOS)
        OUT.parent.mkdir(parents=True, exist_ok=True)
        im.save(OUT, "WEBP", quality=82, method=6)
    print("wrote", OUT)
    return 0


if __name__ == "__main__":
    sys.exit(main())
