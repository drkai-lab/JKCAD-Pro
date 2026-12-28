# JKCAD Pro

JKCAD is a small 3D CAD that runs from a single HTML file. It was made for
school technology classes in Japan, and that shows in the best way: you open
one file in a browser and start drawing, with no install and no account.
I liked that a lot, but I kept wishing it could answer the questions you ask
once a model is finished. How heavy is this part in aluminium? Do these two
bodies overlap? Can I get a STEP file out of it, or a parts list?

JKCAD Pro is my answer. It keeps the original app exactly as it is — same
sketching, same tools, same offline single file — and adds a Pro panel with
the engineering side of the job. Curiously, the finished file is also about
half the size of the original: 1.34 MB instead of 2.81 MB. Most of the
original was three background photographs for the perspective view, so those
are now WebP, and the icons are palette-quantised. Nothing you can see got
worse; the file just stopped carrying photographs at print resolution.

![JKCAD Pro with a gear, a hex bolt and nut, and a spring, next to the Pro panel](https://drkai-lab.github.io/JKCAD-Pro/screenshot.webp)

## Using it

Open `JKCAD-Pro.html` from the
[latest release](https://github.com/drkai-lab/JKCAD-Pro/releases), or try the
[web version](https://drkai-lab.github.io/JKCAD-Pro/). It works offline once
you have the file. The Pro tools live behind the **PRO** button on the right,
and **Ctrl+K** opens a command palette that searches every command in the app.

The panel tells you the volume, surface area, mass and centre of gravity of
the selected bodies, in millimetres, centimetres or inches, for twenty
materials from PLA to titanium (or your own density). It also checks the
things that bite later: whether each body is a closed solid, which bodies
interfere or sit less than a millimetre apart, how much of the surface
overhangs past 45 degrees, and roughly how much filament a print will eat.

For building, there is mirror copying, linear and polar patterns, and a small
library of standard parts — spur gears by module and tooth count, hex bolts
with nuts, tap-drill and clearance hole cutters for the carve tool, tubes,
angle iron and compression springs. They land next to your model, selected,
ready to move. Everything is one undo step.

Backups are the other thing I wanted. The original autosave keeps a single
recovery record, so opening a second file quietly replaces the first one's
safety net. Pro keeps the five most recent backups of every file separately,
in the browser's IndexedDB, updated as you edit. Open another file and the
previous file's five are still there; the panel lists them by file, and each
one can be restored, downloaded as a `.jkcad`, or deleted. Restoring first
backs up whatever you currently have open, so going back never costs you the
present.

For handing work to other software, the Pro panel exports OBJ, binary glTF,
STEP AP214, DXF projections (top, front, side), a CSV parts list that groups
identical bodies by quantity, and a JSON analysis report. The original STL,
3MF, SVG and A4 PDF exports are untouched. Material, unit and infill settings
are saved inside the `.jkcad` file, and there is a small JavaScript API,
`window.JKCADPro`, if you want to drive it from the console.

## Honest limits

This is still a direct modeller. There are no parametric constraints and no
feature history to edit, because the original kernel does not have them, and
bolting a constraint solver onto it would be a different project. The STEP
export is faceted — one planar face per triangle — so curved parts make big
files, and the app warns you before writing one. Gear teeth are trapezoidal,
not involute; fine for checking size and fit, not for cutting a real gear
train. If you open a Pro-saved `.jkcad` in unmodified JKCAD, it will warn
that there is extra information it cannot read, and then open the model
anyway, which is how the original was designed to behave.

## Building from source

The repository does not vendor the upstream app. `build.py` fetches the exact
JKCAD revision this extension was made against, checks its hash, slims the
images, and injects `src/pro.js` into the single file.

```sh
pip install pillow
python3 build.py        # writes dist/JKCAD-Pro.html
node tests/logic.cjs    # geometry and export tests, no browser needed
node tests/headless.cjs # full run in headless Chrome
```

## Credit and licence

JKCAD is the work of Jun Kawamata (川俣 純) and is published under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). This is a modified
version, shared under the same licence; the changes are the Pro panel, the
image slimming, and the small patch that lets Pro settings round-trip through
`.jkcad` files. If the original is useful to you, please thank its author —
and if you find a bug that also exists in the original, it belongs in the
[upstream issue tracker](https://github.com/jkawamata/JKCAD/issues), not here.

---

## 日本語

JKCADは、HTMLファイル1つで動く小さな3D CADです。情報・技術科の授業向けに
作られていて、インストールもログインもなしにブラウザで開いてすぐ描ける。
その手軽さが気に入ったのですが、モデルが出来上がった後に知りたいこと、
たとえば「これをアルミで作ったら何グラムか」「この2つの部品は干渉していないか」
「STEPや部品表は出せるか」には答えてくれませんでした。

JKCAD Proは、その続きを足した改変版です。作図の操作は元のまま、右側の
PROボタン（またはCtrl+Kのコマンドパレット）から、物性計算・設計チェック・
ミラー／配列複製・標準部品（平歯車、六角ボルト、タップ下穴の型、パイプ、
Lアングル、ばね）・OBJ/glTF/STEP/DXF/部品表CSV出力が使えます。
自動バックアップはファイルごとに最新5件を保持し、別のファイルを開いても
前のファイルの履歴は消えません。パネルから復元・保存・削除ができます。
ファイルサイズは元の2.81MBから1.34MBに減りました。背景写真のWebP化と
アイコンの量子化によるもので、見た目は変わっていません。

制限も正直に書いておきます。パラメトリック拘束や履歴編集はありません。
STEPは平面三角形のファセット形式で、歯車の歯形は台形近似です。
原作は川俣 純氏のJKCAD（CC BY 4.0）で、本版も同じライセンスで公開します。
