// Headless functional test: injects a test script into the built single file,
// runs it in Chromium, and checks the JSON report it leaves in the DOM.
const fs = require('fs');
const { spawn } = require('child_process');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'dist', 'JKCAD-Pro.html'), 'utf8');

const testScript = `
window.__errors=[];
window.addEventListener('error',e=>window.__errors.push(e.message));
const R={checks:[],errors:window.__errors};
const ok=(name,cond,extra)=>R.checks.push({name,pass:!!cond,extra:String(extra??'')});
try{
 const P=window.JKCADPro;
 ok('API exists',P&&P.version);
 const gearIds=P.addStandard('gear',{module:2,teeth:20,thickness:8,bore:6});
 ok('gear added',gearIds.length===1,gearIds);
 let a=P.analyze();
 ok('one body',a.bodies.length===1);
 const g=a.bodies[0];
 ok('gear size ~44x44x8',Math.abs(g.size[0]-44)<0.6&&Math.abs(g.size[1]-44)<0.6&&Math.abs(g.size[2]-8)<1e-6,g.size);
 ok('gear watertight',g.watertight,'boundary='+g.boundary+' nonManifold='+g.nonManifold);
 ok('gear volume sane',g.volume>7000&&g.volume<14000,g.volume);
 ok('gear centroid z=4',Math.abs(g.centroid[2]-4)<0.01,g.centroid);
 P.select(gearIds);
 const mirrorIds=P.mirror('x');
 ok('mirror added',mirrorIds.length===1&&P.bodies().length===2,P.bodies().length);
 const patIds=P.pattern('linear','y',3,60);
 ok('linear pattern +2',patIds.length===2&&P.bodies().length===4,P.bodies().length);
 const boltIds=P.addStandard('bolt',{d:6,length:30,nut:true});
 ok('bolt+nut added',boltIds.length===2&&P.bodies().length===6,P.bodies().length);
 const springIds=P.addStandard('spring',{wire:2,coil:20,pitch:8,turns:6});
 ok('spring added',springIds.length===1);
 a=P.analyze();
 const spring=a.bodies.find(b=>b.id===springIds[0]);
 ok('spring watertight',spring.watertight,'boundary='+spring.boundary);
 ok('spring height ~50',Math.abs(spring.size[2]-50)<2.1,spring.size);
 const tubeIds=P.addStandard('tube',{od:30,wall:3,length:60});
 const tube=P.analyze().bodies.find(b=>b.id===tubeIds[0]);
 const tubeExpected=Math.PI*(15*15-12*12)*60;
 ok('tube volume',Math.abs(tube.volume-tubeExpected)/tubeExpected<0.02,tube.volume+' vs '+tubeExpected);
 ok('tube watertight',tube.watertight);
 const angleIds=P.addStandard('angle',{leg:40,thick:4,length:80});
 const angle=P.analyze().bodies.find(b=>b.id===angleIds[0]);
 ok('angle volume',Math.abs(angle.volume-(40*4+36*4)*80)<1e-6,angle.volume);
 ok('angle watertight',angle.watertight,'boundary='+angle.boundary);
 const holeIds=P.addStandard('hole',{d:6,kind:'tap',height:20});
 ok('tap hole cutter',holeIds.length===1);
 const countBeforeUndo=P.bodies().length;
 document.getElementById('undo').click();
 ok('undo removes last body',P.bodies().length===countBeforeUndo-1,P.bodies().length);
 document.getElementById('redo').click();
 ok('redo restores body',P.bodies().length===countBeforeUndo,P.bodies().length);
 P.setSettings({material:'アルミニウム',density:2.7});
 ok('settings persist in report',P.report().density_g_cm3===2.7&&P.settings().material==='アルミニウム');
 P.setSettings({material:'PLA',density:1.24});
 const inter=P.interference();
 ok('interference runs',Array.isArray(inter.pairs),JSON.stringify(inter.pairs));
 const obj=P.exportText('obj');
 ok('OBJ export',obj.includes('\\no ')&&obj.includes('\\nf '),obj.length);
 const dxf=P.exportText('dxf');
 ok('DXF export',dxf.includes('LINE')&&dxf.trimEnd().endsWith('EOF'),dxf.length);
 const bom=P.exportText('bom');
 ok('BOM export',bom.includes('品名')&&bom.split('\\n').length>3,bom.split('\\n').length);
 const step=P.exportText('step');
 ok('STEP header',step.startsWith('ISO-10303-21')&&step.includes('MANIFOLD_SOLID_BREP'),step.length);
 const defined=new Set([...step.matchAll(/^#(\\d+)=/gm)].map(m=>m[1]));
 const refs=new Set([...step.matchAll(/#(\\d+)/g)].map(m=>m[1]));
 const missing=[...refs].filter(r=>!defined.has(r));
 ok('STEP refs resolve',missing.length===0,'missing='+missing.slice(0,5));
 return P.exportGLB().arrayBuffer().then(async buf=>{
  const dv=new DataView(buf);
  ok('GLB magic',dv.getUint32(0,true)===0x46546c67&&dv.getUint32(8,true)===buf.byteLength,buf.byteLength);
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  P.setProjectName('backup-test-a.jkcad');
  for(let i=0;i<7;i++){
   P.addStandard('tube',{od:10+i,wall:2,length:20+i});
   for(let t=0;t<50&&!(await P.backupNow());t++)await sleep(100);
  }
  let backups=await P.backups();
  const aBackups=backups.filter(b=>b.name==='backup-test-a.jkcad');
  ok('backups keep latest 5 per file',aBackups.length===5,aBackups.length);
  P.setProjectName('backup-test-b.jkcad');
  P.addStandard('tube',{od:12,wall:2,length:25});
  await P.backupNow();
  backups=await P.backups();
  ok('different file gets its own backups',
   backups.filter(b=>b.name==='backup-test-b.jkcad').length===1&&
   backups.filter(b=>b.name==='backup-test-a.jkcad').length===5,
   backups.map(b=>b.name).join(','));
  const oldestA=backups.filter(b=>b.name==='backup-test-a.jkcad').at(-1);
  const bodiesBefore=P.bodies().length;
  await P.restoreBackup(oldestA.id);
  ok('backup restore',document.title.includes('backup-test-a')&&
   P.bodies().length>0&&P.bodies().length!==bodiesBefore,
   document.title+' bodies='+P.bodies().length);
  P.openPanel();
  const stats=document.getElementById('proStats').textContent;
  ok('panel stats',stats.includes('体積')&&stats.includes('干渉'),stats.slice(0,80));
  P.openPalette();
  ok('palette opens',!document.getElementById('proPalette').hidden);
  ok('no page errors',R.errors.length===0,R.errors.join(' | '));
  finish();
 }).catch(e=>{R.fatal=e.message+' '+(e.stack||'');finish()});
}catch(e){
 R.fatal=e.message+' '+(e.stack||'');
 finish();
}
function finish(){
 const pre=document.createElement('pre');pre.id='test-result';
 pre.textContent='TESTJSON:'+JSON.stringify(R);
 document.body.append(pre);
}
`;

