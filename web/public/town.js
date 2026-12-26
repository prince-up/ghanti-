/* The 3D town, classroom and pencil chart. app.js owns the data; this file only draws it. */
const C={bus:'#ffc21a',ink:'#14175e',blue:'#2433e0',red:'#dd1f2a',white:'#ffffff',brass:'#e8a317',wood:'#e08a3c',leaf:'#16804a',grey:'#9a9cb8'};
const WALLS=[C.white,C.red,C.blue,'#ff8a5c','#f7a8c0',C.white];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
// The front page shows made-up classes.
const SAMPLE_ROOM={title:'Class 5B',kids:Array.from({length:12},(_,id)=>({id}))};
const SAMPLE_BARS=[.89,.78,.94,.7,.76,.85,.63,.81].map((part,i)=>({name:'Class '+(i+1),part}));

/* app: {schools, sel, room:{title,kids}, bars, absent, pick(id), mark(id), ring()} */
function makeTown(app){
 const view=document.createElement('div');view.id='view3d';view.innerHTML='<canvas aria-label="3D school town"></canvas><div id="tags"></div>';
 const T=THREE;T.ColorManagement.legacyMode=false;T.ColorManagement.enabled=true;
 const canvas=view.firstChild,tags=view.lastChild;
 const R=new T.WebGLRenderer({canvas,antialias:true,alpha:true});
 R.outputEncoding=T.sRGBEncoding;R.shadowMap.enabled=true;R.shadowMap.type=T.PCFSoftShadowMap;R.setPixelRatio(Math.min(devicePixelRatio||1,1.75));
 const scene=new T.Scene(),cam=new T.PerspectiveCamera(32,1,1,400);
 const hemi=new T.HemisphereLight('#ffffff','#b9b0d8',.75),sun=new T.DirectionalLight('#fff4dc',1.0);
 sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.bias=-.0006;sun.shadow.normalBias=.06;scene.add(hemi,sun,sun.target);
 const mat=new T.MeshLambertMaterial({vertexColors:true}),grey=new T.MeshLambertMaterial({color:'#8d90b5'}),win=new T.MeshBasicMaterial({color:C.ink}),dark=new T.MeshBasicMaterial({color:C.ink});

 // merges primitive parts into one vertex-coloured mesh: one draw call per building
 class Kit{constructor(){this.p=[];this.n=[];this.c=[]}
  put(g,x,y,z,col,rx=0,ry=0,rz=0){g=g.index?g.toNonIndexed():g;const m=new T.Matrix4().compose(new T.Vector3(x,y,z),new T.Quaternion().setFromEuler(new T.Euler(rx,ry,rz)),new T.Vector3(1,1,1));g.applyMatrix4(m);const k=new T.Color(col);
   for(const v of g.attributes.position.array)this.p.push(v);for(const v of g.attributes.normal.array)this.n.push(v);for(let i=0;i<g.attributes.position.count;i++)this.c.push(k.r,k.g,k.b);return this}
  box(w,h,d,x,y,z,c,ry=0,rx=0,rz=0){return this.put(new T.BoxGeometry(w,h,d),x,y+h/2,z,c,rx,ry,rz)}
  cyl(a,b,h,x,y,z,c,s=16,rx=0,rz=0){return this.put(new T.CylinderGeometry(a,b,h,s),x,y+h/2,z,c,rx,0,rz)}
  ball(r,x,y,z,c,part=Math.PI,rx=0){return this.put(new T.SphereGeometry(r,16,12,0,Math.PI*2,0,part),x,y,z,c,rx)}
  mesh(m=mat,shadow=true){const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));g.setAttribute('normal',new T.Float32BufferAttribute(this.n,3));g.setAttribute('color',new T.Float32BufferAttribute(this.c,3));const o=new T.Mesh(g,m);o.castShadow=o.receiveShadow=shadow;return o}}

 const floor=new T.Mesh(new T.PlaneGeometry(500,500),new T.ShadowMaterial({color:C.ink,opacity:.26}));floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;scene.add(floor);
 const town=new T.Group(),room=new T.Group(),pens=new T.Group();scene.add(town,room,pens);

 let setAt=0,clock=0;
 /* town */
 const road=new T.Mesh(new T.RingGeometry(24.3,28.3,96),new T.MeshLambertMaterial({color:'#2b2f8c'}));road.rotation.x=-Math.PI/2;road.position.y=.03;road.receiveShadow=true;town.add(road);
 {const k=new Kit();for(let i=0;i<48;i++){const a=i/48*Math.PI*2;k.box(1.5,.03,.2,Math.sin(a)*26.3,.05,Math.cos(a)*26.3,C.white,a)}
  for(let i=0;i<18;i++){const a=(Math.floor(i/3)+.5)/6*Math.PI*2+.3+(i%3-1)*.13,r=i%3===1?18.5:22;k.cyl(.16,.2,1.3,Math.sin(a)*r,0,Math.cos(a)*r,C.wood,7).ball(1.05,Math.sin(a)*r,2,Math.cos(a)*r,C.leaf).ball(.7,Math.sin(a)*r+.55,2.7,Math.cos(a)*r,'#1f9a5a')}
  town.add(k.mesh())}
 /* bell tower */
 const tower=new T.Group();{const k=new Kit();
  k.box(9,.6,9,0,0,0,C.white).box(7.4,.6,7.4,0,.6,0,C.white).box(4.6,8.4,4.6,0,1.2,0,C.red).box(5.2,.5,5.2,0,3.9,0,C.white).box(5.6,.7,5.6,0,9.6,0,C.white);
  for(const [x,z] of [[1,1],[-1,1],[1,-1],[-1,-1]])k.cyl(.34,.34,5,x*2.3,10.3,z*2.3,C.white,12);
  k.box(6,.7,6,0,15.3,0,C.white).put(new T.ConeGeometry(4.1,3.4,4),0,17.7,0,C.ink,0,Math.PI/4).cyl(.08,.08,1.8,0,19.2,0,C.brass,6).ball(.36,0,21,0,C.brass);
  const w=new Kit();for(let i=0;i<4;i++){const a=i*Math.PI/2,s=Math.sin(a),c=Math.cos(a);for(const y of[1.3,5.2])w.box(1.5,2,.1,s*2.32,y,c*2.32,C.ink,a);k.put(new T.CylinderGeometry(1.05,1.05,.12,24),s*2.36,8.45,c*2.36,C.white,Math.PI/2*1,0,a?-a*1:0)}
  tower.add(k.mesh(),w.mesh(win,false));tower.userData.pick='tower'}
 const bell=new T.Group();{const prof=[[0,0],[.5,-.04],[.85,-.35],[1.02,-1.2],[1.22,-2],[1.75,-2.75],[1.8,-3],[1.5,-3]].map(p=>new T.Vector2(...p));
  const b=new T.Mesh(new T.LatheGeometry(prof,40),new T.MeshStandardMaterial({color:C.brass,metalness:.35,roughness:.32,side:T.DoubleSide,emissive:'#6b3d00',emissiveIntensity:.35}));b.castShadow=true;
  const cl=new Kit().cyl(.08,.08,2.8,0,-3.1,0,C.ink,6).ball(.36,0,-3.2,0,C.ink).mesh();bell.add(b,cl);bell.position.y=15.1;bell.scale.setScalar(1.15);tower.add(bell)}
 town.add(tower);

 const floors=s=>1+(s.students>=500)+(s.students>=1100);
 function schoolMesh(s){
  const g=new T.Group(),k=new Kit(),w=new Kit(),f=floors(s),wall=WALLS[(Math.abs(s.id)-1)%WALLS.length],trim=wall===C.white?C.blue:C.white,H=1.9;
  k.box(11.6,.25,9.6,0,0,0,'#fff3cf');
  k.box(9,H*f,2.6,0,.25,-2.6,wall).box(2.4,H*f,4,-3.3,.25,.4,wall).box(2.4,H*f,4,3.3,.25,.4,wall);
  const top=.25+H*f;k.box(9.4,.32,3,0,top,-2.6,trim).box(2.8,.32,4.3,-3.3,top,.5,trim).box(2.8,.32,4.3,3.3,top,.5,trim);
  for(let i=0;i<f;i++){const y=.25+H*i;
   if(i)k.box(4.4,.14,1,0,y-.07,-.85,trim);
   for(const x of[-1.7,-.6,.6,1.7])k.cyl(.09,.09,H,x,y,-.45,trim,8);
   for(const x of[-1.15,0,1.15])w.box(.7,1.1,.06,x,y+.3,-1.29,C.ink);
   for(let x=-3.6;x<=3.7;x+=1.2)w.box(.65,.8,.06,x,y+.65,-3.91,C.ink);
   for(const e of[-1,1]){for(const x of[-.6,.6])w.box(.65,.8,.06,e*3.3+x,y+.65,2.41,C.ink);for(const z of[-3,-1,.4,1.7])w.box(.06,.8,.65,e*4.51,y+.65,z,C.ink)}}
  k.put(new T.CylinderGeometry(1.5,1.5,.5,3),0,top+.75,-1.35,trim,-Math.PI/2);
  k.cyl(.06,.06,4.2,0,top,-2.6,C.ink,6);
  for(const e of[-1,1])k.box(3.9,.7,.22,e*3.75,.25,4.5,trim).box(.22,.7,9,e*5.7,.25,0,trim).box(.5,2.3,.5,e*1.6,.25,4.5,C.red);
  k.box(3.7,.55,.36,0,2.5,4.5,C.ink).box(2.6,.16,.4,0,2.7,4.52,C.bus);
  k.cyl(.12,.16,1,-5,.25,3.6,C.wood,6).ball(.75,-5,1.8,3.6,C.leaf).cyl(.12,.16,1,5,.25,3.6,C.wood,6).ball(.75,5,1.8,3.6,C.leaf);
  const body=k.mesh(),glass=w.mesh(win,false);
  const pg=new T.PlaneGeometry(1.7,1,8,1);pg.translate(.85,0,0);const flag=new T.Mesh(pg,new T.MeshLambertMaterial({color:wall===C.red?C.bus:C.red,side:T.DoubleSide}));flag.castShadow=true;flag.position.set(0,top+3.6,-2.6);
  const kids=new T.Group();for(let i=0;i<5;i++){const m=new Kit().cyl(.13,.22,.55,0,0,0,i%2?C.white:C.bus,8).ball(.19,0,.72,0,'#8a5230').ball(.2,0,.76,0,'#1a1320',1.5).mesh();m.position.set((i-2)*.75,.25,1.5+(i%3)*.8);kids.add(m)}
  g.add(body,glass,flag,kids);g.userData={pick:'school',id:s.id,body,glass,flag,kids,top:top+3.2,born:-9,on:true,f};
  const slot=app.schools.indexOf(s),inner=slot<6,a=inner?slot/6*Math.PI*2+.3:slot<16?(slot-6)/10*Math.PI*2+.1:(slot-16)/24*Math.PI*2,r=inner?15.5:slot<16?39:58;
  g.position.set(Math.sin(a)*r,0,Math.cos(a)*r);g.rotation.y=inner?a:a+Math.PI;g.userData.yaw=g.rotation.y;return g}
 const built=new Map();
 function sync(drop){for(const [id,g] of built)if(!app.schools.some(s=>s.id===id&&floors(s)===g.userData.f)){town.remove(g);g.traverse(o=>o.geometry?.dispose());built.delete(id)}
  for(const s of app.schools.slice(0,40)){let g=built.get(s.id);if(!g){g=schoolMesh(s);built.set(s.id,g);town.add(g);if(drop&&!calm)g.userData.born=clock}
   const u=g.userData;if(u.on!==s.on){u.on=s.on;u.body.material=s.on?mat:grey;u.glass.material=s.on?win:dark;u.kids.visible=s.on}}}
 /* buses */
 const buses=[0,2.2,4.3].map(a=>{const g=new T.Group(),k=new Kit(),w=new Kit();
  k.box(2,1.7,4.6,0,.45,0,C.bus).box(1.9,.22,4.3,0,2.15,0,C.white).box(1.9,.9,1.1,0,.45,2.75,C.bus).box(2.06,.16,4.62,0,1,0,C.ink).box(2.04,.2,.12,0,.45,3.32,C.ink).box(.1,.7,.7,1.06,1,-1.2,C.red);
  for(const e of[-1,1]){k.ball(.17,e*.65,.95,3.3,C.white);for(let z=-1.7;z<=1.8;z+=.85)w.box(.05,.62,.62,e*1.01,1.3,z,C.ink)}w.box(1.6,.65,.05,0,1.35,2.31,C.ink).box(1.6,.65,.05,0,1.35,-2.31,C.ink);
  g.add(k.mesh(),w.mesh(win,false));g.wheels=[];for(const x of[-.95,.95])for(const z of[-1.5,1.9]){const m=new Kit().put(new T.CylinderGeometry(.48,.48,.3,14),0,0,0,'#0c0d33',0,0,Math.PI/2).put(new T.BoxGeometry(.32,.5,.14),0,0,0,C.white).mesh();m.position.set(x,.48,z);g.add(m);g.wheels.push(m)}
  g.a=a;g.scale.setScalar(1.1);town.add(g);return g});

 /* classroom, seen from the teacher's place: one desk for each child, up to 48 */
 const skins=['#c98a5e','#e0ab7c','#a86c46','#d49a6a'],glassy=new T.MeshBasicMaterial({color:'#8fd3ff'});
 const cv=document.createElement('canvas');cv.width=768;cv.height=300;const tex=new T.CanvasTexture(cv);tex.encoding=T.sRGBEncoding;let onBoard='';
 const chalk=()=>{const c=cv.getContext('2d');c.fillStyle='#14573a';c.fillRect(0,0,768,300);c.fillStyle='#fff';c.textAlign='center';c.font='800 120px "Anek Latin",sans-serif';c.fillText(onBoard,384,190,700);tex.needsUpdate=true};document.fonts?.ready.then(chalk);
 const board=new T.Mesh(new T.PlaneGeometry(6.2,2.4),new T.MeshBasicMaterial({map:tex})),walls=new T.Group();room.add(board,walls);
 let pupils=[],roomKey='',big=1;
 const clear=g=>{g.traverse(o=>o.geometry?.dispose());g.clear()};
 function fillRoom({title,kids}){const key=title+kids.map(k=>k.id);if(key===roomKey)return;roomKey=key;clear(walls);setAt=clock;
  const n=Math.min(48,kids.length),cols=Math.min(8,Math.max(4,Math.ceil(Math.sqrt(n*1.2)))),rows=Math.max(3,Math.ceil(n/cols)),w=cols*3.3+1.8,d=rows*3.5+1.9,L=-w/2,B=-d/2;big=Math.max(w/15,d/12.4);
  const k=new Kit(),g=new Kit();k.box(w,.4,d,0,-.4,0,C.bus).box(w+.4,6.2,.4,0,-.4,B-.1,C.white).box(.4,6.2,d+.2,L-.1,-.4,0,C.white).box(w-.1,.9,.06,0,0,B+.12,C.red).box(.06,.9,d-.2,L+.12,0,0,C.red).box(6.6,2.7,.12,0,1.9,B+.14,C.wood);
  for(let z=B+3;z<-B-2;z+=3.6){k.box(.1,2.5,2.5,L+.12,2,z,C.wood);g.box(.14,2.1,2.1,L+.13,2.2,z,C.ink)}walls.add(k.mesh(),g.mesh(glassy,false));board.position.set(0,3.25,B+.22);onBoard=title;chalk();
  pupils=kids.slice(0,n).map((kid,i)=>{const x=(i%cols-(cols-1)/2)*3.3+.3,z=(Math.floor(i/cols)-(rows-1)/2)*3.5-.6;
   const desk=new Kit().box(2.3,.16,1.1,0,1.05,.95,C.wood).box(.12,1.05,.8,-.95,0,.95,C.ink).box(.12,1.05,.8,.95,0,.95,C.ink).box(1.5,.12,.8,0,.62,-.25,C.wood).box(.9,.09,.6,-.3,1.21,.95,i%2?C.red:C.blue,.2).mesh();desk.position.set(x,0,z);desk.userData={pick:'kid',id:kid.id};walls.add(desk);
   const g=new T.Group(),sk=skins[i%4],k=new Kit();
   k.cyl(.36,.5,1.15,0,.7,0,C.white,14).box(.15,.62,.06,0,1.08,.44,C.red).cyl(.15,.15,.2,0,1.8,0,sk,10).ball(.5,0,2.35,0,sk).ball(.54,0,2.42,-.06,'#19121f',1.75,-.35).ball(.055,-.17,2.36,.48,C.ink).ball(.055,.17,2.36,.48,C.ink).box(.2,.035,.04,0,2.14,.45,'#7a1f1f').cyl(.13,.11,.85,-.5,.85,.18,C.white,8,.5);
   if(i%2)for(const e of[-1,1])k.ball(.2,e*.54,2.12,-.1,'#19121f').ball(.17,e*.56,1.86,-.08,'#19121f').ball(.13,e*.55,2.34,0,C.red);
   const arm=new T.Group();arm.add(new Kit().cyl(.13,.12,.6,0,-.6,0,C.white,8).cyl(.1,.1,.4,0,-.98,0,sk,8).ball(.14,0,-1.02,0,sk).mesh());arm.position.set(.46,1.72,.05);
   g.add(k.mesh(),arm);g.arm=arm;g.up=0;g.s=1;g.position.set(x,0,z-.2);g.userData={pick:'kid',id:kid.id};walls.add(g);return g})}

 /* pencil chart: one pencil per class, full height when every rupee is in */
 let pencils=[],bars=[],penKey='';
 function fillBars(list){bars=list.slice(0,12);const key=bars.map(b=>b.name).join('|');if(key===penKey)return;penKey=key;clear(pens);setAt=clock;
  const n=Math.max(4,bars.length);pens.add(new Kit().box(n*2.75+1,.7,4.4,0,-.7,0,C.blue).box(n*2.75+1,.2,4.4,0,-.9,0,C.ink).mesh());
  pencils=bars.map((b,i)=>{const col=[C.red,C.bus,C.blue][i%3],g=new T.Group();g.position.x=(i-(bars.length-1)/2)*2.75;
   const base=new Kit().cyl(.86,.86,.7,0,0,0,'#f58fa8',18).cyl(.9,.9,.55,0,.6,0,'#c9ccda',18).mesh(),body=new Kit().put(new T.CylinderGeometry(.92,.92,1,6),0,.5,0,col).mesh(),tip=new Kit().cyl(.3,.92,1.35,0,0,0,'#ffdca6',6).cyl(.03,.3,.5,0,1.35,0,C.ink,6).mesh();
   body.position.y=1.15;g.add(base,body,tip);g.h=.1;g.body=body;g.tip=tip;pens.add(g);return g})}

 /* camera */
 const V=(x,y,z)=>new T.Vector3(x,y,z),now={t:V(0,6,0),r:80,yaw:.4,p:.4,n:0},spin={yaw:0,p:0,z:1};
 let mode='',set=town,W=1,Hh=1,ringAt=-99,small=false;
 const BG={hero:C.bus,bus:C.red,roll:C.blue,fees:C.white,night:C.ink,panel:C.bus,mine:C.bus,bars:C.white,room:C.blue,ride:C.red};
 const setOf=m=>m==='roll'||m==='room'?room:m==='fees'||m==='bars'?pens:town;
 function goal(){const b=buses[0],fit=Math.max(1,1.25/(W/Hh));
  switch(mode){
   case'hero':return{t:V(0,5.5,0),r:(small?86:84),yaw:.32+(calm?0:clock*.035),p:.36,n:0};
   case'night':return{t:V(0,6,0),r:(small?84:64),yaw:1.5+(calm?0:clock*.03),p:.3,n:1};
   case'bus':case'ride':return{t:b.position.clone().setY(1.6),r:mode==='bus'&&!small?22:20*Math.min(fit,1.4),yaw:b.rotation.y+Math.PI+2.45,p:.34,n:0};
   case'roll':case'room':return{t:V(-.3,1.7,-.6),r:(mode==='roll'?(small?26:33):23)*big*fit*(small&&mode==='roll'?1.1:1),yaw:.3,p:.5,n:0};
   case'fees':case'bars':return{t:V(0,4.6,0),r:(mode==='fees'?(small?37:47):Math.max(24,bars.length*3.3+6))*Math.max(1,1.35/(W/Hh)),yaw:-.28,p:.2,n:0};
   default:{const g=app.sel&&built.get(app.sel);return g?{t:g.position.clone().setY(2.6),r:25*fit,yaw:g.userData.yaw+.42,p:.46,n:0}:{t:V(0,4,0),r:(app.schools.length>16?150:app.schools.length>6?104:76)*Math.min(fit,1.5),yaw:.32+(calm?0:clock*.02),p:.55,n:0}}}}
 function near(a,b){while(b-a>Math.PI)b-=2*Math.PI;while(b-a<-Math.PI)b+=2*Math.PI;return b}
 function setMode(m){if(setOf(m)===room)fillRoom(m==='roll'?SAMPLE_ROOM:app.room);if(setOf(m)===pens)fillBars(m==='fees'?SAMPLE_BARS:app.bars);if(m===mode){drawTags();return}const old=set;mode=m;set=setOf(m);spin.yaw=spin.p=0;spin.z=1;view.classList.toggle('free',m==='panel'||m==='mine');
  if(set!==old){setAt=clock;const g=goal();now.t.copy(g.t);now.r=g.r*1.3;now.yaw=g.yaw-.5;now.p=g.p+.2;now.n=g.n}
  town.visible=set===town;room.visible=set===room;pens.visible=set===pens;drawTags();if(view.parentNode)view.parentNode.style.backgroundColor=BG[m]}
 function drawTags(){const p=mode==='panel',c=mode==='bars'||mode==='fees';tags.innerHTML=p?app.schools.filter(s=>s.name&&(!app.sel||app.sel===s.id)).map(s=>`<button data-id="${s.id}" class="${s.on?'':'off'}">${esc(s.name)}</button>`).join(''):c?bars.map((v,i)=>`<span data-c="${i}"></span>`).join(''):''}
 tags.onclick=e=>{const b=e.target.closest('button');if(b)app.pick(+b.dataset.id)};
 const tmp=V(0,0,0);
 function placeTags(){for(const el of tags.children){if(el.dataset.id){const g=built.get(+el.dataset.id);if(!g)continue;tmp.set(0,g.userData.top+1.4,-2.6).applyMatrix4(g.matrixWorld);el.style.display=!app.sel&&W<560?'none':'block';el.style.opacity=app.sel||tmp.clone().setY(0).applyAxisAngle(V(0,1,0),-now.yaw-spin.yaw).z>-9||W>900?1:0}
   else{const i=+el.dataset.c,g=pencils[i],pc=Math.round(bars[i].part*100)+'%',txt=W<560&&bars.length>6?pc:`${bars[i].name}\n${pc}`;if(el.textContent!==txt){el.textContent=txt;el.style.whiteSpace='pre';if(W<560)el.style.cssText+=';font-size:13px;padding:2px 3px'}tmp.set(g.position.x,g.tip.position.y+2.5,0)}
   tmp.project(cam);el.style.transform=`translate(-50%,-100%) translate(${(tmp.x+1)/2*W}px,${(1-tmp.y)/2*Hh}px)`}}
 function size(){const p=view.parentNode;if(!p)return;W=p.clientWidth||1;Hh=p.clientHeight||1;small=W<=900;R.setSize(W,Hh,false);cam.aspect=W/Hh}
 const sizer=new ResizeObserver(()=>{size();if(calm)frame(0)});
 function mount(el){if(view.parentNode===el)return;if(view.parentNode)sizer.unobserve(view.parentNode);el.prepend(view);sizer.observe(el);size();el.style.backgroundColor=BG[mode]}

 const wC=new T.Color(C.ink),wL=new T.Color('#ffd34d'),spring=x=>x<=0?0:x>=1?1:1-Math.pow(2,-9*x)*Math.cos(x*11);
 function frame(dt){clock+=dt;const k=dt?1-Math.exp(-dt*3.2):1,g=goal();
  now.t.lerp(g.t,mode==='bus'||mode==='ride'?Math.min(1,k*2.5):k);now.r+=(g.r-now.r)*k;now.yaw+=(near(now.yaw,g.yaw)-now.yaw)*k;now.p+=(g.p-now.p)*k;now.n+=(g.n-now.n)*k;
  const yaw=now.yaw+spin.yaw,p=Math.min(1.35,Math.max(.08,now.p+spin.p)),r=now.r*spin.z;
  cam.position.set(now.t.x+r*Math.sin(yaw)*Math.cos(p),now.t.y+r*Math.sin(p),now.t.z+r*Math.cos(yaw)*Math.cos(p));cam.lookAt(now.t);
  const home=['hero','bus','roll','fees','night'].includes(mode);
  if(home)small?cam.setViewOffset(W,Hh,0,mode==='hero'?-Hh*.24:Hh*.2,W,Hh):cam.setViewOffset(W,Hh,-W*.24,0,W,Hh);else cam.clearViewOffset();cam.updateProjectionMatrix();
  const wide=set===town?(app.sel&&(mode==='panel'||mode==='mine')||mode==='bus'||mode==='ride'?20:52):16,sc=sun.shadow.camera;if(sc.right!==wide){sc.left=sc.bottom=-wide;sc.right=sc.top=wide;sc.far=220;sc.updateProjectionMatrix()}
  sun.target.position.copy(set===town&&wide<50?now.t:V(0,0,0));sun.position.copy(sun.target.position).add(set===room?V(30,60,45):V(50,75,35));
  sun.intensity=1.0-.8*now.n;hemi.intensity=.75-.33*now.n;win.color.copy(wC).lerp(wL,now.n);
  if(set===town){
   const ra=clock-ringAt;bell.rotation.z=ra<7?Math.sin(ra*5.2)*.62*Math.exp(-ra*.5):calm?0:Math.sin(clock*1.3)*.05;
   buses.forEach((b,i)=>{if(!calm)b.a+=dt*(.1+i*.012);const rr=i%2?25.3:27.3;b.position.set(Math.sin(b.a)*rr,.04,Math.cos(b.a)*rr);b.rotation.y=b.a+Math.PI/2;b.wheels.forEach(w=>w.rotation.x+=calm?0:dt*5)});
   for(const [,g] of built){const u=g.userData,age=clock-u.born;
    if(age<2.2){const f=Math.min(1,age/.55);g.position.y=26*(1-f*f);const q=age>.55?Math.exp(-(age-.55)*5)*Math.cos((age-.55)*18)*.28:-.12;g.scale.set(1+q*.5,1-q,1+q*.5)}else{g.position.y=0;g.scale.setScalar(1)}
    const drop=u.on?0:-2.3;u.flag.position.y+=(u.top+.4+drop-u.flag.position.y)*k;const fp=u.flag.geometry.attributes.position;if(u.on&&!calm){for(let i=0;i<fp.count;i++)fp.setZ(i,Math.sin(fp.getX(i)*3.2-clock*6+u.id)*.17*fp.getX(i));fp.needsUpdate=true}
    if(!calm)u.kids.children.forEach((m,i)=>m.position.y=.25+Math.abs(Math.sin(clock*(3+i*.4)+i))*.28)}}
  if(set===room){const e=clock-setAt;pupils.forEach((g,i)=>{const gone=mode==='room'?app.absent.includes(g.userData.id):i===6,inn=calm?1:spring((e-i*.06)/.9);g.s+=((gone?0:1)-g.s)*Math.min(1,k*3);const s=Math.max(.001,g.s*inn);g.scale.setScalar(s);
    const turn=(e*1.6)%(pupils.length+4),up=!gone&&(calm?i%3===0:Math.abs(turn-2-i)<.8);g.up+=((up?1:0)-g.up)*Math.min(1,dt*9||1);g.arm.rotation.x=-.55-g.up*2.45;g.arm.rotation.z=.12+g.up*.05;g.rotation.y=calm?0:Math.sin(clock*.9+i*1.7)*.14;g.position.y=g.up*.12})}
  if(set===pens)pencils.forEach((g,i)=>{const h=Math.max(.1,bars[i].part*7)*(calm?1:spring((clock-setAt-i*.07)/1.1));g.h+=(h-g.h)*(calm?1:Math.min(1,dt*12));g.body.scale.y=Math.max(.05,g.h);g.tip.position.y=1.15+Math.max(.05,g.h)});
  scene.updateMatrixWorld();cam.updateMatrixWorld();placeTags();R.render(scene,cam)}

 /* pointer */
 const ray=new T.Raycaster();let down=null;
 canvas.onpointerdown=e=>{down={x:e.clientX,y:e.clientY,yaw:spin.yaw,p:spin.p,far:0};if(e.pointerType==='mouse')canvas.setPointerCapture(e.pointerId)};
 canvas.onpointermove=e=>{if(!down)return;const dx=e.clientX-down.x,dy=e.clientY-down.y;down.far=Math.max(down.far,Math.hypot(dx,dy));spin.yaw=down.yaw-dx*.006;if(mode==='panel'||mode==='mine')spin.p=down.p+dy*.004;if(calm)frame(0)};
 canvas.onpointercancel=()=>down=null;
 canvas.onpointerup=e=>{const d=down;down=null;if(!d||d.far>7)return;const b=canvas.getBoundingClientRect();ray.setFromCamera({x:(e.clientX-b.left)/b.width*2-1,y:1-(e.clientY-b.top)/b.height*2},cam);
  let o=ray.intersectObjects(set.children,true)[0]?.object;while(o&&!o.userData.pick)o=o.parent;if(!o)return;const u=o.userData;
  if(u.pick==='tower')app.ring();else if(u.pick==='school'&&mode==='panel')app.pick(u.id);else if(u.pick==='kid'&&mode==='room')app.mark(u.id)};
 canvas.addEventListener('wheel',e=>{if(mode!=='panel')return;e.preventDefault();spin.z=Math.min(1.5,Math.max(.45,spin.z*Math.exp(e.deltaY*.001)));if(calm)frame(0)},{passive:false});

 let last=0,run=true,seen=true;const eye=new IntersectionObserver(es=>seen=es[es.length-1].isIntersecting);eye.observe(view);
 function loop(t){if(!run)return;requestAnimationFrame(loop);const dt=Math.min(.05,(t-last)/1000||0);last=t;if(seen&&view.isConnected&&!calm)frame(dt)}
 sync(false);requestAnimationFrame(loop);
 return{sync,setMode,mount,swing(){ringAt=clock},poke(){if(calm)frame(0)},stop(){run=false},play(sec){for(let i=0;i<sec*20;i++){stepOnly(.05)}frame(.001)}};
 function stepOnly(dt){const r=R.render;R.render=()=>{};frame(dt);R.render=r}
}
