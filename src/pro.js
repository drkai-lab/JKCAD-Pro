// ===== JKCAD Pro extension (injected inside the JKCAD IIFE by build.py) =====
// Original JKCAD by Jun Kawamata, CC BY 4.0. This extension adds professional
// analysis / duplication / standard-part / interchange tools while keeping the
// single-file, offline design. Internal coordinates are [X, Z, -Y]; the UI and
// exported files use CAD coordinates [X, Y, Z] with Z up, units in mm.
const proVersion='1.1.0';
const proMaterials=[
 ['PLA',1.24],['PETG',1.27],['ABS',1.04],['ASA',1.07],['TPU',1.21],
 ['ナイロン (PA)',1.14],['ポリカーボネート',1.20],['光造形レジン',1.10],
 ['アルミニウム',2.70],['鉄・鋼',7.85],['ステンレス',7.90],['銅',8.96],
 ['真鍮',8.50],['チタン',4.51],['アクリル',1.19],['ガラス',2.50],
 ['木材（杉）',0.38],['木材（樫）',0.67],['コンクリート',2.30],['カスタム',1.24]
];
function proSettings(){
 const raw=projectExtras&&projectExtras['jkcad.pro.v1'];
 const s=(raw&&typeof raw==='object'&&!Array.isArray(raw))?raw:{};
 return {
  material:proMaterials.some(m=>m[0]===s.material)?s.material:'PLA',
  density:Number.isFinite(s.density)&&s.density>0?s.density:1.24,
  unit:['mm','cm','inch'].includes(s.unit)?s.unit:'mm',
  infill:Number.isFinite(s.infill)?Math.max(0,Math.min(100,s.infill)):20,
  scope:s.scope==='all'?'all':'selected'
 };
}
function proSaveSettings(patch){
 projectExtras={...projectExtras,'jkcad.pro.v1':{...proSettings(),...patch}};
 scheduleRecovery();
}
const proToFile=v=>[v[0],-v[2],v[1]];
const proToInternal=v=>[v[0],v[2],-v[1]];
const proName=id=>bodyInfo.get(id)?.name||('ボディ '+id);
function proBodyIds(){
 return [...new Set(stock.map(p=>p.face.owner))].sort((a,b)=>a-b);
}
function proScopeIds(){
 const all=proBodyIds();
 if(proSettings().scope==='all')return all;
 const sel=pickKind==='body'?[...picked].filter(id=>all.includes(id)):[];
 return sel.length?sel:all;
}
function proTriangles(parts){
 const tris=[];
 for(const p of parts){
  const v=p.v.map(proToFile);
  for(let i=2;i<v.length;i++)tris.push([v[0],v[i-1],v[i]]);
 }
 return tris;
}
// Signed-volume integration over the triangulated shell (divergence theorem).
function proStatsFor(parts){
 const tris=proTriangles(parts);
 let volume=0,area=0,overhang=0,contact=0,minEdge=Infinity,degenerate=0;
 const centroid=[0,0,0],low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
 const edges=new Map();
 const key=p=>p.map(x=>Math.round(x*1e4)).join(',');
 for(const p of parts)for(const q of p.v){
  const f=proToFile(q);
  for(let i=0;i<3;i++){low[i]=Math.min(low[i],f[i]);high[i]=Math.max(high[i],f[i])}
 }
 for(const [a,b,c] of tris){
  const n=vec(sub(b,a),sub(c,a)),twice=len(n);
  const triArea=twice/2;area+=triArea;
  if(triArea<1e-12)degenerate++;
  const tet=dp(a,vec(b,c))/6;volume+=tet;
  for(let i=0;i<3;i++)centroid[i]+=tet*(a[i]+b[i]+c[i])/4;
  if(twice>eps){
   const nz=n[2]/twice;
   const zMin=Math.min(a[2],b[2],c[2]);
   if(nz<-Math.SQRT1_2&&zMin>low[2]+0.01)overhang+=triArea;
   if(nz<-0.99&&Math.abs(zMin-low[2])<0.01)contact+=triArea;
  }
  for(const [p,q] of [[a,b],[b,c],[c,a]]){
   const d=len(sub(p,q));if(d>0&&d<minEdge)minEdge=d;
   const k1=key(p),k2=key(q),k=k1<k2?k1+'|'+k2:k2+'|'+k1;
   edges.set(k,(edges.get(k)||0)+1);
  }
 }
 let boundary=0,nonManifold=0;
 for(const n of edges.values()){if(n===1)boundary++;else if(n>2)nonManifold++}
 const signed=volume;
 volume=Math.abs(volume);
 if(Math.abs(signed)>eps)for(let i=0;i<3;i++)centroid[i]/=signed;
 else for(let i=0;i<3;i++)centroid[i]=(low[i]+high[i])/2;
 return {
  triangles:tris.length,volume,area,centroid,low,high,
  size:[high[0]-low[0],high[1]-low[1],high[2]-low[2]],
  watertight:boundary===0&&nonManifold===0,boundary,nonManifold,
  overhang,overhangRatio:area?overhang/area:0,contact,
  minEdge:minEdge===Infinity?0:minEdge,degenerate,
  inverted:signed<0
 };
}
function proAnalyze(ids=proScopeIds()){
 const set=new Set(ids);
 const bodies=ids.map(id=>{
  const parts=stock.filter(p=>p.face.owner===id);
  return {id,name:proName(id),hidden:!!bodyInfo.get(id)?.hidden,...proStatsFor(parts)};
 });
 const total=bodies.length?proStatsFor(stock.filter(p=>set.has(p.face.owner))):null;
 return {bodies,total};
}
function proInterference(){
 const groups=bodyGroups(stock);
 for(const g of groups)g.id=g.parts[0].face.owner;
 const pairs=[],near=[];
 for(let i=0;i<groups.length;i++)for(let j=i+1;j<groups.length;j++){
  const a=groups[i],b=groups[j];
  let gap=0;
  for(let k=0;k<3;k++){
   const d=Math.abs(a.mid[k]-b.mid[k])-(a.size[k]+b.size[k])/2;
   if(d>gap)gap=d;
  }
  let hit=false;
  try{hit=bodiesOverlap(a,b)&&!freeAxialPair(a,b)}catch{hit=false}
  if(hit)pairs.push([a.id,b.id]);
  else if(gap<1)near.push({pair:[a.id,b.id],gap:Math.max(0,gap)});
 }
 return {pairs,near:near.sort((x,y)=>x.gap-y.gap).slice(0,12)};
}
function proReady(action){
 if(stage!=='body'&&stage!=='ground'){tell(action+'は、作図や加工を確定してから使ってください。');return false}
 if(anim||drag){tell('操作の完了を待ってから使ってください。');return false}
 return true;
}
// Commit one or more new bodies as a single undo step.
function proCommit(items,message){
 if(!proReady('この操作'))return [];
 // The WebGL renderer is created lazily by the sketch flow; a standard part
 // may be the first solid in the scene.
 try{renderer??=initGL()}catch(e){tell(e.message);return []}
 checkpoint();
 const ids=[];
 const info=new Map(bodyInfo),colors=new Map(bodyColors),
       finishes=new Map(bodyFinishes),options=new Map(finishOptions);
 const added=[];
 for(const item of items){
  const id=nextPart++;ids.push(id);
  for(const p of item.parts){p.face.owner=id;added.push(p)}
  if(item.name)info.set(id,{name:item.name.slice(0,80),hidden:false});
  if(item.colorFrom!=null){
   if(bodyColors.has(item.colorFrom))colors.set(id,bodyColors.get(item.colorFrom));
   if(bodyFinishes.has(item.colorFrom))finishes.set(id,bodyFinishes.get(item.colorFrom));
   if(finishOptions.has(item.colorFrom))options.set(id,finishOptions.get(item.colorFrom));
  }
 }
 bodyInfo=info;bodyColors=colors;bodyFinishes=finishes;finishOptions=options;
 stock=stock.concat(added);
 finish(false);
 // draw() clears the selection when the stock revision changes, so select
 // the new bodies after finish() and redraw.
 picked.clear();for(const id of ids)picked.add(id);pickKind='body';draw();
 scheduleRecovery();
 if(message)tell(message);
 proRefresh();
 return ids;
}
function proCloneParts(parts,transform,flip){
 const faceMap=new Map();
 return parts.map(p=>{
  if(!faceMap.has(p.face)){
   const n=unit(transform.normal(p.face.n));
   const face={...frame(n,transform.point(p.face.o)),owner:null};
   if(p.face.round)face.round=true;
   if(p.face.cylinder){
    const c=p.face.cylinder;
    face.cylinder={o:transform.point(c.o),axis:unit(transform.normal(c.axis)),
     radius:c.radius,cos:c.cos,normals:[]};
   }
   faceMap.set(p.face,face);
  }
  const v=p.v.map(transform.point);
  const rgb=p.rgb?p.rgb.map(c=>c.slice()):undefined;
  if(flip){v.reverse();if(rgb)rgb.reverse()}
  return rgb?{v,face:faceMap.get(p.face),rgb}:{v,face:faceMap.get(p.face)};
 });
}
// transform in CAD [X,Y,Z] coordinates; converted to internal space here.
function proCadTransform(fn,normalFn,flip){
 return {
  point:v=>proToInternal(fn(proToFile(v))),
  normal:v=>proToInternal(normalFn(proToFile(v)))
 };
}
function proSelectedParts(){
 const ids=pickKind==='body'?[...picked].filter(id=>proBodyIds().includes(id)):[];
 if(!ids.length){tell('先にボディを選択してください（ボディ一覧、またはダブルクリック）。');return null}
 return ids.map(id=>({id,parts:stock.filter(p=>p.face.owner===id)}));
}
function proMirror(axis){
 const sel=proSelectedParts();if(!sel)return [];
 const k={x:0,y:1,z:2}[axis];
 const items=sel.map(({id,parts})=>{
  // Mirror across the far bounding-box face so the copy sits beside the
  // original instead of occupying the same space.
  const stats=proStatsFor(parts),c=stats.high[k];
  const fn=v=>{const r=v.slice();r[k]=2*c-r[k];return r};
  const nf=v=>{const r=v.slice();r[k]=-r[k];return r};
  return {parts:proCloneParts(parts,proCadTransform(fn,nf),true),
          name:proName(id)+'（鏡像）',colorFrom:id};
 });
 return proCommit(items,'鏡像複製しました（'+axis.toUpperCase()+'軸に垂直な面）。');
}
function proPattern(kind,axis,count,spacing,angle){
 const sel=proSelectedParts();if(!sel)return [];
 count=Math.max(2,Math.min(200,Math.round(count)||2));
 const items=[];
 if(kind==='linear'){
  const k={x:0,y:1,z:2}[axis];
  for(let i=1;i<count;i++){
   const d=spacing*i;
   const fn=v=>{const r=v.slice();r[k]+=d;return r};
   for(const {id,parts} of sel)
    items.push({parts:proCloneParts(parts,proCadTransform(fn,v=>v),false),
                name:proName(id)+' #'+(i+1),colorFrom:id});
  }
 }else{
  // Polar pattern about an axis through the selection bounding-box centre.
  const all=sel.flatMap(s=>s.parts),stats=proStatsFor(all);
  const c=[(stats.low[0]+stats.high[0])/2,(stats.low[1]+stats.high[1])/2,(stats.low[2]+stats.high[2])/2];
  const total=(angle||360)*Math.PI/180;
  const step=Math.abs(total)>=Math.PI*2-1e-9?total/count:total/(count-1);
  const rotate=(v,a)=>{
   const r=v.slice(),cos=Math.cos(a),sin=Math.sin(a);
   if(axis==='z'){const x=v[0]-c[0],y=v[1]-c[1];r[0]=c[0]+x*cos-y*sin;r[1]=c[1]+x*sin+y*cos}
   else if(axis==='x'){const y=v[1]-c[1],z=v[2]-c[2];r[1]=c[1]+y*cos-z*sin;r[2]=c[2]+y*sin+z*cos}
   else{const x=v[0]-c[0],z=v[2]-c[2];r[0]=c[0]+x*cos+z*sin;r[2]=c[2]-x*sin+z*cos}
   return r;
  };
  const rotateN=(v,a)=>sub(rotate(add(v,c),a),c);
  for(let i=1;i<count;i++){
   const a=step*i;
   for(const {id,parts} of sel)
    items.push({parts:proCloneParts(parts,proCadTransform(v=>rotate(v,a),v=>rotateN(v,a)),false),
                name:proName(id)+' #'+(i+1),colorFrom:id});
  }
 }
 return proCommit(items,(kind==='linear'?'直線':'円形')+'配列で'+items.length+'ボディを追加しました。');
}

