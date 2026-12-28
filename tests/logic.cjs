// Logic test for src/pro.js without a browser: stubs the JKCAD IIFE scope
// (stock, picked, frame, exportGeometry, ...) and a minimal DOM, then runs
// the same assertions as the headless-browser test.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

class FakeEl {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.style = {}; this.dataset = {};
    this._attrs = {}; this._bySelector = new Map(); this.value = '';
    this.textContent = ''; this.hidden = false; this.checked = false;
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  }
  set innerHTML(v) { this._html = v; }
  get innerHTML() { return this._html || ''; }
  setAttribute(k, v) { this._attrs[k] = v; }
  getAttribute(k) { return this._attrs[k] ?? null; }
  append(...els) { this.children.push(...els); }
  appendChild(el) { this.children.push(el); return el; }
  remove() {}
  focus() {}
  click() { if (this.onclick) this.onclick(); }
  addEventListener() {}
  querySelector(sel) {
    if (!this._bySelector.has(sel)) this._bySelector.set(sel, new FakeEl('div'));
    return this._bySelector.get(sel);
  }
  querySelectorAll() { return []; }
}

const add = (a, b) => a.map((x, i) => x + b[i]);
const mul = (a, k) => a.map(x => x * k);
const sub = (a, b) => add(a, mul(b, -1));
const dp = (a, b) => a.reduce((r, x, i) => r + x * b[i], 0);
const len = a => Math.hypot(...a);
const unit = a => mul(a, 1 / len(a));
const vec = ([x, y, z], [u, v, w]) => [y * w - z * v, z * u - x * w, x * v - y * u];
const eps = 1e-7, zero = [0, 0, 0], X = [1, 0, 0], Y = [0, 0, -1], Z = [0, 1, 0];
function frame(n, o = zero) {
  const u = Math.hypot(n[0], n[2]) < eps ? X : unit(vec(Z, n));
  return { o, n, u, v: vec(n, u), angle: [0, 0] };
}
function bounds(q) {
  const low = q[0].slice(), high = low.slice();
  for (const v of q) v.forEach((x, i) => { low[i] = Math.min(low[i], x); high[i] = Math.max(high[i], x); });
  return { mid: mul(add(low, high), .5), size: sub(high, low) };
}
function exportGeometry(parts) {
  const vertices = [], triangles = [], index = new Map();
  const xyz = ([x, z, y]) => [x, -y, z];
  const vertex = p => {
    const key = p.map(n => Math.round(n / eps)).join(',');
    if (!index.has(key)) { index.set(key, vertices.length); vertices.push(p); }
    return index.get(key);
  };
  for (const { face, v } of parts) {
    const ids = v.map(p => vertex(xyz(p))), n = xyz(face.n);
    for (let i = 2; i < ids.length; i++) {
      const t = [ids[0], ids[i - 1], ids[i]];
      const a = vertices[t[0]];
      const normal = vec(sub(vertices[t[1]], a), sub(vertices[t[2]], a));
      if (len(normal) < 1e-14) continue;
      triangles.push(dp(normal, n) < 0 ? [t[0], t[2], t[1]] : t);
    }
  }
  return { vertices, triangles, triangleColors: [] };
}
function bodyGroups(parts) {
  const groups = new Map();
  for (const p of parts) {
    if (!groups.has(p.face.owner)) groups.set(p.face.owner, []);
    groups.get(p.face.owner).push(p);
  }
  return [...groups.values()].map(parts => ({ parts, ...bounds(parts.flatMap(p => p.v)) }));
}
const bodiesOverlap = (a, b) =>
  a.mid.every((x, i) => Math.abs(x - b.mid[i]) < (a.size[i] + b.size[i]) / 2 - 0.01);

const context = {
  console, setInterval: () => 0, setTimeout, Blob, TextEncoder,
  URL: { createObjectURL: () => 'blob:test', revokeObjectURL() {} },
  document: {
    createElement: tag => new FakeEl(tag),
    head: new FakeEl('head'), body: new FakeEl('body'),
    getElementById: () => new FakeEl('div'),
    querySelectorAll: () => [], addEventListener() {},
  },
  $: () => new FakeEl('div'),
  add, mul, sub, dp, len, unit, vec, eps, zero, X, Y, Z, frame, bounds,
  exportGeometry, bodyGroups, bodiesOverlap, freeAxialPair: () => false,
  stock: [], picked: new Set(), pickKind: 'body', stage: 'ground',
  pickStock: null, topology: null,
  anim: false, drag: null, nextPart: 1, projectExtras: {},
  bodyInfo: new Map(), bodyColors: new Map(), bodyFinishes: new Map(),
  finishOptions: new Map(),
  checkpoint() {}, tell() {}, draw() {}, scheduleRecovery() {},
  renderer: undefined, initGL: () => () => {},
  addEventListener() {},
  projectName: '', projectHandle: null, exportName: '',
  references: [], p: [], others: [], drafts: new Map(), sectionOn: false,
  undoList: [], redoList: [], computing: false,
  rotationOpen: () => false, offsetEdit: null, cubeDrag: null,
  splitDrag: null, movePanel: null, canUseProject: () => true,
  projectState: () => ({}), recoveryProject: data => ({ ...data, undo: [], redo: [] }),
  packProject: async () => new Blob(['{}']),
  unpackProject: async () => ({}), replaceProject() {},
  identifyProject(name) { context.projectName = name; },
  finish() { context.stage = 'body'; },
  exportFileStem: () => 'test',
};
context.window = context;
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'pro.js'), 'utf8'), context);

