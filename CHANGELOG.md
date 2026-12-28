# Changelog

## 1.0.0 — 2026-12-28

First Pro release, based on JKCAD V5.38 (commit `5708d0b`).

The app file shrank from 2.81 MB to 1.34 MB by converting the perspective
background photographs to WebP and quantising the PNG icons. On top of the
original, this release adds mass properties and design checks (closed-solid,
interference, near pairs, overhang, print estimate), mirror and pattern
copying, standard parts (spur gear, hex bolt and nut, tap/clearance hole
cutters, tube, angle, compression spring), OBJ / glTF / STEP / DXF / BOM CSV /
JSON report export, a Ctrl+K command palette, and the `window.JKCADPro` API.
Pro settings are stored in `.jkcad` files.

日本語: JKCAD V5.38 を基にした最初のPro版です。背景写真のWebP化などで
本体を2.81MBから1.34MBに軽量化し、物性計算・設計チェック・ミラー／配列・
標準部品・各種出力・コマンドパレット・JS APIを追加しました。