// ---- Standard-part generators (CAD coordinates, Z up, mm) ----
function proPatch(points,normal){
 const v=points.map(proToInternal);
 return {v,face:{...frame(unit(proToInternal(normal)),v[0]),owner:null}};
}
function proQuad(a,b,c,d){
 const n=vec(sub(b,a),sub(d,a));
 return proPatch([a,b,c,d],len(n)>eps?n:[0,0,1]);
}
function proEarClip(points){
 // Simple-polygon triangulation; points are [x,y], either winding.
 let pts=points.map((p,i)=>({p,i}));
 const signed=pts.reduce((s,{p},i)=>s+p[0]*pts[(i+1)%pts.length].p[1]-pts[(i+1)%pts.length].p[0]*p[1],0);
 if(signed<0)pts.reverse();
 const cross2=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 const inside=(p,a,b,c)=>cross2(a,b,p)>1e-12&&cross2(b,c,p)>1e-12&&cross2(c,a,p)>1e-12;
 const tris=[];
 let guard=pts.length*pts.length+10;
 while(pts.length>3&&guard-->0){
  let clipped=false;
  for(let i=0;i<pts.length;i++){
   const a=pts[(i+pts.length-1)%pts.length],b=pts[i],c=pts[(i+1)%pts.length];
   if(cross2(a.p,b.p,c.p)<=1e-12)continue;
   if(pts.some(q=>q!==a&&q!==b&&q!==c&&inside(q.p,a.p,b.p,c.p)))continue;
   tris.push([a.p,b.p,c.p]);pts.splice(i,1);clipped=true;break;
  }
  if(!clipped)break;
 }
 if(pts.length===3)tris.push(pts.map(q=>q.p));
 return tris;
}
function proExtrude(profile,z0,z1,center=[0,0]){
 // profile: CCW [x,y] outline. Returns patches for a prism along +Z.
 const pts=profile.map(p=>[p[0]+center[0],p[1]+center[1]]);
 const signed=pts.reduce((s,p,i)=>s+p[0]*pts[(i+1)%pts.length][1]-pts[(i+1)%pts.length][0]*p[1],0);
 const ccw=signed>0?pts:pts.slice().reverse();
 const out=[];
 for(const tri of proEarClip(ccw)){
  out.push(proPatch(tri.map(p=>[p[0],p[1],z1]),[0,0,1]));
  out.push(proPatch(tri.slice().reverse().map(p=>[p[0],p[1],z0]),[0,0,-1]));
 }
 ccw.forEach((p,i)=>{
  const q=ccw[(i+1)%ccw.length];
  const d=[q[0]-p[0],q[1]-p[1]];
  out.push(proQuad([p[0],p[1],z0],[q[0],q[1],z0],[q[0],q[1],z1],[p[0],p[1],z1]));
 });
 return out;
}
function proRing(outer,inner,z0,z1){
 // Extrude an annulus-like solid: outer and inner loops sampled at matching
 // angles (same vertex count), so caps are simple quads. Inner loop is a bore.
 const n=outer.length,out=[];
 for(let i=0;i<n;i++){
  const j=(i+1)%n;
  out.push(proQuad([outer[i][0],outer[i][1],z0],[outer[j][0],outer[j][1],z0],
                   [outer[j][0],outer[j][1],z1],[outer[i][0],outer[i][1],z1]));
  out.push(proQuad([inner[j][0],inner[j][1],z0],[inner[i][0],inner[i][1],z0],
                   [inner[i][0],inner[i][1],z1],[inner[j][0],inner[j][1],z1]));
  out.push(proQuad([outer[i][0],outer[i][1],z1],[outer[j][0],outer[j][1],z1],
                   [inner[j][0],inner[j][1],z1],[inner[i][0],inner[i][1],z1]));
  out.push(proQuad([outer[j][0],outer[j][1],z0],[outer[i][0],outer[i][1],z0],
                   [inner[i][0],inner[i][1],z0],[inner[j][0],inner[j][1],z0]));
 }
 return out;
}
const proCircle=(r,seg,cx=0,cy=0,phase=0)=>Array.from({length:seg},(_,i)=>{
 const a=phase+i/seg*Math.PI*2;return [cx+r*Math.cos(a),cy+r*Math.sin(a)];
});
function proCylinder(r,z0,z1,seg=48,cx=0,cy=0){
 return proExtrude(proCircle(r,seg,cx,cy),z0,z1);
}
function proTube(rOut,rIn,z0,z1,seg=64,cx=0,cy=0){
 return proRing(proCircle(rOut,seg,cx,cy),proCircle(rIn,seg,cx,cy),z0,z1);
}
function proGear(module,teeth,thickness,bore){
 const pitchR=module*teeth/2,outerR=pitchR+module,rootR=Math.max(module,pitchR-1.25*module);
 const step=Math.PI*2/teeth,outer=[];
 for(let i=0;i<teeth;i++){
  const a=i*step;
  // Trapezoidal tooth: root land, rising flank, tip land, falling flank.
  const seq=[[rootR,-0.50],[rootR,-0.225],[outerR,-0.125],[outerR,0.125],[rootR,0.225]];
  for(const [r,f] of seq){
   const t=a+f*step;outer.push([r*Math.cos(t),r*Math.sin(t)]);
  }
 }
 if(bore>0){
  const inner=outer.map(p=>{
   const a=Math.atan2(p[1],p[0]);
   return [bore/2*Math.cos(a),bore/2*Math.sin(a)];
  });
  return proRing(outer,inner,0,thickness);
 }
 return proExtrude(outer,0,thickness);
}
const proBoltTable={3:[5.5,2.5,3.4],4:[7,3.3,4.5],5:[8,4.2,5.5],6:[10,5.0,6.6],
 8:[13,6.8,9.0],10:[16,8.5,11.0],12:[18,10.2,13.5],16:[24,14.0,17.5],20:[30,17.5,22.0]};