let failed = 0;
const ok = (name, cond, extra = '') => {
  console.log((cond ? 'PASS' : 'FAIL'), name, extra ? `(${extra})` : '');
  if (!cond) failed++;
};
(async () => {
  const P = context.window.JKCADPro;
  ok('API exists', P && P.version);
  const gearIds = P.addStandard('gear', { module: 2, teeth: 20, thickness: 8, bore: 6 });
  ok('gear added', gearIds.length === 1);
  let a = P.analyze();
  const g = a.bodies[0];
  ok('gear size ~44x44x8', Math.abs(g.size[0] - 44) < 0.6 && Math.abs(g.size[2] - 8) < 1e-6, g.size);
  ok('gear watertight', g.watertight, `boundary=${g.boundary} nonManifold=${g.nonManifold}`);
  ok('gear volume sane', g.volume > 7000 && g.volume < 14000, g.volume.toFixed(1));
  ok('gear centroid z=4', Math.abs(g.centroid[2] - 4) < 0.01, g.centroid);
  P.select(gearIds);
  ok('mirror added', P.mirror('x').length === 1 && P.bodies().length === 2);
  ok('linear pattern +2', P.pattern('linear', 'y', 3, 60).length === 2 && P.bodies().length === 4);
  ok('bolt+nut added', P.addStandard('bolt', { d: 6, length: 30, nut: true }).length === 2);
  const springIds = P.addStandard('spring', { wire: 2, coil: 20, pitch: 8, turns: 6 });
  const spring = P.analyze().bodies.find(b => b.id === springIds[0]);
  ok('spring watertight', spring.watertight, `boundary=${spring.boundary}`);
  ok('spring height ~50', Math.abs(spring.size[2] - 50) < 2.1, spring.size);
  const tubeIds = P.addStandard('tube', { od: 30, wall: 3, length: 60 });
  const tube = P.analyze().bodies.find(b => b.id === tubeIds[0]);
  const tubeExpected = Math.PI * (225 - 144) * 60;
  ok('tube volume', Math.abs(tube.volume - tubeExpected) / tubeExpected < 0.02,
     `${tube.volume.toFixed(1)} vs ${tubeExpected.toFixed(1)}`);
  ok('tube watertight', tube.watertight);
  const angleIds = P.addStandard('angle', { leg: 40, thick: 4, length: 80 });
  const angle = P.analyze().bodies.find(b => b.id === angleIds[0]);
  ok('angle volume exact', Math.abs(angle.volume - (40 * 4 + 36 * 4) * 80) < 1e-6, angle.volume);
  ok('angle watertight', angle.watertight, `boundary=${angle.boundary}`);
  ok('tap hole cutter', P.addStandard('hole', { d: 6, kind: 'tap', height: 20 }).length === 1);
  ok('interference runs', Array.isArray(P.interference().pairs),
     JSON.stringify(P.interference().pairs));
  const obj = P.exportText('obj');
  ok('OBJ export', obj.includes('\no ') && obj.includes('\nf '), obj.length);
  const dxf = P.exportText('dxf');
  ok('DXF export', dxf.includes('LINE') && dxf.trimEnd().endsWith('EOF'), dxf.length);
  const bom = P.exportText('bom');
  ok('BOM export', bom.includes('品名') && bom.split('\n').length > 3);
  const step = P.exportText('step');
  ok('STEP header', step.startsWith('ISO-10303-21') && step.includes('MANIFOLD_SOLID_BREP'), step.length);
  const defined = new Set([...step.matchAll(/^#(\d+)=/gm)].map(m => m[1]));
  const refs = new Set([...step.matchAll(/#(\d+)/g)].map(m => m[1]));
  const missing = [...refs].filter(r => !defined.has(r));
  ok('STEP refs resolve', missing.length === 0, 'missing=' + missing.slice(0, 5));
  const buf = await P.exportGLB().arrayBuffer();
  const dv = new DataView(buf);
  ok('GLB magic', dv.getUint32(0, true) === 0x46546c67 && dv.getUint32(8, true) === buf.byteLength,
     buf.byteLength);
  // Polar pattern about Z: 4 copies of the gear at 90-degree steps.
  P.select(gearIds);
  const before = P.bodies().length;
  ok('polar pattern', P.pattern('polar', 'z', 4, 0, 360).length === 3 &&
     P.bodies().length === before + 3);
  console.log(failed ? `\n${failed} FAILED` : '\nALL LOGIC CHECKS PASSED');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