const injected = html.replace('</script></html>',
  '</script><script>(async()=>{' + testScript + '})();</script></html>');
const testFile = path.join(root, 'dist', 'test.html');
fs.writeFileSync(testFile, injected);

const os = require('os');
function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const base = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome-headless-shell');
  try {
    for (const ver of fs.readdirSync(base)) {
      const p = path.join(base, ver, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (fs.existsSync(p)) return p;
    }
  } catch {}
  return '/opt/meta-chromium/chrome';
}
const chrome = findChrome();

// Drive Chrome over CDP in real time: IndexedDB writes (autosave/backups)
// never complete under --virtual-time-budget in headless shell.
async function run() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jkcad-pro-test-'));
  const proc = spawn(chrome, [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
    '--user-data-dir=' + profile,
    '--remote-debugging-port=0', '--window-size=1400,900', 'about:blank',
  ], { stdio: 'ignore' });
  try {
    let port;
    for (let i = 0; i < 100 && !port; i++) {
      try {
        port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8')
          .split('\n')[0];
      } catch { await new Promise(r => setTimeout(r, 100)); }
    }
    if (!port) throw new Error('Chrome DevTools port not found');
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const ws = new WebSocket(targets[0].webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let nextId = 1;
    const pending = new Map();
    ws.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    };
    const send = (method, params = {}) => new Promise(res => {
      const id = nextId++;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params }));
    });
    await send('Page.enable');
    await send('Page.navigate', { url: 'file://' + testFile });
    let text = null;
    for (let i = 0; i < 600 && !text; i++) {
      const reply = await send('Runtime.evaluate', {
        expression: "document.getElementById('test-result')?.textContent || ''",
        returnByValue: true,
      });
      text = reply.result?.result?.value || null;
      if (!text) await new Promise(r => setTimeout(r, 200));
    }
    ws.close();
    if (!text) { console.error('No test report in DOM'); process.exit(1); }
    const report = JSON.parse(text.replace(/^TESTJSON:/, ''));
    let failed = 0;
    for (const c of report.checks) {
      console.log((c.pass ? 'PASS' : 'FAIL'), c.name, c.extra ? '(' + c.extra + ')' : '');
      if (!c.pass) failed++;
    }
    if (report.fatal) { console.log('FATAL', report.fatal); failed++; }
    console.log(failed ? `\n${failed} FAILED` : `\nALL ${report.checks.length} CHECKS PASSED`);
    process.exitCode = failed ? 1 : 0;
  } finally {
    proc.kill();
    fs.rmSync(profile, { recursive: true, force: true });
  }
}
run().catch(e => { console.error(e); process.exit(1); });