function proBolt(d,length,withNut){
 const across=(proBoltTable[d]||[1.6*d])[0],headH=0.7*d;
 const hex=proCircle(across/Math.sqrt(3),6,0,0,Math.PI/6);
 const bolt=[...proExtrude(hex,length,length+headH),...proCylinder(d/2,0,length,48)];
 const items=[{parts:bolt,name:'六角ボルト M'+d+'×'+length}];
 if(withNut){
  const nutOuter=proCircle(across/Math.sqrt(3),6,across*1.4,0,Math.PI/6);
  const inner=nutOuter.map(p=>{
   const a=Math.atan2(p[1],p[0]-across*1.4);
   return [across*1.4+d/2*Math.cos(a),d/2*Math.sin(a)];
  });
  items.push({parts:proRing(nutOuter,inner,0,0.8*d),name:'六角ナット M'+d});
 }
 return items;
}
function proSpring(wireD,coilD,pitch,turns){
 const seg=Math.max(24,Math.round(turns*36)),ring=10,r=wireD/2,R=coilD/2;
 const centers=[],frames=[];
 for(let i=0;i<=seg;i++){
  const a=i/seg*turns*Math.PI*2;
  centers.push([R*Math.cos(a),R*Math.sin(a),pitch*turns*i/seg]);
 }
 const out=[];
 const ringPts=i=>{
  const c=centers[i];
  const t=unit(sub(centers[Math.min(seg,i+1)],centers[Math.max(0,i-1)]));
  const ref=Math.abs(t[2])<0.9?[0,0,1]:[1,0,0];
  const u=unit(vec(ref,t)),v=vec(t,u);
  return Array.from({length:ring},(_,j)=>{
   const a=j/ring*Math.PI*2;
   return add(c,add(mul(u,r*Math.cos(a)),mul(v,r*Math.sin(a))));
  });
 };
 let prev=ringPts(0);
 const cap=(pts,flip)=>{
  const c=pts.reduce((s,p)=>add(s,p),[0,0,0]).map(x=>x/pts.length);
  for(let j=0;j<ring;j++){
   const a=pts[j],b=pts[(j+1)%ring];
   out.push(proPatch(flip?[c,b,a]:[c,a,b],vec(sub(a,c),sub(b,c))));
  }
 };
 cap(prev,true);
 for(let i=1;i<=seg;i++){
  const cur=ringPts(i);
  for(let j=0;j<ring;j++){
   const k=(j+1)%ring;
   out.push(proQuad(prev[j],prev[k],cur[k],cur[j]));
  }
  prev=cur;
 }
 cap(prev,false);
 return out;
}
function proPlaceOffset(radius){
 if(!stock.length)return [0,0];
 const stats=proStatsFor(stock);
 return [stats.high[0]+radius+10,(stats.low[1]+stats.high[1])/2];
}
function proShiftItems(items,dx,dy){
 if(!dx&&!dy)return items;
 const fn=v=>[v[0]+dx,v[1]+dy,v[2]];
 for(const item of items)
  item.parts=proCloneParts(item.parts,proCadTransform(fn,v=>v),false);
 return items;
}
function proAddStandard(kind,params){
 if(!proReady('標準部品の追加'))return [];
 let items=[],radius=20,label='';
 const num=(v,fallback)=>Number.isFinite(+v)&&+v>0?+v:fallback;
 if(kind==='gear'){
  const m=num(params.module,2),n=Math.max(6,Math.min(200,Math.round(num(params.teeth,20))));
  const t=num(params.thickness,8),bore=Math.max(0,+params.bore||0);
  items=[{parts:proGear(m,n,t,bore),name:'平歯車 m'+m+' z'+n}];
  radius=m*(n/2+1);label='平歯車（モジュール'+m+'、歯数'+n+'）';
 }else if(kind==='bolt'){
  const d=num(params.d,6),l=num(params.length,30);
  items=proBolt(d,l,params.nut!==false);
  radius=d*2.2;label='六角ボルト M'+d+'×'+l+(params.nut!==false?' とナット':'');
 }else if(kind==='hole'){
  const d=num(params.d,6),h=num(params.height,20);
  const spec=proBoltTable[d]||[0,0.85*d,1.1*d];
  const dia=params.kind==='clearance'?spec[2]:spec[1];
  items=[{parts:proCylinder(dia/2,0,h,48),
          name:(params.kind==='clearance'?'バカ穴型 φ':'タップ下穴型 φ')+dia+' (M'+d+')'}];
  radius=dia;label='M'+d+' '+(params.kind==='clearance'?'バカ穴':'タップ下穴')+' φ'+dia+' の型（くり抜き用）';
 }else if(kind==='tube'){
  const od=num(params.od,30),wall=Math.min(num(params.wall,3),od/2-0.1),l=num(params.length,60);
  items=[{parts:proTube(od/2,od/2-wall,0,l),name:'パイプ φ'+od+'×t'+wall}];
  radius=od/2;label='パイプ φ'+od+' 肉厚'+wall;
 }else if(kind==='angle'){
  const a=num(params.leg,40),t=Math.min(num(params.thick,4),a-0.1),l=num(params.length,80);
  const profile=[[0,0],[a,0],[a,t],[t,t],[t,a],[0,a]];
  items=[{parts:proExtrude(profile,0,l,[-a/2,-a/2]),name:'Lアングル '+a+'×'+a+'×t'+t}];
  radius=a*0.75;label='Lアングル '+a+'×'+a+'×t'+t;
 }else if(kind==='spring'){
  const wire=num(params.wire,2),coil=num(params.coil,20),pitch=num(params.pitch,8);
  const turns=Math.max(1,Math.min(60,num(params.turns,6)));
  items=[{parts:proSpring(wire,coil,pitch,turns),name:'圧縮ばね φ'+coil}];
  radius=coil/2+wire;label='圧縮ばね（線径'+wire+'、コイル径'+coil+'）';
 }else return [];
 const [dx,dy]=proPlaceOffset(radius);
 return proCommit(proShiftItems(items,dx,dy),label+'を追加しました。');
}

// ---- Interchange exports ----
function proDownload(blob,filename){
 const a=document.createElement('a');
 a.href=URL.createObjectURL(blob);a.download=filename;
 document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
function proExportBodies(){
 const ids=proScopeIds();
 if(!ids.length){tell('出力するボディがありません。');return null}
 return ids.map(id=>({id,name:proName(id),
  parts:stock.filter(p=>p.face.owner===id),
  geometry:exportGeometry(stock.filter(p=>p.face.owner===id),null)}));
}
const proFmt=(n,d=4)=>Number(n.toFixed(d)).toString();
function proOBJText(bodies){
 let out='# JKCAD Pro OBJ export (mm, Z up)\n',base=1;
 for(const b of bodies){
  out+='o '+b.name.replace(/\s+/g,'_')+'\n';
  for(const v of b.geometry.vertices)out+='v '+v.map(x=>proFmt(x)).join(' ')+'\n';
  for(const t of b.geometry.triangles)out+='f '+t.map(i=>i+base).join(' ')+'\n';
  base+=b.geometry.vertices.length;
 }
 return out;
}
function proGLB(bodies){
 // Binary glTF 2.0. glTF is Y-up in metres; internal [X,Z,-Y] in mm maps
 // directly with a 0.001 scale.
 const chunks=[],meshes=[],nodes=[],materials=[];
 let offset=0;
 const views=[],accessors=[];
 function addBuffer(array,target){
  const bytes=new Uint8Array(array.buffer,array.byteOffset,array.byteLength);
  const pad=(4-bytes.length%4)%4;
  views.push({buffer:0,byteOffset:offset,byteLength:bytes.length,...(target?{target}:{})});
  chunks.push(bytes);if(pad)chunks.push(new Uint8Array(pad));
  offset+=bytes.length+pad;
  return views.length-1;
 }
 bodies.forEach((b,bi)=>{
  const pos=[],nor=[],idx=[];
  b.geometry.triangles.forEach((t,ti)=>{
   const pts=t.map(i=>b.geometry.vertices[i].map((x,k)=>k===0?x/1000:k===1?b.geometry.vertices[i][2]/1000:-b.geometry.vertices[i][1]/1000));
   const n=vec(sub(pts[1],pts[0]),sub(pts[2],pts[0]));
   const u=len(n)>eps?unit(n):[0,1,0];
   pts.forEach(p=>{pos.push(...p);nor.push(...u);idx.push(idx.length)});
  });
  const posArr=new Float32Array(pos),norArr=new Float32Array(nor),idxArr=new Uint32Array(idx);
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<posArr.length;i+=3)for(let k=0;k<3;k++){
   min[k]=Math.min(min[k],posArr[i+k]);max[k]=Math.max(max[k],posArr[i+k]);
  }
  const pv=addBuffer(posArr,34962),nv=addBuffer(norArr,34962),iv=addBuffer(idxArr,34963);
  accessors.push(
   {bufferView:pv,componentType:5126,count:posArr.length/3,type:'VEC3',min,max},
   {bufferView:nv,componentType:5126,count:norArr.length/3,type:'VEC3'},
   {bufferView:iv,componentType:5125,count:idxArr.length,type:'SCALAR'});
  const hex=bodyColors.get(b.id);
  const rgb=hex?[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255):[0.16,0.62,0.60];
  materials.push({name:b.name,pbrMetallicRoughness:{
   baseColorFactor:[...rgb,1],metallicFactor:0.1,roughnessFactor:0.6}});
  meshes.push({name:b.name,primitives:[{attributes:{POSITION:bi*3,NORMAL:bi*3+1},
   indices:bi*3+2,material:bi}]});
  nodes.push({mesh:bi,name:b.name});
 });
 const binLength=offset;
 const json={asset:{version:'2.0',generator:'JKCAD Pro'},scene:0,
  scenes:[{nodes:nodes.map((_,i)=>i)}],nodes,meshes,materials,
  buffers:[{byteLength:binLength}],bufferViews:views,accessors};
 const jsonBytes=new TextEncoder().encode(JSON.stringify(json));
 const jsonPad=(4-jsonBytes.length%4)%4;
 const total=12+8+jsonBytes.length+jsonPad+8+binLength;
 const out=new DataView(new ArrayBuffer(total));
 const bytes=new Uint8Array(out.buffer);
 out.setUint32(0,0x46546c67,true);out.setUint32(4,2,true);out.setUint32(8,total,true);
 out.setUint32(12,jsonBytes.length+jsonPad,true);out.setUint32(16,0x4e4f534a,true);
 bytes.set(jsonBytes,20);bytes.fill(0x20,20+jsonBytes.length,20+jsonBytes.length+jsonPad);
 let at=20+jsonBytes.length+jsonPad;
 out.setUint32(at,binLength,true);out.setUint32(at+4,0x004e4942,true);at+=8;
 for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length}
 return new Blob([out.buffer],{type:'model/gltf-binary'});
}
function proDXFText(bodies,view='top'){
 const axes={top:[0,1],front:[0,2],side:[1,2]}[view]||[0,1];
 let out='0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1015\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n';
 for(const b of bodies){
  const layer=b.name.replace(/[<>\/\\":;?*|,=`]/g,'_').slice(0,60)||'BODY';
  const seen=new Set();
  for(const p of b.parts){
   const v=p.v.map(proToFile);
   for(let i=0;i<v.length;i++){
    const a=v[i],c=v[(i+1)%v.length];
    const p1=[a[axes[0]],a[axes[1]]],p2=[c[axes[0]],c[axes[1]]];
    if(Math.hypot(p2[0]-p1[0],p2[1]-p1[1])<1e-9)continue;
    const k=[p1,p2].map(q=>q.map(x=>Math.round(x*1e4)).join(',')).sort().join('|');
    if(seen.has(k))continue;seen.add(k);
    out+='0\nLINE\n8\n'+layer+'\n10\n'+proFmt(p1[0])+'\n20\n'+proFmt(p1[1])+
         '\n30\n0\n11\n'+proFmt(p2[0])+'\n21\n'+proFmt(p2[1])+'\n31\n0\n';
   }
  }
 }
 return out+'0\nENDSEC\n0\nEOF\n';
}
function proSTEPText(bodies){
 // AP214 faceted B-rep: one planar ADVANCED_FACE per triangle.
 const lines=[];let id=0;
 const add=text=>{lines.push('#'+(++id)+'='+text+';');return id};
 const pt=v=>add('CARTESIAN_POINT(\'\',('+v.map(x=>proFmt(x,6)).join(',')+'))');
 const dir=v=>add('DIRECTION(\'\',('+unit(v).map(x=>proFmt(x,9)).join(',')+'))');
 const solids=[];
 for(const b of bodies){
  const faces=[];
  for(const t of b.geometry.triangles){
   const [a,c,d]=t.map(i=>b.geometry.vertices[i]);
   const n=vec(sub(c,a),sub(d,a));
   if(len(n)<1e-12)continue;
   const verts=[a,c,d].map(v=>add('VERTEX_POINT(\'\',#'+pt(v)+')'));
   const oriented=[];
   [[0,1],[1,2],[2,0]].forEach(([i,j])=>{
    const p=t.map(x=>b.geometry.vertices[x]);
    const edgeDir=sub(p[j],p[i]),edgeLen=len(edgeDir);
    const line=add('LINE(\'\',#'+pt(p[i])+',#'+
      add('VECTOR(\'\',#'+dir(edgeDir)+','+proFmt(edgeLen,6)+'))')+')');
    const edge=add('EDGE_CURVE(\'\',#'+verts[i]+',#'+verts[j]+',#'+line+',.T.)');
    oriented.push(add('ORIENTED_EDGE(\'\',*,*,#'+edge+',.T.)'));
   });
   const loop=add('EDGE_LOOP(\'\',('+oriented.map(x=>'#'+x).join(',')+'))');
   const bound=add('FACE_OUTER_BOUND(\'\',#'+loop+',.T.)');
   const axis=add('AXIS2_PLACEMENT_3D(\'\',#'+pt(a)+',#'+dir(n)+',#'+dir(sub(c,a))+')');
   const plane=add('PLANE(\'\',#'+axis+')');
   faces.push(add('ADVANCED_FACE(\'\',(#'+bound+'),#'+plane+',.T.)'));
  }
  const shell=add('CLOSED_SHELL(\'\',('+faces.map(x=>'#'+x).join(',')+'))');
  solids.push(add('MANIFOLD_SOLID_BREP(\''+b.name.replace(/'/g,"''")+'\',#'+shell+')'));
 }
 const origin=add('CARTESIAN_POINT(\'\',(0.,0.,0.))');
 const zDir=add('DIRECTION(\'\',(0.,0.,1.))'),xDir=add('DIRECTION(\'\',(1.,0.,0.))');
 const placement=add('AXIS2_PLACEMENT_3D(\'\',#'+origin+',#'+zDir+',#'+xDir+')');
 const lengthUnit=add('(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))');
 const angleUnit=add('(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))');
 const solidUnit=add('(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())');
 const uncertainty=add('UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(0.01),#'+lengthUnit+',\'DISTANCE_ACCURACY_VALUE\',\'\')');
 const context=add('(GEOMETRIC_REPRESENTATION_CONTEXT(3)'+
   'GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#'+uncertainty+'))'+
   'GLOBAL_UNIT_ASSIGNED_CONTEXT((#'+lengthUnit+',#'+angleUnit+',#'+solidUnit+'))'+
   'REPRESENTATION_CONTEXT(\'Context #1\',\'3D Context with UNIT and UNCERTAINTY\'))');
 const representation=add('ADVANCED_BREP_SHAPE_REPRESENTATION(\'\',(#'+placement+
   solids.map(x=>',#'+x).join('')+'),#'+context+')');
 const product=add('PRODUCT(\'JKCAD\',\'JKCAD Pro export\',\'\',())');
 const formation=add('PRODUCT_FORMATION(\'\',\'\',#'+product+')');
 const property=add('PROPERTY_DEFINITION(\'shape\',\'\',#'+formation+')');
 add('SHAPE_DEFINITION_REPRESENTATION(#'+property+',#'+representation+')');
 const stamp=new Date().toISOString().replace(/\..+/,'');
 return 'ISO-10303-21;\nHEADER;\n'+
  'FILE_DESCRIPTION((\'JKCAD Pro faceted STEP export\'),\'2;1\');\n'+
  'FILE_NAME(\'jkcad.step\',\''+stamp+'\',(\'JKCAD Pro\'),(\'\'),\'JKCAD Pro\',\'\',\'\');\n'+
  'FILE_SCHEMA((\'AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 }\'));\nENDSEC;\nDATA;\n'+
  lines.join('\n')+'\nENDSEC;\nEND-ISO-10303-21;\n';
}
function proBOMRows(){
 const s=proSettings(),{bodies}=proAnalyze(proBodyIds());
 const groups=new Map();
 for(const b of bodies){
  const key=[b.volume,b.area,...b.size].map(x=>x.toFixed(3)).join('|');
  if(!groups.has(key))groups.set(key,{name:b.name,qty:0,size:b.size,
   volume:b.volume,area:b.area,mass:b.volume/1000*s.density});
  groups.get(key).qty++;
 }
 return [...groups.values()];
}
function proBOMText(){
 const s=proSettings();
 const esc=v=>'"'+String(v).replace(/"/g,'""')+'"';
 let out='\ufeff品名,数量,寸法X(mm),寸法Y(mm),寸法Z(mm),体積(cm3),表面積(cm2),材質,単体質量(g),合計質量(g)\n';
 for(const r of proBOMRows())
  out+=[esc(r.name),r.qty,...r.size.map(x=>x.toFixed(2)),(r.volume/1000).toFixed(3),
        (r.area/100).toFixed(2),esc(s.material),r.mass.toFixed(2),(r.mass*r.qty).toFixed(2)].join(',')+'\n';
 return out;
}
function proReport(){
 const s=proSettings(),analysis=proAnalyze(),check=proInterference();
 return {generator:'JKCAD Pro '+proVersion,unit:'mm',material:s.material,
  density_g_cm3:s.density,generated:new Date().toISOString(),
  bodies:analysis.bodies.map(b=>({id:b.id,name:b.name,hidden:b.hidden,
   size_mm:b.size,volume_mm3:b.volume,area_mm2:b.area,centroid_mm:b.centroid,
   mass_g:b.volume/1000*s.density,triangles:b.triangles,watertight:b.watertight,
   boundaryEdges:b.boundary,nonManifoldEdges:b.nonManifold,
   overhangRatio:b.overhangRatio})),
  interference:check.pairs.map(([a,b])=>[proName(a),proName(b)]),
  nearPairs:check.near.map(({pair,gap})=>({pair:pair.map(proName),gap_mm:gap}))};
}

// ---- Automatic backups: latest 5 per file ----
// The upstream autosave keeps a single recovery record, so opening another
// file replaces it. Pro keeps a separate rotating set of five backups for
// every file (keyed by file handle when available, otherwise by name), so
// switching files never destroys another file's history.
const proBackupKeep=5;
let proBackupDb=null,proBackupReady=false,proBackupDirty=false,
 proBackupWriting=false,proBackupTimer=null,proBackupFileKey=null,
 proBackupIdentity=null,proBackupHandle=null,proBackupStatus='自動バックアップ 準備中';
function proBackupSafe(){
 return canUseProject()&&!computing&&!rotationOpen()&&!offsetEdit&&!cubeDrag&&
  !splitDrag&&!movePanel&&!document.querySelector('dialog[open]')&&
  ['ground','body','sketch','hole'].includes(stage);
}
function proBackupHasDesign(){
 return !!(stock.length||references.length||p.length||others.length||
  drafts.size||sectionOn||undoList.length||redoList.length);
}
function proBackupTx(mode,run){
 return new Promise((resolve,reject)=>{
  const tx=proBackupDb.transaction('backups',mode),store=tx.objectStore('backups');
  let result;
  try{result=run(store)}catch(e){reject(e);return}
  tx.oncomplete=()=>resolve(result);
  tx.onerror=tx.onabort=()=>reject(tx.error||new Error('backup transaction failed'));
 });
}
function proBackupAll(){
 return new Promise((resolve,reject)=>{
  const req=proBackupDb.transaction('backups').objectStore('backups').getAll();
  req.onsuccess=()=>resolve(req.result.sort((a,b)=>b.time-a.time));
  req.onerror=()=>reject(req.error);
 });
}
async function proBackupResolveKey(){
 const identity=(projectName||'')+'\0'+(projectHandle?.name||'');
 if(identity===proBackupIdentity&&projectHandle===proBackupHandle&&proBackupFileKey)
  return proBackupFileKey;
 const all=await proBackupAll();
 let key=null;
 if(projectHandle){
  for(const entry of all){
   if(entry.handle&&entry.name===projectName){
    try{if(await projectHandle.isSameEntry(entry.handle)){key=entry.fileKey;break}}catch{}
   }
  }
  if(!key)key='handle:'+(crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random());
 }else if(projectName){
  key=all.find(e=>e.name===projectName&&!e.handle)?.fileKey||'name:'+projectName;
 }else{
  key=all.find(e=>!e.name)?.fileKey||'untitled';
 }
 proBackupIdentity=identity;proBackupHandle=projectHandle;proBackupFileKey=key;
 return key;
}
async function proBackupHash(blob){
 const bytes=new Uint8Array(await blob.arrayBuffer());
 let hash=0x811c9dc5;
 for(const byte of bytes){hash^=byte;hash=Math.imul(hash,0x01000193)}
 return blob.size+':'+(hash>>>0).toString(16);
}
async function proBackupPrune(fileKey){
 const all=await proBackupAll();
 const mine=all.filter(e=>e.fileKey===fileKey);
 const excess=mine.slice(proBackupKeep);
 if(excess.length)await proBackupTx('readwrite',store=>{
  for(const entry of excess)store.delete(entry.id);
 });
 return mine.length-excess.length;
}
async function proBackupNow(){
 if(!proBackupReady||proBackupWriting||!proBackupSafe()||!proBackupHasDesign())
  return false;
 proBackupWriting=true;
 try{
  const data=projectState();
  let limit=40,blob,steps;
  for(;;){
   try{
    const saved=recoveryProject(data,limit);
    steps=saved.undo.length+saved.redo.length;
    blob=await packProject(saved);
    break;
   }catch(e){if(!limit)throw e;limit=Math.floor(limit/2)}
  }
  const fileKey=await proBackupResolveKey();
  const hash=await proBackupHash(blob);
  const all=await proBackupAll();
  if(all.find(e=>e.fileKey===fileKey)?.hash===hash){proBackupDirty=false;return false}
  const entry={id:Date.now()+'-'+Math.random().toString(36).slice(2),
   fileKey,name:projectName||'',handle:projectHandle||null,time:Date.now(),
   exportName,steps,hash,size:blob.size,blob};
  try{
   await proBackupTx('readwrite',store=>store.put(entry));
  }catch(e){
   if(e?.name!=='QuotaExceededError')throw e;
   // Make room by dropping the oldest backup that is not a file's latest.
   const latest=new Set(),droppable=[];
   for(const old of all){
    if(latest.has(old.fileKey))droppable.push(old);else latest.add(old.fileKey);
   }
   if(!droppable.length)throw e;
   await proBackupTx('readwrite',store=>{
    for(const old of droppable.slice(-5))store.delete(old.id);
    store.put(entry);
   });
  }
  const kept=await proBackupPrune(fileKey);
  proBackupDirty=false;
  proBackupStatus='自動バックアップ '+(projectName||'無題')+' 最新'+kept+'件 / '+
   new Date(entry.time).toLocaleTimeString('ja-JP');
  proRenderBackups();
  return true;
 }catch(e){
  proBackupStatus='自動バックアップ 失敗: '+(e?.message||e);
  proRenderBackups();
  return false;
 }finally{proBackupWriting=false}
}
function proBackupSchedule(){
 if(!proBackupReady)return;
 proBackupDirty=true;
 clearTimeout(proBackupTimer);
 proBackupTimer=setTimeout(()=>{if(proBackupDirty)proBackupNow()},1500);
}
async function proBackupList(){
 if(!proBackupReady)return [];
 const all=await proBackupAll();
 return all.map(({blob,handle,...meta})=>meta);
}
async function proBackupRestore(id){
 if(!proBackupReady)return false;
 const entry=(await proBackupAll()).find(e=>e.id===id);
 if(!entry)return false;
 if(proBackupHasDesign())await proBackupNow(); // keep the current work first
 const data=await unpackProject(entry.blob);
 // Like opening a file, unreadable extra info still restores the model;
 // replaceProject warns and renames in that case.
 replaceProject(data,entry.name||'',null);
 exportName=typeof entry.exportName==='string'?entry.exportName:'';
 proBackupIdentity=(projectName||'')+'\0'+(projectHandle?.name||'');
 proBackupHandle=projectHandle;proBackupFileKey=entry.fileKey;
 proBackupDirty=false;
 tell('バックアップ（'+new Date(entry.time).toLocaleString('ja-JP')+'）を復元しました。');
 proRefresh();
 return true;
}
async function proBackupDelete(id){
 if(!proBackupReady)return false;
 await proBackupTx('readwrite',store=>store.delete(id));
 proRenderBackups();
 return true;
}
async function proBackupDownload(id){
 const entry=(await proBackupAll()).find(e=>e.id===id);
 if(!entry)return false;
 const stamp=new Date(entry.time).toISOString().slice(0,19).replace(/[:T]/g,'-');
 proDownload(entry.blob,(entry.name||'無題').replace(/\.jkcad$/i,'')+
  '_backup_'+stamp+'.jkcad');
 return true;
}
if(typeof indexedDB!=='undefined'){
 for(const type of ['pointerup','change','click','keyup','wheel'])
  window.addEventListener(type,event=>{
   if(event.target?.closest?.('#proPanel,#files,dialog'))return;
   proBackupSchedule();
  },true);
 window.addEventListener('pagehide',()=>{if(proBackupDirty)proBackupNow()});
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&proBackupDirty)proBackupNow();
 });
 setInterval(()=>{if(proBackupDirty)proBackupNow()},15000);
 try{
  const open=indexedDB.open('JKCAD-Pro-Backups',1);
  open.onupgradeneeded=()=>open.result.createObjectStore('backups',{keyPath:'id'});
  open.onerror=open.onblocked=()=>{
   proBackupStatus='自動バックアップ 利用不可（IndexedDBを開けません）';
  };
  open.onsuccess=()=>{
   proBackupDb=open.result;
   proBackupDb.onversionchange=()=>proBackupDb.close();
   proBackupReady=true;
   proBackupStatus='自動バックアップ 有効（ファイルごとに最新'+proBackupKeep+'件）';
   proRenderBackups();
   if(proBackupHasDesign())proBackupSchedule();
  };
 }catch{proBackupStatus='自動バックアップ 利用不可'}
}else{
 proBackupStatus='自動バックアップ 利用不可（IndexedDBなし）';
}

// ---- Pro panel UI ----
const proCss=document.createElement('style');
proCss.textContent=`
#proToggle{width:auto!important;padding:5px 10px!important;font:700 13px system-ui;color:#075d60!important}
#proPanel{position:fixed;top:64px;right:8px;z-index:9;width:min(348px,94vw);max-height:calc(100dvh - 76px);
 overflow:auto;background:#fbfdfe;border:1px solid #9fc3cd;border-radius:14px;box-shadow:0 14px 44px #14344730;
 color:#17354c;font:13px/1.55 system-ui;padding:0 14px 14px}
#proPanel[hidden]{display:none}
#proPanel header{position:sticky;top:0;background:#e1f3f2;margin:0 -14px 10px;padding:10px 14px;
 display:flex;align-items:center;gap:8px;border-radius:14px 14px 0 0;z-index:1}
#proPanel header b{font-size:15px;color:#075d60;margin-right:auto}
#proPanel header small{color:#486477}
#proPanel button{font:600 13px system-ui;padding:6px 9px;border:1px solid #a7cbd0;border-radius:8px;
 background:#eef8f8;color:#075d60;cursor:pointer}
#proPanel button:hover{background:#d9f0ee}
#proPanel button.primary{background:#086b73;color:#fff;border-color:#086b73}
#proPanel details{border-top:1px solid #d7e6ec;padding:8px 0}
#proPanel summary{font-weight:700;color:#075d60;cursor:pointer;padding:2px 0}
#proPanel .row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:7px 0}
#proPanel label{display:flex;align-items:center;gap:5px}
#proPanel input[type=number]{width:64px;padding:5px;font:600 13px system-ui;text-align:right}
#proPanel select{padding:5px;font:13px system-ui;max-width:100%}
#proStats{white-space:pre-wrap;word-break:break-word;background:#f2f8fa;border:1px solid #d7e6ec;
 border-radius:9px;padding:9px;font:12px/1.65 ui-monospace,monospace;max-height:300px;overflow:auto}
#proStats .bad{color:#a8251c;font-weight:700}
#proPanel .note{color:#52697a;font-size:12px}
#proBackupList{display:grid;gap:6px}
#proBackupList .item{display:flex;flex-wrap:wrap;gap:5px;align-items:center;
 background:#f2f8fa;border:1px solid #d7e6ec;border-radius:9px;padding:7px 9px}
#proBackupList .when{margin-right:auto;font:12px ui-monospace,monospace}
#proPalette{position:fixed;inset:0;z-index:20;background:#14344755;display:grid;place-items:start center;padding-top:12vh}
#proPalette[hidden]{display:none}
#proPalette .box{width:min(520px,94vw);background:#fff;border-radius:14px;box-shadow:0 18px 54px #0005;overflow:hidden}
#proPalette input{width:100%;box-sizing:border-box;padding:14px 16px;font:16px system-ui;border:0;outline:0}
#proPalette .list{max-height:46vh;overflow:auto;border-top:1px solid #d7e6ec}
#proPalette .list button{display:block;width:100%;text-align:left;padding:10px 16px;border:0;background:#fff;
 font:14px system-ui;color:#17354c;cursor:pointer}
#proPalette .list button.sel{background:#e1f3f2}
#proPalette .list small{color:#67808f;margin-left:8px}
@media(max-width:600px){#proPanel{top:auto;bottom:8px;max-height:72dvh}}`;
document.head.append(proCss);
const proPanel=document.createElement('aside');
proPanel.id='proPanel';proPanel.hidden=true;
proPanel.setAttribute('aria-label','JKCAD Pro パネル');
proPanel.innerHTML=`
<header><b>JKCAD Pro</b><small>v${proVersion} / Ctrl+K</small>
<button type="button" id="proClose" aria-label="Proパネルを閉じる">×</button></header>
<div class="row"><label>対象
 <select id="proScope"><option value="selected">選択中（未選択時は全て）</option>
 <option value="all">全ボディ</option></select></label>
 <label>単位 <select id="proUnit"><option value="mm">mm</option>
 <option value="cm">cm</option><option value="inch">inch</option></select></label></div>
<details open><summary>物性・設計チェック</summary>
 <div class="row"><label>材質 <select id="proMaterial"></select></label>
 <label>密度 <input id="proDensity" type="number" step="0.01" min="0.01"> g/cm³</label></div>
 <div class="row"><label>充填率 <input id="proInfill" type="number" min="0" max="100" step="1"> %</label>
 <button type="button" id="proAnalyze" class="primary">解析する</button></div>
 <div id="proStats">ボディを作成すると、体積・質量・重心・干渉・印刷適性を表示します。</div>
</details>
<details><summary>ミラー・配列複製</summary>
 <div class="row"><span>鏡像:</span>
  <button type="button" data-pro-mirror="x">左右 (YZ面)</button>
  <button type="button" data-pro-mirror="y">前後 (XZ面)</button>
  <button type="button" data-pro-mirror="z">上下 (XY面)</button></div>
 <div class="row"><label>方向 <select id="proPatAxis">
  <option value="x">X</option><option value="y">Y</option><option value="z">Z（高さ）</option></select></label>
 <label>個数 <input id="proPatCount" type="number" value="3" min="2" max="200"></label></div>
 <div class="row"><label>ピッチ <input id="proPatPitch" type="number" value="30" step="any"> mm</label>
 <button type="button" id="proLinear">直線配列</button></div>
 <div class="row"><label>角度 <input id="proPatAngle" type="number" value="360" step="any"> °</label>
 <button type="button" id="proPolar">円形配列</button></div>
 <p class="note">選択中のボディを複製します。円形配列の中心は選択範囲の中心です。</p>
</details>
<details><summary>標準部品</summary>
 <div class="row"><b>平歯車</b><label>m <input id="proGearM" type="number" value="2" step="any"></label>
 <label>歯数 <input id="proGearN" type="number" value="20" min="6"></label>
 <label>厚さ <input id="proGearT" type="number" value="8" step="any"></label>
 <label>軸穴φ <input id="proGearBore" type="number" value="6" step="any"></label>
 <button type="button" id="proAddGear">追加</button></div>
 <div class="row"><b>ボルト</b><label>M <input id="proBoltD" type="number" value="6" step="any"></label>
 <label>長さ <input id="proBoltL" type="number" value="30" step="any"></label>
 <label><input id="proBoltNut" type="checkbox" checked> ナット付き</label>
 <button type="button" id="proAddBolt">追加</button></div>
 <div class="row"><b>穴の型</b><label>M <input id="proHoleD" type="number" value="6" step="any"></label>
 <select id="proHoleKind"><option value="tap">タップ下穴</option>
 <option value="clearance">バカ穴</option></select>
 <label>高さ <input id="proHoleH" type="number" value="20" step="any"></label>
 <button type="button" id="proAddHole">追加</button></div>
 <div class="row"><b>パイプ</b><label>外径φ <input id="proTubeOD" type="number" value="30" step="any"></label>
 <label>肉厚 <input id="proTubeWall" type="number" value="3" step="any"></label>
 <label>長さ <input id="proTubeL" type="number" value="60" step="any"></label>
 <button type="button" id="proAddTube">追加</button></div>
 <div class="row"><b>Lアングル</b><label>辺 <input id="proAngleLeg" type="number" value="40" step="any"></label>
 <label>厚さ <input id="proAngleT" type="number" value="4" step="any"></label>
 <label>長さ <input id="proAngleL" type="number" value="80" step="any"></label>
 <button type="button" id="proAddAngle">追加</button></div>
 <div class="row"><b>ばね</b><label>線径 <input id="proSpringWire" type="number" value="2" step="any"></label>
 <label>コイル径 <input id="proSpringCoil" type="number" value="20" step="any"></label>
 <label>ピッチ <input id="proSpringPitch" type="number" value="8" step="any"></label>
 <label>巻数 <input id="proSpringTurns" type="number" value="6" step="any"></label>
 <button type="button" id="proAddSpring">追加</button></div>
 <p class="note">既存モデルの横に追加され、選択状態になります。穴の型は「くり抜き」の型に使えます。</p>
</details>
<details><summary>プロ向け出力</summary>
 <div class="row">
  <button type="button" data-pro-export="obj">OBJ</button>
  <button type="button" data-pro-export="glb">glTF (.glb)</button>
  <button type="button" data-pro-export="step">STEP（ファセット）</button></div>
 <div class="row"><label>DXF投影 <select id="proDxfView">
  <option value="top">上面</option><option value="front">正面</option><option value="side">側面</option></select></label>
  <button type="button" data-pro-export="dxf">DXF</button>
  <button type="button" data-pro-export="bom">部品表 CSV</button>
  <button type="button" data-pro-export="json">解析レポート JSON</button></div>
 <p class="note">OBJ・DXF・STEPはmm。glTFは仕様どおりメートル単位で出力します。STEPは平面三角形のファセット形式です。</p>
</details>
<details><summary>自動バックアップ（ファイルごとに最新5件）</summary>
 <div class="row"><span id="proBackupStatus">自動バックアップ 準備中</span></div>
 <div class="row"><label>ファイル <select id="proBackupFile"></select></label>
 <button type="button" id="proBackupNow">今すぐバックアップ</button></div>
 <div id="proBackupList"></div>
 <p class="note">編集のたびに自動で保存し、ファイルごとに最新5件を残します。別のファイルを開いても、前のファイルのバックアップは消えません。復元する前に現在の作業もバックアップします。</p>
</details>
<p class="note">原作 JKCAD（川俣 純）CC BY 4.0 を改変。Pro機能は単一HTML・オフライン動作を維持し、背景画像の軽量化で本体を約半分にしています。</p>`;
document.body.append(proPanel);
const proToggle=document.createElement('button');
proToggle.id='proToggle';proToggle.type='button';proToggle.textContent='PRO';
proToggle.title='JKCAD Proパネル（物性・配列・標準部品・STEP出力）';
proToggle.setAttribute('aria-expanded','false');
$('controls').append(proToggle);
const proEl=id=>proPanel.querySelector('#'+id);
const proVal=id=>+proEl(id).value;
function proSyncSettingsUI(){
 const s=proSettings();
 proEl('proScope').value=s.scope;proEl('proUnit').value=s.unit;
 proEl('proMaterial').value=s.material;proEl('proDensity').value=s.density;
 proEl('proInfill').value=s.infill;
}
proEl('proMaterial').innerHTML=proMaterials.map(m=>
 '<option value="'+m[0]+'">'+m[0]+' ('+m[1]+')</option>').join('');
function proUnitFactor(){return {mm:1,cm:0.1,inch:1/25.4}[proSettings().unit]}
function proLen(mm,digits=2){
 const s=proSettings(),text=(mm*proUnitFactor()).toFixed(digits);
 return (parseFloat(text)===0?(0).toFixed(digits):text)+' '+s.unit;
}
function proRenderStats(){
 const box=proEl('proStats'),s=proSettings();
 if(!stock.length){box.textContent='ボディを作成すると、体積・質量・重心・干渉・印刷適性を表示します。';return}
 const {bodies,total}=proAnalyze();
 const lines=[];
 for(const b of bodies){
  const mass=b.volume/1000*s.density;
  lines.push('■ '+b.name+(b.hidden?'（非表示）':''));
  lines.push('  寸法 '+b.size.map(x=>proLen(x)).join(' × '));
  lines.push('  体積 '+(b.volume/1000).toFixed(3)+' cm³ / 表面積 '+(b.area/100).toFixed(2)+' cm²');
  lines.push('  質量 '+mass.toFixed(2)+' g（'+s.material+'）/ 重心 '+
    b.centroid.map(x=>proLen(x)).join(', '));
  lines.push('  三角形 '+b.triangles+' / '+(b.watertight?'閉じたソリッド ✓':
    '開いた面あり（境界辺'+b.boundary+'・非多様体辺'+b.nonManifold+'）'));
  if(b.overhangRatio>0.001)
   lines.push('  オーバーハング '+(b.overhangRatio*100).toFixed(1)+'%（45°超・要サポート検討）');
  if(b.degenerate)lines.push('  退化三角形 '+b.degenerate+' 個');
 }
 if(total&&bodies.length>1)
  lines.push('合計: 体積 '+(total.volume/1000).toFixed(3)+' cm³ / 質量 '+
   (total.volume/1000*s.density).toFixed(2)+' g');
 const printMass=total.volume/1000*s.density*s.infill/100;
 const filament=total.volume*s.infill/100/(Math.PI*0.875**2)/1000;
 lines.push('3Dプリント目安（充填'+s.infill+'%）: '+printMass.toFixed(1)+' g / φ1.75フィラメント約 '+
  filament.toFixed(2)+' m');
 lines.push('接地面積 '+(total.contact/100).toFixed(2)+' cm² / 最小辺 '+proLen(total.minEdge,3));
 const {pairs,near}=proInterference();
 if(pairs.length)lines.push('干渉: '+pairs.map(([a,b])=>proName(a)+' × '+proName(b)).join('、'));
 else lines.push('干渉: なし ✓');
 if(near.length)lines.push('近接（1mm未満）: '+near.map(({pair,gap})=>
  pair.map(proName).join(' × ')+' '+gap.toFixed(2)+'mm').join('、'));
 box.textContent=lines.join('\n');
}
let proLastStock=null,proLastPicked='';
function proRefresh(){
 if(proPanel.hidden)return;
 proSyncSettingsUI();proRenderStats();proRenderBackups();
 proLastStock=stock;proLastPicked=[...picked].join(',');
}
let proBackupSelectedFile='';
async function proRenderBackups(){
 if(proPanel.hidden)return;
 const status=proEl('proBackupStatus'),select=proEl('proBackupFile'),
  list=proEl('proBackupList');
 if(!status)return;
 status.textContent=proBackupStatus;
 if(!proBackupReady){list.textContent='';return}
 const all=await proBackupList().catch(()=>[]);
 const groups=new Map();
 for(const entry of all){
  if(!groups.has(entry.fileKey))groups.set(entry.fileKey,[]);
  groups.get(entry.fileKey).push(entry);
 }
 const currentKey=proBackupFileKey;
 if(!groups.has(proBackupSelectedFile))
  proBackupSelectedFile=groups.has(currentKey)?currentKey:(all[0]?.fileKey||'');
 select.innerHTML='';
 for(const [key,entries] of groups){
  const option=document.createElement('option');
  option.value=key;
  option.textContent=(entries[0].name||'無題')+'（'+entries.length+'件）'+
   (key===currentKey?' ← 現在':'');
  select.append(option);
 }
 select.value=proBackupSelectedFile;
 list.innerHTML='';
 const entries=groups.get(proBackupSelectedFile)||[];
 if(!entries.length){
  list.textContent='まだバックアップがありません。編集すると自動で保存されます。';
  return;
 }
 for(const entry of entries){
  const item=document.createElement('div');item.className='item';
  const when=document.createElement('span');when.className='when';
  when.textContent=new Date(entry.time).toLocaleString('ja-JP')+' / '+
   Math.max(1,Math.round(entry.size/1024))+' KB';
  item.append(when);
  for(const [label,action] of [['復元','restore'],['保存','download'],['削除','delete']]){
   const button=document.createElement('button');
   button.type='button';button.textContent=label;
   button.dataset.proBackup=action;button.dataset.proBackupId=entry.id;
   item.append(button);
  }
  list.append(item);
 }
}
setInterval(()=>{
 if(proPanel.hidden)return;
 const key=[...picked].join(',');
 if(stock!==proLastStock||key!==proLastPicked)proRefresh();
},700);
function proOpenPanel(open){
 proPanel.hidden=!open;
 proToggle.setAttribute('aria-expanded',String(open));
 if(open)proRefresh();
}
proToggle.onclick=()=>proOpenPanel(proPanel.hidden);
proEl('proClose').onclick=()=>proOpenPanel(false);
proEl('proAnalyze').onclick=proRefresh;
proEl('proBackupNow').onclick=async()=>{
 const saved=await proBackupNow();
 tell(saved?'バックアップしました。':'変更がないため、バックアップは追加していません。');
 proRenderBackups();
};
proEl('proBackupFile').onchange=e=>{
 proBackupSelectedFile=e.target.value;proRenderBackups();
};
proEl('proBackupList').addEventListener('click',async e=>{
 const button=e.target.closest?.('[data-pro-backup]');
 if(!button)return;
 const {proBackup:action,proBackupId:id}=button.dataset;
 try{
  if(action==='restore'){
   if(confirm('このバックアップを復元しますか？現在の作業は先にバックアップします。'))
    await proBackupRestore(id);
  }else if(action==='download')await proBackupDownload(id);
  else if(action==='delete'&&confirm('このバックアップを削除しますか？'))
   await proBackupDelete(id);
 }catch(error){tell('バックアップ操作に失敗しました: '+error.message)}
 proRenderBackups();
});
proEl('proScope').onchange=e=>{proSaveSettings({scope:e.target.value});proRefresh()};
proEl('proUnit').onchange=e=>{proSaveSettings({unit:e.target.value});proRefresh()};
proEl('proMaterial').onchange=e=>{
 const found=proMaterials.find(m=>m[0]===e.target.value);
 proSaveSettings({material:e.target.value,density:found?found[1]:proSettings().density});
 proRefresh();
};
proEl('proDensity').onchange=e=>{
 const v=+e.target.value;
 if(v>0)proSaveSettings({material:'カスタム',density:v});
 proRefresh();
};
proEl('proInfill').onchange=e=>{proSaveSettings({infill:+e.target.value});proRefresh()};
proPanel.querySelectorAll('[data-pro-mirror]').forEach(b=>
 b.onclick=()=>proMirror(b.dataset.proMirror));
proEl('proLinear').onclick=()=>proPattern('linear',proEl('proPatAxis').value,
 proVal('proPatCount'),proVal('proPatPitch'));
proEl('proPolar').onclick=()=>proPattern('polar',proEl('proPatAxis').value,
 proVal('proPatCount'),0,proVal('proPatAngle'));
proEl('proAddGear').onclick=()=>proAddStandard('gear',
 {module:proVal('proGearM'),teeth:proVal('proGearN'),thickness:proVal('proGearT'),bore:proVal('proGearBore')});
proEl('proAddBolt').onclick=()=>proAddStandard('bolt',
 {d:proVal('proBoltD'),length:proVal('proBoltL'),nut:proEl('proBoltNut').checked});
proEl('proAddHole').onclick=()=>proAddStandard('hole',
 {d:proVal('proHoleD'),kind:proEl('proHoleKind').value,height:proVal('proHoleH')});
proEl('proAddTube').onclick=()=>proAddStandard('tube',
 {od:proVal('proTubeOD'),wall:proVal('proTubeWall'),length:proVal('proTubeL')});
proEl('proAddAngle').onclick=()=>proAddStandard('angle',
 {leg:proVal('proAngleLeg'),thick:proVal('proAngleT'),length:proVal('proAngleL')});
proEl('proAddSpring').onclick=()=>proAddStandard('spring',
 {wire:proVal('proSpringWire'),coil:proVal('proSpringCoil'),
  pitch:proVal('proSpringPitch'),turns:proVal('proSpringTurns')});
proPanel.querySelectorAll('[data-pro-export]').forEach(b=>b.onclick=()=>{
 const kind=b.dataset.proExport,stem=exportFileStem();
 try{
  if(kind==='bom'){proDownload(new Blob([proBOMText()],{type:'text/csv'}),stem+'_BOM.csv');return}
  if(kind==='json'){proDownload(new Blob([JSON.stringify(proReport(),null,2)],
   {type:'application/json'}),stem+'_report.json');return}
  const bodies=proExportBodies();if(!bodies)return;
  if(kind==='step'){
   const triangles=bodies.reduce((n,b)=>n+b.geometry.triangles.length,0);
   if(triangles>25000&&!confirm('三角形が'+triangles+'個あるため、STEPファイルは約'+
     Math.round(triangles*0.45)+'KBになります。出力しますか？'))return;
  }
  if(kind==='obj')proDownload(new Blob([proOBJText(bodies)],{type:'text/plain'}),stem+'.obj');
  else if(kind==='glb')proDownload(proGLB(bodies),stem+'.glb');
  else if(kind==='dxf')proDownload(new Blob([proDXFText(bodies,proEl('proDxfView').value)],
   {type:'application/dxf'}),stem+'.dxf');
  else if(kind==='step')proDownload(new Blob([proSTEPText(bodies)],
   {type:'application/step'}),stem+'.step');
  tell(kind.toUpperCase()+'を出力しました。');
 }catch(e){tell('出力できませんでした: '+e.message)}
});
// ---- Command palette (Ctrl+K) ----
const proPalette=document.createElement('div');
proPalette.id='proPalette';proPalette.hidden=true;
proPalette.innerHTML='<div class="box"><input type="search" placeholder="コマンドを検索（例: 歯車、STEP、配列）" aria-label="コマンド検索"><div class="list"></div></div>';
document.body.append(proPalette);
function proCommands(){
 const cmds=[
  ['Proパネルを開く','物性・設計チェック',()=>proOpenPanel(true)],
  ['物性を解析','体積・質量・重心・干渉',()=>{proOpenPanel(true);proRefresh()}],
  ['鏡像複製（左右）','選択ボディ',()=>proMirror('x')],
  ['直線配列','選択ボディ',()=>{proOpenPanel(true);proEl('proLinear').focus()}],
  ['円形配列','選択ボディ',()=>{proOpenPanel(true);proEl('proPolar').focus()}],
  ['平歯車を追加','標準部品',()=>proEl('proAddGear').click()],
  ['六角ボルトを追加','標準部品',()=>proEl('proAddBolt').click()],
  ['タップ下穴の型を追加','くり抜き用',()=>proEl('proAddHole').click()],
  ['パイプを追加','標準部品',()=>proEl('proAddTube').click()],
  ['Lアングルを追加','標準部品',()=>proEl('proAddAngle').click()],
  ['圧縮ばねを追加','標準部品',()=>proEl('proAddSpring').click()],
  ['STEPで出力','ファセット',()=>proPanel.querySelector('[data-pro-export=step]').click()],
  ['OBJで出力','',()=>proPanel.querySelector('[data-pro-export=obj]').click()],
  ['glTFで出力','.glb',()=>proPanel.querySelector('[data-pro-export=glb]').click()],
  ['DXFで出力','投影図',()=>proPanel.querySelector('[data-pro-export=dxf]').click()],
  ['部品表CSVを出力','BOM',()=>proPanel.querySelector('[data-pro-export=bom]').click()],
  ['今すぐバックアップ','ファイルごとに最新5件',()=>proBackupNow()],
  ['バックアップ一覧','復元・保存・削除',()=>proOpenPanel(true)]
 ];
 for(const el of document.querySelectorAll('nav button, #modes button, #controls button')){
  const label=(el.getAttribute('aria-label')||el.title||el.textContent||'').trim();
  if(label&&el.id!=='proToggle')cmds.push([label,'JKCAD',()=>el.click()]);
 }
 return cmds;
}
let proPaletteIndex=0,proPaletteItems=[];
function proRenderPalette(query=''){
 const q=query.trim().toLowerCase();
 const match=text=>{
  let i=0;for(const ch of text.toLowerCase())if(ch===q[i])i++;
  return !q||i>=q.length;
 };
 proPaletteItems=proCommands().filter(([label,sub])=>match(label+' '+sub)).slice(0,30);
 proPaletteIndex=0;
 const list=proPalette.querySelector('.list');
 list.innerHTML='';
 proPaletteItems.forEach(([label,sub,run],i)=>{
  const b=document.createElement('button');
  b.type='button';b.className=i===0?'sel':'';
  b.textContent=label;
  if(sub){const s=document.createElement('small');s.textContent=sub;b.append(s)}
  b.onclick=()=>{proPalette.hidden=true;run()};
  list.append(b);
 });
}
function proOpenPalette(){
 proPalette.hidden=false;
 const input=proPalette.querySelector('input');
 input.value='';proRenderPalette();input.focus();
}
proPalette.querySelector('input').addEventListener('input',e=>proRenderPalette(e.target.value));
proPalette.querySelector('input').addEventListener('keydown',e=>{
 const buttons=[...proPalette.querySelectorAll('.list button')];
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){
  e.preventDefault();
  proPaletteIndex=(proPaletteIndex+(e.key==='ArrowDown'?1:-1)+buttons.length)%Math.max(1,buttons.length);
  buttons.forEach((b,i)=>b.classList.toggle('sel',i===proPaletteIndex));
 }else if(e.key==='Enter'){buttons[proPaletteIndex]?.click()}
 else if(e.key==='Escape'){proPalette.hidden=true}
});
proPalette.addEventListener('pointerdown',e=>{if(e.target===proPalette)proPalette.hidden=true});
document.addEventListener('keydown',e=>{
 if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='k'){
  e.preventDefault();proPalette.hidden?proOpenPalette():proPalette.hidden=true;
 }
});
// Public API for macros / automation (console, other pages via postMessage-free use).
window.JKCADPro={
 version:proVersion,
 bodies:()=>proBodyIds().map(id=>({id,name:proName(id)})),
 analyze:()=>proAnalyze(),
 interference:()=>proInterference(),
 report:()=>proReport(),
 bom:()=>proBOMRows(),
 select:ids=>{pickStock=stock;topology=null;picked.clear();
  for(const id of ids)picked.add(id);pickKind='body';draw()},
 mirror:proMirror,pattern:proPattern,addStandard:proAddStandard,
 exportText:kind=>{
  if(kind==='bom')return proBOMText();
  if(kind==='json')return JSON.stringify(proReport(),null,2);
  const bodies=proExportBodies();if(!bodies)return '';
  return kind==='obj'?proOBJText(bodies):kind==='dxf'?proDXFText(bodies):
         kind==='step'?proSTEPText(bodies):'';
 },
 exportGLB:()=>{const b=proExportBodies();return b?proGLB(b):null},
 openPanel:()=>proOpenPanel(true),openPalette:proOpenPalette,
 settings:()=>proSettings(),
 setSettings:patch=>{proSaveSettings(patch);proRefresh()},
 backups:()=>proBackupList(),
 backupNow:()=>proBackupNow(),
 restoreBackup:id=>proBackupRestore(id),
 deleteBackup:id=>proBackupDelete(id),
 downloadBackup:id=>proBackupDownload(id),
 setProjectName:name=>identifyProject(name,projectHandle)
};
proSyncSettingsUI();
