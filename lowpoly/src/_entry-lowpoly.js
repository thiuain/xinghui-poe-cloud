
import * as THREE from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {RoomEnvironment} from "three/addons/environments/RoomEnvironment.js";
import {GTAOPass} from "three/addons/postprocessing/GTAOPass.js";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {clone as skClone} from "three/addons/utils/SkeletonUtils.js";
import {loadLPAssets, LP_ASSETS, MODEL_CFG, CLASS_MODEL_MAP, makeLPInstance, disposeLPInstance, lpPlay, lpTickRig, getPropGeo, syncHeroWeaponVisual, heroIdleSemanticForWeapon, renderHeroPortrait} from "./lp-assets.js";
import {LP_VFX, makeTileMesh, TILE_IDX} from "./lp-vfx.js";
import {LP_AUDIO} from "./lp-audio.js";
import {LP_MOBILE} from "./lp-mobile.js";
import * as POE_DATA from "./lp-poe-data.js";
import * as POE_UI from "./lp-poe-ui.js";
import * as POE_AUTO from "./lp-poe-auto.js";
/* ============================================================
   星辉秘境 v3.0 · 提瓦特幻想 —— Three.js WebGL / 动态光影 / 辉光
   ============================================================ */
const $=id=>document.getElementById(id);
const R=(a,b)=>a+Math.random()*(b-a);
const RI=(a,b)=>Math.floor(R(a,b+1));
const CH=p=>Math.random()<p;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
/* ===== 渲染精修开关：只影响画面与性能，不改玩法与数值 ===== */
const QS=new URLSearchParams(location.search);
const SHOT=QS.get("shot")==="1",BENCH=QS.get("bench")==="1";
LP_MOBILE.detect();
const FX={normal:true,ao:LP_MOBILE.qualityMode==="high",fog:true,aces:true,bloom:true};
if(QS.has("fx")){const raw=QS.get("fx")||"";const _on=raw==="all"?Object.keys(FX):raw.split(",").map(v=>v.trim()).filter(Boolean);for(const k in FX)FX[k]=_on.includes(k);}
const SEED_BASE=Number(QS.get("seed")||20261229)>>>0;
function reseed(){let q=SEED_BASE;Math.random=()=>{q=(q+0x6D2B79F5)>>>0;let t=Math.imul(q^(q>>>15),1|q);t=(t+Math.imul(t^(t>>>7),61|t))^t;return ((t^(t>>>14))>>>0)/4294967296;};}
if(QS.get("seed")||SHOT||BENCH)reseed();
const fxMats=[];
const fxState={frames:[],benchBuf:[],ms:0,p95:0,fps:0,aoPass:null,bloomPass:null,pv:null,fog:new THREE.Fog(0x0f1420,26,60)};
const pick=arr=>arr[Math.floor(Math.random()*arr.length)];
const lerp=(a,b,t)=>a+(b-a)*t;
const CN_NUM=["零","一","二","三","四","五","六","七","八","九","十"];
function cnNum(n){if(n<=10)return CN_NUM[n];if(n<20)return "十"+CN_NUM[n%10];const t=Math.floor(n/10);return CN_NUM[t]+"十"+(n%10?CN_NUM[n%10]:"");}
function fmt(n){return Math.round(n).toLocaleString();}

/* ---------------- 音效（WebAudio合成 + 混响） ---------------- */
let AC=null,verb=null,master=null,noiseBuf=null;
function audio(){
  if(!AC){try{
    AC=new (window.AudioContext||window.webkitAudioContext)();
    master=AC.createGain();master.gain.value=.9;master.connect(AC.destination);
    verb=AC.createConvolver();
    const len=AC.sampleRate*1.8,ir=AC.createBuffer(2,len,AC.sampleRate);
    for(let c=0;c<2;c++){const d=ir.getChannelData(c);for(let i=0;i<len;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/len,2.6)*.5;}
    verb.buffer=ir;const wet=AC.createGain();wet.gain.value=.3;
    verb.connect(wet);wet.connect(master);
    noiseBuf=AC.createBuffer(1,AC.sampleRate,AC.sampleRate);
    const nd=noiseBuf.getChannelData(0);for(let i=0;i<nd.length;i++)nd[i]=Math.random()*2-1;
    // 环境低鸣
    const o1=AC.createOscillator(),o2=AC.createOscillator(),g=AC.createGain();
    o1.frequency.value=52;o2.frequency.value=55.5;o1.type=o2.type="sine";
    g.gain.value=.018;o1.connect(g);o2.connect(g);g.connect(master);o1.start();o2.start();
  }catch(e){}}
  if(AC&&AC.state==="suspended")AC.resume();return AC;
}
function sfx(type,vol=1){
  const ac=audio();if(!ac)return;
  const t=ac.currentTime;
  const out=ac.createGain();out.connect(master);out.connect(verb);
  const P={swing:[160,50,.14,.07],hit:[110,35,.14,.14],fire:[260,60,.35,.1],ice:[800,150,.4,.12],
    pickup:[600,1200,.12,.07],gold:[900,1500,.1,.06],level:[380,950,.6,.14],die:[180,25,.7,.13],
    potion:[300,700,.25,.09],step:[480,700,.2,.05],hurt:[80,40,.2,.13],buff:[180,600,.4,.1],
    boss:[55,30,1,.16],explode:[90,25,.5,.2],walk:[0,0,0,0]}[type]||[300,300,.1,.05];
  // 音调部分
  if(type!=="swing"&&type!=="explode"){
    const o=ac.createOscillator(),g=ac.createGain();o.connect(g);g.connect(out);
    o.type=type==="gold"||type==="pickup"?"triangle":"sawtooth";
    o.frequency.setValueAtTime(P[0],t);o.frequency.exponentialRampToValueAtTime(Math.max(20,P[1]),t+P[2]);
    g.gain.setValueAtTime(P[3]*vol,t);g.gain.exponentialRampToValueAtTime(.0001,t+P[2]);
    o.start(t);o.stop(t+P[2]+.02);
  }
  // 噪声质感部分
  const NP={swing:["bandpass",900,200,.13,.16],hit:["lowpass",900,150,.1,.2],explode:["lowpass",1400,80,.5,.4],
    fire:["lowpass",1200,200,.3,.12],walk:["lowpass",300,120,.05,.12],hurt:["lowpass",500,100,.12,.12]}[type];
  if(NP){
    const src=ac.createBufferSource();src.buffer=noiseBuf;src.loop=true;
    const f=ac.createBiquadFilter();f.type=NP[0];
    f.frequency.setValueAtTime(NP[1],t);f.frequency.exponentialRampToValueAtTime(Math.max(30,NP[2]),t+NP[3]);
    const g=ac.createGain();g.gain.setValueAtTime(NP[4]*vol,t);g.gain.exponentialRampToValueAtTime(.0001,t+NP[3]);
    src.connect(f);f.connect(g);g.connect(out);src.start(t);src.stop(t+NP[3]+.02);
  }
}

/* ---------------- 地图与地牢生成 ---------------- */
const MW=46,MH=46,TILE=2;
let grid=[],explored=[],depth=1,stairs={x:0,y:0},bossAlive=false,props={torches:[],bones:[],pillars:[],rubble:[]};
const walkable=(x,y)=>x>=0&&y>=0&&x<MW&&y<MH&&grid[y][x]===1;
const wx=x=>(x-MW/2)*TILE,wz=y=>(y-MH/2)*TILE;
function carveRoom(r){for(let y=r.y;y<r.y+r.h;y++)for(let x=r.x;x<r.x+r.w;x++)grid[y][x]=1;}
function genLevel(d){_mmGenToken++;_mmDirty=true;
  grid=Array.from({length:MH},()=>Array(MW).fill(0));
  explored=Array.from({length:MH},()=>Array(MW).fill(0));
  const rooms=[];bossAlive=(d%5===0);
  const nRooms=bossAlive?7:RI(9,12);
  for(let i=0;i<nRooms*8&&rooms.length<nRooms;i++){
    const w=RI(5,bossAlive?9:8),h=RI(5,bossAlive?9:8),x=RI(2,MW-w-2),y=RI(2,MH-h-2);
    if(rooms.some(r=>x<r.x+r.w+2&&x+w+2>r.x&&y<r.y+r.h+2&&y+h+2>r.y))continue;
    const r={x,y,w,h,cx:x+(w>>1),cy:y+(h>>1)};rooms.push(r);carveRoom(r);
  }
  for(let i=1;i<rooms.length;i++){
    const a=rooms[i-1],b=rooms[i];let x=a.cx,y=a.cy;
    while(x!==b.cx){grid[y][x]=1;x+=Math.sign(b.cx-x);}
    while(y!==b.cy){grid[y][x]=1;y+=Math.sign(b.cy-y);}
    grid[y][x]=1;
  }
  for(let k=0;k<2;k++){
    const a=pick(rooms),b=pick(rooms);let x=a.cx,y=a.cy;
    while(x!==b.cx){grid[y][x]=1;x+=Math.sign(b.cx-x);}
    while(y!==b.cy){grid[y][x]=1;y+=Math.sign(b.cy-y);}
  }
  const start=rooms[0],end=rooms[rooms.length-1];
  player.x=start.cx+.5;player.y=start.cy+.5;player.path=[];player.target=null;player.vx=0;player.vy=0;
  if(typeof player.talentPoints==="number"&&d>1){const pm=player._maxDepthVisited||1;if(d>pm){player._maxDepthVisited=d;player.talentPoints+=2;log("<span style='color:#8ad8ff'>踏入更深领域：天赋点 +2！（按 K 打开星盘）</span>");}}
  stairs={x:end.cx,y:end.cy};
  clearEntities();
  monsters=[];projectiles=[];drops=[];particles=[];floaters=[];fxRings=[];corpses=[];
  // 场景道具
  props={torches:[],bones:[],pillars:[],rubble:[]};
  for(const r of rooms){
    for(const[cx,cy]of[[r.x,r.y],[r.x+r.w-1,r.y],[r.x,r.y+r.h-1],[r.x+r.w-1,r.y+r.h-1]])
      if(CH(.7))props.torches.push({x:cx+.5,y:cy+.5});
    for(let k=0;k<RI(1,3);k++)props.bones.push({x:R(r.x,r.x+r.w),y:R(r.y,r.y+r.h),rot:R(0,6.28)});
    for(let k=0;k<RI(0,2);k++)props.rubble.push({x:R(r.x,r.x+r.w),y:R(r.y,r.y+r.h),rot:R(0,6.28),s:R(.5,1.2)});
    if(r.w>=7&&r.h>=7&&CH(.8)){
      props.pillars.push({x:r.x+1.5,y:r.y+1.5});props.pillars.push({x:r.x+r.w-1.5,y:r.y+1.5});
      props.pillars.push({x:r.x+1.5,y:r.y+r.h-1.5});props.pillars.push({x:r.x+r.w-1.5,y:r.y+r.h-1.5});
    }
  }
  for(let i=1;i<rooms.length;i++){
    const r=rooms[i],isLast=(i===rooms.length-1);
    const cnt=isLast&&bossAlive?RI(2,3):RI(2,3+Math.min(3,d>>1));
    for(let j=0;j<cnt;j++)spawnMonster(R(r.x,r.x+r.w),R(r.y,r.y+r.h),d,false);
    if(isLast&&bossAlive)spawnMonster(end.cx+.5,end.cy+.5,d,true);
  }
  reveal();buildDungeon();
  $("depthLabel").textContent="第 "+cnNum(d)+" 层";
  if(camera){const _hh=10.8*zoom,_hh2=9.2*zoom;camera.position.set(wx(player.x)+Math.sin(camYaw)*_hh,_hh2,wz(player.y)+Math.cos(camYaw)*_hh);camera.lookAt(wx(player.x),.6,wz(player.y));}
  saveGame();
  flashDepth(bossAlive?"第 "+cnNum(d)+" 层 · 领主领域":"第 "+cnNum(d)+" 层");
  $("objLabel").textContent=bossAlive?"击杀深渊领主，开启下行阶梯":"寻找通往下一层的传送门";
  log(bossAlive?"<span style='color:#e8862a'>深渊骨潮的低吼与碎骨声在遗迹中回荡……</span>":"你踏入了第 "+d+" 层。",true);
}
function spawnMonster(x,y,d,boss){
  x=Math.floor(x)+.5;y=Math.floor(y)+.5;
  if(!walkable(Math.floor(x),Math.floor(y)))return;
  const kinds=boss?["boss"]:(d>=3?["skel","skel","mage","crawler"]:["skel","skel","crawler"]);
  const type=pick(kinds);
  const elite=!boss&&CH(.13);
  const B={
    skel:{name:"骸骨剑士",hp:26,dmg:7,spd:1.7,range:1.3,xp:14,r:.34,color:"#d8d0c0",atkCd:1.3},
    mage:{name:"骸骨咒术师",hp:18,dmg:9,spd:1.3,range:6,xp:20,r:.32,color:"#b478ff",atkCd:2.1,ranged:true},
    crawler:{name:"深渊魔虫",hp:14,dmg:5,spd:3.1,range:1.1,xp:11,r:.3,color:"#d86a4a",atkCd:.9},
    boss:{name:["骸骨君王 · 莱昂哈特","深渊骨皇 · 玛尔加斯","灰烬骸骨领主 · 维萨尔"][((d/5)|0)%3],hp:260,dmg:18,spd:1.5,range:1.8,xp:220,r:.6,color:"#e05030",atkCd:1.8}
  }[type];
  const mul=1+(d-1)*.42+(d-1)*(d-1)*.02;
  const m={...B,type,x,y,d,elite,boss,hp:B.hp*mul,maxhp:B.hp*mul,dmg:B.dmg*(1+(d-1)*.22),
    atkT:R(0,1),slowT:0,aggro:false,affix:elite?pick(["迅捷","坚韧","灼炎"]):null,hitT:0,phT:0,
    face:R(0,6.28),animT:R(0,10),kx:0,ky:0,atkAnim:0};
  if(elite){
    m.name=m.affix+"之 "+m.name;m.maxhp*=m.affix==="坚韧"?3.2:2.2;m.hp=m.maxhp;
    m.dmg*=1.5;m.xp*=3.5;if(m.affix==="迅捷")m.spd*=1.55;
  }
  if(boss){m.maxhp=260*(1+(d-1)*.55);m.hp=m.maxhp;}
  m.mesh=buildMonsterMesh(m);m.mesh.userData.mob=m;scene.add(m.mesh);
  monsters.push(m);
}
function reveal(){
  const px=Math.floor(player.x),py=Math.floor(player.y),r=8;
  for(let y=py-r;y<=py+r;y++)for(let x=px-r;x<=px+r;x++)
    if(x>=0&&y>=0&&x<MW&&y<MH&&(x-px)**2+(y-py)**2<=r*r)if(!explored[y][x]){explored[y][x]=1;_mmDirty=true;}
}

/* ---------------- A* 寻路 ---------------- */
function findPath(sx,sy,tx,ty){
  sx=Math.floor(sx);sy=Math.floor(sy);tx=Math.floor(tx);ty=Math.floor(ty);
  if(!walkable(tx,ty)){
    let best=null,bd=1e9;
    for(let y=ty-2;y<=ty+2;y++)for(let x=tx-2;x<=tx+2;x++)
      if(walkable(x,y)){const dd=(x-tx)**2+(y-ty)**2;if(dd<bd){bd=dd;best={x,y};}}
    if(!best)return[];tx=best.x;ty=best.y;
  }
  const key=(x,y)=>y*MW+x,open=[{x:sx,y:sy,g:0,f:0}],came={},gs={[key(sx,sy)]:0};
  const DIRS=[[1,0,1],[-1,0,1],[0,1,1],[0,-1,1],[1,1,1.4],[1,-1,1.4],[-1,1,1.4],[-1,-1,1.4]];
  let iter=0;
  while(open.length&&iter++<2200){
    let bi=0;for(let i=1;i<open.length;i++)if(open[i].f<open[bi].f)bi=i;
    const cur=open.splice(bi,1)[0];
    if(cur.x===tx&&cur.y===ty){
      const path=[];let k=key(tx,ty),node={x:tx,y:ty};
      while(came[k]){path.unshift({x:node.x+.5,y:node.y+.5});node=came[k];k=key(node.x,node.y);}
      return path;
    }
    for(const[dx,dy,c]of DIRS){
      const nx=cur.x+dx,ny=cur.y+dy;
      if(!walkable(nx,ny))continue;
      if(dx&&dy&&(!walkable(cur.x+dx,cur.y)||!walkable(cur.x,cur.y+dy)))continue;
      const ng=cur.g+c,k=key(nx,ny);
      if(gs[k]!==undefined&&gs[k]<=ng)continue;
      gs[k]=ng;came[k]={x:cur.x,y:cur.y};
      open.push({x:nx,y:ny,g:ng,f:ng+Math.hypot(nx-tx,ny-ty)});
    }
  }
  return[];
}
/* 路径视线拉绳平滑：只跳过直线可达且不穿墙角的中间折点，消除格心折线蛇形走位 */
function lineClear(x0,y0,x1,y1){
  const d=Math.hypot(x1-x0,y1-y0),n=Math.max(1,Math.ceil(d/.2));
  for(let k=1;k<=n;k++){
    const t=k/n,px=x0+(x1-x0)*t,py=y0+(y1-y0)*t;
    if(!walkable(Math.floor(px),Math.floor(py)))return false;
    if(d*t>.35&&(!walkable(Math.floor(px+.15),Math.floor(py))||!walkable(Math.floor(px-.15),Math.floor(py))||
                 !walkable(Math.floor(px),Math.floor(py+.15))||!walkable(Math.floor(px),Math.floor(py-.15))))return false;
  }
  return true;
}
function smoothPath(sx,sy,path){
  if(!path||path.length<2)return path||[];
  const out=[];let cx=sx,cy=sy,i=0,guard=0;
  while(i<path.length&&guard++<200){
    let j=i;
    if(path.length-i>1){for(let k=Math.min(path.length-1,i+6);k>i;k--){if(lineClear(cx,cy,path[k].x,path[k].y)){j=k;break;}}}
    out.push(path[j]);cx=path[j].x;cy=path[j].y;i=j+1;
  }
  return out;
}
/* ---------------- 装备体系 ---------------- */
const SLOTS={weapon:{name:"武器",ico:"🗡"},helm:{name:"头盔",ico:"🪖"},chest:{name:"胸甲",ico:"🛡"},
  gloves:{name:"手套",ico:"🧤"},boots:{name:"战靴",ico:"🥾"},ring:{name:"戒指",ico:"💍"},amulet:{name:"护符",ico:"📿"}};
const BASES={
  weapon:["锈蚀短剑","军用长剑","战斧","双手重锤","符文之刃","斩首巨剑"],
  helm:["皮帽","铁盔","角盔","亡灵面甲"],chest:["布袍","锁子甲","板甲","龙鳞胸甲"],
  gloves:["布手套","铁护手","恶魔之握"],boots:["便鞋","铁靴","疾风长靴"],
  ring:["铜戒指","银戒指","宝石指环"],amulet:["骨坠","翡翠护符","远古圣像"]};
const AFFIXES={
  str:{name:"力量",min:2,max:6,fmt:v=>"+"+v+" 力量"},dex:{name:"敏捷",min:2,max:6,fmt:v=>"+"+v+" 敏捷"},
  vit:{name:"体能",min:2,max:6,fmt:v=>"+"+v+" 体能"},hp:{name:"生命",min:6,max:16,fmt:v=>"+"+v+" 生命上限"},
  dmgp:{name:"伤害%",min:5,max:12,fmt:v=>"+"+v+"% 伤害"},crit:{name:"暴击",min:3,max:7,fmt:v=>"+"+v+"% 暴击率"},
  as:{name:"攻速",min:4,max:9,fmt:v=>"+"+v+"% 攻击速度"},ms:{name:"移速",min:4,max:9,fmt:v=>"+"+v+"% 移动速度"},
  armor:{name:"护甲",min:4,max:12,fmt:v=>"+"+v+" 护甲"},ls:{name:"吸血",min:2,max:5,fmt:v=>"+"+v+"% 生命偷取"}};
const LEGENDS=[
  {slot:"weapon",name:"灰烬使者 · 焚天",leg:"攻击附加 35% 火焰伤害",mod:{dmgp:35}},
  {slot:"weapon",name:"命运织者",leg:"攻击速度大幅提升",mod:{as:30}},
  {slot:"chest",name:"不朽者之躯",leg:"坚不可摧的古代铠甲",mod:{hp:60,armor:30}},
  {slot:"boots",name:"风行者之靴",leg:"如影随形",mod:{ms:25}},
  {slot:"ring",name:"嗜血指环",leg:"痛饮敌人的生命",mod:{ls:8}},
  {slot:"amulet",name:"深渊之眼",leg:"洞悉敌人的弱点",mod:{crit:15}},
  {slot:"helm",name:"智者之冠",leg:"古代王者的遗产",mod:{str:12,dex:12,vit:12}},
  {slot:"gloves",name:"碎星之握",leg:"无坚不摧",mod:{dmgp:20,crit:8}}];
const PRE=["残忍的","坚固的","迅捷的","古老的","染血的","幽暗的","光辉的","诅咒的"];
const SUF=["之熊","之狼","之蛇","之影","之焰","之霜","之雷","之魂"];
const RARITY=[{name:"普通",color:"#c8c8c8"},{name:"魔法",color:"#7a8cff"},{name:"稀有",color:"#f0d048"},{name:"传奇",color:"#e8862a"}];
let itemUid=1;
function rollRarity(d,bonus=0){const r=Math.random()-bonus-d*.004;if(r<.025)return 3;if(r<.16)return 2;if(r<.5)return 1;return 0;}
function genItem(d,forceR=-1){
  const slot=pick(Object.keys(SLOTS));
  const rar=forceR>=0?forceR:rollRarity(d);
  const ilvl=d+RI(0,2);
  const it={uid:itemUid++,slot,rar,ilvl,aff:[],base:pick(BASES[slot])};
  if(slot==="weapon"){const wb=pick(POE_DATA.POE_WEAPON_BASES);it.base=wb.name;it.wtype=wb.wtype;}
  const scale=1+(ilvl-1)*.28;
  if(slot==="weapon")it.dmg=Math.round((5+ilvl*2.2)*R(.85,1.2));
  else if(slot!=="ring"&&slot!=="amulet")it.armor=Math.round((3+ilvl*1.6)*R(.85,1.2));
  if(rar===3){
    const L=pick(LEGENDS.filter(l=>l.slot===slot));
    if(L){it.legend=L.name;it.legTxt=L.leg;it.legMod=L.mod;it.legKey=L.key||null;}else it.rar=2;
  }
  const nAff=it.rar===1?RI(1,2):it.rar===2?RI(3,4):it.rar===3?RI(3,4):0;
  const keys=Object.keys(AFFIXES);
  for(let i=0;i<nAff;i++){
    const k=pick(keys);if(it.aff.some(a=>a.k===k))continue;
    const A=AFFIXES[k];it.aff.push({k,v:Math.max(1,Math.round(RI(A.min,A.max)*scale))});
  }
  if(it.rar===3&&it.legMod)for(const k in it.legMod){
    const ex=it.aff.find(a=>a.k===k);
    if(ex)ex.v+=it.legMod[k];else it.aff.push({k,v:it.legMod[k]});
  }
  it.name=it.rar===3?(it.legend||it.base):it.rar===2?pick(PRE)+it.base+"·"+pick(SUF):it.rar===1?pick(PRE)+it.base:it.base;
  it.gold=Math.round((4+ilvl*3)*(it.rar+1)*R(.8,1.2));
  POE_DATA.finalizeGeneratedItem(it, poeDeps());
  return it;
}

/* ---------------- 玩家 ---------------- */
let player,monsters=[],projectiles=[],drops=[],particles=[],floaters=[],fxRings=[],corpses=[];
let hitStop=0,shake=0;
/* =========================================================================
   星辉秘境 v12 · Build 构筑核心数据与数值引擎
   包含：6 职业 / 16 主动技能石 / 14 辅助宝石 / 32 星盘天赋(4 Keystone) /
        6 套一键流派预设 / 传奇特效扩展 / 新装备词缀 / 键位-动作映射交换
   本文件仅含纯数据与纯计算函数，不在模块顶层访问 DOM / scene / player。
   ========================================================================= */

let selectedStartClass = "slayer";
const BUILD_VERSION = "v12";

/* ---------------- 1. 职业定义（真实被动进入 stats / 伤害 / 受击管线） ---------------- */
const CLASSES = {
  slayer: {
    id: "slayer", name: "决斗者", spec: "处刑者", ico: "⚔️", color: "#e8b95a",
    bonus: { str: 8, dex: 8, vit: 4, int: 0 },
    desc: "力敏均衡的近战大师，擅长大范围劈砍与持续战斗续航。",
    passives: ["近战技能范围 +30%", "击杀敌人回复 3% 最大生命", "攻击速度 +12%"],
    startWeapon: "骑士重剑"
  },
  marauder: {
    id: "marauder", name: "野蛮人", spec: "狂战士", ico: "🪓", color: "#e8644c",
    bonus: { str: 14, dex: -2, vit: 10, int: -4 },
    desc: "越战越狂的血性战士，低生命时爆发出毁灭性的破坏力。",
    passives: ["物理伤害 +15%，近战范围 +15%", "生命低于 60% 时所有伤害 +35%", "每点力量额外提供 0.6 护甲"],
    startWeapon: "狂战巨斧"
  },
  ranger: {
    id: "ranger", name: "游侠", spec: "锐眼", ico: "🏹", color: "#6fe39a",
    bonus: { str: 0, dex: 16, vit: 0, int: 2 },
    desc: "天生多重投射的风暴射手，以密集弹幕覆盖整片战场。",
    passives: ["所有投射物额外 +2 枚（天生多重！）", "投射物速度 +30%，移动速度 +12%", "获得 12% 闪避概率（闪避不受伤害）"],
    startWeapon: "逐风长弓"
  },
  witch: {
    id: "witch", name: "女巫", spec: "元素使", ico: "🔮", color: "#9d8cff",
    bonus: { str: -4, dex: 0, vit: 2, int: 18 },
    desc: "执掌烈焰、寒霜与雷霆的元素掌控者，法术冷却极快。",
    passives: ["法术伤害 +20%，元素伤害 +18%", "冷却缩减 +18%", "点燃/中毒/减速持续时间 +40%"],
    startWeapon: "秘法魔杖"
  },
  templar: {
    id: "templar", name: "圣堂", spec: "守护者", ico: "🛡️", color: "#f3d37a",
    bonus: { str: 8, dex: -2, vit: 6, int: 12 },
    desc: "以坚定信仰驾驭光环与能量护盾的守护者，光环流核心。",
    passives: ["光环保留消耗 -25%，光环效果 +15%", "能量护盾上限 +40%，护盾充能 +50%", "护甲值 +25%"],
    startWeapon: "圣堂战锤"
  },
  assassin: {
    id: "assassin", name: "暗影", spec: "刺客", ico: "🗡️", color: "#d17aff",
    bonus: { str: -2, dex: 10, vit: -2, int: 10 },
    desc: "刀刀致命的暴击艺术家，能最频繁地触发“暴击时释放”法术机关。",
    passives: ["基础暴击率 +10%（绝对值），暴击伤害 +0.6 倍", "暴击时释放（CoC）内置冷却 -30%", "法术伤害 +15%"],
    startWeapon: "暗影双刃"
  }
};

/* ---------------- 2. 主动技能石库（16 颗） ----------------
   标签说明：
   melee 近战 | proj 投射物 | spell 法术 | attack 攻击 | aoe 范围
   fire 火焰 | cold 冰霜 | lightning 闪电 | poison 毒素 | phys 物理
   minion 召唤 | aura 光环 | move 位移 | buff 增益
   标签决定辅助宝石能否镶嵌，是 Build 连携的地基。
-------------------------------------------------------------- */
const SKILL_DEFS = [
  { id: "whirlwind", name: "旋风斩", ico: "🌀", color: "#f0d9a0", hex: 0xf0d9a0,
    tags: ["melee", "attack", "aoe", "phys"], mp: 6, cd: 0.55, dmgMul: 1.2, range: 2.5, aoe: 2.5,
    desc: "原地旋身斩击周围所有敌人，可边移动边释放，是近战暴击触发（CoC）最流畅的引擎。" },
  { id: "cleave", name: "裂地重击", ico: "💥", color: "#ff9454", hex: 0xff9454,
    tags: ["melee", "attack", "aoe", "phys"], mp: 10, cd: 0.9, dmgMul: 2.6, range: 4.2, aoe: 2.8,
    desc: "朝鼠标方向抡出毁灭性扇形重击并震裂地面，高物理倍率与强击退，不依赖暴击也能打出巨额伤害。" },
  { id: "lacerate", name: "电光斩", ico: "⚡", color: "#6ae8ff", hex: 0x6ae8ff,
    tags: ["melee", "attack", "proj", "lightning"], mp: 11, cd: 0.85, dmgMul: 1.35, range: 11, aoe: 0,
    desc: "近战挥斩同时向前方扇形发射 3 道穿透闪电剑气（天生 3 投射物！）。兼具【近战】与【投射物】双标签，可吃多重投射或近战溅射两类辅助！" },
  { id: "fireball", name: "烈焰弹", ico: "🔥", color: "#ff7a30", hex: 0xff7a30,
    tags: ["spell", "proj", "fire"], mp: 9, cd: 0.65, dmgMul: 2.2, range: 13, aoe: 1.7,
    desc: "发射高爆火球，命中爆炸造成范围火焰伤害。配合多重投射与法术回响可形成满屏火雨。" },
  { id: "icespear", name: "冰棱齐射", ico: "❄️", color: "#7ae8ff", hex: 0x7ae8ff,
    tags: ["spell", "proj", "cold"], mp: 11, cd: 0.85, dmgMul: 1.15, range: 13, aoe: 0,
    desc: "扇形齐射 5 支寒冰棱枪，穿透 1 名敌人并附带寒霜减速与冻结概率。" },
  { id: "spark", name: "电火花", ico: "✨", color: "#aef4ff", hex: 0xaef4ff,
    tags: ["spell", "proj", "lightning"], mp: 12, cd: 0.8, dmgMul: 1.05, range: 12, aoe: 0,
    desc: "抛出 4 颗高弹跳电球，命中敌人后自动向 5 格内其他敌人弹射（默认弹射 2 次）。" },
  { id: "arc", name: "连环闪电", ico: "🌩️", color: "#8cd8ff", hex: 0x8cd8ff,
    tags: ["spell", "lightning"], mp: 16, cd: 1.5, dmgMul: 2.5, range: 11, aoe: 0,
    desc: "瞬发连锁闪电轰击鼠标方向敌人，并在敌群间跳跃 4 次，每次跳跃伤害衰减 12%。" },
  { id: "frostnova", name: "冰霜新星", ico: "🧊", color: "#8ae8ff", hex: 0x8ae8ff,
    tags: ["spell", "aoe", "cold"], mp: 18, cd: 5.0, dmgMul: 1.4, range: 0, aoe: 3.5,
    desc: "以自身为中心爆发极寒冰环，冻结并减速周围敌人，是优秀的护体控场与受伤释放（CWDT）载体。" },
  { id: "meteor", name: "陨石天降", ico: "☄️", color: "#ff5a26", hex: 0xff5a26,
    tags: ["spell", "aoe", "fire", "ground"], mp: 28, cd: 4.5, dmgMul: 3.4, range: 10, aoe: 3.0,
    desc: "在鼠标落点召唤陨石（0.6 秒预警后砸落）造成巨额范围爆炸，并留下持续 4 秒的燃烧地面灼烧敌人。" },
  { id: "caustic", name: "剧毒瘴气", ico: "☣️", color: "#9dff57", hex: 0x9dff57,
    tags: ["spell", "aoe", "poison", "ground"], mp: 20, cd: 4.0, dmgMul: 0.8, range: 10, aoe: 2.7,
    desc: "在鼠标位置铺设持续 6 秒的腐蚀毒雾领域，持续伤害并给敌人叠加多层【中毒】持续伤害（DoT），配合召唤流安逸清图。" },
  { id: "summon", name: "召唤幽魂卫士", ico: "👻", color: "#6ad8ff", hex: 0x6ad8ff,
    tags: ["spell", "minion"], mp: 22, cd: 3.0, dmgMul: 0, range: 6, aoe: 0,
    desc: "召唤 2 只骨骼完整的幽蓝幽灵战士为你而战（基础最多同时存在 4 只，持续 22 秒），自动追击怪物。跟随你进入下一层地牢！" },
  { id: "flamedash", name: "烈焰冲刺", ico: "💨", color: "#ffb04a", hex: 0xffb04a,
    tags: ["move", "spell", "fire"], mp: 10, cd: 2.2, dmgMul: 1.5, range: 6.5, aoe: 1.4,
    desc: "向鼠标方向闪现冲刺最多 6.5 格（自动避让墙体），起点终点爆发火焰并留下短暂火线。推荐绑定鼠标中键或空格。" },
  { id: "bloodrage", name: "狂暴", ico: "😡", color: "#ff4a5a", hex: 0xff4a5a,
    tags: ["buff"], mp: 20, cd: 12, dmgMul: 0, range: 0, aoe: 4,
    desc: "激发血性狂暴，7 秒内攻击速度 +35%、移动速度 +30%、所有伤害 +25%。开启期间更有血色杀气环绕。" },
  { id: "aura_anger", name: "怒火光环", ico: "🔥", color: "#ff6828", hex: 0xff6828,
    tags: ["aura", "fire"], mp: 0, cd: 0, dmgMul: 0, range: 0, aoe: 0, reservePct: 15,
    desc: "【开关型光环】开启后保留 15% 最大法力（受保留效率减免），常驻获得：物理伤害 +25%，攻击与技能附加 20% 物理的火焰伤害。法阵常伴脚下。" },
  { id: "aura_haste", name: "迅捷光环", ico: "🌪️", color: "#6affd8", hex: 0x6affd8,
    tags: ["aura"], mp: 0, cd: 0, dmgMul: 0, range: 0, aoe: 0, reservePct: 14,
    desc: "【开关型光环】开启后保留 14% 最大法力，常驻获得：攻击/施法速度 +20%，移动速度 +10%。" },
  { id: "aura_purity", name: "坚定守护光环", ico: "🛡️", color: "#ffe08a", hex: 0xffe08a,
    tags: ["aura"], mp: 0, cd: 0, dmgMul: 0, range: 0, aoe: 0, reservePct: 14,
    desc: "【开关型光环】开启后保留 14% 最大法力，常驻获得：能量护盾上限 +25%、护甲 +30%、每秒回复 1% 最大生命。" }
];
// ---- PoE 主动技能石扩展：新增弓/匕首/锤专属技能，并给所有技能标注可用武器类型 ----
for (const _pd of POE_DATA.NEW_SKILL_DEFS) if (!SKILL_DEFS.some(x => x.id === _pd.id)) SKILL_DEFS.push(_pd);
for (const _sk of SKILL_DEFS) { const _wt = POE_DATA.SKILL_WTYPES[_sk.id]; if (!_sk.wtypes && _wt) _sk.wtypes = _wt.slice(); }
const SKILL_MAP = {};
for (const s of SKILL_DEFS) SKILL_MAP[s.id] = s;
const SKILL_ICO_TAG = (t) => t ? { melee: "近战", attack: "攻击", proj: "投射物", spell: "法术", aoe: "范围", fire: "火焰", cold: "冰霜", lightning: "闪电", poison: "毒素", phys: "物理", minion: "召唤", aura: "光环", move: "位移", buff: "增益", ground: "地面", bow: "弓术" }[t] || t : "";

/* ---------------- 3. 辅助宝石库（14 颗） ----------------
   allow(sk) 返回 true / 字符串（不允许的原因）
-------------------------------------------------------------- */
const SUPPORT_DEFS = [
  { id: "gmp", name: "多重投射", short: "多重", ico: "✴️", color: "#5be38a", mpMul: 1.45,
    allow: (sk) => sk.tags.includes("proj") || "只能辅助带【投射物】标签的技能",
    desc: "投射物数量 +4（呈扇形额外散射），单发伤害变为 72%，蓝耗 ×1.45。弹幕流灵魂辅助！" },
  { id: "pierce", name: "穿透", short: "穿透", ico: "🏹", color: "#5be38a", mpMul: 1.1,
    allow: (sk) => sk.tags.includes("proj") || "只能辅助带【投射物】标签的技能",
    desc: "投射物可额外穿透 2 名敌人（基础穿透上累加），投射物伤害 +10%。" },
  { id: "chain", name: "连锁弹射", short: "连锁", ico: "🔗", color: "#5be38a", mpMul: 1.25,
    allow: (sk) => (sk.tags.includes("proj") || sk.tags.includes("lightning")) || "只能辅助【投射物】或【闪电】技能",
    desc: "投射物命中后额外弹射 2 次至附近新目标（连锁闪电也额外跳跃 2 次），单次伤害变为 88%。不会重复打同一个目标。" },
  { id: "conc", name: "集中效应", short: "集中", ico: "🎯", color: "#5be38a", mpMul: 1.2,
    allow: (sk) => (sk.tags.includes("aoe") || sk.tags.includes("spell")) && !sk.tags.includes("aura") && !sk.tags.includes("move") && !sk.tags.includes("minion") ? true : "只能辅助非光环/非召唤的范围或法术技能",
    desc: "【范围换伤害】作用范围缩小为 72%，但技能总伤害提升 45%。适合 Boss 单体爆发。" },
  { id: "incao", name: "增幅范围", short: "扩围", ico: "🔘", color: "#5be38a", mpMul: 1.1,
    allow: (sk) => sk.tags.includes("aoe") || "只能辅助带【范围】标签的技能",
    desc: "【清图神器】范围效果扩大 45%，伤害仅降低 5%。旋风斩一圈扫半间房。" },
  { id: "brut", name: "残暴", short: "残暴", ico: "💢", color: "#5be38a", mpMul: 1.15,
    allow: (sk) => (sk.tags.includes("phys") && (sk.tags.includes("attack") || sk.tags.includes("melee"))) ? true : "只能辅助物理攻击/近战技能",
    desc: "物理伤害提升 45%，但此技能的暴击率减半。放弃不稳定的暴击换取稳定巨额直伤。" },
  { id: "fireadd", name: "烈焰附加", short: "火附", ico: "🔥", color: "#5be38a", mpMul: 1.15,
    allow: (sk) => !sk.tags.includes("aura") && !sk.tags.includes("buff") && !sk.tags.includes("minion") && !sk.tags.includes("move") ? true : "不能辅助光环/增益/位移/召唤",
    desc: "技能附加相当于基础伤害 45% 的火焰伤害，并有 30% 概率点燃敌人（持续火焰 DoT 3 秒）。" },
  { id: "coldadd", name: "寒冰附加", short: "冰附", ico: "❄️", color: "#5be38a", mpMul: 1.15,
    allow: (sk) => !sk.tags.includes("aura") && !sk.tags.includes("buff") && !sk.tags.includes("minion") && !sk.tags.includes("move") ? true : "不能辅助光环/增益/位移/召唤",
    desc: "技能附加相当于基础伤害 45% 的冰霜伤害，附带 2 秒减速并提高冻结概率。" },
  { id: "critdmg", name: "暴击强化", short: "爆伤", ico: "💎", color: "#5be38a", mpMul: 1.15,
    allow: (sk) => !sk.tags.includes("aura") && !sk.tags.includes("buff") ? true : "不能辅助光环或纯增益",
    desc: "该技能暴击率绝对值 +8%，暴击伤害倍率额外 ×1.35。" },
  { id: "echo", name: "法术回响", short: "回响", ico: "🔔", color: "#5be38a", mpMul: 1.5,
    allow: (sk) => (sk.tags.includes("spell") && !sk.tags.includes("move") && !sk.tags.includes("aura") && !sk.tags.includes("minion")) ? true : "只能辅助直接造成伤害的法术技能",
    desc: "【双重施法】释放法术 0.18 秒后免费回响再释放一次！回响单发伤害为 82%，技能冷却缩短 10%，蓝耗 ×1.5。陨石双砸！" },
  { id: "splash", name: "近战扩散", short: "溅射", ico: "🌊", color: "#5be38a", mpMul: 1.15,
    allow: (sk) => sk.tags.includes("melee") || "只能辅助带【近战】标签的技能",
    desc: "近战技能范围 +30%，并在周围扩散 60% 溅射冲击波，近战清群能力提升。" },
  { id: "minion", name: "召唤统御", short: "统御", ico: "👑", color: "#5be38a", mpMul: 1.3,
    allow: (sk) => sk.tags.includes("minion") || "只能辅助【召唤】技能",
    desc: "召唤物伤害 +40%，可同时存在的召唤物上限 +2，持续时间延长 50%。" },
  { id: "coc", name: "暴击时释放", short: "CoC", ico: "⚙️", color: "#ffd05a", mpMul: 1.0,
    allow: (sk) => (sk.tags.includes("spell") && !sk.tags.includes("aura") && !sk.tags.includes("move") && !sk.tags.includes("minion") && !sk.tags.includes("buff")) ? true : "CoC 只能镶嵌在造成伤害的非位移法术上",
    desc: "【核心机关】该法术被激活为自动触发器：你任意攻击或技能造成【暴击】时，自动免费释放它（内置冷却 0.55 秒，受刺客被动与“连携之心”天赋缩短）。旋风斩暴击触发陨石雨由此而来！仍可手动释放。" },
  { id: "cwdt", name: "受伤时释放", short: "CWDT", ico: "🛡️", color: "#ffb05a", mpMul: 1.0,
    allow: (sk) => (sk.tags.includes("spell") && !sk.tags.includes("aura") && !sk.tags.includes("move") && !sk.tags.includes("minion") && !sk.tags.includes("buff")) ? true : "CWDT 只能镶嵌在造成伤害的非位移法术上",
    desc: "【护体机关】每累计承受相当于最大生命 12% 的伤害，自动免费释放一次该技能（内置冷却 0.7 秒）。经典用法：放进冰霜新星或剧毒瘴气挨打自动护体。" }
];
const SUPPORT_MAP = {};
for (const s of SUPPORT_DEFS) SUPPORT_MAP[s.id] = s;

/* ---------------- 4. 星盘天赋树（32 节点，4 星座 + 4 Keystone） ---------------- */
const TALENT_NODES = [
  // 赤刃（左上，物理近战/生命偷取） SVG 坐标基于 viewBox 1000x580
  { id: "b1", name: "锋锐", group: "blade", x: 105, y: 235, req: [], eff: { str: 10, physPct: 8 }, desc: "力量 +10，物理伤害 +8%" },
  { id: "b2", name: "巨力", group: "blade", x: 175, y: 195, req: ["b1"], eff: { str: 14, physPct: 12 }, desc: "力量 +14，物理伤害 +12%" },
  { id: "b3", name: "强韧", group: "blade", x: 175, y: 275, req: ["b1"], eff: { vit: 12, hpPct: 6 }, desc: "体能 +12，最大生命 +6%" },
  { id: "b4", name: "饮血", group: "blade", x: 255, y: 300, req: ["b3"], eff: { lsAdd: 2.5, hpPct: 4 }, desc: "生命偷取 +2.5%，最大生命 +4%" },
  { id: "b5", name: "碎甲", group: "blade", x: 255, y: 185, req: ["b2"], eff: { physPct: 18, critAdd: 2 }, desc: "物理伤害 +18%，暴击率 +2%" },
  { id: "b6", name: "战意沸腾", group: "blade", x: 335, y: 260, req: ["b4", "b5"], eff: { allDmgPct: 10, asPct: 8 }, desc: "所有伤害 +10%，攻击速度 +8%" },
  { id: "b7", name: "残血猎手", group: "blade", x: 335, y: 165, req: ["b5"], eff: { critMultAdd: 0.35, physPct: 15 }, desc: "暴击伤害 +0.35 倍，物理伤害 +15%" },
  { id: "kb", name: "嗜血狂徒", group: "blade", keystone: true, x: 425, y: 205, req: ["b6", "b7"], eff: { ks_bloodthirst: 1 }, desc: "【关键天赋】生命低于 50% 时所有伤害 +45%；代价：每秒流失 1% 最大生命（至多流失至 1 点血，不会直接流血致死）。" },

  // 风羽（右上，投射/敏捷/暴击）
  { id: "w1", name: "疾风步", group: "wind", x: 895, y: 235, req: [], eff: { dex: 10, msPct: 5 }, desc: "敏捷 +10，移动速度 +5%" },
  { id: "w2", name: "精准", group: "wind", x: 825, y: 195, req: ["w1"], eff: { dex: 12, critAdd: 4 }, desc: "敏捷 +12，暴击率 +4%" },
  { id: "w3", name: "弓弩手", group: "wind", x: 825, y: 275, req: ["w1"], eff: { projAdd: 1, allDmgPct: 4 }, desc: "投射物额外 +1 枚，所有伤害 +4%" },
  { id: "w4", name: "远射", group: "wind", x: 745, y: 300, req: ["w3"], eff: { aoeAdd: 8, projSpdPct: 25 }, desc: "范围效果 +8%，投射物速度 +25%" },
  { id: "w5", name: "弱点洞察", group: "wind", x: 745, y: 185, req: ["w2"], eff: { critAdd: 5, critMultAdd: 0.2 }, desc: "暴击率 +5%，暴击伤害 +0.2 倍" },
  { id: "w6", name: "狂风连射", group: "wind", x: 665, y: 260, req: ["w4", "w5"], eff: { asPct: 15, projAdd: 1 }, desc: "攻击/施法速度 +15%，投射物额外 +1 枚" },
  { id: "w7", name: "千刃", group: "wind", x: 665, y: 165, req: ["w5"], eff: { projAdd: 2, physPct: 10 }, desc: "投射物额外 +2 枚，物理伤害 +10%" },
  { id: "kw", name: "弹幕风暴", group: "wind", keystone: true, x: 575, y: 205, req: ["w6", "w7"], eff: { ks_barrage: 1 }, desc: "【关键天赋】所有投射物额外 +3 枚（与多重投射辅助叠加成漫天弹幕！），投射物伤害 -12%。" },

  // 星蓝（左下，法术/能量护盾/冷却）
  { id: "s1", name: "学识", group: "star", x: 105, y: 345, req: [], eff: { int: 12, mpFlat: 15 }, desc: "智慧 +12，最大法力 +15" },
  { id: "s2", name: "元素亲和", group: "star", x: 175, y: 385, req: ["s1"], eff: { int: 12, elemPct: 14 }, desc: "智慧 +12，元素伤害 +14%" },
  { id: "s3", name: "秘法护盾", group: "star", x: 175, y: 305, req: ["s1"], eff: { esPct: 25, armorPct: 10 }, desc: "能量护盾上限 +25%，护甲 +10%" },
  { id: "s4", name: "护盾充能", group: "star", x: 255, y: 280, req: ["s3"], eff: { esPct: 25, cdrPct: 5 }, desc: "能量护盾上限 +25%，冷却缩减 +5%" },
  { id: "s5", name: "奥术涌流", group: "star", x: 255, y: 395, req: ["s2"], eff: { spellPct: 16, mpFlat: 20 }, desc: "法术伤害 +16%，最大法力 +20" },
  { id: "s6", name: "急速冷却", group: "star", x: 335, y: 320, req: ["s4", "s5"], eff: { cdrPct: 10, spellPct: 12 }, desc: "冷却缩减 +10%，法术伤害 +12%" },
  { id: "s7", name: "元素爆发", group: "star", x: 335, y: 415, req: ["s5"], eff: { elemPct: 22, critAdd: 3 }, desc: "元素伤害 +22%，暴击率 +3%" },
  { id: "ks", name: "异能魔力", group: "star", keystone: true, x: 425, y: 375, req: ["s6", "s7"], eff: { ks_eb: 1 }, desc: "【关键天赋】能量护盾提升 50% 并额外获得最大法力 60% 的能量护盾；代价：最大生命上限 -20%。纯护盾法师核心。" },

  // 秘金（右下，召唤/光环/触发）
  { id: "r1", name: "灵能调和", group: "rune", x: 895, y: 345, req: [], eff: { int: 8, vit: 8 }, desc: "智慧 +8，体能 +8" },
  { id: "r2", name: "光环精通", group: "rune", x: 825, y: 385, req: ["r1"], eff: { resEff: 12, auraEff: 10 }, desc: "光环保留效率 +12%，光环效果 +10%" },
  { id: "r3", name: "死灵学识", group: "rune", x: 825, y: 305, req: ["r1"], eff: { minionDmg: 30, int: 6 }, desc: "召唤物伤害 +30%，智慧 +6" },
  { id: "r4", name: "统帅", group: "rune", x: 745, y: 280, req: ["r3"], eff: { minionCap: 2, minionDmg: 25 }, desc: "召唤物数量上限 +2，召唤物伤害 +25%" },
  { id: "r5", name: "法力流", group: "rune", x: 745, y: 395, req: ["r2"], eff: { mpFlat: 25, cdrPct: 6 }, desc: "最大法力 +25，冷却缩减 +6%" },
  { id: "r6", name: "多重共鸣", group: "rune", x: 665, y: 320, req: ["r4", "r5"], eff: { resEff: 15, allDmgPct: 10 }, desc: "光环保留效率 +15%，所有伤害 +10%" },
  { id: "r7", name: "触发节拍", group: "rune", x: 665, y: 415, req: ["r5"], eff: { cdrPct: 8, critAdd: 3 }, desc: "冷却缩减 +8%，暴击率 +3%" },
  { id: "kr", name: "连携之心", group: "rune", keystone: true, x: 575, y: 375, req: ["r6", "r7"], eff: { ks_coc: 1 }, desc: "【关键天赋】暴击时释放（CoC）的内置冷却缩短 40%，所有自动触发（CoC/CWDT）的技能伤害 +25%。" }
];
POE_DATA.setupSharedStarMap(TALENT_NODES);
const TALENT_MAP = {};
for (const t of TALENT_NODES) TALENT_MAP[t.id] = t;
const TALENT_GROUP_COLOR = { blade: "#ff6a4a", wind: "#5ce6b8", star: "#9a8cff", rune: "#ffd35c" };

function canAllocTalent(id, p = player) {
  return POE_DATA.canAllocTalentShared(id, p, TALENT_MAP);
}

/* ---------------- 5. 传奇特效与装备词缀扩展 ---------------- */
// 新增 Build 传奇（追加进原 LEGENDS 数组，自动进入传奇掉落池）
const LEGEND_EXTRAS = [
  { slot: "weapon", key: "storm", name: "风暴召唤者", leg: "攻击与技能有 25% 概率释放一道连锁闪电（跳 3 目标，造成 60% 伤害）", mod: { as: 20, lightning: 0 } },
  { slot: "gloves", key: "frostfire", name: "霜火之握", leg: "冰火双修：火焰伤害附带 25% 冰霜伤害，冰霜伤害附带 25% 火焰伤害", mod: { crit: 6 } },
  { slot: "amulet", key: "voideye", name: "虚空之眼", leg: "法术暴击率 +15%，暴击伤害 +0.8 倍；暴击时回复 2 点法力", mod: { crit: 8 } },
  { slot: "ring", key: "multiring", name: "多重棱镜之戒", leg: "投射物额外 +2 枚，但投射物伤害 -8%", mod: { dex: 10 } },
  { slot: "chest", key: "souls", name: "灵魂容器", leg: "击杀敌人时 25% 概率免费召唤一只幽魂卫士", mod: { hp: 50 } },
  { slot: "helm", key: "phoenix", name: "不死鸟羽冠", leg: "受到致命伤害时免疫死亡，恢复满护盾与 35% 生命并爆发火焰（冷却 60 秒）", mod: { vit: 15, int: 10 } },
  { slot: "ring", key: "martyr", name: "殉道者的誓约", leg: "生命低于 50%（低血状态）时：伤害提升 35%，受到的伤害降低 25%", mod: { dmgp: 12, vit: 8 } },
  { slot: "amulet", key: "resonance", name: "奥术谐振器", leg: "光环保留消耗 -20%；每开启 1 个光环，你的所有伤害 +10%", mod: { int: 12 } }
];
// 老 8 件传奇也补上 key，让它们的文字说明不再只是摆设
const OLD_LEGEND_KEYS = {
  "灰烬使者 · 焚天": "ashen", "命运织者": "fate", "不朽者之躯": "immortal", "风行者之靴": "windwalker",
  "嗜血指环": "bloodring", "深渊之眼": "abyss", "智者之冠": "sage", "碎星之握": "starshatter"
};
LEGEND_EXTRAS.forEach(l => { l.mod = Object.fromEntries(Object.entries(l.mod).filter(([, v]) => v !== 0)); LEGENDS.push(l); });
LEGENDS.forEach(l => { if (!l.key && OLD_LEGEND_KEYS[l.name]) l.key = OLD_LEGEND_KEYS[l.name]; });

const EXTRA_AFFIXES = {
  int: { name: "智慧", min: 2, max: 6, fmt: v => "+" + v + " 智慧" },
  es: { name: "能量护盾", min: 10, max: 26, fmt: v => "+" + v + " 能量护盾" },
  spellp: { name: "法术伤害", min: 6, max: 14, fmt: v => "+" + v + "% 法术伤害" },
  elemd: { name: "元素伤害", min: 6, max: 13, fmt: v => "+" + v + "% 元素伤害" }
};
Object.assign(AFFIXES, EXTRA_AFFIXES);
// 武器基底加入法杖/弓，让掉落武器外观与流派呼应
if (BASES.weapon && BASES.weapon.indexOf("秘法魔杖") < 0) {
  BASES.weapon.push("秘法魔杖", "逐风长弓", "狂战巨斧", "圣堂战锤", "骑士重剑", "暗影双刃");
}
function legendKeyOf(it) {
  if (!it) return null;
  if (it.legKey) return it.legKey;
  if (it.legend) {
    const found = LEGENDS.find(l => l.name === it.legend);
    if (found && found.key) return found.key;
  }
  return null;
}
function equippedLegendKeys(p = player) {
  const out = new Set();
  if (!p || !p.equip) return out;
  for (const s in p.equip) {
    if (p.equip[s] && p.equip[s]._reqFail) continue;
    const k = legendKeyOf(p.equip[s]);
    if (k) out.add(k);
  }
  return out;
}

/* ---------------- 6. 键位映射（inputId → 动作） ----------------
   inputId 统一字符串：
     鼠标：MouseLeft / MouseMiddle / MouseRight / MouseBack / MouseForward / WheelUp / WheelDown
     键盘：KeyboardEvent.code，如 Digit1, KeyE, Space, ShiftLeft...
   动作值： "move"（移动/普攻） | "potion"（生命药水） | 整数 0..7（技能槽下标）
   交换式绑定 assignInputToAction：目标输入被占用时自动交换双方绑定，永不丢键。
-------------------------------------------------------------- */
const MOUSE_BTN_MAP = { 0: "MouseLeft", 1: "MouseMiddle", 2: "MouseRight", 3: "MouseBack", 4: "MouseForward" };
const INPUT_LABELS = {
  MouseLeft: "鼠标左键", MouseRight: "鼠标右键", MouseMiddle: "鼠标中键",
  MouseBack: "鼠标侧键4", MouseForward: "鼠标侧键5", WheelUp: "滚轮上", WheelDown: "滚轮下"
};
const INPUT_SHORT_LABELS = {
  MouseLeft: "左键", MouseRight: "右键", MouseMiddle: "中键",
  MouseBack: "侧4", MouseForward: "侧5", WheelUp: "滚上", WheelDown: "滚下"
};
function inputLabel(code) {
  if (!code) return "未绑定";
  if (INPUT_LABELS[code]) return INPUT_LABELS[code];
  const m = { Digit1: "1", Digit2: "2", Digit3: "3", Digit4: "4", Digit5: "5", Digit6: "6", Digit7: "7", Digit8: "8", Digit9: "9", Digit0: "0",
    Space: "空格", ShiftLeft: "左Shift", ShiftRight: "右Shift", ControlLeft: "左Ctrl", ControlRight: "右Ctrl", AltLeft: "左Alt", AltRight: "右Alt",
    Tab: "Tab", CapsLock: "Caps", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backslash: "\\", Backquote: "`", Enter: "Enter" };
  if (m[code]) return m[code];
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  return code;
}
function shortBind(code) {
  if (!code) return "—";
  if (INPUT_SHORT_LABELS[code]) return INPUT_SHORT_LABELS[code];
  if (code === "Space") return "空格";
  return inputLabel(code).slice(0, 4);
}
// 系统功能键（改绑时拒绝占用，保证移动和菜单永远可用）
const RESERVED_BIND_CODES = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
  "KeyI", "KeyC", "KeyK", "KeyB", "Escape", "F2", "F5", "F12"
]);
function defaultBinds() {
  return {
    MouseLeft: "move", MouseRight: 1, MouseMiddle: 2,
    Digit1: 0, Digit2: 3, Digit3: 4, Digit4: 5,
    Space: 6, KeyR: 7, KeyQ: "potion"
  };
}
// 找出当前绑定到某个动作的输入键
function inputsForAction(action, p = player) {
  const b = (p && p.binds) || {};
  return Object.keys(b).filter(k => b[k] === action);
}
// 纯函数：计算把 inputCode 绑定到 action 后的新 binds（自动交换原占用者到 action 原占有的第一个键，或退回安全键）
function computeSwappedBinds(binds, inputCode, action) {
  const b = Object.assign({}, binds || {});
  // 清理该动作已有的绑定？一个动作允许多个键触发（PoE 不能多键同槽，但保留“动作当前主键”更直观：把该动作已有的键解绑/交换）
  const prevInputsOfAction = Object.keys(b).filter(k => b[k] === action && k !== inputCode);
  const occupant = b[inputCode];
  if (occupant === action) {
    // 已经绑在此键：保持不变
    return b;
  }
  b[inputCode] = action;
  // 找出原动作曾经占用的第一个键（若有），把被顶走的 occupant 换过去；其余该动作多出来的绑定键释放给 occupant 或删除
  for (const oldKey of prevInputsOfAction) {
    delete b[oldKey];
  }
  if (occupant !== undefined && occupant !== action) {
    // 给被顶走的动作找一个新家：优先用刚才动作让出来的键
    const freeKeys = prevInputsOfAction.filter(k => b[k] === undefined && !RESERVED_BIND_CODES.has(k));
    const fallback = (typeof fallbackKeyForAction === "function") ? fallbackKeyForAction(occupant, b) : "KeyT";
    const dest = freeKeys.length ? freeKeys[0] : fallback;
    b[dest] = occupant;
  }
  return b;
}
function fallbackKeyForAction(action, b) {
  const candidates = action === "potion"
    ? ["KeyQ", "KeyE", "KeyR", "KeyF", "KeyT", "KeyG", "Digit5", "Digit6"]
    : ["KeyE", "KeyF", "KeyT", "KeyG", "KeyZ", "KeyX", "KeyV", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Tab"];
  for (const k of candidates) if (b[k] === undefined) return k;
  for (let i = 65; i <= 90; i++) {
    const c = "Key" + String.fromCharCode(i);
    if (b[c] === undefined && !RESERVED_BIND_CODES.has(c)) return c;
  }
  return "KeyP";
}
// 应用到玩家身上的改绑接口（带验证与交换）
function rebindInput(inputCode, action, p = player) {
  if (!inputCode) return { ok: false, msg: "无效按键" };
  if (RESERVED_BIND_CODES.has(inputCode)) return { ok: false, msg: inputLabel(inputCode) + " 是系统保留键（移动/面板/画质快捷键），不能占用" };
  if (typeof action === "number") {
    if (action < 0 || action >= 8) return { ok: false, msg: "技能槽位超出范围" };
    if (!p.slots || !p.slots[action] || !p.slots[action].skill) return { ok: false, msg: "该技能槽为空，请先放入主动技能石" };
  }
  p.binds = computeSwappedBinds(p.binds || defaultBinds(), inputCode, action);
  // 保底：永远至少有一个输入能执行“移动/普攻”，防止把自己锁死
  if (!inputsForAction("move", p).length) p.binds = computeSwappedBinds(p.binds, "MouseLeft", "move");
  if (!inputsForAction("potion", p).length) p.binds = computeSwappedBinds(p.binds, fallbackKeyForAction("potion", p.binds), "potion");
  return { ok: true, binds: p.binds };
}

/* ---------------- 7. 默认构筑与 6 套一键流派预设 ---------------- */
function makeSkillSlot(skill, s1 = null, s2 = null) {
  return { skill: skill || null, sup: [s1 || null, s2 || null], on: false };
}
function defaultLoadoutForClass(clsId) {
  switch (clsId) {
    case "marauder": return [
      makeSkillSlot("whirlwind", "splash", "fireadd"), makeSkillSlot("cleave", "brut"), makeSkillSlot("caustic", "incao"), makeSkillSlot("bloodrage"),
      makeSkillSlot("flamedash"), makeSkillSlot("arc", "chain"), makeSkillSlot("meteor"), makeSkillSlot("aura_anger")
    ];
    case "ranger": return [
      makeSkillSlot("lacerate", "gmp", "chain"), makeSkillSlot("spark", "gmp"), makeSkillSlot("icespear", "pierce"), makeSkillSlot("bloodrage"),
      makeSkillSlot("flamedash"), makeSkillSlot("frostnova"), makeSkillSlot("arc", "chain"), makeSkillSlot("aura_haste")
    ];
    case "witch": return [
      makeSkillSlot("fireball", "gmp", "echo"), makeSkillSlot("arc", "chain"), makeSkillSlot("frostnova", "conc"), makeSkillSlot("summon", "minion"),
      makeSkillSlot("caustic", "incao"), makeSkillSlot("meteor", "conc"), makeSkillSlot("flamedash"), makeSkillSlot("aura_anger")
    ];
    case "templar": return [
      makeSkillSlot("whirlwind", "splash"), makeSkillSlot("arc", "chain"), makeSkillSlot("frostnova", "conc"), makeSkillSlot("summon"),
      makeSkillSlot("flamedash"), makeSkillSlot("caustic"), makeSkillSlot("meteor"), makeSkillSlot("aura_purity")
    ];
    case "assassin": return [
      makeSkillSlot("whirlwind", "splash", "critdmg"), makeSkillSlot("fireball", "echo"), makeSkillSlot("meteor", "conc"), makeSkillSlot("frostnova", "conc"),
      makeSkillSlot("icespear", "pierce"), makeSkillSlot("bloodrage"), makeSkillSlot("flamedash"), makeSkillSlot("aura_anger")
    ];
    default: // slayer 均衡经典（保留 0..3 与旧版技能顺序一致）
      return [
        makeSkillSlot("whirlwind"), makeSkillSlot("fireball"), makeSkillSlot("frostnova"), makeSkillSlot("bloodrage"),
        makeSkillSlot("cleave", "splash"), makeSkillSlot("meteor", "fireadd"), makeSkillSlot("flamedash"), makeSkillSlot("aura_anger")
      ];
  }
}
function defaultBindsForClass(clsId) {
  const b = defaultBinds();
  if (clsId === "ranger") { b.MouseRight = 0; b.Digit1 = 1; }
  return b;
}

const PRESET_BUILDS = [
  {
    id: "p_coc", name: "旋风 CoC 陨石冰火流", cls: "assassin", icon: "🌪️🔥", tag: "暴击机关流",
    desc: "左键旋风斩高频暴击，瞬间自动倾泻 CoC 陨石与冰霜新星！刺客与连携之心把内置冷却压到极低。",
    slots: [
      makeSkillSlot("whirlwind", "splash", "critdmg"), makeSkillSlot("meteor", "conc", "coc"), makeSkillSlot("frostnova", "conc", "coc"),
      makeSkillSlot("bloodrage"), makeSkillSlot("icespear", "pierce", "critdmg"), makeSkillSlot("flamedash"),
      makeSkillSlot("arc", "chain"), makeSkillSlot("aura_anger")
    ],
    binds: { MouseLeft: 0, MouseRight: 5, MouseMiddle: 2, Digit1: 1, Digit2: 3, Digit3: 4, Space: 5, KeyR: 7, KeyQ: "potion" },
    talents: ["b1", "b2", "b5", "w1", "w2", "s1", "s3", "r1", "r2", "r5", "r7", "kr"],
    statsAlloc: { str: 15, dex: 25, vit: 10, int: 25 }, legends: ["voideye"]
  },
  {
    id: "p_barrage", name: "多重弹幕电光游侠", cls: "ranger", icon: "🏹⚡", tag: "满屏投射物",
    desc: "游侠天生 +2 投射，叠多重投射与“弹幕风暴”关键天赋，一次电光斩泼出十几道闪电剑气并连锁弹射！",
    slots: [
      makeSkillSlot("lacerate", "gmp", "chain"), makeSkillSlot("spark", "gmp", "echo"), makeSkillSlot("icespear", "pierce", "conc"),
      makeSkillSlot("bloodrage"), makeSkillSlot("frostnova", "conc"), makeSkillSlot("flamedash"),
      makeSkillSlot("caustic"), makeSkillSlot("aura_haste")
    ],
    binds: { MouseLeft: "move", MouseRight: 0, MouseMiddle: 4, Digit1: 1, Digit2: 3, Digit3: 6, Digit4: 5, Space: 5, KeyR: 7, KeyQ: "potion" },
    talents: ["w1", "w3", "w2", "w4", "w5", "w6", "w7", "kw"],
    statsAlloc: { str: 10, dex: 55, vit: 12, int: 10 }, legends: ["multiring"]
  },
  {
    id: "p_minion", name: "毒瘴召唤幽魂海", cls: "witch", icon: "👻☣️", tag: "召唤 + DoT",
    desc: "十几只幽蓝幽灵军团正面扛怪砍杀，你在后方铺剧毒瘴气叠加多层中毒 DoT，安逸平推深渊。",
    slots: [
      makeSkillSlot("summon", "minion"), makeSkillSlot("caustic", "incao"), makeSkillSlot("fireball", "gmp", "echo"),
      makeSkillSlot("bloodrage"), makeSkillSlot("frostnova", "cwdt"), makeSkillSlot("flamedash"),
      makeSkillSlot("arc", "chain"), makeSkillSlot("aura_anger")
    ],
    binds: { MouseLeft: "move", MouseRight: 1, MouseMiddle: 0, Digit1: 2, Digit2: 3, Digit3: 6, Space: 5, KeyR: 7, KeyQ: "potion" },
    talents: ["r1", "r3", "r4", "r2", "r5", "r6", "s1", "s2"],
    statsAlloc: { str: 10, dex: 10, vit: 25, int: 45 }, legends: ["souls"]
  },
  {
    id: "p_eb", name: "异能护盾受伤冰环法", cls: "templar", icon: "🛡️❄️", tag: "能量护盾 + CWDT",
    desc: "“异能魔力”将海量法力转化为能量护盾，生命反而变薄；被打时 CWDT 自动炸冰霜新星冻结周围敌人护体。",
    slots: [
      makeSkillSlot("whirlwind", "splash"), makeSkillSlot("fireball", "echo", "critdmg"), makeSkillSlot("frostnova", "conc", "cwdt"),
      makeSkillSlot("summon", "minion"), makeSkillSlot("meteor", "conc"), makeSkillSlot("flamedash"),
      makeSkillSlot("arc", "chain"), makeSkillSlot("aura_purity")
    ],
    binds: { MouseLeft: "move", MouseRight: 1, MouseMiddle: 5, Digit1: 0, Digit2: 3, Digit3: 4, Space: 5, KeyR: 7, KeyQ: "potion" },
    talents: ["s1", "s3", "s4", "s6", "s2", "s5", "s7", "ks"],
    statsAlloc: { str: 12, dex: 10, vit: 10, int: 60 }, legends: ["phoenix"]
  },
  {
    id: "p_brut", name: "狂战残暴裂地低血流", cls: "marauder", icon: "🪓💢", tag: "低血爆发近战",
    desc: "残暴放弃暴击换巨额稳定物理伤，溅射横扫千军；嗜血狂徒 + 殉道者的誓约让半血以下化身战神。",
    slots: [
      makeSkillSlot("cleave", "brut", "splash"), makeSkillSlot("whirlwind", "splash", "fireadd"), makeSkillSlot("bloodrage"),
      makeSkillSlot("caustic", "incao"), makeSkillSlot("flamedash"), makeSkillSlot("frostnova"),
      makeSkillSlot("arc", "chain"), makeSkillSlot("aura_anger")
    ],
    binds: { MouseLeft: 0, MouseRight: 1, MouseMiddle: 5, Digit1: 2, Digit2: 3, Digit3: 4, Space: 4, KeyR: 7, KeyQ: "potion" },
    talents: ["b1", "b2", "b5", "b7", "b3", "b4", "b6", "kb"],
    statsAlloc: { str: 65, dex: 10, vit: 20, int: 10 }, legends: ["martyr"]
  },
  {
    id: "p_classic", name: "经典均衡星辉流浪者", cls: "slayer", icon: "⚔️✨", tag: "经典手感回归",
    desc: "旋风斩、烈焰弹、冰霜新星、狂暴四大经典技能齐备，左键移动普攻，右键火球中键新星，最接近原版手感。",
    slots: defaultLoadoutForClass("slayer"),
    binds: defaultBinds(),
    talents: ["b1", "b3", "w1", "s1", "s3", "r1"],
    statsAlloc: { str: 25, dex: 20, vit: 20, int: 12 }, legends: []
  }
];

function applyPresetBuild(presetId, p = player) {
  const pr = PRESET_BUILDS.find(x => x.id === presetId);
  if (!pr) return { ok: false, msg: "预设不存在" };
  normalizeBuildState(p);
  p.cls = pr.cls;
  p.slots = JSON.parse(JSON.stringify(pr.slots));
  p.binds = Object.assign({}, pr.binds);
  // 星盘天赋（PoE 共享星盘）：从本职业出发点按相邻关系规划合法点亮顺序，跨区节点会自动带上沿途旅途点
  const orderedTalents = POE_DATA.planTalentAllocationOrder(pr.talents, p.cls, TALENT_MAP);
  p.talentPoints = 99;
  p.talents = [];
  for (const tid of orderedTalents) {
    if (!p.talents.includes(tid) && canAllocTalent(tid, p).ok) { p.talents.push(tid); p.talentPoints--; }
  }
  // 沙盒额外给足自由天赋点与属性点，方便在预设之上继续自由微调而不必先刷几十层
  p.talentPoints = Math.max(10, 44 - p.talents.length);
  // 属性分配：先把自由属性点部分收回沙盒标准（按职业基础 +10 重置），套用模板推荐配比
  const allocSum = pr.statsAlloc.str + pr.statsAlloc.dex + pr.statsAlloc.vit + pr.statsAlloc.int - 40;
  const neededPoints = Math.max(0, allocSum);
  const pts = Math.max(neededPoints, p.points || 0);
  p.str = pr.statsAlloc.str; p.dex = pr.statsAlloc.dex; p.vit = pr.statsAlloc.vit; p.int = pr.statsAlloc.int;
  p.points = Math.max(20, p.points || 0);
  // 左键被主输出占用时，自动安全交换出独立的移动兜底键（绝不顶掉其它绑定）
  if (!inputsForAction("move", p).length) {
    const pickK = p.binds.Tab ? (p.binds.KeyT ? "KeyG" : "KeyT") : "Tab";
    p.binds = computeSwappedBinds(p.binds, pickK, "move");
  }
  // 试用推荐传奇武器/装备（直接装备，把换下的塞进背包）
  for (const key of pr.legends || []) {
    const L = LEGEND_EXTRAS.find(x => x.key === key) || LEGENDS.find(x => x.key === key);
    if (L) grantLegendForBuild(L.key, p);
  }
  player._gearDriven = false;
  for (const k of Object.keys(player.binds || {})) if (typeof player.binds[k] === "number" && (!player.slots[player.binds[k]] || !player.slots[player.binds[k]].skill)) delete player.binds[k];
  poeEnsurePresetWeaponMatch(player);
  p._socketSig = POE_DATA.computeSocketGemSig(p, poeDeps());
  recalc(false);
  buildSkillBar();
  return { ok: true, msg: "已载入流派【" + pr.name + "】（" + CLASSES[pr.cls].name + " · " + CLASSES[pr.cls].spec + "），所有技能/键位/天赋均可继续自由微调！" };
}

/* ---------------- 8. 标准化与属性汇总（接入原 stats 管线） ---------------- */
function normalizeBuildState(p) {
  if (!p) return;
  if (!CLASSES[p.cls]) p.cls = "slayer";
  if (typeof p.int !== "number" || isNaN(p.int)) p.int = 10;
  if (typeof p.shield !== "number" || isNaN(p.shield)) p.shield = 0;
  if (typeof p.esDelay !== "number") p.esDelay = 0;
  if (!Array.isArray(p.talents)) p.talents = [];
  p.talents = p.talents.filter((id, i) => TALENT_MAP[id] && !TALENT_MAP[id].isStart && p.talents.indexOf(id) === i);
  if (typeof p.talentPoints !== "number" || isNaN(p.talentPoints)) p.talentPoints = 6;
  if (typeof p.cwdtAcc !== "number") p.cwdtAcc = 0;
  if (!Array.isArray(p.cds) || p.cds.length !== 8) {
    const c = Array.isArray(p.cds) ? p.cds.slice(0, 8) : [];
    while (c.length < 8) c.push(0);
    p.cds = c.map(v => (typeof v === "number" && !isNaN(v)) ? v : 0);
  }
  const defSlots = [];
  for (let _i = 0; _i < 8; _i++) defSlots.push({ skill: null, sup: [null, null], on: false });
  if (!Array.isArray(p.slots)) p.slots = JSON.parse(JSON.stringify(defSlots));
  while (p.slots.length < 8) p.slots.push({ skill: null, sup: [null, null], on: false });
  p.slots = p.slots.slice(0, 8).map((sl, i) => {
    const out = (sl && typeof sl === "object") ? sl : {};
    const skillId = (out.skill && SKILL_MAP[out.skill]) ? out.skill : null;
    const supIn = Array.isArray(out.sup) ? out.sup : [null, null];
    const skObj = skillId ? SKILL_MAP[skillId] : null;
    const s1 = (skObj && supIn[0] && SUPPORT_MAP[supIn[0]] && canSupport(SUPPORT_MAP[supIn[0]], skObj, [null]) === true) ? supIn[0] : null;
    const s2 = (skObj && supIn[1] && SUPPORT_MAP[supIn[1]] && canSupport(SUPPORT_MAP[supIn[1]], skObj, [s1]) === true) ? supIn[1] : null;
    const isAura = skObj && skObj.tags.includes("aura");
    return { skill: skillId, sup: [s1, s2], on: isAura ? !!out.on : false };
  });
  if (!p.binds || typeof p.binds !== "object") p.binds = { MouseLeft: "move", KeyQ: "potion" };
  const cleanBinds = {};
  for (const k of Object.keys(p.binds)) {
    if (RESERVED_BIND_CODES.has(k)) continue;
    const v = p.binds[k];
    if (v === "move" || v === "potion" || (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 8)) cleanBinds[k] = v;
  }
  // PoE 规则：不再自动补发技能快捷键；只保证基础操作键（左键移动 / Q 药水）
  if (cleanBinds.KeyQ === undefined && Object.values(cleanBinds).indexOf("potion") < 0) cleanBinds.KeyQ = "potion";
  p.binds = cleanBinds;
  if (!inputsForAction("move", p).length) rebindInput("MouseLeft", "move", p);
  if (typeof p._poeSandboxGems !== "boolean") p._poeSandboxGems = true;
}
function canSupport(supDef, skObj, existingSupIds = []) {
  if (!supDef || !skObj) return "未选择技能";
  const r = supDef.allow(skObj);
  if (r !== true) return r;
  // 同名辅助不可重复镶嵌进同一个槽位
  if (existingSupIds && existingSupIds.filter(x => x === supDef.id).length > 0) return "同一辅助宝石不能重复镶嵌在同一技能上";
  return true;
}
// 收集天赋全部数值效果
function sumTalents(p) {
  const T = { str: 0, dex: 0, vit: 0, int: 0, physPct: 0, elemPct: 0, spellPct: 0, allDmgPct: 0, critAdd: 0, critMultAdd: 0,
    asPct: 0, msPct: 0, cdrPct: 0, esPct: 0, armorPct: 0, hpPct: 0, mpFlat: 0, lsAdd: 0, projAdd: 0, projSpdPct: 0, aoeAdd: 0,
    resEff: 0, auraEff: 0, minionDmg: 0, minionCap: 0,
    ks_bloodthirst: 0, ks_barrage: 0, ks_eb: 0, ks_coc: 0,
    fnPierce: 0, fnChain: 0, fnAtkArc: 0, fnKillNova: 0, fnEsSteady: 0, fnBlock: 0, fnThorns: 0, fnCritMinion: 0,
    fnMoveFire: 0, fnStationary: 0, fnPassiveEcho: 0, fnLowlifeRage: 0 };
  let list = (p && p.talents) || [];
  const _stId = p && p.cls && POE_DATA.CLASS_START_TALENT[p.cls];
  if (_stId && list.indexOf(_stId) < 0) list = list.concat([_stId]);
  for (const id of list) {
    const n = TALENT_MAP[id];
    if (!n) continue;
    for (const k in n.eff) T[k] = (T[k] || 0) + n.eff[k];
  }
  return T;
}
function activeAuraSlots(p = player) {
  normalizeLight(p);
  const out = [];
  if (!p.slots) return out;
  for (let i = 0; i < p.slots.length; i++) {
    const sl = p.slots[i];
    if (sl && sl.on && sl.skill && SKILL_MAP[sl.skill] && SKILL_MAP[sl.skill].tags.includes("aura")) out.push(i);
  }
  return out;
}
function normalizeLight(p) {
  if (p && p.cds && p.cds.length === 8 && p.slots) return; // fast path：绝大部分帧无需重跑完整 normalize
  if (p) normalizeBuildState(p);
}


function newPlayer(){
  const p={x:0,y:0,r:.3,level:1,exp:0,gold:0,potions:3,
    str:10,dex:10,vit:10,int:10,points:10,path:[],target:null,
    hp:1,mp:1,atkT:0,hurtT:0,buffT:0,dead:false,kills:0,
    cds:[0,0,0,0,0,0,0,0],potionCd:0,equip:{},inv:[],
    face:0,animT:0,atkAnim:0,moving:false,vx:0,vy:0,stepT:0,
    cls:selectedStartClass||"slayer",shield:0,esDelay:0,talentPoints:6,talents:[],cwdtAcc:0,_maxDepthVisited:1};
  normalizeBuildState(p);
  return p;
}
function affSum(k){let v=0;for(const s in player.equip){const it=player.equip[s];if(!it||it._reqFail)continue;for(const a of it.aff)if(a.k===k)v+=a.v;}return v;}
function stats(){ return buildStatsImpl(); }
function recalc(fill=false){
  normalizeLight(player);
  const s=stats(),oh=player._mh||s.maxhp,om=player._um||s.usableMp||s.maxmp;
  player.hp=fill?s.maxhp:clamp(player.hp/oh*s.maxhp,1,s.maxhp);
  player.mp=fill?s.usableMp:clamp(player.mp/om*s.usableMp,0,s.usableMp);
  player.shield=clamp(player.shield||0,0,s.es);
  player._mh=s.maxhp;player._mm=s.maxmp;player._um=s.usableMp;
  if (player._gearDriven && typeof syncSkillSlotsFromGear === "function") { try { syncSkillSlotsFromGear(false); } catch (e) {} }
}
function gainExp(v){
  player.exp+=v;
  const need=()=>Math.round(60*Math.pow(player.level,1.45));
  while(player.exp>=need()){
    player.exp-=need();player.level++;player.points+=5;player.talentPoints=(player.talentPoints||0)+1;
    recalc(true);sfx("level");
    addFloater(player.x,player.y-1,"升 级 ！","#f0d048",24);
    spawnBurst(player.x,player.y,0xf0d048,40,3);
    ringFX(player.x,player.y,0xf0d048,3,.6);
    log("<span style='color:#f0d048'>你升到了 "+player.level+" 级！获得 5 属性点 + 1 天赋点（按 K 构筑，C 加属性）</span>");
  }
}

/* ---------------- 战斗 ---------------- */
let _floaterLaneSeq=0;
function addFloater(x,y,txt,color,size=14){
  const str=String(txt),mNum=str.match(/(\d+)/),isCrit=str.indexOf("暴击")>=0;
  const val=mNum?parseInt(mNum[1],10):0;
  if(val>0&&!str.includes("经验")){
    for(let i=floaters.length-1;i>=0;i--){
      const f=floaters[i];
      if(f.t<0.12&&f.color===color&&!!f._crit===isCrit&&f._val>0&&Math.hypot(f.x-x,f.y-y)<0.72){
        f._val+=val;f.txt=(isCrit?"暴击 ":"")+f._val;f.el.textContent=f.txt;
        f.size=Math.min(26,Math.max(size,f._val>=200?21:16));f.el.style.fontSize=f.size+"px";
        if(f.t>0.07)f.t=0.07;
        return;
      }
    }
  }
  if(floaters.length>=42){const old=floaters.shift();if(old&&old.el)old.el.remove();}
  const LANES=[0,-26,26,-14,14,-38,38];
  const ox=LANES[(_floaterLaneSeq++)%LANES.length]+R(-3,3);
  const el=document.createElement("div");el.className="dmgNum";
  el.textContent=txt;el.style.color=color;el.style.fontSize=size+"px";
  document.body.appendChild(el);
  floaters.push({x,y,txt,color,size,t:0,el,ox,_val:(val>0&&!str.includes("经验"))?val:0,_crit:isCrit});
}
function hurtPlayer(dmg,src){
  hurtPlayerBuildImpl(dmg,src);
}
function damageMonster(m,dmg,isCrit,color){
  if(m.dead)return;
  dmg=Math.round(dmg);m.hp-=dmg;m.hitT=.18;m.aggro=true;m._lastHitCrit=!!isCrit;
  addFloater(m.x,m.y,(isCrit?"暴击 ":"")+dmg,isCrit?"#f0d048":(color||"#fff"),isCrit?22:15);
  spawnBurst(m.x,m.y,new THREE.Color(m.color).getHex(),8,2);
  // 击退
  const a=Math.atan2(m.y-player.y,m.x-player.x);
  m.kx+=Math.cos(a)*(m.boss?.05:.28);m.ky+=Math.sin(a)*(m.boss?.05:.28);
  if(isCrit){hitStop=Math.max(hitStop,.05);shake=Math.max(shake,.12);}
  if(m.hp<=0)killMonster(m);
}
function killMonster(m){
  if(m.dead)return;
  m.dead=true;player.kills++;
  onBuildMonsterKilled(m);sfx("die");shake=Math.max(shake,m.boss?.5:.08);
  if(m.hpBar)m.hpBar.visible=false;
  spawnBurst(m.x,m.y,0x801010,m.boss?60:20,m.boss?4:2.5);
  corpses.push({mesh:m.mesh,t:0,face:m.face,type:m.type,boss:m.boss,hpBar:m.hpBar});
  if(m.nameEl){m.nameEl.remove();m.nameEl=null;}
  gainExp(m.xp);
  addFloater(m.x,m.y,"+"+m.xp+" 经验","#b08ae0",12);
  const goldN=m.boss?RI(80,160)*depth:m.elite?RI(10,25)*depth:CH(.55)?RI(2,6)*depth:0;
  if(goldN)spawnDrop({x:m.x,y:m.y,kind:"gold",n:goldN});
  if(CH(m.boss?1:.09))spawnDrop({x:m.x+.3,y:m.y,kind:"potion"});
  if(CH(m.boss?1:m.elite?1:.16)){
    const n=m.boss?3:1;
    for(let i=0;i<n;i++){
      const it=genItem(depth,m.boss?(i===0?3:2):m.elite?Math.max(1,rollRarity(depth,.2)):-1);
      spawnDrop({x:m.x+R(-.6,.6),y:m.y+R(-.6,.6),kind:"item",item:it});
    }
  }
  // PoE 掉落：技能石 / 辅助石
  if(CH(m.boss?1:m.elite?0.45:0.085)){
    const gn=m.boss?2:1;
    for(let i=0;i<gn;i++){
      let gi;
      if(Math.random()<0.62){
        const ids=SKILL_DEFS.map(x=>x.id);
        gi=POE_DATA.makeSkillGemItem(ids[Math.floor(Math.random()*ids.length)],itemUid++,Math.max(1,depth),SKILL_MAP);
      }else{
        const spx=SUPPORT_DEFS[Math.floor(Math.random()*SUPPORT_DEFS.length)];
        gi=POE_DATA.makeSupportGemItem(spx.id,itemUid++,Math.max(1,depth),SUPPORT_MAP);
      }
      spawnDrop({x:m.x+R(-.5,.5),y:m.y+R(-.5,.5),kind:"item",item:gi});
    }
  }
  if(m.boss){
    bossAlive=false;$("bossBarWrap").style.display="none";sfx("level");
    log("<span style='color:#e8862a'>遗迹守卫已被击破！传送门的封印解除了。</span>");
    $("objLabel").textContent="传送门已开启，继续深入";
    flashDepth("领 主 陨 落");
    ringFX(m.x,m.y,0xe8862a,8,1.2);
  }
}
function playerAttack(m){ return poePlayerBasicAttack(m); }
/* 兼容旧索引 SKILLS[0..4] 与 castSkill(0..4) */
const SKILLS = ["whirlwind","fireball","frostnova","bloodrage"].map((id,i)=>{
  const s=SKILL_MAP[id]; return {name:s.name,ico:s.ico,mp:s.mp,cd:s.cd,key:String(i+1)};
});
SKILLS.push({name:"生命药水",ico:"🧪",mp:0,cd:1,key:"Q"});

/* =========================================================================
   星辉秘境 v12 · Build 战斗运行时引擎
   统一伤害管线 / 技能释放 / 多重投射·穿透·连锁·回响 / 元素 DoT（点燃·中毒·冻结）/
   地面持续领域 / 幽魂召唤物（骨骼模型）/ 光环系统与蓝量保留 / CoC·CWDT 自动触发 /
   传奇特效钩子 / 雷电链与陨石等高品质特效
   全部为函数声明与运行时才访问的状态对象，不在顶层触碰 DOM/scene/player。
   ========================================================================= */

const heldInputs = new Set();
let grounds = [];
let minions = [];
let pendingCasts = [];
let transientFX = [];
let delayedFalls = [];
let auraGroup = null;
let auraRingMeshes = [];
const cocIcd = {};
const cwdtIcd = {};
let mobUidSeq = 100000;
let buildFxT = 0;
let mpShortToastT = 0;

function mobId(m) { return m._bid || (m._bid = (++mobUidSeq)); }
function disposeObj3D(o) {
  if (!o) return;
  if (o.userData && o.userData.rig) { disposeLPInstance(o); return; }
  o.traverse(c => { if (c.geometry) c.geometry.dispose(); if (c.material && c.userData.ownMat) c.material.dispose(); });
  if (o.parent) o.parent.remove(o);
}

function equippedHasAura(skillId, p = player) {
  return !!(p && p.slots && p.slots.some(sl => sl && sl.on && sl.skill === skillId));
}

/* ---------------- stats：汇总力敏体智、职业、天赋、光环、传奇、能量护盾与蓝量保留 ---------------- */
function buildStatsImpl() {
  normalizeLight(player);
  const s = {};
  const T = sumTalents(player);
  s.T = T;
  const cls = CLASSES[player.cls] || CLASSES.slayer;
  s.cls = cls.id;
  poeMarkReqFailsImpl(cls, T);
  const legs = equippedLegendKeys(player);
  s.legKeys = legs;

  s.str = Math.max(1, player.str + affSum("str") + cls.bonus.str + T.str);
  s.dex = Math.max(1, player.dex + affSum("dex") + cls.bonus.dex + T.dex);
  s.vit = Math.max(1, player.vit + affSum("vit") + cls.bonus.vit + T.vit);
  s.int = Math.max(1, (player.int || 10) + affSum("int") + cls.bonus.int + T.int);

  const auraIdxs = activeAuraSlots(player);
  s.auraCount = auraIdxs.length;
  const auraEffBonus = T.auraEff + (cls.id === "templar" ? 15 : 0);
  s.auraEff = auraEffBonus;
  s.auraMul = 1 + auraEffBonus / 100;

  let resEff = T.resEff + (cls.id === "templar" ? 25 : 0) + (legs.has("resonance") ? 20 : 0);
  s.resEff = Math.min(85, resEff);
  let resFrac = 0;
  for (const i of auraIdxs) {
    const baseRes = (SKILL_MAP[player.slots[i].skill] && SKILL_MAP[player.slots[i].skill].reservePct) || 15;
    resFrac += (baseRes / 100) * (1 - s.resEff / 100);
  }
  s.resFrac = Math.min(0.92, resFrac);

  s.maxmp = Math.max(10, Math.round(30 + player.level * 3 + s.dex * 0.8 + s.int * 1.2 + T.mpFlat));
  s.resMp = Math.floor(s.maxmp * s.resFrac);
  s.usableMp = Math.max(0, s.maxmp - s.resMp);

  let hpMul = (1 + T.hpPct / 100) * (T.ks_eb ? 0.8 : 1);
  s.maxhp = Math.max(10, Math.round((50 + s.vit * 6 + player.level * 5 + affSum("hp")) * hpMul));

  let esBase = s.int * 1.5 + affSum("es");
  let esMul = (1 + T.esPct / 100) * (cls.id === "templar" ? 1.4 : 1) * (T.ks_eb ? 1.5 : 1);
  if (equippedHasAura("aura_purity")) esMul *= (1 + 0.25 * s.auraMul);
  s.es = Math.round(esBase * esMul + (T.ks_eb ? s.maxmp * 0.6 : 0));

  let armorRaw = affSum("armor") + Object.values(player.equip).reduce((a, it) => a + ((it && !it._reqFail && it.armor) || 0), 0);
  let armorMul = (1 + T.armorPct / 100) * (cls.id === "templar" ? 1.25 : 1);
  if (T.fnStationary && (player.stillT || 0) >= 0.45) armorMul += 0.3;
  if (equippedHasAura("aura_purity")) armorMul *= (1 + 0.3 * s.auraMul);
  s.armor = Math.round(armorRaw * armorMul + (cls.id === "marauder" ? s.str * 0.6 : 0));

  s.crit = 5 + s.dex * 0.25 + affSum("crit") + T.critAdd + (cls.id === "assassin" ? 10 : 0);
  s.critMult = 1.8 + T.critMultAdd + (cls.id === "assassin" ? 0.6 : 0) + (legs.has("voideye") ? 0.8 : 0);

  s.as = affSum("as") + T.asPct + (cls.id === "slayer" ? 12 : 0) + (equippedHasAura("aura_haste") ? 20 * s.auraMul : 0);
  if (legs.has("fate") && player.fateT > 0) s.as += (player.fateStacks || 1) * 4;
  s.ms = affSum("ms") + T.msPct + (cls.id === "ranger" ? 12 : 0) + (equippedHasAura("aura_haste") ? 10 * s.auraMul : 0);
  s.ls = affSum("ls") + T.lsAdd;

  const w = player.equip.weapon;
  s.dmg = ((w && !w._reqFail && w.dmg) ? w.dmg : 3) + s.str * 0.7;
  s.dmg *= (1 + affSum("dmgp") / 100);
  s.dmg = Math.round(s.dmg);

  s.spellMul = (1 + affSum("spellp") / 100 + T.spellPct / 100 + s.int * 0.012) * (cls.id === "witch" ? 1.2 : 1) * (cls.id === "assassin" ? 1.15 : 1);
  { const _cw = player.equip.weapon; const _cwt = _cw && !_cw._reqFail ? (_cw.wtype || POE_DATA.inferWeaponType(_cw)) : null;
    if (_cwt === "wand") s.spellMul *= 1.12;
    else if (_cwt === "staff") s.spellMul *= 1.08; }
  s.physMul = 1 + T.physPct / 100 + (cls.id === "marauder" ? 0.15 : 0);
  s.elemMul = 1 + T.elemPct / 100 + affSum("elemd") / 100 + (cls.id === "witch" ? 0.18 : 0);
  s.allDmgMul = 1 + T.allDmgPct / 100 + (player.buffT > 0 ? 0.25 : 0);

  s.cdr = Math.min(65, T.cdrPct + (cls.id === "witch" ? 18 : 0));
  s.projCount = T.projAdd + (cls.id === "ranger" ? 2 : 0) + (T.ks_barrage ? 3 : 0) + (legs.has("multiring") ? 2 : 0);
  s.projSpdMul = (1 + T.projSpdPct / 100 + (cls.id === "ranger" ? 0.3 : 0));
  s.projDmgPenalty = (T.ks_barrage ? 0.88 : 1) * (legs.has("multiring") ? 0.92 : 1);
  s.aoeMul = 1 + T.aoeAdd / 100;
  s.dodge = cls.id === "ranger" ? 12 : 0;
  s.minionMul = 1 + T.minionDmg / 100;
  s.extraMinions = T.minionCap;
  s.cocIcdMul = (cls.id === "assassin" ? 0.7 : 1) * (T.ks_coc ? 0.6 : 1);
  s.procDmgMul = T.ks_coc ? 1.25 : 1;
  s.mpRegenMul = legs.has("sage") ? 1.5 : 1;

  s.spd = 2.9 * (1 + s.ms / 100) * (player.buffT > 0 ? 1.4 : 1);
  s.atkSpd = 1 * (1 + s.as / 100) * (player.buffT > 0 ? 1.45 : 1);
  if (T.fnLowlifeRage && player.hp < s.maxhp * 0.4) { s.spd *= 1.3; s.crit += 15; }
  return s;
}

/* ---------------- 条件增伤与辅助蓝耗/冷却/形态计算 ---------------- */
function conditionalDamageMul(tags, s, isTriggered = false) {
  let m = s.allDmgMul;
  const hpFrac = player.hp / Math.max(1, s.maxhp);
  if (s.cls === "marauder" && hpFrac < 0.6) m += 0.35;
  if (s.T.ks_bloodthirst && hpFrac < 0.5) m += 0.45;
  if (s.T.fnStationary && (player.stillT || 0) >= 0.45) m += 0.25;
  if (s.T.fnLowlifeRage && hpFrac < 0.4) m += 0.2;
  if (s.legKeys.has("martyr") && hpFrac < 0.5) m += 0.35;
  if (s.legKeys.has("abyss")) {
    // 对高血敌人额外增伤由具体命中目标判定，这里不重复算
  }
  if (s.legKeys.has("resonance")) m += s.auraCount * 0.10;
  if (isTriggered) m *= s.procDmgMul;
  return m;
}

function calcSkillSpec(slotIdx, opts = {}) {
  normalizeLight(player);
  const sl = player.slots[slotIdx];
  if (!sl || !sl.skill) return null;
  const sk = SKILL_MAP[sl.skill];
  if (!sk) return null;
  const s = stats();
  const has = id => sl.sup.indexOf(id) >= 0;
  let supDmgMul = 1, mpMul = 1, areaMul = 1;
  let critAdd = 0, critMulFactor = 1, critChanceFactor = 1;
  let projBonus = 0, pierceBonus = (sk.id === "icespear" ? 1 : 0) + (sk.basePierce || 0) + (s.T.fnPierce || 0), chainsBonus = 0;
  if (sk.id === "spark") chainsBonus = 2;
  if (sk.id === "arc") chainsBonus = 4;
  if (s.T.fnChain) { if (sk.tags.includes("lightning")) chainsBonus += 1; if (sk.tags.includes("proj")) chainsBonus += 1; }
  let addFire = 0, addCold = 0, echoCount = 0, splash = 0, minionBonus = 0;
  const features = [];

  for (const sid of sl.sup) {
    const sp = sid ? SUPPORT_MAP[sid] : null;
    if (!sp) continue;
    if (canSupport(sp, sk, []) !== true) continue; // 非法镶嵌不生效
    mpMul *= sp.mpMul;
    switch (sp.id) {
      case "gmp": projBonus += 4; supDmgMul *= 0.72; features.push("多重投射 +4 弹体"); break;
      case "pierce": pierceBonus += 2; supDmgMul *= 1.1; features.push("穿透 +2 目标"); break;
      case "chain": chainsBonus += 2; supDmgMul *= 0.88; features.push("连锁弹射 +2 次"); break;
      case "conc": areaMul *= 0.72; supDmgMul *= 1.45; features.push("集中效应：范围 -28% / 伤害 +45%"); break;
      case "incao": areaMul *= 1.45; supDmgMul *= 0.95; features.push("增幅范围：范围 +45%"); break;
      case "brut": supDmgMul *= 1.45; critChanceFactor *= 0.5; features.push("残暴：伤害 +45% / 暴击率减半"); break;
      case "fireadd": addFire += 0.45; features.push("烈焰附加：+45% 火焰伤害与点燃"); break;
      case "coldadd": addCold += 0.45; features.push("寒冰附加：+45% 冰霜伤害与减速"); break;
      case "critdmg": critAdd += 8; critMulFactor *= 1.35; features.push("暴击强化：暴击率 +8% / 暴伤 ×1.35"); break;
      case "echo": echoCount += 1; supDmgMul *= 0.82; features.push("法术回响：延迟 0.18s 再释放一次"); break;
      case "splash": areaMul *= 1.3; supDmgMul *= 0.9; splash = 0.6; features.push("近战扩散：范围 +30% + 溅射"); break;
      case "minion": minionBonus += 1; features.push("召唤统御：召唤物伤害 +40% / 上限 +2"); break;
      case "coc": supDmgMul *= 1.15; features.push("暴击时释放：暴击自动触发此技能（免蓝）"); break;
      case "cwdt": features.push("受伤时释放：受伤累计自动触发（免蓝）"); break;
    }
  }

  const isAura = sk.tags.includes("aura");
  const isMinion = sk.tags.includes("minion");
  const isMove = sk.tags.includes("move");
  if (sk.tags.includes("melee")) {
    if (s.cls === "slayer") areaMul *= 1.3;
    if (s.cls === "marauder") areaMul *= 1.15;
    if (s.legKeys.has("starshatter")) areaMul *= 1.15;
  }
  const cdrMul = (isAura || sk.tags.includes("move")) ? 1 : (1 - s.cdr / 100);
  const atkSpdMul = sk.tags.includes("attack") ? 1 / Math.max(0.4, s.atkSpd) : 1;
  const cd = sk.cd > 0 ? Math.max(isAura ? 0.3 : 0.16, sk.cd * cdrMul * atkSpdMul) : 0.3;
  const mpCost = isAura ? 0 : Math.max(1, Math.round(sk.mp * mpMul));

  const baseProj = sk.baseProj ? sk.baseProj : (sk.id === "lacerate" ? 3 : sk.id === "icespear" ? 5 : sk.id === "spark" ? 4 : 1);
  const projCount = sk.tags.includes("proj") ? Math.max(1, baseProj + s.projCount + projBonus) : 0;

  let critChance = (s.crit + critAdd + (sk.baseCritAdd || 0)) * critChanceFactor;
  if (sk.id === "shadow_strike") critChance += 12;
  if (sk.tags.includes("spell") && s.legKeys.has("voideye")) critChance += 15;
  critChance = Math.min(95, Math.max(0, critChance));
  const critMult = s.critMult * critMulFactor;

  const isSpellCast = sk.tags.includes("spell") && !sk.tags.includes("melee");
  const typeMul = isSpellCast ? s.spellMul : s.physMul;
  const elemTagMul = (sk.tags.includes("fire") || sk.tags.includes("cold") || sk.tags.includes("lightning") || sk.tags.includes("poison")) ? s.elemMul : 1;

  const condMul = conditionalDamageMul(sk.tags, s, !!opts.isTriggered);
  const projPen = sk.tags.includes("proj") ? s.projDmgPenalty : 1;
  const rawPerHitBase = s.dmg * (sk.dmgMul || 0) * supDmgMul * typeMul * elemTagMul * condMul * projPen;
  let _castBonus = { dmgMul: 1, critAdd: 0, areaMul: 1 };
  try {
    if (!isAura && typeof POE_AUTO !== "undefined") {
      const _res = POE_AUTO.computeTagResonance(player, SKILL_MAP, SUPPORT_MAP, TALENT_MAP);
      _castBonus = POE_AUTO.computeCastBonuses(opts, sk.tags, _res);
    }
  } catch (_e) {}
  const rawPerHit = rawPerHitBase * _castBonus.dmgMul;
  const areaMulEff = areaMul * (_castBonus.areaMul || 1);
  critChance = Math.min(95, Math.max(0, critChance + (_castBonus.critAdd || 0)));
  const aoeR = (sk.aoe || sk.range || 2.4) * areaMulEff * s.aoeMul;
  const castRange = sk.tags.includes("melee") ? Math.max(2, sk.range * areaMulEff) : (sk.range || 10);

  // 光环额外召唤加成计入最小蓝耗之外
  let minionDmgMul = s.minionMul * (minionBonus ? 1.4 : 1);
  const minionCap = 4 + s.extraMinions + (minionBonus ? 2 : 0);

  return {
    slotIdx, skill: sk, id: sk.id, tags: sk.tags.slice(), supIds: sl.sup.filter(Boolean),
    mpCost, cd, isAura, isMinion, isMove, reservePct: sk.reservePct || 0,
    dmgMul: (sk.dmgMul || 1) * supDmgMul, rawPerHit, projCount, pierce: pierceBonus, chains: chainsBonus,
    aoeR, areaMul: areaMulEff, castRange, critChance, critMult, addFire, addCold, echoCount, splash,
    minionDmgMul, minionCap, features,
    durMul: (s.cls === "witch" ? 1.4 : 1)
  };
}

/* ---------------- 目标与方向辅助 ---------------- */
function resolveAimTarget(spec, opts = {}) {
  // 优先鼠标落点（约束施法距离），无鼠标落点时朝 aimAngle 或最近敌人
  let tx, ty;
  if (typeof opts.tx === "number" && typeof opts.ty === "number") { tx = opts.tx; ty = opts.ty; }
  else if (aimWorld && typeof aimWorld.x === "number") { tx = aimWorld.x; ty = aimWorld.y; }
  else { tx = player.x + Math.cos(player.face || 0) * 5; ty = player.y + Math.sin(player.face || 0) * 5; }
  let dx = tx - player.x, dy = ty - player.y;
  let d = Math.hypot(dx, dy);
  const ang = d > 0.05 ? Math.atan2(dy, dx) : aimAngle();
  const maxR = spec.castRange || 10;
  if (d > maxR) { tx = player.x + Math.cos(ang) * maxR; ty = player.y + Math.sin(ang) * maxR; }
  // 限制落点不穿墙（从玩家向落点步进找最远可达格）
  const steps = Math.max(1, Math.ceil(d));
  let lx = player.x, ly = player.y;
  for (let i = 1; i <= steps; i++) {
    const t = Math.min(1, i / steps);
    const nx = player.x + (tx - player.x) * t, ny = player.y + (ty - player.y) * t;
    if (walkable(Math.floor(nx), Math.floor(ny))) { lx = nx; ly = ny; } else break;
  }
  return { tx, ty, lx, ly, ang };
}

/* ---------------- 统一技能伤害与触发链（防递归锁） ---------------- */
let triggerDepth = 0;
const buildHitStats = { casts: 0, hits: 0, crits: 0, cocTriggers: 0, cwdtTriggers: 0, dotTicks: 0, minionHits: 0, legendProcs: 0, echoCasts: 0, summonsCreated: 0 };

function dealSkillDamage(m, spec, mult = 1, extra = {}) {
  if (!m || m.dead) return false;
  mobId(m);
  const s = extra.s || stats();
  let raw = (extra.flat !== undefined ? extra.flat : spec.rawPerHit) * mult * R(0.92, 1.08);
  const tags = spec.tags || ["phys"];
  let isCrit = !!extra.forceCrit;
  if (!isCrit && extra.canCrit !== false && !extra.isDot) {
    isCrit = Math.random() * 100 < spec.critChance;
  }
  if (isCrit) raw *= (spec.critMult || s.critMult);
  // 元素附加（基于物理/基础伤害的一部分）
  let fireDmg = (spec.addFire || 0) * raw;
  let coldDmg = (spec.addCold || 0) * raw;
  if (s.legKeys.has("frostfire")) {
    if (tags.includes("fire")) coldDmg += raw * 0.25;
    if (tags.includes("cold")) fireDmg += raw * 0.25;
  }
  // 怒火光环：物理伤害附加 20% 火焰
  if (equippedHasAura("aura_anger")) fireDmg += raw * 0.2 * s.auraMul;

  let elemShare = 0;
  const isFireSkill = tags.includes("fire"), isColdSkill = tags.includes("cold"), isLightSkill = tags.includes("lightning");
  if (isFireSkill || isColdSkill || isLightSkill) elemShare = fireDmg + coldDmg;
  const total = Math.max(1, Math.round(raw + fireDmg + coldDmg));
  if (s.legKeys.has("abyss") && m.hp > m.maxhp * 0.7) {
    damageMonster(m, Math.max(1, Math.round(total * 1.25)), isCrit, isCrit ? "#ffcf40" : (colorForTags(tags)));
  } else {
    damageMonster(m, total, isCrit, isCrit ? "#ffcf40" : colorForTags(tags));
  }
  buildHitStats.hits++;
  if (isCrit) buildHitStats.crits++;

  // 状态异常：点燃、中毒、减速/冻结
  const durMul = spec.durMul || 1;
  const burnChance = tags.includes("fire") ? 0.55 : (spec.addFire > 0 || (s.legKeys.has("frostfire") && isColdSkill) ? 0.3 : 0);
  if (!extra.isDot && burnChance > 0 && Math.random() < burnChance) {
    applyDot(m, "burn", Math.max(2, total * 0.22), 3 * durMul, "#ff8a38");
  }
  if (!extra.isDot && (tags.includes("poison"))) {
    applyDot(m, "poison", Math.max(1.5, total * 0.35), 4.5 * durMul, "#9dff57");
  }
  if (isColdSkill || spec.addCold > 0 || (s.legKeys.has("frostfire") && isFireSkill)) {
    m.slowT = Math.max(m.slowT || 0, 3.0 * durMul);
    const freezeP = m.boss ? 0.06 : (isColdSkill ? 0.22 : 0.1);
    if (!extra.isDot && Math.random() < freezeP) m.freezeT = Math.max(m.freezeT || 0, 1.6 * durMul);
  }
  // 吸血（技能伤害享受一半吸血效率，普攻全额由调用方 mult 控制）
  if (s.ls > 0 && !extra.isDot && player.hp < s.maxhp) {
    player.hp = Math.min(s.maxhp, player.hp + total * (s.ls / 100) * (extra.lsScale !== undefined ? extra.lsScale : 0.5));
  }
  // 命运织者叠攻速
  if (s.legKeys.has("fate")) { player.fateT = 4; player.fateStacks = Math.min(5, (player.fateStacks || 0) + 1); }
  // 虚空之眼暴击回蓝
  if (isCrit && s.legKeys.has("voideye")) {
    buildHitStats.legendProcs++;
    player.mp = Math.min(s.usableMp, player.mp + 2);
  }
  // 风暴召唤者传奇：25% 连锁闪电
  if (!extra.isDot && !extra.fromStorm && s.legKeys.has("storm") && Math.random() < 0.25) {
    buildHitStats.legendProcs++;
    castChainLightningAt(m.x, m.y, total * 0.6 * 2.5, 3, 0.62, s, true);
  }
  // 暴击时释放（CoC）触发——派生触发伤害不再递归触发 CoC
  if (isCrit && !extra.isDot && !extra.fromTrigger && !extra.isTriggered) triggerCoC(s);
  return isCrit;
}
function colorForTags(tags) {
  if (tags.includes("fire")) return "#ff9248";
  if (tags.includes("cold")) return "#7ae8ff";
  if (tags.includes("lightning")) return "#9ef4ff";
  if (tags.includes("poison")) return "#a8ff60";
  return "#ffe6b8";
}

function applyDot(m, type, dps, dur, col) {
  if (!m || m.dead) return;
  m.dotList = m.dotList || [];
  if (type === "burn") {
    // 点燃取最高 dps 刷新
    const ex = m.dotList.find(d => d.type === "burn");
    if (ex) { if (dps >= ex.dps) { ex.dps = dps; ex.t = dur; } else ex.t = Math.max(ex.t, dur * 0.5); }
    else m.dotList.push({ type: "burn", dps, t: dur, tick: 0.5, col });
  } else if (type === "poison") {
    // 中毒可叠层，最多 10 层
    const ex = m.dotList.find(d => d.type === "poison");
    if (ex) { ex.t = dur; ex.stacks = Math.min(10, (ex.stacks || 1) + 1); ex.dps = Math.max(ex.dps, dps); }
    else m.dotList.push({ type: "poison", dps, stacks: 1, t: dur, tick: 0.5, col });
  }
}
function updateMonsterDots(dt) {
  for (const m of monsters.slice()) {
    if (m.dead) continue;
    if (m.freezeT > 0 && Math.random() < dt * 5) spawnBurst(m.x, m.y, 0x8ae8ff, 2, 0.8);
    if (m.slowT > 0 && m.freezeT <= 0 && Math.random() < dt * 3) spawnTrail(m.x, m.y, 0x7ae8ff);
    if (!m.dotList || !m.dotList.length) continue;
    for (const d of m.dotList) {
      d.t -= dt; d.tick -= dt;
      if (d.tick <= 0 && !m.dead) {
        d.tick = 0.5;
        const dmg = Math.max(1, Math.round(d.dps * 0.5 * (d.stacks || 1)));
        m.hp -= dmg;
        buildHitStats.dotTicks++;
        if (floaters.length < 45) addFloater(m.x, m.y - 0.4, String(dmg), d.type === "burn" ? "#ff8a38" : "#9dff57", 11);
        spawnBurst(m.x, m.y, d.type === "burn" ? 0xff7a20 : 0x7ae840, 2, 1.2);
        if (m.hp <= 0) killMonster(m);
      }
    }
    m.dotList = m.dotList.filter(d => d.t > 0);
  }
}

/* ---------------- 近战普攻（可暴击触发 CoC，享受传奇与被动） ---------------- */
function playerAttackBuildImpl(m) {
  if (!m || m.dead) return;
  const s = stats();
  player.atkT = 1 / s.atkSpd; player.atkAnim = 1; player._castKind = "slash";
  player.face = Math.atan2(m.y - player.y, m.x - player.x);
  sfx("swing"); slashFX(player.x, player.y, player.face, 0xf0d9a0);
  const rangeBonus = s.legKeys.has("starshatter") ? 1.15 : 1;
  const spec = {
    tags: ["attack", "melee", "phys"], critChance: s.crit, critMult: s.critMult,
    addFire: s.legKeys.has("ashen") ? 0.25 : 0, addCold: 0, durMul: 1, rawPerHit: s.dmg
  };
  const baseSpec = Object.assign({}, spec, { rawPerHit: s.dmg * conditionalDamageMul(spec.tags, s, false) });
  dealSkillDamage(m, baseSpec, 1, { lsScale: 1, s });
  if (s.T && s.T.fnAtkArc && Math.random() < 0.35) {
    castChainLightningAt(m.x, m.y, s.dmg * 0.85, 3, 0.85, s, false, null, true, false);
    buildHitStats.fnAtkArcProcs = (buildHitStats.fnAtkArcProcs || 0) + 1;
  }
  // 近战溅射
  const splashR = 1.2 * rangeBonus * (s.cls === "slayer" ? 1.3 : 1);
  for (const o of monsters) {
    if (o !== m && !o.dead && dist(o, m) < splashR) {
      dealSkillDamage(o, baseSpec, 0.35, { canCrit: false, lsScale: 0.3, s });
    }
  }
}

/* ---------------- 主动技能统一释放 ---------------- */
function castSlot(slotIdx, opts = {}) {
  if (gameState !== "play" || player.dead) return false;
  normalizeLight(player);
  const sl = player.slots[slotIdx];
  if (!sl || !sl.skill) return false;
  const sk = SKILL_MAP[sl.skill];
  if (!sk) return false;
  if (!POE_DATA.canSkillUseWeapon(sk, activeWeaponType())) {
    if (!opts.held && !opts.isTriggered) {
      if (performance.now() - (window.__poeWtToastT || 0) > 1200) {
        window.__poeWtToastT = performance.now();
        addFloater(player.x, player.y - 0.6, "武器不符：" + sk.name + " 需" + POE_DATA.skillWeaponLabel(sk), "#ffb86a", 13);
        log("<span style='color:#ffb86a'>【" + sk.name + "】需要装备 " + POE_DATA.skillWeaponLabel(sk) + " 类武器才能释放（当前武器不符或未装备）</span>");
      }
    }
    return false;
  }

  if (sk.tags.includes("aura")) {
    if (opts.isTriggered) return false;
    return toggleAuraSlot(slotIdx);
  }
  if (player.cds[slotIdx] > 0) return false;

  const s = stats();
  const spec = calcSkillSpec(slotIdx, opts);
  if (!spec) return false;
  const isFree = !!opts.free || !!opts.isTriggered;
  if (!isFree && player.mp < spec.mpCost) {
    if (!opts.isTriggered && performance.now() - mpShortToastT > 1200) {
      mpShortToastT = performance.now();
      addFloater(player.x, player.y - 0.6, "法力不足！", "#7ab0ff", 14);
    }
    return false;
  }

  // 冷却写入（CoC/CWDT 用各自 ICD，手动放仍走技能冷却）
  player.cds[slotIdx] = spec.cd;
  if (!isFree) player.mp = Math.max(0, player.mp - spec.mpCost);
  buildHitStats.casts++;
  player.atkAnim = 1;
  if (player.target && !opts.held) player.target = player.target.dead ? null : player.target;

  executeSkillEffect(spec, opts);

  // 法术回响：0.18 秒后免费再释放一次（第二发不再递归回响，也不额外扣蓝）
  if (spec.echoCount > 0 && !opts.isEcho && !opts.isTriggered) {
    const tgt = resolveAimTarget(spec, opts);
    pendingCasts.push({ t: 0.18, slotIdx, tx: tgt.tx, ty: tgt.ty, isEcho: true, free: true });
  }
  if (!opts.isEcho && !opts.isTriggered && !opts.free && s.T && s.T.fnPassiveEcho && sk.tags.includes("spell") && Math.random() < 0.22) {
    const tgt2 = resolveAimTarget(spec, opts);
    pendingCasts.push({ t: 0.33, slotIdx, tx: tgt2.tx, ty: tgt2.ty, isEcho: true, free: true });
    buildHitStats.fnPassiveEchoProcs = (buildHitStats.fnPassiveEchoProcs || 0) + 1;
  }
  return true;
}

function executeSkillEffect(spec, opts = {}) {
  spec = Object.assign({}, spec, { isTriggered: !!opts.isTriggered, isEcho: !!opts.isEcho });
  const sk = spec.skill;
  const id = spec.id;
  const s = stats();
  const aim = resolveAimTarget(spec, opts);
  const dirAng = aim.ang;
  const _tags=spec.tags||[];
  let _ck="cast";
  if(id==="whirlwind")_ck="whirl";
  else if(_tags.includes("melee")||id==="cleave"||id==="lacerate")_ck="slash";
  else if(_tags.includes("bow")||id==="barrage")_ck="bow";
  else if(id==="frostnova"||id==="meteor"||id.startsWith("summon")||_tags.includes("minion"))_ck="raise";
  player._castKind=_ck;
  player._castElem=_tags.includes("fire")?"fire":_tags.includes("cold")?"cold":_tags.includes("lightning")?"lightning":_tags.includes("chaos")?"poison":"phys";
  try{
    LP_AUDIO.skill(id,_tags,spec.projectileCount||1,opts.isTriggered||opts.fromTrigger||opts.fromStorm);
    if(_ck!=="whirl")LP_VFX.muzzle(player.x,player.y,dirAng,_ck,player._castElem);
  }catch(_ae){}

  switch (id) {
    case "whirlwind": {
      // 支持边移动边转
      player.spinT = 0.4;
      player.face = dirAng;
      spinFX(player.x, player.y);
      ringFX(player.x, player.y, spec.supIds.includes("fireadd") ? 0xff7a30 : 0xf0d9a0, spec.aoeR, 0.38);
      slashFX(player.x, player.y, dirAng + 0.6, 0xffe8b0);
      slashFX(player.x, player.y, dirAng - 0.8, 0xd8c8ff);
      flashLight(player.x, player.y, sk.hex, 24, 0.3);
      sfx("swing"); sfx("hit", 0.6);
      for (const m of monsters.slice()) {
        if (!m.dead && dist(m, player) <= spec.aoeR + (m.r || 0.3)) {
          dealSkillDamage(m, spec, 1, { isTriggered: opts.isTriggered });
        }
      }
      if (spec.splash) radialSplash(player.x, player.y, spec.aoeR * 1.15, spec, spec.splash, opts.isTriggered);
      break;
    }
    case "cleave": {
      player.face = dirAng; player.atkAnim = 1;
      sfx("swing"); sfx("explode", 0.5);
      shake = Math.max(shake, 0.22);
      slashFX(player.x, player.y, dirAng, 0xffb070);
      slashFX(player.x, player.y, dirAng + 0.35, 0xff8040);
      for (let i = 1; i <= 3; i++) {
        const px = player.x + Math.cos(dirAng) * i * 1.25, py = player.y + Math.sin(dirAng) * i * 1.25;
        if (walkable(Math.floor(px), Math.floor(py))) {
          ringFX(px, py, 0xffa050, 1.1 * spec.areaMul * spec.areaMul, 0.4);
          spawnBurst(px, py, 0xc8a880, 14, 3);
        }
      }
      flashLight(player.x + Math.cos(dirAng) * 2, player.y + Math.sin(dirAng) * 2, 0xff9040, 42, 0.4);
      for (const m of monsters.slice()) {
        if (m.dead) continue;
        const d = dist(m, player);
        if (d > spec.castRange + (m.r || 0.3)) continue;
        let a = Math.atan2(m.y - player.y, m.x - player.x) - dirAng;
        while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2;
        if (Math.abs(a) < 1.15 || d < 1.4) {
          dealSkillDamage(m, spec, 1, { isTriggered: opts.isTriggered });
          const kb = s.legKeys.has("starshatter") ? 0.65 : 0.45;
          const nx = m.x + Math.cos(dirAng) * kb, ny = m.y + Math.sin(dirAng) * kb;
          if (walkable(Math.floor(nx), Math.floor(m.y))) m.x = nx;
          if (walkable(Math.floor(m.x), Math.floor(ny))) m.y = ny;
        }
      }
      break;
    }
    case "lacerate": {
      player.face = dirAng; player.atkAnim = 1;
      sfx("swing"); sfx("fire", 0.6);
      slashFX(player.x, player.y, dirAng, 0x6ae8ff);
      slashFX(player.x, player.y, dirAng + 0.3, 0xb8f8ff);
      ringFX(player.x, player.y, 0x6ae8ff, 2.2 * spec.areaMul, 0.3);
      // 近身闪电弧伤害 + 发射扇形穿透电刃投射物
      for (const m of monsters.slice()) {
        if (!m.dead && dist(m, player) < 2.4 * spec.areaMul) dealSkillDamage(m, spec, 0.7, { isTriggered: opts.isTriggered });
      }
      fireFanProjectiles(spec, dirAng, spec.projCount, 0x6ae8ff, {
        spd: 15 * s.projSpdMul, r: 0.24, life: 1.3, aoe: 0, pierce: Math.max(1, spec.pierce), chains: spec.chains
      });
      flashLight(player.x, player.y, 0x6ae8ff, 28, 0.25);
      break;
    }
    case "fireball": {
      player.face = dirAng; player.atkAnim = 1;
      sfx("fire");
      fireFanProjectiles(spec, dirAng, spec.projCount, 0xff7a30, {
        spd: 12 * s.projSpdMul, r: 0.2, life: 1.7, aoe: spec.aoeR, pierce: spec.pierce, chains: spec.chains
      });
      flashLight(player.x, player.y, 0xff7020, 20, 0.22);
      break;
    }
    case "icespear": {
      player.face = dirAng; player.atkAnim = 1;
      sfx("ice");
      fireFanProjectiles(spec, dirAng, spec.projCount, 0x7ae8ff, {
        spd: 16 * s.projSpdMul, r: 0.18, life: 1.4, aoe: 0, pierce: Math.max(1, spec.pierce), chains: spec.chains
      });
      flashLight(player.x, player.y, 0x6ad8ff, 22, 0.25);
      break;
    }
    case "spark": {
      player.face = dirAng; player.atkAnim = 1;
      sfx("fire", 0.7);
      fireFanProjectiles(spec, dirAng, spec.projCount, 0xaef4ff, {
        spd: 13 * s.projSpdMul, r: 0.2, life: 1.9, aoe: 0, pierce: spec.pierce, chains: Math.max(2, spec.chains)
      });
      flashLight(player.x, player.y, 0xaef4ff, 20, 0.2);
      break;
    }
    case "arc": {
      player.face = dirAng; player.atkAnim = 1;
      sfx("fire", 0.8); sfx("hit", 0.5);
      castChainLightningAt(player.x + Math.cos(dirAng) * 0.4, player.y + Math.sin(dirAng) * 0.4, spec.rawPerHit, spec.chains || 4, 0.88, s, false, spec, opts.isTriggered, true);
      break;
    }
    case "frostnova": {
      const rr = spec.aoeR;
      ringFX(player.x, player.y, 0x8ae8ff, rr, 0.55);
      ringFX(player.x, player.y, 0xd8f8ff, rr * 0.72, 0.42);
      spawnBurst(player.x, player.y, 0x7ae8ff, 40, 4);
      flashLight(player.x, player.y, 0x6ad8ff, 46, 0.45);
      sfx("ice"); shake = Math.max(shake, 0.14);
      for (const m of monsters.slice()) {
        if (!m.dead && dist(m, player) <= rr + (m.r || 0.3)) {
          m.slowT = Math.max(m.slowT || 0, 3.5 * spec.durMul);
          dealSkillDamage(m, spec, 1, { isTriggered: opts.isTriggered });
        }
      }
      break;
    }
    case "meteor": {
      const lx = aim.lx, ly = aim.ly;
      spawnMeteorStrike(lx, ly, spec, !!opts.isTriggered, opts);
      sfx("buff", 0.6);
      break;
    }
    case "caustic": {
      spawnGroundZone(aim.lx, aim.ly, spec.aoeR, "poison", 6 * spec.durMul, spec.rawPerHit * 0.45 * 2, spec);
      ringFX(aim.lx, aim.ly, 0x9dff57, spec.aoeR, 0.45);
      spawnBurst(aim.lx, aim.ly, 0x88e840, 26, 2.5);
      sfx("potion", 0.7);
      break;
    }
    case "summon": {
      const curCount = minions.filter(m => !m.dead && m.life > 0).length;
      const room = Math.max(0, spec.minionCap - curCount);
      const n = Math.min(2, room);
      if (n === 0) {
        // 已满员：为存活召唤物回复部分生命并延长持续时间（操作不空转）
        for (const mn of minions) if (!mn.dead) { mn.life = Math.max(mn.life, 12); mn.hp = Math.min(mn.maxhp, mn.hp + mn.maxhp * 0.35); }
        addFloater(player.x, player.y - 0.6, "幽魂已被强化", "#6ad8ff", 13);
      } else {
        for (let i = 0; i < n; i++) {
          const a = dirAng + (i === 0 ? -0.7 : 0.7);
          const sx = player.x + Math.cos(a) * 1.5, sy = player.y + Math.sin(a) * 1.5;
          const fx = walkable(Math.floor(sx), Math.floor(sy)) ? sx : player.x;
          const fy = walkable(Math.floor(sx), Math.floor(sy)) ? sy : player.y;
          spawnMinionAt(fx, fy, spec.minionDmgMul, 22 * spec.durMul * (spec.supIds.includes("minion") ? 1.5 : 1));
        }
        addFloater(player.x, player.y - 0.6, "召唤幽魂 +" + n, "#6ad8ff", 14);
      }
      ringFX(player.x, player.y, 0x6ad8ff, 3, 0.55);
      spawnBurst(player.x, player.y, 0x6ad8ff, 28, 2.5);
      flashLight(player.x, player.y, 0x4ac8ff, 32, 0.4);
      sfx("buff", 0.7);
      break;
    }
    case "flamedash": {
      // 计算冲刺终点（逐格安全检测）
      const maxD = spec.castRange;
      let steps = Math.floor(maxD * 3);
      let ex = player.x, ey = player.y;
      const pathPts = [];
      for (let i = 1; i <= steps; i++) {
        const d = i / 3;
        const nx = player.x + Math.cos(dirAng) * d, ny = player.y + Math.sin(dirAng) * d;
        if (!walkable(Math.floor(nx), Math.floor(ny))) break;
        ex = nx; ey = ny;
        if (i % 3 === 0) pathPts.push([ex, ey]);
      }
      const sx = player.x, sy = player.y;
      ringFX(sx, sy, 0xff9040, 2, 0.35);
      spawnBurst(sx, sy, 0xff7a30, 24, 3);
      // 路径火焰伤害
      for (const m of monsters.slice()) {
        if (m.dead) continue;
        if (distPointToSegment(m.x, m.y, sx, sy, ex, ey) < spec.aoeR) {
          dealSkillDamage(m, spec, 1, { isTriggered: opts.isTriggered });
        }
      }
      player.x = ex; player.y = ey; player.face = dirAng; player.path = []; player.target = null;
      playerMesh.position.set(wx(ex), 0, wz(ey));
      reveal();
      // 沿路径画火线与残影
      for (const [px, py] of pathPts) {
        spawnTrail(px, py, 0xffa040);
        spawnBurst(px, py, 0xff8a30, 4, 1.5);
      }
      if (pathPts.length) spawnGroundZone((sx + ex) / 2, (sy + ey) / 2, Math.max(1.6, Math.hypot(ex - sx, ey - sy) * 0.45), "fire", 2.5 * spec.durMul, spec.rawPerHit * 0.3 * 2, spec, true);
      ringFX(ex, ey, 0xff7a30, spec.aoeR * 1.3, 0.4);
      spawnBurst(ex, ey, 0xff9a40, 28, 3.5);
      flashLight(ex, ey, 0xff8020, 38, 0.35);
      sfx("fire"); sfx("swing");
      break;
    }
    case "bloodrage": {
      player.buffT = 7;
      ringFX(player.x, player.y, 0xff4a5a, 4.5, 0.55);
      spawnBurst(player.x, player.y, 0xff4a5a, 36, 3.5);
      flashLight(player.x, player.y, 0xff3040, 42, 0.5);
      sfx("buff"); log("你进入了<span style='color:#ff5a6a'>狂暴</span>状态！攻速、移速与伤害大幅提升。");
      break;
    }
    case "bow_barrage": {
      player.face = dirAng; player.atkAnim = 1;
      sfx("swing"); sfx("fire", 0.5);
      const cnt = Math.max(6, spec.projCount);
      fireFanProjectiles(spec, dirAng, cnt, sk.hex || 0x8ef0a8, { spd: 21 * s.projSpdMul, r: 0.17, life: 0.95, aoe: spec.aoeR, pierce: Math.max(0, spec.pierce), chains: spec.chains });
      break;
    }
    case "bow_snipe": {
      player.face = dirAng; player.atkAnim = 1;
      sfx("swing"); sfx("explode", 0.45);
      flashLight(player.x, player.y, sk.hex || 0xc8ff8a, 30, 0.25);
      fireFanProjectiles(spec, dirAng, Math.max(1, Math.min(spec.projCount, 3)), sk.hex || 0xc8ff8a, { spd: 30 * s.projSpdMul, r: 0.24, life: 1.05, aoe: spec.aoeR, pierce: Math.max(4, spec.pierce), chains: spec.chains });
      break;
    }
    case "shadow_strike": {
      const maxD = spec.castRange || 4.6;
      const steps = Math.floor(maxD * 3);
      let ex = player.x, ey = player.y;
      for (let i = 1; i <= steps; i++) {
        const d = i / 3;
        const nx = player.x + Math.cos(dirAng) * d, ny = player.y + Math.sin(dirAng) * d;
        if (!walkable(Math.floor(nx), Math.floor(ny))) break;
        ex = nx; ey = ny;
      }
      const sx = player.x, sy = player.y;
      ringFX(sx, sy, 0xd8a8ff, 1.6, 0.3);
      for (const m of monsters.slice()) {
        if (m.dead) continue;
        const mdx = m.x - ex, mdy = m.y - ey;
        if (Math.hypot(mdx, mdy) <= (spec.aoeR || 1.8) + (m.r || 0.3)) {
          dealSkillDamage(m, spec, 1, { isTriggered: opts.isTriggered });
        }
      }
      player.x = ex; player.y = ey; player.face = dirAng; player.path = []; player.target = null;
      playerMesh.position.set(wx(ex), 0, wz(ey));
      ringFX(ex, ey, 0xd8a8ff, (spec.aoeR || 1.8) * 1.25, 0.35);
      spawnBurst(ex, ey, 0xd8a8ff, 22, 3);
      slashFX(ex, ey, dirAng, 0xf0d8ff);
      sfx("swing"); sfx("hit", 0.5);
      break;
    }
    case "mace_slam": {
      player.face = dirAng; player.atkAnim = 1;
      const rSlam = spec.aoeR || 3.2;
      ringFX(player.x, player.y, 0xffd070, rSlam, 0.45);
      ringFX(player.x, player.y, 0xfff0b0, rSlam * 0.6, 0.3);
      spawnBurst(player.x, player.y, 0xffd070, 30, 4);
      flashLight(player.x, player.y, 0xffd070, 46, 0.35);
      shake = Math.max(shake, 0.24);
      sfx("explode", 0.65); sfx("swing", 0.7);
      for (const m of monsters.slice()) {
        if (m.dead) continue;
        if (dist(m, player) <= rSlam + (m.r || 0.3)) {
          dealSkillDamage(m, spec, 1, { isTriggered: opts.isTriggered });
        }
      }
      castChainLightningAt(player.x, player.y, spec.rawPerHit * 0.55, 2 + spec.chains, 0.85, s, false, spec, !!opts.isTriggered, true);
      break;
    }
  }
}

function radialSplash(x, y, r, spec, mult, isTriggered) {
  ringFX(x, y, 0xf0d9a0, r, 0.35);
  for (const m of monsters.slice()) {
    if (!m.dead && Math.hypot(m.x - x, m.y - y) <= r) dealSkillDamage(m, spec, mult, { canCrit: false, isTriggered });
  }
}
function distPointToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function fireFanProjectiles(spec, baseAng, count, hex, cfg) {
  const spread = count <= 1 ? 0 : Math.min(1.35, 0.16 * (count - 1));
  for (let i = 0; i < count; i++) {
    const a = count <= 1 ? baseAng : baseAng - spread / 2 + (spread * i) / (count - 1);
    const p = {
      x: player.x + Math.cos(a) * 0.5, y: player.y + Math.sin(a) * 0.5,
      dx: Math.cos(a), dy: Math.sin(a), spd: cfg.spd || 12, dmg: spec.rawPerHit,
      friendly: true, color: "#ff9a50", hex, life: cfg.life || 1.6, r: cfg.r || 0.2,
      aoe: cfg.aoe || 0, pierce: cfg.pierce || 0, chains: cfg.chains || 0, hits: [],
      spec, fromSlot: spec.slotIdx, isTriggered: !!spec.isTriggered
    };
    p.mesh = makeProjectileMesh(hex); p.mesh.position.set(wx(p.x), 0.85, wz(p.y));
    scene.add(p.mesh); projectiles.push(p);
  }
}

function explodeAt(p) {
  const friendly = p.friendly !== false;
  const hex = friendly ? (p.hex || 0xff7a30) : 0xb070ff;
  ringFX(p.x, p.y, hex, p.aoe || 1.4, 0.45);
  spawnBurst(p.x, p.y, hex, p.aoe ? 24 : 10, 3);
  if (p.aoe) flashLight(p.x, p.y, hex, 40, 0.35);
  if (p.aoe) { shake = Math.max(shake, 0.1); sfx("explode", 0.6); }
}
function updateProjectiles(dt) {
  for (const p of projectiles) {
    p.x += p.dx * p.spd * dt; p.y += p.dy * p.spd * dt; p.life -= dt;
    p._trailT = (p._trailT || 0) - dt;
    if (p._trailT <= 0) { p._trailT = 0.012; const _hc = p.hex || (p.friendly !== false ? 0xff9040 : 0xb070ff); for (let _s = 0; _s < 3; _s++) { const _f = _s / 3; spawnTrail(p.x - p.dx * p.spd * 0.012 * _f, p.y - p.dy * p.spd * 0.012 * _f, _hc); } }
    if (!walkable(Math.floor(p.x), Math.floor(p.y))) {
      if (p.friendly !== false) { explodeAt(p); } else { ringFX(p.x, p.y, 0xb070ff, 0.7, 0.25); }
      p.life = 0;
    }
    if (p.life <= 0) continue;
    if (p.friendly !== false) {
      p.hits = p.hits || [];
      for (const m of monsters.slice()) {
        if (m.dead) continue;
        const mid = mobId(m);
        if (p.hits.indexOf(mid) >= 0) continue;
        if (Math.hypot(m.x - p.x, m.y - p.y) < m.r + p.r + 0.15) {
          p.hits.push(mid);
          if (p.spec) {
            dealSkillDamage(m, p.spec, 1, { s: stats(), fromTrigger: p.isTriggered, isTriggered: p.isTriggered });
          } else {
            const s = stats();
            const crit = CH(s.crit / 100);
            damageMonster(m, (p.dmg || 10) * (crit ? 1.8 : 1) * R(0.9, 1.1), crit, "#ff9a50");
            if (p.basicAtk && s.T && s.T.fnAtkArc && Math.random() < 0.35) {
              castChainLightningAt(p.x, p.y, (p.dmg || 10) * 0.85, 3, 0.85, s, false, null, true, false);
              buildHitStats.fnAtkArcProcs = (buildHitStats.fnAtkArcProcs || 0) + 1;
            }
          }
          // PoE 式结算顺序：直接命中 → 先穿透直飞（推出碰撞体）→ 穿透耗尽再连锁跳转新目标 → 均无剩余才爆炸/消散
          if ((p.pierce || 0) > 0) {
            p.pierce--;
            spawnBurst(p.x, p.y, p.hex || 0xff9a50, 5, 2);
            const pushOut = (m.r || 0.45) + (p.r || 0.2) + 0.35;
            p.x += p.dx * pushOut; p.y += p.dy * pushOut;
            continue;
          }
          if ((p.chains || 0) > 0) {
            let best = null, bd = 6.0;
            for (const o of monsters) {
              if (o.dead || p.hits.indexOf(mobId(o)) >= 0) continue;
              const d = Math.hypot(o.x - p.x, o.y - p.y);
              if (d < bd) { bd = d; best = o; }
            }
            if (best) {
              p.chains--;
              p.dmg = (p.dmg || 10) * 0.85;
              if (p.spec) p.spec = Object.assign({}, p.spec, { rawPerHit: (p.spec.rawPerHit || 0) * 0.85 });
              const a = Math.atan2(best.y - p.y, best.x - p.x);
              p.dx = Math.cos(a); p.dy = Math.sin(a);
              const step = (m.r || 0.45) + (p.r || 0.2) + 0.22;
              p.x += p.dx * step; p.y += p.dy * step;
              p.life = Math.max(p.life, 0.9);
              spawnBeamFX(p.x, p.y, best.x, best.y, p.hex || 0x9ef4ff, 0.16);
              break;
            }
            // 无新目标可弹射时落入爆炸/消散
          }
          if (p.aoe) {
            for (const o of monsters.slice()) {
              if (o !== m && !o.dead && dist(o, p) < p.aoe) {
                if (p.spec) dealSkillDamage(o, p.spec, 0.55, { canCrit: false, isTriggered: p.isTriggered });
                else damageMonster(o, (p.dmg || 10) * 0.5, false, "#ff9a50");
              }
            }
            explodeAt(p); p.life = 0; break;
          }
          p.life = 0; spawnBurst(p.x, p.y, p.hex || 0x9ef4ff, 8, 2); break;
        }
      }
    } else {
      // 敌方投射物保持原版行为
      if (Math.hypot(player.x - p.x, player.y - p.y) < p.r + player.r + 0.1) {
        hurtPlayer(p.dmg, p.src); p.life = 0; explodeAt(p);
      }
    }
  }
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    if (p.life <= 0) { disposeTransientGroup(p.mesh); projectiles.splice(i, 1); }
  }
}

/* ---------------- 连锁闪电（带分叉折线光束特效） ---------------- */
function castChainLightningAt(x, y, baseDmg, jumps, decay, s, fromLegend, spec = null, isTriggered = false, fromCaster = false) {
  const visited = [];
  let cx = x, cy = y;
  const pts = [[cx, cy]];
  // 如果非从施法者发出，先找离起点最近的怪当第一目标；从施法者发出时也优先打前方最近怪
  for (let j = 0; j < Math.max(1, jumps); j++) {
    let best = null, bd = fromCaster && j === 0 ? 12 : 6.2;
    for (const m of monsters) {
      if (m.dead || visited.indexOf(mobId(m)) >= 0) continue;
      const d = fromCaster && j === 0 ? Math.hypot(m.x - player.x, m.y - player.y) : Math.hypot(m.x - cx, m.y - cy);
      if (fromCaster && j === 0) {
        // 限制第一目标在鼠标方向扇形附近（偏角 < 75°）
        let da = Math.atan2(m.y - player.y, m.x - player.x) - player.face;
        while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
        if (Math.abs(da) > 1.35 && visited.length === 0) {
          // 若正前方偏角外有更近怪也允许兜底，优先看正方向
        }
      }
      if (d < bd) { bd = d; best = m; }
    }
    if (!best) break;
    visited.push(mobId(best));
    pts.push([best.x, best.y]);
    spawnBeamFX(cx, cy, best.x, best.y, 0x9ef4ff, 0.26);
    spawnBurst(best.x, best.y, 0x9ef4ff, 10, 2.5);
    const ratio = Math.pow(decay, j);
    if (spec) dealSkillDamage(best, spec, ratio, { s, isTriggered });
    else {
      const hitSpec = { tags: ["spell", "lightning"], critChance: s.crit, critMult: s.critMult, addFire: 0, addCold: 0, durMul: 1, rawPerHit: baseDmg * ratio };
      dealSkillDamage(best, hitSpec, 1, { s, fromStorm: fromLegend, fromTrigger: fromLegend });
    }
    cx = best.x; cy = best.y;
    fromCaster = false;
  }
  if (pts.length === 1 || (pts.length === 2 && dist({ x: pts[0][0], y: pts[0][1] }, { x: pts[1][0], y: pts[1][1] }) > 0.1)) {
    if (pts.length === 1) {
      const ex = x + Math.cos(player.face) * 5, ey = y + Math.sin(player.face) * 5;
      spawnBeamFX(x, y, ex, ey, 0x9ef4ff, 0.2);
    }
  }
  flashLight(cx, cy, 0x8ce8ff, 34, 0.28);
  return visited.length;
}

// 生成一条带随机折角与支路的 3D 闪电束（圆柱/管状网格，不新建灯光）
function spawnBeamFX(x1, y1, x2, y2, hex = 0x9ef4ff, life = 0.25) {
  LP_VFX.lightning(x1, y1, x2, y2, hex, Math.max(0.18, life));
}

/* ---------------- 陨石与地面持续伤害领域 ---------------- */
let _magmaTex = null;
function getMeteorRockMat() {
  if (!_magmaTex) {
    const c = document.createElement("canvas"); c.width = 128; c.height = 128;
    const g = c.getContext("2d");
    g.fillStyle = "#000000"; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = "#ffffff"; g.lineCap = "round";
    for (let i = 0; i < 28; i++) {
      let x = R(0, 128), y = R(0, 128);
      g.lineWidth = R(1.5, 4.5); g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += R(-22, 22); y += R(-22, 22); g.lineTo(x, y); }
      g.stroke();
    }
    _magmaTex = new THREE.CanvasTexture(c); _magmaTex.colorSpace = THREE.SRGBColorSpace;
  }
  return new THREE.MeshStandardMaterial({
    color: 0x2b2522, map: _magmaTex, emissive: 0xff5a12, emissiveMap: _magmaTex, emissiveIntensity: 2.6,
    roughness: 0.88, metalness: 0.05, flatShading: true
  });
}
function makeMeteorGeo() {
  const g = new THREE.DodecahedronGeometry(1.12, 1);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const h = Math.sin(x * 7.3 + y * 4.1) * Math.cos(z * 6.7) * 0.14 + 1;
    pos.setXYZ(i, x * h, y * h, z * h);
  }
  g.computeVertexNormals();
  return g;
}
let _rockHaloMat=null;
function getRockHaloMat(){
  if(!_rockHaloMat)_rockHaloMat=new THREE.SpriteMaterial({map:glowTex,color:0xff8a24,blending:THREE.AdditiveBlending,depthWrite:false,transparent:true,opacity:.9});
  return _rockHaloMat;
}
function spawnMeteorStrike(tx, ty, spec, isTriggered, opts) {
  if (!scene || !spec || gameState === "title") return;
  tx = clamp(tx, 1, MW - 2); ty = clamp(ty, 1, MH - 2);
  const warnRing = makeTileMesh("magic", spec.aoeR * 2.55, 0xff4e1e, 0.78, true);
  warnRing.rotation.x = -Math.PI / 2; warnRing.position.set(wx(tx), 0.08, wz(ty));
  const rock = new THREE.Mesh(makeMeteorGeo(), getMeteorRockMat());
  const halo = new THREE.Sprite(getRockHaloMat()); halo.scale.set(5.8, 5.8, 1); rock.add(halo);
  const sx = wx(tx) - 2.6, sz = wz(ty) - 2.6;
  rock.position.set(sx, 18, sz); scene.add(warnRing); scene.add(rock);
  delayedFalls.push({ warnRing, rock, tx, ty, spec, isTriggered: !!isTriggered, t: 0, delay: 0.72, done: false, wx0: sx, wz0: sz });
}

function updateMeteors(dt) {
  for (let i = delayedFalls.length - 1; i >= 0; i--) {
    const m = delayedFalls[i];
    m.t += dt;
    const k = Math.min(1, m.t / m.delay);
    m.warnRing.material.opacity = 0.55 + 0.35 * Math.sin(m.t * 34);
    m.warnRing.scale.setScalar(0.85 + 0.15 * k); m.warnRing.rotation.z += dt * 2.4;
    m.rock.position.set(m.wx0 + (wx(m.tx) - m.wx0) * k, 18 * (1 - k * k) + 0.4, m.wz0 + (wz(m.ty) - m.wz0) * k);
    m.rock.rotation.x += dt * 8; m.rock.rotation.y += dt * 6;
    m._mtAcc = (m._mtAcc || 0) + dt; if (m._mtAcc >= 0.026) { m._mtAcc = 0; LP_VFX.meteorTrail(m.rock.position.x, m.rock.position.y, m.rock.position.z, 0.03); }
    if (m.t >= m.delay && !m.done) {
      m.done = true;
      const spec = m.spec, tx = m.tx, ty = m.ty;
      ringFX(tx, ty, 0xff6a20, spec.aoeR, 0.6);
      ringFX(tx, ty, 0xffc860, spec.aoeR * 0.65, 0.45);
      LP_VFX.meteorImpact(tx, ty, spec.aoeR);
      LP_AUDIO.fire(1, true);
      flashLight(tx, ty, 0xff6a20, 65, 0.5);
      shake = Math.max(shake, 0.42); sfx("explode", 1); sfx("fire", 0.9);
      for (const o of monsters.slice()) {
        if (!o.dead && Math.hypot(o.x - tx, o.y - ty) <= spec.aoeR + (o.r || 0.3)) {
          dealSkillDamage(o, spec, 1, { s: stats(), isTriggered: m.isTriggered });
        }
      }
      // 留下燃烧地面
      spawnGroundZone(tx, ty, spec.aoeR * 0.75, "fire", 4 * spec.durMul, spec.rawPerHit * 0.35 * 2, spec);
      if (m.warnRing.parent) m.warnRing.parent.remove(m.warnRing);
      m.warnRing.geometry.dispose(); m.warnRing.material.dispose();
      if (m.rock.parent) m.rock.parent.remove(m.rock);
      m.rock.geometry.dispose(); m.rock.material.dispose();
      delayedFalls.splice(i, 1);
    }
  }
}

const groundMatCache = {};
function spawnGroundZone(tx, ty, r, type, life, dps, spec, isTrail = false) {
  // 上限 22 个地面区域，超出时移除最早的
  grounds = grounds.filter(g => g.t < g.life);
  while (grounds.length >= 22) {
    const old = grounds.shift();
    if (old.mesh.parent) old.mesh.parent.remove(old.mesh);
    old.mesh.geometry.dispose(); old.mesh.material.dispose();
  }
  if (tx === undefined || isNaN(tx) || ty === undefined || isNaN(ty)) return;
  const color = type === "poison" ? 0x88e838 : 0xff6a24;
  if (!groundMatCache[type]) {
    // 柔和径向渐变地面贴图（画布生成一次复用）
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d");
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    const rgb = type === "poison" ? "150,255,70" : "255,120,40";
    gr.addColorStop(0, `rgba(${rgb},0.52)`); gr.addColorStop(0.55, `rgba(${rgb},0.32)`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    groundMatCache[type] = new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(r * 2.1, r * 2.1), groundMatCache[type].clone());
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(wx(tx), 0.06 + Math.random() * 0.02, wz(ty));
  scene.add(mesh);
  grounds.push({ x: tx, y: ty, r, type, dps, t: 0, life, tickT: 0.1, fxT: 0, spec, mesh, isTrail });
}
function updateGrounds(dt) {
  for (let i = grounds.length - 1; i >= 0; i--) {
    const g = grounds[i];
    g.t += dt; g.tickT -= dt; g.fxT -= dt;
    if (g.t >= g.life) {
      if (g.mesh.parent) g.mesh.parent.remove(g.mesh);
      g.mesh.geometry.dispose(); g.mesh.material.dispose();
      grounds.splice(i, 1); continue;
    }
    const fade = Math.min(1, (g.life - g.t) / 0.8);
    g.mesh.material.opacity = fade * (0.8 + 0.2 * Math.sin(g.t * 6));
    if (g.fxT <= 0) { g.fxT = 0.07; LP_VFX.groundTick(g, dt); }
    if (g.tickT <= 0) {
      g.tickT = 0.5;
      const s = stats();
      for (const m of monsters.slice()) {
        if (m.dead) continue;
        if (Math.hypot(m.x - g.x, m.y - g.y) <= g.r + (m.r || 0.2)) {
          const spec = g.spec || { tags: [g.type === "poison" ? "poison" : "fire"], critChance: 0, critMult: s.critMult, addFire: 0, addCold: 0, durMul: s.cls === "witch" ? 1.4 : 1, rawPerHit: g.dps };
          if (g.type === "poison") {
            applyDot(m, "poison", g.dps * 0.55, 3 * (spec.durMul || 1), "#9dff57");
          } else if (!g.isTrail) {
            applyDot(m, "burn", g.dps * 0.5, 2.5 * (spec.durMul || 1), "#ff8a38");
          }
          dealSkillDamage(m, spec, 1, { canCrit: false, isDot: true, s });
        }
      }
    }
  }
}

/* ---------------- 幽魂召唤物（使用精细 Soldier 骨骼 GLB 染色灵体化） ---------------- */
function spawnMinionAt(x, y, dmgMul, life) {
    const wrap = makeLPInstance("skel_minion", { ghost: true, height: 1.82, shadow: false });
    if (!wrap) return null;
    wrap.userData.parts = {};
  wrap.position.set(wx(x), 0, wz(y));
  scene.add(wrap);
  const mn = {
    x, y, face: R(0, 6.28), life, maxLife: life, mesh: wrap, dmgMul,
    hp: 100, maxhp: 100, atkT: 0.4, atkAnim: 0, animT: R(0, 5), moving: false, target: null, dead: false
  };
  minions.push(mn);
  buildHitStats.summonsCreated++;
  return mn;
}
function updateMinions(dt) {
  buildFxT += dt;
  for (let i = minions.length - 1; i >= 0; i--) {
    const mn = minions[i];
    mn.life -= dt; mn.atkT -= dt; mn.atkAnim = Math.max(0, mn.atkAnim - dt * 3);
    if (mn.life <= 0 || mn.dead) {
      ringFX(mn.x, mn.y, 0x6ad8ff, 1.6, 0.35);
      spawnBurst(mn.x, mn.y, 0x6ad8ff, 14, 2);
      disposeObj3D(mn.mesh);
      minions.splice(i, 1);
      continue;
    }
    // 找最近怪（优先玩家目标附近 12 格内）
    let best = null, bd = 13;
    for (const m of monsters) {
      if (m.dead) continue;
      const d = dist(m, mn);
      if (d < bd) { bd = d; best = m; }
    }
    mn.moving = false;
    if (best) {
      mn.target = best;
      if (bd > 1.45) {
        const spd = 4.6;
        moveToward(mn, best.x, best.y, spd * dt);
        // 与怪重叠分离
        const pushX = mn.x, pushY = mn.y;
        if (!walkable(Math.floor(pushX), Math.floor(pushY))) { mn.x -= Math.cos(mn.face) * spd * dt; mn.y -= Math.sin(mn.face) * spd * dt; }
        mn.moving = true;
      } else {
        mn.face = Math.atan2(best.y - mn.y, best.x - mn.x);
        if (mn.atkT <= 0) {
          mn.atkT = 1.05; mn.atkAnim = 1;
          const s = stats();
          const mspec = { tags: ["phys", "minion"], critChance: s.crit * 0.6, critMult: s.critMult, addFire: equippedHasAura("aura_anger") ? 0.2 : 0, addCold: 0, durMul: 1, rawPerHit: s.dmg * 1.15 * mn.dmgMul };
          dealSkillDamage(best, mspec, 1, { s, lsScale: 0 });
          buildHitStats.minionHits++;
          slashFX(mn.x, mn.y, mn.face, 0x6ad8ff);
          sfx("swing", 0.22);
        }
      }
    } else {
      // 无怪时跟随玩家（离太远瞬移跟上防卡门）
      const dp = dist(mn, player);
      if (dp > 18) { mn.x = player.x + R(-1.5, 1.5); mn.y = player.y + R(-1.5, 1.5); }
      else if (dp > 2.8) { moveToward(mn, player.x, player.y, 4.2 * dt); mn.moving = true; }
    }
    mn.mesh.position.set(wx(mn.x), 0, wz(mn.y));
    orient(mn.mesh, mn.face);
    const Rg = mn.mesh.userData.rig;
    if (Rg) {
      if (mn.atkAnim > 0.85 && !Rg.atkLatch) {
        Rg.atkLatch = true;
        const ck = "1H_Melee_Attack_Slice_Diagonal";
        const dur = Rg.actions[ck] ? Rg.actions[ck].getClip().duration : 0.8;
        lpPlay(mn.mesh, "Slash", 0.07, true, clamp(dur / 0.5, 1, 3), { clipKey: ck, lockRatio: 0.65 });
      } else if (mn.atkAnim <= 0.1) Rg.atkLatch = false;
      if (Rg.lockT <= 0) lpPlay(mn.mesh, mn.moving ? "Run" : "Idle", 0.15, false, mn.moving ? 1.25 : 1);
      lpTickRig(mn.mesh, dt);
    }
    if (Math.random() < dt * 4) spawnTrail(mn.x, mn.y, 0x4ac8ff);
  }
}

/* ---------------- 光环开关与脚下符文法阵 ---------------- */
function ensureAuraVisuals() {
  if (!scene) return;
  if (auraGroup && auraGroup.parent === scene && auraRingMeshes.length === 3) return;
  if (auraGroup && auraGroup.parent) auraGroup.parent.remove(auraGroup);
  auraGroup = new THREE.Group();
  const configs = [
    { size: 3.0, tile: "circle", color: 0xff6828, op: 0.36 },
    { size: 3.68, tile: "twirl2", color: 0x6affd8, op: 0.34 },
    { size: 4.3, tile: "magic", color: 0xffe08a, op: 0.3 }
  ];
  auraRingMeshes = configs.map((c, i) => {
    const g = new THREE.Group();
    const m = makeTileMesh(c.tile, c.size, c.color, c.op, true);
    g.add(m);
    g.position.y = 0.06 + i * 0.015;
    g.visible = false;
    auraGroup.add(g);
    return g;
  });
  scene.add(auraGroup);
}

function toggleAuraSlot(slotIdx) {
  normalizeLight(player);
  const sl = player.slots[slotIdx];
  const sk = sl && sl.skill ? SKILL_MAP[sl.skill] : null;
  if (!sk || !sk.tags.includes("aura")) return false;
  if (sl.on) {
    sl.on = false;
    sfx("buff", 0.5);
    log("关闭了 <span style='color:" + sk.color + "'>" + sk.name + "</span>");
  } else {
    // 预览开启后的保留量
    const wasOn = sl.on; sl.on = true;
    const after = stats();
    const oldRes = stats.resMpPrev || 0;
    sl.on = wasOn;
    const curStats = stats();
    const newResFrac = Math.min(0.92, curStats.resFrac + (sk.reservePct / 100) * (1 - curStats.resEff / 100));
    if (newResFrac > 0.92) { addFloater(player.x, player.y - 0.6, "法力保留已达上限！", "#ff8a6a", 14); return false; }
    sl.on = true;
    const ns = stats();
    player.mp = Math.min(player.mp, ns.usableMp);
    ringFX(player.x, player.y, sk.hex, 4, 0.6);
    spawnBurst(player.x, player.y, sk.hex, 24, 2.5);
    sfx("level", 0.5);
    addFloater(player.x, player.y - 0.6, sk.name + " · 开启", sk.color, 14);
    log("<span style='color:" + sk.color + "'>" + sk.name + "</span> 已开启（保留法力，当前可用蓝 " + ns.usableMp + "/" + ns.maxmp + "）");
  }
  buildSkillBar();
  if ($("buildPanel") && $("buildPanel").style.display === "block") renderBuildPanel();
  return true;
}
function updateAurasAndRegen(dt) {
  ensureAuraVisuals();
  if (!auraGroup) return;
  auraGroup.position.set(wx(player.x), 0, wz(player.y));
  const showAura = (tag) => { // 按开启的光环类型显示对应颜色法阵
    if (!player.slots) return -1;
    for (let i = 0; i < player.slots.length; i++) {
      const sl = player.slots[i];
      if (sl && sl.on && sl.skill === tag) return i;
    }
    return -1;
  };
  const aAnger = showAura("aura_anger"), aHaste = showAura("aura_haste"), aPurity = showAura("aura_purity");
  const vis = [aAnger >= 0, aHaste >= 0, aPurity >= 0];
  auraRingMeshes.forEach((g, i) => {
    g.visible = vis[i] && gameState === "play";
    if (g.visible) {
      g.rotation.y += (i % 2 === 0 ? 1 : -1) * dt * (0.7 + i * 0.25);
      const s = 1 + Math.sin(buildFxT * 3 + i) * 0.04;
      g.scale.set(s, 1, s);
    }
  });
  // 能量护盾充能：2.5 秒未受伤后以 22%/s 速率回复；坚定光环与不朽者每秒回血
  const s = stats();
  player.esDelay = Math.max(0, (player.esDelay || 0) - dt);
  if (player.esDelay <= 0 && s.es > 0 && player.shield < s.es) {
    const rateMul = s.cls === "templar" ? 1.5 : 1;
    player.shield = Math.min(s.es, (player.shield || 0) + s.es * 0.22 * rateMul * dt);
  }
  if (player.shield > s.es) player.shield = s.es;
  if (equippedHasAura("aura_purity")) player.hp = Math.min(s.maxhp, player.hp + s.maxhp * 0.01 * dt);
  if (s.legKeys.has("immortal")) player.hp = Math.min(s.maxhp, player.hp + s.maxhp * 0.008 * dt);
  // 狂暴/嗜血狂徒流血（最多到 1 血，不自杀）
  if (s.T.ks_bloodthirst) {
    const drain = s.maxhp * 0.01 * dt;
    if (player.hp - drain > 1) player.hp -= drain;
  }
  if (player.fateT > 0) { player.fateT -= dt; if (player.fateT <= 0) player.fateStacks = 0; }
  if (player.cheatDeathT > 0) player.cheatDeathT -= dt;
  // 命运织者/光环保留后的蓝量回复上限收敛到可用法力
  if (player.mp > s.usableMp) player.mp = s.usableMp;
}

/* ---------------- 受伤管线（闪避 / 能量护盾吸收 / 减伤 / 凤凰免死 / CWDT 累计） ---------------- */
function hurtPlayerBuildImpl(dmg, src) {
  if (player.dead || gameState !== "play") return;
  const s = stats();
  if (s.T && s.T.fnBlock) {
    if (!player._fnBlockInit) { player._fnBlockInit = true; player.blockCharges = 1; player.blockRechargeT = 4; }
    if ((player.blockCharges || 0) > 0) {
      player.blockCharges--;
      ringFX(player.x, player.y, 0xffe08a, 2.2, 0.4);
      addFloater(player.x, player.y - 0.5, "圣光格挡!", "#ffe08a", 16);
      buildHitStats.fnBlockProcs = (buildHitStats.fnBlockProcs || 0) + 1;
      return;
    }
  }
  // 1. 游侠/装备闪避（闪避不受伤害也不累计 CWDT，符合 PoE）
  if (s.dodge > 0 && Math.random() * 100 < s.dodge) {
    addFloater(player.x, player.y - 0.4, "闪避", "#7affc8", 14);
    return;
  }
  // 2. 基础护甲减伤（保留原版公式）
  let finalDmg = dmg * 100 / (100 + s.armor * 1.6) * R(0.85, 1.15);
  // 3. 低血减伤（殉道者的誓约）
  if (s.legKeys.has("martyr") && player.hp / s.maxhp < 0.5) finalDmg *= 0.75;
  finalDmg = Math.max(1, finalDmg);
  const incoming = finalDmg;

  // 4. 凤凰不死免疫
  if (incoming >= player.hp && s.legKeys.has("phoenix") && (player.cheatDeathT || 0) <= 0) {
    player.cheatDeathT = 60;
    player.shield = s.es;
    player.hp = Math.max(1, s.maxhp * 0.35);
    player.esDelay = 0;
    buildHitStats.legendProcs++;
    ringFX(player.x, player.y, 0xff7a20, 5, 0.8);
    spawnBurst(player.x, player.y, 0xffb040, 50, 4);
    addFloater(player.x, player.y - 0.8, "不死鸟涅槃！", "#ffb040", 22);
    log("<span style='color:#ffb040'>不死鸟羽冠燃起烈焰，你从致命伤中涅槃重生！</span>", true);
    for (const m of monsters.slice()) {
      if (!m.dead && dist(m, player) < 5) damageMonster(m, Math.round(s.dmg * 2.5), true, "#ffb040");
    }
    sfx("level");
    return;
  }

  player.esDelay = (s.T && s.T.fnEsSteady) ? 0 : 2.5;
  // 5. 能量护盾优先吸收
  let hpLoss = incoming;
  if (player.shield > 0) {
    const absorbed = Math.min(player.shield, incoming);
    player.shield -= absorbed;
    hpLoss = incoming - absorbed;
    if (absorbed > 0 && floaters.length < 40) addFloater(player.x, player.y + 0.3, "-" + Math.round(absorbed) + " 盾", "#6ad8ff", 12);
  }
  player.hp -= hpLoss;
  player.hurtT = 0.3; shake = Math.max(shake, 0.2); sfx("hurt");
  $("hurtFlash").style.opacity = hpLoss > 0 ? 0.85 : 0.28;
  spawnBurst(player.x, player.y, 0xa02020, 10, 2);
  if (hpLoss > 0 && floaters.length < 40) addFloater(player.x, player.y, "-" + Math.max(1, Math.round(hpLoss)), "#ff5040", 16);
  log("受到 " + (src || "敌人") + " 攻击 -" + Math.round(incoming));
  if (s.T && s.T.fnThorns && (player.thornsIcd || 0) <= 0) {
    player.thornsIcd = 0.8;
    castChainLightningAt(player.x, player.y, s.dmg * 0.9, 3, 0.85, s, false, null, true, true);
    buildHitStats.fnThornsProcs = (buildHitStats.fnThornsProcs || 0) + 1;
  }

  // 6. 受伤时释放（CWDT）：按累计承伤（护盾+生命合计 incoming）达最大生命 12% 触发一次
  player.cwdtAcc = (player.cwdtAcc || 0) + incoming;
  const threshold = s.maxhp * 0.12;
  if (player.cwdtAcc >= threshold) {
    player.cwdtAcc = player.cwdtAcc % threshold; // 保留余数连续累计
    triggerCWDT(s);
  }

  if (player.hp <= 0) {
    player.hp = 0; player.dead = true; player.moving = false; sfx("die");
    setTimeout(() => {
      if (player.dead) {
        $("deathScreen").style.display = "flex";
        $("deathInfo").textContent = "你在第 " + depth + " 层被 " + (src || "深渊") + " 击杀 · 本次远征击杀 " + player.kills + " 只魔物";
      }
    }, 900);
  }
}

/* ---------------- CoC / CWDT 自动触发 ---------------- */
function triggerCoC(s) {
  if (!s) s = stats();
  let fired = false;
  for (let i = 0; i < 8; i++) {
    const sl = player.slots[i];
    if (!sl || !sl.skill || sl.sup.indexOf("coc") < 0) continue;
    const key = "coc_" + i;
    const icd = 0.55 * s.cocIcdMul;
    if ((cocIcd[key] || 0) > 0) continue;
    cocIcd[key] = icd;
    // 朝鼠标或周围最近怪位置触发（忽略该槽手动 CD，但触发后重置该槽手动 CD 一小段时间）
    const nearest = nearestMonsterInRange(14);
    const opts = { free: true, isTriggered: true, isEcho: false };
    if (aimWorld) { opts.tx = aimWorld.x; opts.ty = aimWorld.y; }
    else if (nearest) { opts.tx = nearest.x; opts.ty = nearest.y; }
    const spec = calcSkillSpec(i, opts);
    if (!spec) continue;
    executeSkillEffect(spec, opts);
    buildHitStats.cocTriggers++;
    fired = true;
  }
  return fired;
}
function triggerCWDT(s) {
  if (!s) s = stats();
  for (let i = 0; i < 8; i++) {
    const sl = player.slots[i];
    if (!sl || !sl.skill || sl.sup.indexOf("cwdt") < 0) continue;
    const key = "cwdt_" + i;
    if ((cwdtIcd[key] || 0) > 0) continue;
    cwdtIcd[key] = 0.7 * (1 - s.cdr / 100);
    const spec = calcSkillSpec(i, { free: true, isTriggered: true });
    if (!spec) continue;
    executeSkillEffect(spec, { free: true, isTriggered: true, tx: player.x, ty: player.y });
    buildHitStats.cwdtTriggers++;
  }
}
function nearestMonsterInRange(r) {
  let best = null, bd = r || 10;
  for (const m of monsters) { if (m.dead) continue; const d = dist(m, player); if (d < bd) { bd = d; best = m; } }
  return best;
}

/* ---------------- 击杀回调（处刑者回血 / 嗜血指环 / 灵魂容器召唤） ---------------- */
function onBuildMonsterKilled(m) {
  const s = stats();
  if (s.cls === "slayer") player.hp = Math.min(s.maxhp, player.hp + s.maxhp * 0.03);
  if (s.legKeys.has("bloodring")) player.hp = Math.min(s.maxhp, player.hp + s.maxhp * 0.02);
  if (s.legKeys.has("souls") && Math.random() < 0.25) {
    const curCount = minions.filter(x => !x.dead && x.life > 0).length;
    if (curCount < 4 + s.extraMinions + 2) {
      const mn = spawnMinionAt(m.x, m.y, s.minionMul * 1.2, 18);
      if (mn) { buildHitStats.legendProcs++; ringFX(m.x, m.y, 0x6ad8ff, 2, 0.4); }
    }
  }
  if (s.T && s.T.fnKillNova && player && !player._killNovaLock) {
    player._killNovaLock = true;
    try {
      ringFX(m.x, m.y, 0x7ad8ff, 2.6, 0.4);
      for (const o of monsters.slice()) {
        if (o.dead || o === m) continue;
        if (Math.hypot(o.x - m.x, o.y - m.y) <= 2.6 + (o.r || 0.3)) {
          o.slowT = Math.max(o.slowT || 0, 2);
          damageMonster(o, Math.round(s.dmg * 0.8), false, "#7ad8ff");
        }
      }
      buildHitStats.fnKillNovaProcs = (buildHitStats.fnKillNovaProcs || 0) + 1;
    } finally { player._killNovaLock = false; }
  }
  if (s.T && s.T.fnCritMinion && m._lastHitCrit && (player.critMinionIcd || 0) <= 0) {
    const curCount = minions.filter(x => !x.dead && x.life > 0).length;
    if (curCount < 4 + s.extraMinions) {
      const mn = spawnMinionAt(m.x, m.y, s.minionMul * 0.9, 16);
      if (mn) { player.critMinionIcd = 1.2; ringFX(m.x, m.y, 0x6ad8ff, 2, 0.4); buildHitStats.fnCritMinionProcs = (buildHitStats.fnCritMinionProcs || 0) + 1; }
    }
  }
}

/* ---------------- 持续按键连发 / 定时器 / 召唤与领域更新（挂在主 update） ---------------- */
function updateBuildCombat(dt) {
  // 冷却与 ICD 计时
  for (let i = 0; i < 8; i++) if (player.cds[i] > 0) player.cds[i] = Math.max(0, player.cds[i] - dt);
  for (const k in cocIcd) if (cocIcd[k] > 0) cocIcd[k] = Math.max(0, cocIcd[k] - dt);
  for (const k in cwdtIcd) if (cwdtIcd[k] > 0) cwdtIcd[k] = Math.max(0, cwdtIcd[k] - dt);

  updateMeteors(dt);
  updateGrounds(dt);
  updateMonsterDots(dt);
  updateMinions(dt);
  updateAurasAndRegen(dt);
  if (player.thornsIcd > 0) player.thornsIcd = Math.max(0, player.thornsIcd - dt);
  if (player.critMinionIcd > 0) player.critMinionIcd = Math.max(0, player.critMinionIcd - dt);
  if (player.moveFireT > 0) player.moveFireT = Math.max(0, player.moveFireT - dt);
  const _ps = stats();
  if (player.moving) player.stillT = 0; else player.stillT = (player.stillT || 0) + dt;
  if (_ps.T && _ps.T.fnBlock) {
    if (!player._fnBlockInit) { player._fnBlockInit = true; player.blockCharges = 1; player.blockRechargeT = 4; }
    if ((player.blockCharges || 0) < 2) {
      player.blockRechargeT = (player.blockRechargeT || 4) - dt;
      if (player.blockRechargeT <= 0) { player.blockCharges = (player.blockCharges || 0) + 1; player.blockRechargeT = 4; }
    }
  }
  if (_ps.T && _ps.T.fnLowlifeRage && player.hp > 0 && player.hp < _ps.maxhp * 0.4) {
    player.hp = Math.min(_ps.maxhp, player.hp + _ps.maxhp * 0.015 * dt);
  }
  if (_ps.T && _ps.T.fnMoveFire && player.moving && (player.moveFireT || 0) <= 0 && !player.dead) {
    player.moveFireT = 0.28;
    spawnGroundZone(player.x, player.y, 1.5, "fire", 1.8, _ps.dmg * 0.55, { aoeR: 1.5, tags: ["fire", "ground"], critChance: 0, critMult: _ps.critMult, addFire: 0, addCold: 0, durMul: 1, rawPerHit: _ps.dmg * 0.55, chains: 0, pierce: 0, castRange: 1 }, true);
  }

  // 法术回响延迟队列
  for (let i = pendingCasts.length - 1; i >= 0; i--) {
    const p = pendingCasts[i];
    p.t -= dt;
    if (p.t <= 0) {
      pendingCasts.splice(i, 1);
      if (gameState === "play" && !player.dead) {
        const spec = calcSkillSpec(p.slotIdx, { free: true, isTriggered: false });
        if (spec) {
          executeSkillEffect(spec, { free: true, tx: p.tx, ty: p.ty, isEcho: true });
          buildHitStats.echoCasts++;
        }
      }
    }
  }

  // 短命特效（闪电束等）
  for (let i = transientFX.length - 1; i >= 0; i--) {
    const f = transientFX[i];
    f.t += dt;
    const k = f.t / f.life;
    if (k >= 1) {
      if (f.mesh.parent) f.mesh.parent.remove(f.mesh);
      if (f.mesh.traverse) f.mesh.traverse(o => { if (o.geometry) o.geometry.dispose(); });
      if (f.mats) f.mats.forEach(m => m.dispose());
      transientFX.splice(i, 1);
    } else if (f.update) f.update(k);
  }

  // 按住连发：键盘按住或鼠标按住（在 Build 面板或改键监听打开时不自动放技能）
  if (!anyBuildBlocking() && !player.dead) {
    for (const code of heldInputs) {
      const action = player.binds ? player.binds[code] : undefined;
      if (typeof action === "number") {
        const sl = player.slots && player.slots[action];
        const sk = sl && sl.skill ? SKILL_MAP[sl.skill] : null;
        if (sk && sk.tags.includes("aura")) continue; // 光环为开关型，不参与按住连发
        castSlot(action, { held: true });
      }
    }
  }

  // 持续按住“移动/普攻”输入：朝鼠标方向平滑寻路，按住 Shift 时原地攻击
  let moveHeld = false;
  for (const code of heldInputs) { if (player.binds && player.binds[code] === "move") { moveHeld = true; break; } }
  if (moveHeld && !anyBuildBlocking() && !player.dead) {
    handleMoveHold(dt);
  }
}

/* ---------------- 移动 / 普攻绑定行为（左键点地、点怪、按住连走、Shift 原地攻击） ---------------- */
let moveHoldRepathT = 0;
function findMonsterNearPoint(wxPt, wyPt, rad = 0.9) {
  let best = null, bd = rad;
  for (const m of monsters) {
    if (m.dead) continue;
    const d = Math.hypot(m.x - wxPt, m.y - wyPt);
    if (d < bd) { bd = d; best = m; }
  }
  return best;
}
function tryBasicAttackOrMoveAtGround(wxPt, wyPt, isHold = false, mouseNdc = null) {
  if (player.dead || gameState !== "play") return;
  const s = stats();
  const shiftHeld = heldInputs.has("ShiftLeft") || heldInputs.has("ShiftRight");
  // 若点击位置有怪物（射线拾取或地面点附近），设为普攻目标并追击
  const mob = findMonsterNearPoint(wxPt, wyPt, 0.95);
  if (shiftHeld) {
    // Shift 原地攻击：不走位，朝鼠标方向攻击射程内敌人
    player.path = []; player.face = Math.atan2(wyPt - player.y, wxPt - player.x);
    const _br = basicAttackRange();
    let best = mob || nearestMonsterInRange(_br);
    if (best && dist(best, player) < _br && player.atkT <= 0) playerAttack(best);
    return;
  }
  if (mob) {
    player.target = mob; player.path = [];
    if (dist(mob, player) < basicAttackRange() && player.atkT <= 0) playerAttack(mob);
    return;
  }
  // 如果鼠标直接悬停在怪身上（射线拾取），即使离点 1 格外也锁定它
  if (mouseNdc) {
    const hitM = pickMobAtNdc(mouseNdc.nx, mouseNdc.ny);
    if (hitM) { player.target = hitM; player.path = []; return; }
  }
  player.target = null;
  // 若目标格不可走（点到了墙边），朝该方向取最近可达点
  let gx = wxPt, gy = wyPt;
  if (!walkable(Math.floor(gx), Math.floor(gy))) {
    for (let r = 0.4; r <= 2.0; r += 0.4) {
      let found = false;
      for (let k = 0; k < 8; k++) {
        const a = k / 8 * Math.PI * 2;
        const nx = wxPt + Math.cos(a) * r, ny = wyPt + Math.sin(a) * r;
        if (walkable(Math.floor(nx), Math.floor(ny))) { gx = nx; gy = ny; found = true; break; }
      }
      if (found) break;
    }
  }
  const path = findPath(player.x, player.y, gx, gy);
  if (path.length) { player.path = smoothPath(player.x, player.y, path); }
  else if (walkable(Math.floor(gx), Math.floor(gy))) { player.path = [{ x: gx, y: gy }]; }
}
function handleMoveHold(dt) {
  moveHoldRepathT -= dt;
  const shiftHeld = heldInputs.has("ShiftLeft") || heldInputs.has("ShiftRight");
  if (aimWorld) {
    if (shiftHeld) {
      if (moveHoldRepathT <= 0) { moveHoldRepathT = 0.2; tryBasicAttackOrMoveAtGround(aimWorld.x, aimWorld.y, true); }
      return;
    }
    // 离光标足够近时停下，避免绕圈抖动
    if (Math.hypot(aimWorld.x - player.x, aimWorld.y - player.y) < 0.7) {
      if (player.target && !player.target.dead && dist(player.target, player) < basicAttackRange() && player.atkT <= 0) playerAttack(player.target);
      return;
    }
    if (moveHoldRepathT <= 0) {
      moveHoldRepathT = 0.28;
      tryBasicAttackOrMoveAtGround(aimWorld.x, aimWorld.y, true);
    }
  }
}
function pickMobAtNdc(nx, ny) {
  if (!camera) return null;
  try {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
    let best = null, bd = Infinity;
    for (const m of monsters) {
      if (m.dead || !m.mesh) continue;
      // 以怪身体中心做球体相交近似（更宽松，好点到模型身上任何部位）
      const c = new THREE.Vector3(m.mesh.position.x, m.mesh.position.y + (m.boss ? 1.4 : 1.0), m.mesh.position.z);
      const d = ray.ray.distanceToPoint(c);
      if (d < (m.boss ? 1.3 : 0.85)) {
        const along = c.distanceTo(camera.position);
        if (along < bd) { bd = along; best = m; }
      }
    }
    return best;
  } catch (e) { return null; }
}

function onStartGameBuild(fresh) {
  if (fresh) {
    clearMinionsAndGrounds();
    heldInputs.clear();
    applyFreshStartBuildState();
    recalc(true);
    log("欢迎来到星辉秘境：左键移动/普攻（持弓·魔杖为远程普攻），Q 药水。按 <b style='color:#ffd86a'>I</b> 打开装备台，把背包里的技能石镶进装备孔即可学会技能；按 <b style='color:#ffd86a'>K</b> 打开技能/星盘构筑。");
  } else {
    clearMinionsAndGrounds();
    heldInputs.clear();
  }
  normalizeBuildState(player);
  for (const k in cocIcd) delete cocIcd[k];
  for (const k in cwdtIcd) delete cwdtIcd[k];
  // 初始按当前光环状态同步保留蓝
  const s = stats();
  player.mp = Math.min(player.mp, s.usableMp);
  if (player.shield > s.es) player.shield = s.es;
  buildSkillBar();
}
function clearMinionsAndGrounds() {
  for (const mn of minions) disposeObj3D(mn.mesh);
  minions = [];
  for (const g of grounds) { if (g.mesh.parent) g.mesh.parent.remove(g.mesh); g.mesh.geometry.dispose(); g.mesh.material.dispose(); }
  grounds = [];
  for (const m of delayedFalls) {
    if (m.warnRing.parent) m.warnRing.parent.remove(m.warnRing);
    if (m.rock.parent) m.rock.parent.remove(m.rock);
  }
  delayedFalls = [];
  pendingCasts = [];
}

function grantLegendForBuild(key, p = player) {
  const L = LEGENDS.find(x => x.key === key);
  if (!L) return false;
  const ilvl = Math.max(1, p.level || 1);
  const scale = 1 + (ilvl - 1) * 0.28;
  const it = { uid: itemUid++, slot: L.slot, rar: 3, ilvl, name: L.name, base: L.name, legend: L.name, legTxt: L.leg, legKey: L.key, legMod: L.mod, aff: [] };
  if (L.slot === "weapon") it.dmg = Math.round((8 + ilvl * 2.6) * 1.05);
  else if (L.slot !== "ring" && L.slot !== "amulet") it.armor = Math.round((4 + ilvl * 1.8) * 1.05);
  for (const k in L.mod) {
    if (!AFFIXES[k]) continue;
    it.aff.push({ k, v: Math.max(1, Math.round(L.mod[k] * (0.6 + scale * 0.4))) });
  }
  const old = p.equip[L.slot];
  if (old) {
    if (p.inv.length < 20) p.inv.push(old);
    else spawnDrop({ kind: "item", item: old, x: p.x + 0.4, y: p.y });
  }
  try { if (it.slot === "weapon" && !it.wtype) it.wtype = POE_DATA.inferWeaponType(it.base || it.name); POE_DATA.finalizeGeneratedItem(it, poeDeps()); it.req = {}; } catch (e) {}
  p.equip[L.slot] = it;
  recalc(true);
  if (p.invPanel !== undefined && $("invPanel").style.display === "block") renderInv();
  log("装备了传奇 <span style='color:#e8862a'>" + L.name + "</span>：" + L.leg);
  return true;
}
function grantSkillToSlotBuild(slotIdx, skillId) {
  normalizeLight(player);
  if (!SKILL_MAP[skillId]) return false;
  player._gearDriven = false;
  const sl = player.slots[slotIdx];
  sl.skill = skillId;
  const sk = SKILL_MAP[skillId];
  sl.sup = sl.sup.map((sid, idx) => {
    if (!sid) return null;
    const others = sl.sup.filter((x, j) => j !== idx);
    return canSupport(SUPPORT_MAP[sid], sk, others) === true ? sid : null;
  });
  // 二次校验两个辅助互不重名
  if (sl.sup[0] && sl.sup[0] === sl.sup[1]) sl.sup[1] = null;
  if (!sk.tags.includes("aura")) sl.on = false;
  if (!inputsForAction(slotIdx, player).length && !sk.tags.includes("aura")) {
    const cands = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "KeyE", "KeyF", "KeyT", "KeyG", "KeyZ", "KeyX", "KeyV"];
    for (const k of cands) { if (!RESERVED_BIND_CODES.has(k) && player.binds[k] === undefined && rebindInput(k, slotIdx, player).ok) break; }
  }
  player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps());
  buildSkillBar();
  return true;
}
function equipSupportToSlotBuild(slotIdx, supIdx, supId) {
  normalizeLight(player);
  player._gearDriven = false;
  if (supIdx !== 0 && supIdx !== 1) return { ok: false, why: "辅助孔位错误" };
  if (!supId) { player.slots[slotIdx].sup[supIdx] = null; player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps()); buildSkillBar(); return { ok: true }; }
  const sl = player.slots[slotIdx];
  const sp = SUPPORT_MAP[supId];
  const sk = sl.skill ? SKILL_MAP[sl.skill] : null;
  if (!sk || !sp) return { ok: false, why: "请先在此槽位放入主动技能石" };
  const r = supDefAllowCheck(sp, sk, sl.sup[supIdx === 0 ? 1 : 0]);
  if (r !== true) return { ok: false, why: r };
  sl.sup[supIdx] = supId;
  player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps());
  buildSkillBar();
  return { ok: true };
}
function supDefAllowCheck(sp, sk, otherSupId) {
  const r = sp.allow(sk);
  if (r !== true) return r;
  if (otherSupId && otherSupId === sp.id) return "同一辅助不能重复装在同一技能上";
  return true;
}
function switchPlayerClass(clsId, keepBuild = false) {
  if (!CLASSES[clsId]) return false;
  normalizeBuildState(player);
  player.cls = clsId;
  if (!keepBuild) {
    player.slots = defaultLoadoutForClass(clsId);
    player.binds = defaultBindsForClass(clsId);
    player._gearDriven = false;
    player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps());
  }
  // 清除不再适用的光环开启状态与旧蓝上限
  normalizeBuildState(player);
  recalc(false);
  const s = stats();
  player.mp = Math.min(player.mp, s.usableMp);
  buildSkillBar();
  log("已切换职业为 <span style='color:" + CLASSES[clsId].color + "'>" + CLASSES[clsId].name + " · " + CLASSES[clsId].spec + "</span>");
  return true;
}
function resetTalentsBuild(p = player) {
  p.talentPoints = (p.talentPoints || 0) + (p.talents ? p.talents.length : 0);
  p.talents = [];
  recalc(false);
}
function respecStatsBuild(p = player) {
  const base = { str: 10, dex: 10, vit: 10, int: 10 };
  let refund = 0;
  for (const k of ["str", "dex", "vit", "int"]) {
    if (p[k] > base[k]) { refund += (p[k] - base[k]); p[k] = base[k]; }
  }
  p.points = (p.points || 0) + refund;
  recalc(false);
  return refund;
}
function allocTalentBuild(id) {
  const c = canAllocTalent(id, player);
  if (!c.ok) return c;
  player.talents.push(id);
  player.talentPoints--;
  recalc(false);
  const oldMaxHp = stats().maxhp;
  player.shield = Math.min(player.shield, oldMaxHp ? stats().es : 0);
  return { ok: true };
}
function autoAllocStatsBuild(statKey) {
  if (player.points <= 0) return false;
  player.points--; player[statKey]++; recalc(false);
  return true;
}

function castSkill(i){ if(i===4||i==="potion")return usePotion(); return castSlot(i,{}); }

function aimAngle(){
  if(aimWorld)return Math.atan2(aimWorld.y-player.y,aimWorld.x-player.x);
  let best=null,bd=9;
  for(const m of monsters)if(!m.dead){const d=dist(m,player);if(d<bd){bd=d;best=m;}}
  return best?Math.atan2(best.y-player.y,best.x-player.x):(player.face||0);
}
/* ---------------- 怪物 AI ---------------- */
function updateMonsters(dt){
  for(const m of monsters){
    if(m.dead)continue;
    m.atkT-=dt;m.hitT=Math.max(0,m.hitT-dt);m.slowT=Math.max(0,m.slowT-dt);m.freezeT=Math.max(0,(m.freezeT||0)-dt);
    m.atkAnim=Math.max(0,(m.atkAnim||0)-dt*3);
    // 击退衰减
    if(m.kx||m.ky){
      const nx=m.x+m.kx,ny=m.y+m.ky;
      if(walkable(Math.floor(nx),Math.floor(m.y)))m.x=nx;
      if(walkable(Math.floor(m.x),Math.floor(ny)))m.y=ny;
      m.kx*=.7;m.ky*=.7;if(Math.abs(m.kx)<.005)m.kx=0;if(Math.abs(m.ky)<.005)m.ky=0;
    }
    const d=dist(m,player);
    if(d<8||(m.boss&&d<13))m.aggro=true;
    if(player.dead)m.aggro=false;
    if(!m.aggro)continue;
    const slow=(m.freezeT>0?0:(m.slowT>0?.45:1)),spd=m.spd*slow;
    if(m.ranged){
      if(d>m.range*.8){moveToward(m,player.x,player.y,spd*dt);m.moving=true;}
      else if(d<3){moveToward(m,m.x+(m.x-player.x),m.y+(m.y-player.y),spd*.8*dt);m.moving=true;}
      else m.moving=false;
      if(d<m.range+1&&m.atkT<=0){
        m.atkT=m.atkCd;m.atkAnim=1;
        const a=Math.atan2(player.y-m.y,player.x-m.x);m.face=a;
        const p={x:m.x,y:m.y,dx:Math.cos(a),dy:Math.sin(a),spd:5.5,dmg:m.dmg,friendly:false,color:"#b070ff",life:2.2,r:.18,src:m.name};
        p.mesh=makeProjectileMesh(0xb070ff);scene.add(p.mesh);projectiles.push(p);
        sfx("fire",.5);
      }
    }else{
      if(d>m.range){moveToward(m,player.x,player.y,spd*dt);m.moving=true;}
      else{m.moving=false;
        if(m.atkT<=0){
          m.atkT=m.atkCd;m.atkAnim=1;sfx("swing",.5);
          hurtPlayer(m.dmg*(m.affix==="灼炎"?1.3:1),m.name);
          if(m.boss&&CH(.4)){
            for(let k=0;k<8;k++){const a=k/8*Math.PI*2;
              const p={x:m.x,y:m.y,dx:Math.cos(a),dy:Math.sin(a),spd:4.5,dmg:m.dmg*.7,friendly:false,color:"#ff6030",life:2.4,r:.2,src:m.name};
              p.mesh=makeProjectileMesh(0xff6030);scene.add(p.mesh);projectiles.push(p);}
            sfx("boss");shake=Math.max(shake,.25);
          }
        }}
    }
    if(m.boss){m.phT+=dt;if(m.phT>9&&m.hp<m.maxhp*.7){m.phT=0;
      for(let k=0;k<2;k++)spawnMonster(m.x+R(-2,2),m.y+R(-2,2),depth,false);
      log("<span style='color:#e8862a'>"+m.name+" 召唤了仆从！</span>");}}
  }
  monsters=monsters.filter(m=>!m.dead);
}
function moveToward(e,tx,ty,step){
  const a=Math.atan2(ty-e.y,tx-e.x);
  let ra=a-e.face;while(ra>Math.PI)ra-=Math.PI*2;while(ra<-Math.PI)ra+=Math.PI*2;
  e.face+=ra*.15;
  const nx=e.x+Math.cos(a)*step,ny=e.y+Math.sin(a)*step;
  if(walkable(Math.floor(nx),Math.floor(e.y)))e.x=nx;
  if(walkable(Math.floor(e.x),Math.floor(ny)))e.y=ny;
}

/* ---------------- 掉落 ---------------- */
function spawnDrop(d){
  d.life=(d.kind==="item"&&d.item.rar>=3)?180:(d.kind==="item"?80:38);
  // 地面掉落硬上限 80 件：满额时优先挤掉最老的普通/金币/药水掉落，传奇与稀有黄装保护
  while(drops.length>=80){
    let victimIdx=drops.findIndex(x=>!(x.kind==="item"&&x.item.rar>=3));
    if(victimIdx<0)victimIdx=0;
    const old=drops[victimIdx];
    if(old.nameEl)old.nameEl.remove();
    disposeTransientGroup(old.mesh);
    drops.splice(victimIdx,1);
  }
  d.mesh=makeDropMesh(d);scene.add(d.mesh);drops.push(d);
}
function updateDrops(dt){
  for(const d of drops){
    d.t=(d.t||0)+dt;
    const remain=(d.life||80)-d.t;
    if(remain<=0){
      d.got=true;disposeTransientGroup(d.mesh);
      if(d.nameEl){d.nameEl.remove();d.nameEl=null;}
      continue;
    }
    // 临期最后 5 秒闪烁提醒
    if(d.mesh) d.mesh.visible=remain>5||(Math.floor(d.t*8)%2===0);
    if(d.got)continue;
    if(dist(d,player)<.85){
      // 背包满且为装备时不销毁网格，原逻辑弹开
      if(d.kind==="item"&&player.inv.length>=20){
        log("<span style='color:#ff8a70'>背包已满！</span>");d.x+=.4;d.mesh.position.x=wx(d.x);continue;
      }
      d.got=true;disposeTransientGroup(d.mesh);
      if(d.nameEl){d.nameEl.remove();d.nameEl=null;}
      if(d.kind==="gold"){player.gold+=d.n;sfx("gold");addFloater(player.x,player.y,"+"+d.n+" 金币","#f0d048",13);}
      else if(d.kind==="potion"){player.potions++;sfx("potion");log("拾取了 <span style='color:#ff8a70'>生命药水</span>（Q 使用）");}
      else{
        player.inv.push(d.item);sfx("pickup");
        log("拾取了 <span style='color:"+RARITY[d.item.rar].color+"'>"+d.item.name+"</span>");
        if(d.item.rar>=2)addFloater(player.x,player.y,d.item.name,RARITY[d.item.rar].color,14);
        if($("invPanel").style.display==="block")renderInv();
      }
    }
  }
  drops=drops.filter(d=>!d.got);
}

/* ---------------- 主更新 ---------------- */
function update(dt){
  if(player.dead){updateCorpses(dt);return;}
  player.atkT=Math.max(0,player.atkT-dt);
  player.hurtT=Math.max(0,player.hurtT-dt);
  player.buffT=Math.max(0,player.buffT-dt);
  player.spinT=Math.max(0,(player.spinT||0)-dt);
  player.atkAnim=Math.max(0,(player.atkAnim||0)-dt*3.2);
  player.potionCd=Math.max(0,player.potionCd-dt);
  player.mp=clamp(player.mp+dt*(1.6+stats().int*0.025)*stats().mpRegenMul,0,stats().usableMp);
  const s=stats();
  if (typeof poeAutoTick === "function") poeAutoTick(dt);
  if(player.target){
    const m=player.target;
    if(m.dead)player.target=null;
    else{
      const d=dist(m,player);
      const _br=basicAttackRange(); if(d<=_br){player.path=[];
        if(player.atkT<=0)playerAttack(m);}
      else if(!player.path.length||player.repathT<=0){
        player.path=smoothPath(player.x,player.y,findPath(player.x,player.y,m.x,m.y));player.repathT=.6;}
    }
  }
  player.repathT=(player.repathT||0)-dt;
  player.moving=false;
  const kb=keyboardMoveVec();
  if(kb){
    // WASD / 方向键直控（最高优先级，按下即接管方向并取消自动寻路）
    player.path=[];player.target=null;
    const step=s.spd*dt,vx=kb.x*step,vy=kb.y*step;
    const nx=player.x+vx,ny=player.y+vy;
    if(walkable(Math.floor(nx),Math.floor(player.y)))player.x=nx;
    if(walkable(Math.floor(player.x),Math.floor(ny)))player.y=ny;
    const ta=Math.atan2(vy,vx);
    let ra=ta-player.face;while(ra>Math.PI)ra-=Math.PI*2;while(ra<-Math.PI)ra+=Math.PI*2;
    player.face+=ra*(1-Math.exp(-22*dt));
    player.moving=true;player.stepT+=dt;
    if(player.stepT>.32){player.stepT=0;sfx("walk",.7);}
    reveal();
  }else if(joyOn()){
    // 虚拟摇杆直控（优先级高于寻路）
    player.path=[];player.target=null;
    const len=Math.hypot(joy.dx,joy.dy),dead=.14;
    if(len>dead){
      const sp=Math.min(1,(len-dead)/(1-dead))*s.spd;
      // 摇杆 dx/dy 是屏幕坐标（右/下），按当前相机矩阵换算为地面世界方向（45°斜视角下“推哪走哪”）
      const e=camera.matrixWorld.elements;
      let rx=e[0],rz=e[2];const rl=Math.hypot(rx,rz)||1;rx/=rl;rz/=rl;
      let fx=-e[8],fz=-e[10];const fl=Math.hypot(fx,fz)||1;fx/=fl;fz/=fl;
      const nxr=(rx*joy.dx-fx*joy.dy)/len,nzr=(rz*joy.dx-fz*joy.dy)/len;
      const vx=nxr*sp*dt,vy=nzr*sp*dt;
      const nx=player.x+vx,ny=player.y+vy;
      if(walkable(Math.floor(nx),Math.floor(player.y)))player.x=nx;
      if(walkable(Math.floor(player.x),Math.floor(ny)))player.y=ny;
      const ta=Math.atan2(vy,vx);
      let ra=ta-player.face;while(ra>Math.PI)ra-=Math.PI*2;while(ra<-Math.PI)ra+=Math.PI*2;
      player.face+=ra*(1-Math.exp(-20*dt));
      player.moving=true;player.stepT+=dt;
      if(player.stepT>.32){player.stepT=0;sfx("walk",.7);}
      reveal();
    }
  }else if(player.path.length){
    const node=player.path[0],d=Math.hypot(node.x-player.x,node.y-player.y);
    const step=s.spd*dt;
    if(d<step+.02){player.x=node.x;player.y=node.y;player.path.shift();}
    else{player.x+=(node.x-player.x)/d*step;player.y+=(node.y-player.y)/d*step;}
    const next=player.path[0]||node;
    const ta=Math.atan2(next.y-player.y,next.x-player.x);
    let ra=ta-player.face;while(ra>Math.PI)ra-=Math.PI*2;while(ra<-Math.PI)ra+=Math.PI*2;
    player.face+=ra*(1-Math.exp(-18*dt));
    player.moving=true;player.stepT+=dt;
    if(player.stepT>.32){player.stepT=0;sfx("walk",.7);}
    reveal();
  }
  if(!bossAlive&&Math.hypot(player.x-(stairs.x+.5),player.y-(stairs.y+.5))<.7){
    depth++;genLevel(depth);sfx("step");return;
  }
  updateBuildCombat(dt);updateMonsters(dt);updateProjectiles(dt);updateDrops(dt);
  updateCorpses(dt);
  for(const f of floaters)f.t+=dt;
  floaters=floaters.filter(f=>{if(f.t>=1.1){f.el.remove();return false;}return true;});
  saveT+=dt;if(saveT>8){saveT=0;saveGame();}
}
function updateCorpses(dt){
  for(const c of corpses){
    c.t+=dt;
    if(c.hpBar)c.hpBar.visible=false;
    if(c.mesh.userData.rig){
      const Rg=c.mesh.userData.rig;
      if(!Rg.dead)lpPlay(c.mesh,"Death",0.08,true,1,{force:true});
      lpTickRig(c.mesh,dt);
    }else c.mesh.rotation.x=-Math.min(1,c.t*3)*Math.PI/2*.9;
    if(c.t>1.6)c.mesh.position.y-=dt*1.1;
    if(c.t>2.15){disposeLPInstance(c.mesh);c.gone=true;}
  }
  corpses=corpses.filter(c=>!c.gone);
}
let scene,camera,renderer,composer,bloomPass,clock;
let dungeonGroup=null,playerMesh=null,playerLight,dirLight,stairsMesh,stairsRing,stairsBeam;
let torchLights=[],torchPool=[],flashPool=[],contactPool=[],aimWorld=null,gameState="title",saveT=0,zoom=1;
let _torchSortT=-1e9,_torchSortX=-1e9,_torchSortY=-1e9,_torchNearest=[];
let VW=window.innerWidth,VH=window.innerHeight;
let camYaw=Math.PI/4,camYawTarget=Math.PI/4,camYawCur=Math.PI/4;
{const qy=QS.get("camyaw");if(qy!==null&&isFinite(+qy)){camYaw=camYawTarget=camYawCur=+qy;}}
const cv=$("game");
function initEngine(){
  scene=new THREE.Scene();
  scene.background=new THREE.Color(0x10141b);
  scene.fog=FX.fog?fxState.fog:null;
  camera=new THREE.PerspectiveCamera(40,VW/VH,.1,140);
  renderer=new THREE.WebGLRenderer({canvas:cv,antialias:true,powerPreference:"high-performance"});
  renderer.info.autoReset=false;
  try{
    const _gl=renderer.getContext(),_dbg=_gl.getExtension("WEBGL_debug_renderer_info");
    const _rname=String(_dbg?_gl.getParameter(_dbg.UNMASKED_RENDERER_WEBGL):"");
    window.__glRendererName=_rname;
    const _rl=_rname.toLowerCase();
    window.__softGL=/swiftshader|llvmpipe|software|basic render|llvm/i.test(_rname);
    window.__gpuClass=window.__softGL?"soft":(/nvidia|geforce|rtx|radeon|apple m[0-9]/.test(_rl)?"discrete":/intel|uhd|iris|arc|adreno|mali|powervr|apple gpu/.test(_rl)?"igp":"unknown");
  }catch(_e){window.__softGL=false;window.__gpuClass="unknown";}
  LP_MOBILE.resolveQuality();
  // 各档像素比。像素档按“整倍数最近邻放大”取整：每个游戏像素占整数个设备像素，边缘才干净、不抖
  window.lpEffectivePixelRatio=function(mode){
    mode=LP_MOBILE.TIERS[mode]?mode:"low";
    const _pxq=+(QS.get("pxratio")||0);
    if(_pxq>0.2&&_pxq<=2)return _pxq;
    const dpr=window.devicePixelRatio||1;
    if(window.__softGL)return {pixel:0.34,perf:0.4,low:0.5,standard:0.6,high:0.7}[mode];
    if(mode==="pixel"){
      const devW=Math.max(1,Math.round(VW*dpr)),k=Math.max(1,Math.round(devW/(LP_MOBILE.isMobile?280:480)));
      return Math.max(1,Math.floor(devW/k))/VW;
    }
    if(mode==="high")return Math.min(1.6,Math.max(1.5,dpr)); // 低 dpr 显示器上做 1.5× 超采样，和标准档拉开差距
    if(mode==="standard")return Math.min(1.0,Math.max(0.75,dpr));
    if(mode==="perf")return Math.min(0.6,Math.max(0.4,dpr*0.5));
    return Math.min(1.0,Math.max(0.8,Math.min(1.1,dpr)));
  };
  // 统一绘制路径：有任何启用的后处理就走 composer，否则直连渲染省开销（FX 面板手动开关后也会同步）
  window.lpSyncDrawPath=function(){
    renderer.__directDraw=!FX.bloom&&!FX.ao&&!(window.__lpPixelPass&&window.__lpPixelPass.enabled);
  };
  // 后处理开关 + 像素放大样式，全部按档位配置表驱动
  window.lpApplyLowPostFx=function(mode){
    const t=LP_MOBILE.tier(mode);
    FX.bloom=!!t.bloom;if(fxState.bloomPass)fxState.bloomPass.enabled=FX.bloom;
    FX.ao=!!t.ao&&!LP_MOBILE.isMobile;if(fxState.aoPass)fxState.aoPass.enabled=FX.ao;
    if(window.__lpPixelPass){window.__lpPixelPass.enabled=!!t.pixel;const sz=renderer.getDrawingBufferSize(new THREE.Vector2());window.__lpPixelPass.uniforms.uTexel.value.set(1/Math.max(1,sz.x),1/Math.max(1,sz.y));}
    window.lpSyncDrawPath();
    if(renderer.domElement)renderer.domElement.classList.toggle("lp-pixelated",!!t.pixel);
  };
  renderer.setPixelRatio(window.lpEffectivePixelRatio(LP_MOBILE.qualityMode));
  renderer.setSize(VW,VH);
  renderer.shadowMap.enabled=(LP_MOBILE.qualityMode==='high');
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.toneMapping=FX.aces?THREE.ACESFilmicToneMapping:THREE.LinearToneMapping;
  renderer.toneMappingExposure=1.0;
  // 辅光：冷天光打底（低强度），保留暗部层次，避免整场泛白
  scene.add(new THREE.HemisphereLight(0xa2bce0,0x3a2e24,.6));
  // 主投影光（跟随玩家的暖色顶光）
  dirLight=new THREE.DirectionalLight(0xffd8a0,1.65);
  dirLight.castShadow=(LP_MOBILE.qualityMode==='high');
  dirLight.shadow.mapSize.set(1024,1024);
  const sc=dirLight.shadow.camera;sc.left=-18;sc.right=18;sc.top=18;sc.bottom=-18;sc.far=60;
  dirLight.shadow.bias=-.0015;dirLight.shadow.normalBias=.02;
  scene.add(dirLight);scene.add(dirLight.target);
  // 主辅分离：暖色主光投影，冷色补光只抬起背光面
  const fillLight=new THREE.DirectionalLight(0x6f9fd8,.38);
  scene.userData.fillLight=fillLight;fillLight.position.set(6,8,6);scene.add(fillLight);scene.add(fillLight.target);
  // 玩家随身光
  playerLight=new THREE.PointLight(0xffbf78,7,16,1.8);scene.add(playerLight);
  // 常驻 6 盏火炬光池：永远留在 scene 且 visible=true（仅调 intensity），杜绝 NUM_POINT_LIGHTS 变化导致的着色器重编译，换层零泄漏
  for(let i=0;i<6;i++){const l=new THREE.PointLight(0xff9a48,0,13,1.7);l.position.set(0,-20,0);scene.add(l);torchPool.push({light:l,t:null,target:null,fade:0});}
  // 接触阴影贴片池：补足俯视角下被身体自身遮住的地面暗部
  const cGeo=new THREE.PlaneGeometry(1,1);
  for(let i=0;i<72;i++){
    const cm=new THREE.MeshBasicMaterial({map:contactTex,transparent:true,opacity:0,depthWrite:false,color:0x0a0c10});
    const cp=new THREE.Mesh(cGeo,cm);cp.rotation.x=-Math.PI/2;cp.visible=false;cp.renderOrder=2;scene.add(cp);contactPool.push(cp);
  }
  // 技能闪光池
  for(let i=0;i<3;i++){const l=new THREE.PointLight(0xffffff,0,14,2);scene.add(l);flashPool.push({light:l,t:0,life:1});}
  // 后处理：辉光
  composer=new EffectComposer(renderer);
  const _msaa=+(QS.get("msaa")||0);
  if(_msaa>0){composer.renderTarget1.samples=_msaa;composer.renderTarget2.samples=_msaa;composer.renderTarget1.dispose();composer.renderTarget2.dispose();}
  composer.addPass(new RenderPass(scene,camera));
  // 接触阴影：短半径屏幕空间遮蔽，只压“物体与地面/墙面贴合处”，不做全屏泛暗
  try{
    const ao=new GTAOPass(scene,camera,VW,VH);
    ao.output=GTAOPass.OUTPUT.Default;
    const _aop={radius:+(QS.get("aor")||1.15),samples:+(QS.get("aos")||12),blend:+(QS.get("aob")||.68),thickness:+(QS.get("aot")||1.8),scale:+(QS.get("aoscale")||1.25)};
    if("blendIntensity" in ao)ao.blendIntensity=_aop.blend;
    try{ao.updateGtaoMaterial({radius:_aop.radius,distanceExponent:1,thickness:_aop.thickness,scale:_aop.scale,samples:_aop.samples,distanceFallOff:1,screenSpaceRadius:false});}catch(e){console.warn("GTAO 参数未应用",e);}
    ao.pdMaterial.uniforms.radius.value=6;
    // 1) 替换官方全树 traverse + 2500 项 Map 缓存：跳过骨骼子树与已隐藏分支，只切特效类对象
    const _aoHidden=[];
    const _visitHide=o=>{
      if(!o.visible)return; // 父节点不可见时整棵子树本来就不会被渲染
      if(o.isBone)return;   // 骨骼不参与渲染，子树里也没有 mesh
      const m=o.material;
      if(o.isPoints||o.isLine||o.isSprite||(o.isMesh&&m&&!Array.isArray(m)&&(m.blending===THREE.AdditiveBlending||m.transparent||m.alphaTest>0))){
        _aoHidden.push(o);o.visible=false;return;
      }
      const ch=o.children;for(let i=0;i<ch.length;i++)_visitHide(ch[i]);
    };
    ao.overrideVisibility=function(){_aoHidden.length=0;_visitHide(this.scene);};
    ao.restoreVisibility=function(){for(let i=0;i<_aoHidden.length;i++)_aoHidden[i].visible=true;_aoHidden.length=0;};
    // 2) GTAO 法线预通道不重复生成阴影贴图（主 RenderPass 会正常更新），Default 输出直接原地乘算省去全屏 copy
    const _aoOrigRender=ao.render.bind(ao);
    const _aoOrigOverride=ao.renderOverride.bind(ao);
    ao.renderOverride=function(r,...rest){
      const prev=r.shadowMap.autoUpdate;r.shadowMap.autoUpdate=false;
      try{return _aoOrigOverride(r,...rest);}finally{r.shadowMap.autoUpdate=prev;}
    };
    // 半分辨率 GTAO：三张内部 RT 与 resolution uniform 同步缩放，双线性上采样回全分辨率画面
    let _aoBaseScale=Math.min(1,Math.max(.3,+(QS.get("gtaores")||0.5)||0.5));
    const _fgState={enabled:QS.get("fg")!=="0",cur:_aoBaseScale,base:_aoBaseScale,lastW:VW,lastH:VW,baseRaf:5.56,calibrated:false,lastAdjMs:0,coolUp:0};
    const _aoSetSize=ao.setSize.bind(ao);
    const _applyAoScale=v=>{_fgState.cur=v;const w=Math.max(1,Math.round(_fgState.lastW*v)),h=Math.max(1,Math.round(_fgState.lastH*v));_aoSetSize(w,h);};
    ao.setSize=function(w,h){_fgState.lastW=w;_fgState.lastH=h;_applyAoScale(_fgState.cur);};
    fxState._fg=_fgState;fxState._applyAoScale=_applyAoScale;
    ao.needsSwap=false;
    ao.render=function(renderer,writeBuffer,readBuffer){
      if(this.output===GTAOPass.OUTPUT.Default){
        this.gtaoMaterial.uniforms.cameraNear.value=this.camera.near;
        this.gtaoMaterial.uniforms.cameraFar.value=this.camera.far;
        this.gtaoMaterial.uniforms.cameraProjectionMatrix.value.copy(this.camera.projectionMatrix);
        this.gtaoMaterial.uniforms.cameraProjectionMatrixInverse.value.copy(this.camera.projectionMatrixInverse);
        this.gtaoMaterial.uniforms.cameraWorldMatrix.value.copy(this.camera.matrixWorld);
        this.overrideVisibility();
        this.renderOverride(renderer,this.normalMaterial,this.normalRenderTarget,0x7777ff,1.0);
        this.restoreVisibility();
        this.renderPass(renderer,this.gtaoMaterial,this.gtaoRenderTarget,0xffffff,1.0);
        this.pdMaterial.uniforms.cameraProjectionMatrixInverse.value.copy(this.camera.projectionMatrixInverse);
        this.renderPass(renderer,this.pdMaterial,this.pdRenderTarget,0xffffff,1.0);
        this.blendMaterial.uniforms.intensity.value=this.blendIntensity;
        this.blendMaterial.uniforms.tDiffuse.value=this.pdRenderTarget.texture;
        // 直接乘算回 readBuffer（与先 copy 再乘完全同一混合方程，零额外全屏缓冲拷贝）
        this.renderPass(renderer,this.blendMaterial,readBuffer,undefined,undefined);
      }else{
        _aoOrigRender(renderer,writeBuffer,readBuffer);
      }
    };
    ao.enabled=FX.ao;composer.addPass(ao);fxState.aoPass=ao;
  }catch(e){console.warn("接触阴影不可用，已跳过",e);fxState.aoPass=null;}
  // 只让超过阈值的发光体（火炬/元素核心/传送门）进辉光，阈值抬高以免整体泛光掩盖材质
  bloomPass=new UnrealBloomPass(new THREE.Vector2(VW,VH),.16,.32,.92);
  bloomPass.enabled=FX.bloom;fxState.bloomPass=bloomPass;
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
  // 像素档：低分辨率渲染 → 0.5 像素软采样（吃掉贴图单像素碎噪，保留硬边）→ 色阶量化 + 轻微有序抖动 → CSS 最近邻放大
  window.__lpPixelPass=new ShaderPass({
    uniforms:{tDiffuse:{value:null},uLevels:{value:10},uDither:{value:0.2},uTexel:{value:new THREE.Vector2(1/480,1/270)}},
    vertexShader:"varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
    fragmentShader:[
      "uniform sampler2D tDiffuse;uniform float uLevels;uniform float uDither;uniform vec2 uTexel;varying vec2 vUv;",
      "float bayer2(vec2 a){a=floor(a);return fract(a.x/2.0+a.y*a.y*0.75);}",
      "void main(){",
      "  vec2 o=uTexel*0.5;",
      "  vec3 c=texture2D(tDiffuse,vUv).rgb*0.5;",
      "  c+=texture2D(tDiffuse,vUv+vec2(o.x,o.y)).rgb*0.125;",
      "  c+=texture2D(tDiffuse,vUv+vec2(-o.x,o.y)).rgb*0.125;",
      "  c+=texture2D(tDiffuse,vUv+vec2(o.x,-o.y)).rgb*0.125;",
      "  c+=texture2D(tDiffuse,vUv+vec2(-o.x,-o.y)).rgb*0.125;",
      "  float b=bayer2(0.5*gl_FragCoord.xy)*0.25+bayer2(gl_FragCoord.xy);",
      "  c+=(b-0.47)*uDither/uLevels;",
      "  c=floor(c*uLevels+0.5)/uLevels;",
      "  gl_FragColor=vec4(c,1.0);",
      "}"
    ].join("\n")
  });
  window.__lpPixelPass.enabled=false;
  composer.addPass(window.__lpPixelPass);
  const pmrem=new THREE.PMREMGenerator(renderer);
  scene.environment=pmrem.fromScene(new RoomEnvironment(),0.06).texture;
  scene.environmentIntensity=0.3;
  pmrem.dispose();
  initParticles();initEmbers();LP_VFX.init(scene,wx,wz,LP_MOBILE.qualityMode==="low"?0.68:1.0);
  clock=new THREE.Clock();
}
window.addEventListener("resize",()=>{
  VW=window.innerWidth;VH=window.innerHeight;
  camera.aspect=VW/VH;camera.updateProjectionMatrix();
  if(window.lpEffectivePixelRatio){const pr=window.lpEffectivePixelRatio(LP_MOBILE.qualityMode);renderer.setPixelRatio(pr);if(composer.setPixelRatio)composer.setPixelRatio(pr);}
  renderer.setSize(VW,VH);composer.setSize(VW,VH);
});

/* ---------------- 程序化纹理 ---------------- */
function makeHeight(sz,fn){
  const c=document.createElement("canvas");c.width=c.height=sz;fn(c.getContext("2d"),sz);return c;
}
function makeTex(sz,fn){
  const c=document.createElement("canvas");c.width=c.height=sz;
  fn(c.getContext("2d"),sz);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
  t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=4;return t;
}
let floorTex,wallTex,glowTex,flameTex,contactTex,floorHeight=null,wallHeight=null;
function mulberry32(seed){return function(){seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=(t+Math.imul(t^t>>>7,61|t))^t;return((t^t>>>14)>>>0)/4294967296;};}
// 将 [0,s] 划分为 n 段不重叠区间（总和恒等于 s），保证水平 100% 无缝平铺
function partitionRow(s, n, minW, rng){
  for(let tries=0;tries<80;tries++){
    const cuts=[];for(let k=0;k<n-1;k++)cuts.push(rng()*s);
    cuts.sort((a,b)=>a-b);
    const pts=[0,...cuts,s];let ok=true;const segs=[];
    for(let i=0;i<n;i++){const w=pts[i+1]-pts[i];if(w<minW||w>s-minW){ok=false;break;}segs.push({x:pts[i],w});}
    if(ok)return segs;
  }
  const w=s/n;return Array.from({length:n},(_,i)=>({x:i*w,w}));
}
function buildStoneLayout(s, rows, segChoices, minW, seed){
  const rng=mulberry32(seed),bh=s/rows,out=[];
  for(let r=0;r<rows;r++){
    const n=segChoices[Math.floor(rng()*segChoices.length)];
    for(const sg of partitionRow(s,n,minW,rng)){
      out.push({
        x:sg.x,y:r*bh,w:sg.w,h:bh,gap:5,
        l:120+(rng()-.5)*14, warm:6+(rng()-.5)*9,
        hOff:196+rng()*16, tx:(rng()-.5)*12, ty:(rng()-.5)*12,
        moss:rng()<.2, crack:rng()<.32, rseed:Math.floor(rng()*1e9)
      });
    }
  }
  return out;
}
function paintStoneColor(g, st, idx, isWall){
  const rng=mulberry32(st.rseed),x=st.x+st.gap/2,y=st.y+st.gap/2,w=st.w-st.gap,h=st.h-st.gap;
  const l=Math.round(st.l),wm=st.warm;
  const r=Math.max(0,Math.min(255,Math.round(l+wm*1.1))),gg=Math.max(0,Math.min(255,Math.round(l+wm*.25))),b=Math.max(0,Math.min(255,Math.round(l-wm*.8)));
  g.fillStyle='rgb('+r+','+gg+','+b+')';g.fillRect(x,y,w,h);
  g.save();g.beginPath();g.rect(x,y,w,h);g.clip();
  // 轻微整体倾斜渐变（石面微倾反光）
  const lg=g.createLinearGradient(x,y,x+w*.3,y+h);
  const d1=st.ty>0?5:-5,d2=-d1;
  lg.addColorStop(0,'rgba(255,250,240,'+(Math.abs(d1)/100)+')');lg.addColorStop(1,'rgba(20,18,14,'+(Math.abs(d2)/100)+')');
  g.fillStyle=lg;g.fillRect(x,y,w,h);
  // 大尺度矿物云斑
  for(let k=0;k<7;k++){
    const cx=x+rng()*w,cy=y+rng()*h,br=22+rng()*72;
    const gr=g.createRadialGradient(cx,cy,1,cx,cy,br);
    const dark=rng()<.55;
    gr.addColorStop(0,dark?'rgba(24,21,16,.075)':'rgba(255,244,222,.06)');gr.addColorStop(1,'rgba(0,0,0,0)');
    g.fillStyle=gr;g.beginPath();g.arc(cx,cy,br,0,7);g.fill();
  }
  // 细石纹颗粒（低对比，不成噪点沙地）
  for(let k=0;k<900;k++){
    const px=x+rng()*w,py=y+rng()*h;
    g.fillStyle=rng()<.5?'rgba(22,20,16,.055)':'rgba(255,248,232,.045)';g.fillRect(px,py,1+rng()*1.6,1+rng()*1.4);
  }
  // 细发丝裂纹
  if(st.crack){
    let cx=x+w*(.2+rng()*.6),cy=y;const segs=4+Math.floor(rng()*3);
    g.strokeStyle='rgba(36,32,26,.26)';g.lineWidth=1.2;g.beginPath();g.moveTo(cx,cy);
    for(let k=0;k<segs;k++){cx+=(rng()-.5)*w*.22;cy+=h/(segs+1);g.lineTo(cx,cy);}g.stroke();
  }
  // 极克制暗苔潮气（只在边角，压暗不泛绿）
  if(st.moss){
    const mx=x+(rng()<.5?4:w-4),my=y+(rng()<.5?4:h-4);
    const gr=g.createRadialGradient(mx,my,2,mx,my,26+rng()*26);
    gr.addColorStop(0,'rgba(66,76,46,.13)');gr.addColorStop(1,'rgba(66,76,46,0)');
    g.fillStyle=gr;g.fillRect(x,y,w,h);
  }
  // 软倒角光影（渐变过渡，不画硬亮线，消除瓷砖贴纸感）
  const bw=14;
  const edges=[
    [x,y,x,y+bw,'rgba(255,246,228,.085)','rgba(255,246,228,0)',[x,y,w,bw]],
    [x,y,x+bw,y,'rgba(255,246,228,.075)','rgba(255,246,228,0)',[x,y,bw,h]],
    [x,y+h,x,y+h-bw,'rgba(20,17,12,.11)','rgba(20,17,12,0)',[x,y+h-bw,w,bw]],
    [x+w,y,x+w-bw,y,'rgba(20,17,12,.1)','rgba(20,17,12,0)',[x+w-bw,y,bw,h]]
  ];
  for(const [x0,y0,x1,y1,c0,c1,rect] of edges){const gr=g.createLinearGradient(x0,y0,x1,y1);gr.addColorStop(0,c0);gr.addColorStop(1,c1);g.fillStyle=gr;g.fillRect(...rect);}
  g.restore();
}
function paintStoneHeight(g, st){
  const x=st.x+st.gap/2,y=st.y+st.gap/2,w=st.w-st.gap,h=st.h-st.gap,h0=st.hOff;
  g.fillStyle='rgb('+h0+','+h0+','+h0+')';g.fillRect(x,y,w,h);
  // 柔和枕形穹隆（中心略高）
  const cx=x+w/2,cy=y+h/2,rad=Math.max(w,h)*.62;
  const rg=g.createRadialGradient(cx,cy,2,cx,cy,rad);
  rg.addColorStop(0,'rgba(255,255,255,.09)');rg.addColorStop(1,'rgba(0,0,0,.05)');
  g.fillStyle=rg;g.fillRect(x,y,w,h);
  // 边缘 16px 平滑倒角斜坡进入灰缝
  const bw=16;
  const edges=[
    [x,y,x,y+bw,[x,y,w,bw]],
    [x,y,x+bw,y,[x,y,bw,h]],
    [x,y+h,x,y+h-bw,[x,y+h-bw,w,bw]],
    [x+w,y,x+w-bw,y,[x+w-bw,y,bw,h]]
  ];
  for(const [x0,y0,x1,y1,rect] of edges){
    const gr=g.createLinearGradient(x0,y0,x1,y1);
    gr.addColorStop(0,'rgba(0,0,0,.42)');gr.addColorStop(1,'rgba(0,0,0,0)');
    g.fillStyle=gr;g.fillRect(...rect);
  }
}
function initTextures(){
  const TS=1024;
  floorTex=makeTex(TS,(g,s)=>{
    g.fillStyle='#4c483f';g.fillRect(0,0,s,s);
    const stones=buildStoneLayout(s,4,[2,3],260,7731);
    stones.forEach((st,i)=>paintStoneColor(g,st,i,false));
  });
  floorHeight=makeHeight(TS,(g,s)=>{
    g.fillStyle='#383838';g.fillRect(0,0,s,s);
    // 与颜色使用完全相同种子和布局
    const stones=buildStoneLayout(s,4,[2,3],260,7731);
    stones.forEach(st=>paintStoneHeight(g,st));
  });
  wallTex=makeTex(TS,(g,s)=>{
    g.fillStyle='#48453d';g.fillRect(0,0,s,s);
    const stones=buildStoneLayout(s,8,[2,3],255,4199);
    stones.forEach((st,i)=>paintStoneColor(g,st,i,true));
  });
  wallHeight=makeHeight(TS,(g,s)=>{
    g.fillStyle='#363636';g.fillRect(0,0,s,s);
    const stones=buildStoneLayout(s,8,[2,3],255,4199);
    stones.forEach(st=>paintStoneHeight(g,st));
  });
  glowTex=makeTex(64,(g,s)=>{
    const gr=g.createRadialGradient(s/2,s/2,0,s/2,s/2,s/2);
    gr.addColorStop(0,"#ffffff");gr.addColorStop(.3,"#ffffffb0");gr.addColorStop(.65,"#ffffff38");gr.addColorStop(1,"transparent");
    g.fillStyle=gr;g.fillRect(0,0,s,s);
  });
  flameTex=makeTex(64,(g,s)=>{
    const gr=g.createRadialGradient(s/2,s*.62,2,s/2,s/2,s/2);
    gr.addColorStop(0,"#fff8d0");gr.addColorStop(.3,"#ffb040");gr.addColorStop(.65,"#e05010aa");gr.addColorStop(1,"transparent");
    g.fillStyle=gr;g.fillRect(0,0,s,s);
  });
  contactTex=makeTex(128,(g,s)=>{
    const gr=g.createRadialGradient(s/2,s/2,2,s/2,s/2,s/2);
    gr.addColorStop(0,"rgba(0,0,0,.9)");gr.addColorStop(.42,"rgba(0,0,0,.52)");
    gr.addColorStop(.76,"rgba(0,0,0,.15)");gr.addColorStop(1,"rgba(0,0,0,0)");
    g.fillStyle=gr;g.fillRect(0,0,s,s);
  });
  // 枯草贴图：alpha 裁剪的锥形弯叶，替换原先的纯色亮绿矩形面片（位置数量完全不变）
  grassTex=(()=>{
    const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d');
    const rng=mulberry32(9021),cols=['#5b6244','#6b6848','#4c553b','#78704e','#555e40'];
    for(let i=0;i<22;i++){
      const bx=24+rng()*80,by=124,tx=bx+(rng()-.5)*64,ty=22+rng()*64,mx=(bx+tx)/2+(rng()-.5)*22;
      const w=3.2+rng()*3.5;
      g.fillStyle=cols[i%cols.length];g.beginPath();
      g.moveTo(bx-w,by);g.quadraticCurveTo(mx-w*.4,by-46,tx,ty);g.quadraticCurveTo(mx+w*.4,by-40,bx+w,by);g.closePath();g.fill();
    }
    const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
  })();
}
let grassTex=null;
/* ---- 由同一张石材图派生法线图与粗糙度图（PBR 三件套，可逐项关闭） ---- */
function makePBR(srcTex,opt,heightCanvas){
  const cv=(heightCanvas||srcTex.image),s=cv.width,g=cv.getContext("2d");
  const d=g.getImageData(0,0,s,s).data,H=new Float32Array(s*s);
  for(let i=0;i<s*s;i++)H[i]=(d[i*4]*.299+d[i*4+1]*.587+d[i*4+2]*.114)/255;
  // 3×3 环绕平滑：保留砌缝与大块起伏，压掉砖面噪点，避免法线噪成沙地
  const B=new Float32Array(s*s);
  for(let y=0;y<s;y++)for(let x=0;x<s;x++){
    let a=0;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)a+=H[((y+dy+s)%s)*s+((x+dx+s)%s)];
    B[y*s+x]=a/9;
  }
  const nC=document.createElement("canvas");nC.width=nC.height=s;
  const nG=nC.getContext("2d"),nD=nG.createImageData(s,s);
  for(let y=0;y<s;y++)for(let x=0;x<s;x++){
    const l=B[y*s+((x-1+s)%s)],r=B[y*s+((x+1)%s)],u=B[((y-1+s)%s)*s+x],dn=B[((y+1)%s)*s+x];
    let nx=(l-r)*opt.strength,ny=(u-dn)*opt.strength,nz=1;
    const len=Math.hypot(nx,ny,nz),i4=(y*s+x)*4;
    nD.data[i4]=(nx/len*.5+.5)*255;nD.data[i4+1]=(ny/len*.5+.5)*255;nD.data[i4+2]=(nz/len*.5+.5)*255;nD.data[i4+3]=255;
  }
  nG.putImageData(nD,0,0);
  const rC=document.createElement("canvas");rC.width=rC.height=s;
  const rG=rC.getContext("2d"),rD=rG.createImageData(s,s);
  for(let i=0;i<s*s;i++){
    const hx=((i*374761393)>>>0)^(Math.imul(i,668265263)>>>0);const jit=(((hx>>>13)%1024)/1024-.5)*.045;const rough=clamp(opt.rough-(B[i]-.62)*opt.roughVar+jit,.42,.99),v=rough*255,i4=i*4;
    rD.data[i4]=rD.data[i4+1]=rD.data[i4+2]=v;rD.data[i4+3]=255;
  }
  rG.putImageData(rD,0,0);
  const wrap=t=>{t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=8;return t;};
  const normalMap=wrap(new THREE.CanvasTexture(nC));normalMap.colorSpace=THREE.NoColorSpace;
  const roughnessMap=wrap(new THREE.CanvasTexture(rC));roughnessMap.colorSpace=THREE.NoColorSpace;
  return {normalMap,roughnessMap};
}
let floorPBR={normalMap:null,roughnessMap:null},wallPBR={normalMap:null,roughnessMap:null};
function initPBRTextures(){
  try{
    floorPBR=makePBR(floorTex,{strength:3.2,rough:.78,roughVar:.56},floorHeight);
    wallPBR=makePBR(wallTex,{strength:3.6,rough:.8,roughVar:.5},wallHeight);
  }catch(e){console.warn("PBR 贴图生成失败，退回基础材质",e);}
}

/* ---------------- 地牢场景构建 ---------------- */
function clearEntities(){
  for(const m of monsters)if(m.mesh)disposeLPInstance(m.mesh);
  for(const d of drops){if(d.mesh)disposeTransientGroup(d.mesh);if(d.nameEl)d.nameEl.remove();}
  for(const p of projectiles)if(p.mesh)disposeTransientGroup(p.mesh);
  for(const c of corpses)if(c.mesh)disposeLPInstance(c.mesh);
  for(const f of floaters)if(f.el)f.el.remove();
  for(const r of fxRings)if(r.mesh)disposeTransientGroup(r.mesh);
  document.querySelectorAll(".mobName").forEach(e=>e.remove());
  // v12：切层清理地面领域与延迟施法，幽魂召唤物跟随传送到新层玩家身边
  if(typeof grounds!=="undefined"){
    for(const g of grounds){if(g.mesh&&g.mesh.parent)g.mesh.parent.remove(g.mesh);if(g.mesh){g.mesh.geometry.dispose();if(g.mesh.material&&g.mesh.material!==groundMatCache[g.type])g.mesh.material.dispose();}}
    grounds.length=0;
  }
  if(typeof delayedFalls!=="undefined"){
    for(const m of delayedFalls){if(m.warnRing)disposeTransientGroup(m.warnRing);if(m.rock&&m.rock.parent)m.rock.parent.remove(m.rock);}
    delayedFalls.length=0;
  }
  if(typeof pendingCasts!=="undefined")pendingCasts.length=0;
  if(typeof minions!=="undefined"&&typeof walkable==="function"){
    let idx=0;
    for(const mn of minions){
      const a=(idx++)*1.7+0.6;
      for(let rr=1.2;rr<=4;rr+=0.6){
        const nx=player.x+Math.cos(a)*rr,ny=player.y+Math.sin(a)*rr;
        if(walkable(Math.floor(nx),Math.floor(ny))){mn.x=nx;mn.y=ny;break;}
      }
      if(mn.mesh)mn.mesh.position.set(wx(mn.x),0,wz(mn.y));
    }
  }
}
function buildLPPropsIntoDungeon(){
  // 0) 火盆位置优化：墙角的火盆向房内让出 0.32m 不嵌墙；大房间内四角（原立柱位）补落地火盆
  if(props.pillars&&props.pillars.length){
    for(const p of props.pillars){
      let near=false;for(const t of props.torches){if(Math.hypot(t.x-p.x,t.y-p.y)<1.6){near=true;break;}}
      if(!near&&props.torches.length<84)props.torches.push({x:p.x,y:p.y});
    }
  }
  for(const t of props.torches){
    const gx=Math.floor(t.x),gy=Math.floor(t.y);let dx=0,dy=0;
    if(!walkable(gx-1,gy))dx+=0.32;if(!walkable(gx+1,gy))dx-=0.32;
    if(!walkable(gx,gy-1))dy+=0.32;if(!walkable(gx,gy+1))dy-=0.32;
    t.x=gx+0.5+dx;t.y=gy+0.5+dy;
  }
  const _mBase=new THREE.Matrix4(),_mIn=new THREE.Matrix4(),_mOut=new THREE.Matrix4(),_q=new THREE.Quaternion(),_e=new THREE.Euler(0,0,0,"YXZ"),_p=new THREE.Vector3(),_s=new THREE.Vector3();
  const _tmpD=new THREE.Object3D();
  const placePropGroup=(key,list,shadow=true,colorMul)=>{
    if(!list.length||!LP_ASSETS.loaded)return;
    const info=getPropGeo(key);if(!info)return;
    let mats=info.mats;
    if(colorMul){mats=info.mats.map(m=>{const c=m.clone();if(c.color)c.color.multiply(new THREE.Color(colorMul));c.userData.ownMat=true;return c;});}
    const im=new THREE.InstancedMesh(info.geo,mats,list.length);
    im.userData.sharedGeo=true;im.userData.ownMat=!!colorMul;im.castShadow=shadow&&LP_MOBILE.qualityMode==="high";im.receiveShadow=true;
    const cx=(info.box.min.x+info.box.max.x)*0.5,cz=(info.box.min.z+info.box.max.z)*0.5;
    for(let i=0;i<list.length;i++){
      const pl=list[i],s=Math.max(0.05,pl.h||info.h||1);
      _e.set(0,pl.rotY||0,0,"YXZ");_q.setFromEuler(_e);
      _p.set(wx(pl.x),pl.baseY||0,wz(pl.y));_s.set(s,s,s);
      _mBase.compose(_p,_q,_s);
      _mIn.makeTranslation(-cx,-info.box.min.y,-cz);
      _mOut.multiplyMatrices(_mBase,_mIn);
      im.setMatrixAt(i,_mOut);
    }
    im.instanceMatrix.needsUpdate=true;im.computeBoundingSphere();
    dungeonGroup.add(im);
  };
  // 1) 落地火盆三件套：深铁立柱 + 宽沿火盆碗 + 发光炭火盘（火苗从碗口正中 LP_FIRE_Y 燃起）
  const nT=Math.max(1,props.torches.length);
  const ironMat=new THREE.MeshStandardMaterial({color:0x3a3634,roughness:.58,metalness:.55});
  const bowlMat=new THREE.MeshStandardMaterial({color:0x4e4034,roughness:.5,metalness:.6,side:THREE.DoubleSide});
  const coalMat=new THREE.MeshBasicMaterial({color:0xa8280c});
  const pedIM=new THREE.InstancedMesh(new THREE.CylinderGeometry(.13,.24,1.08,8),ironMat,nT);
  const bowlIM=new THREE.InstancedMesh(new THREE.CylinderGeometry(.42,.18,.3,12),bowlMat,nT);
  const coalIM=new THREE.InstancedMesh(new THREE.CylinderGeometry(.32,.28,.07,12),coalMat,nT);
  for(const im of [pedIM,bowlIM,coalIM]){im.userData.ownMat=true;im.receiveShadow=true;im.castShadow=false;dungeonGroup.add(im);}
  props.torches.forEach((t,i)=>{
    const tx=wx(t.x),tz=wz(t.y);
    _tmpD.rotation.set(0,0,0);_tmpD.scale.set(1,1,1);
    _tmpD.position.set(tx,0.54,tz);_tmpD.updateMatrix();pedIM.setMatrixAt(i,_tmpD.matrix);
    _tmpD.position.set(tx,LP_FIRE_Y-0.19,tz);_tmpD.updateMatrix();bowlIM.setMatrixAt(i,_tmpD.matrix);
    _tmpD.position.set(tx,LP_FIRE_Y-0.05,tz);_tmpD.updateMatrix();coalIM.setMatrixAt(i,_tmpD.matrix);
  });
  for(const im of [pedIM,bowlIM,coalIM]){im.count=props.torches.length;im.instanceMatrix.needsUpdate=true;im.computeBoundingSphere();}

  // 2) 贴墙点缀：暖木色木桶、木箱、金宝箱、碎石与金币（严格贴墙内侧，不摆房间中央）
  const edge=[];
  for(let y=2;y<MH-2;y++)for(let x=2;x<MW-2;x++){
    if(!walkable(x,y))continue;
    const wL=!walkable(x-1,y),wR=!walkable(x+1,y),wU=!walkable(x,y-1),wD=!walkable(x,y+1);
    if(!(wL||wR||wU||wD))continue;
    // 紧邻火盆的位置不摆杂物，保持火盆轮廓干净
    let nearT=false;
    for(const t of props.torches){if(Math.abs(t.x-x)+Math.abs(t.y-y)<=1.2){nearT=true;break;}}
    if(nearT)continue;
    let dx=0,dy=0;if(wL)dx=-1;else if(wR)dx=1;if(wU)dy=-1;else if(wD)dy=1;
    edge.push({x:x+.5+dx*.30,y:y+.5+dy*.30,rotY:((x*7+y*13)%8)*Math.PI/4,key:(x*31+y*17+depth*13)%97});
  }
  let sd=((depth*9973)%2147483646)+1;
  for(let i=edge.length-1;i>0;i--){sd=(sd*16807)%2147483647;const j=sd%(i+1);const t=edge[i];edge[i]=edge[j];edge[j]=t;}
  const barrels=[],crates=[],chests=[],rubble=[],coins=[];
  for(let i=0;i<Math.min(edge.length,90);i++){
    const c=edge[i],pickMod=c.key%11;
    if(pickMod<3)barrels.push({x:c.x,y:c.y,h:.88,rotY:c.rotY});
    else if(pickMod<5)crates.push({x:c.x,y:c.y,h:.82,rotY:c.rotY});
    else if(pickMod<6)chests.push({x:c.x,y:c.y,h:.55,rotY:c.rotY});
    else if(pickMod<9)rubble.push({x:c.x,y:c.y,h:.2,rotY:c.rotY});
    else coins.push({x:c.x,y:c.y,h:.14,rotY:c.rotY});
  }
  placePropGroup("barrel_large",barrels,false,0x7a5a38);
  placePropGroup("crates_stacked",crates,false,0x8c683e);
  placePropGroup("chest_gold",chests,false,0xd0a458);
  placePropGroup("rubble_half",rubble,false,0x8e96a4);
  placePropGroup("coin_stack_medium",coins,false,0xffd24a);
}
function buildDungeon(){
  if(dungeonGroup){scene.remove(dungeonGroup);
    dungeonGroup.traverse(o=>{
      if(o.isInstancedMesh&&o.dispose)o.dispose();
      if(o.geometry&&!o.userData.sharedGeo)o.geometry.dispose();
      if(o.material&&o.userData.ownMat)(Array.isArray(o.material)?o.material:[o.material]).forEach(mm=>mm.dispose());
    });}
  dungeonGroup=new THREE.Group();scene.add(dungeonGroup);
  fxMats.length=0;
  torchLights=[];stairsMesh=null;
  _torchSortT=-1e9;_torchNearest.length=0;for(const s of torchPool){s.t=null;s.target=null;s.fade=0;s.light.intensity=0;}
  // 地砖（实例化）
  const floors=[],walls=[];
  for(let y=0;y<MH;y++)for(let x=0;x<MW;x++){
    if(grid[y][x]===1)floors.push([x,y]);
    else{
      const near=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]].some(([dx,dy])=>walkable(x+dx,y+dy));
      if(near)walls.push([x,y]);
    }
  }
  const dummy=new THREE.Object3D();
  const fGeo=new THREE.PlaneGeometry(TILE,TILE);fGeo.rotateX(-Math.PI/2);
  const fMat=new THREE.MeshStandardMaterial({map:floorTex,normalMap:FX.normal?floorPBR.normalMap:null,normalScale:new THREE.Vector2(.9,.9),roughnessMap:FX.normal?floorPBR.roughnessMap:null,roughness:FX.normal?1:.95,metalness:.04});
  fMat.color.setHex(0x6c7788);fMat.userData.baseNormal=floorPBR.normalMap;fMat.userData.baseRough=floorPBR.roughnessMap;fMat.userData.fallbackRough=.95;fxMats.push(fMat);
  const fMesh=new THREE.InstancedMesh(fGeo,fMat,floors.length);
  const col=new THREE.Color();
  floors.forEach(([x,y],i)=>{
    dummy.position.set(wx(x+.5),0,wz(y+.5));
    dummy.rotation.set(0,RI(0,3)*Math.PI/2,0);dummy.updateMatrix();
    fMesh.setMatrixAt(i,dummy.matrix);
    col.setHSL(.1,.07,.88+tileShade(x,y)*.1);fMesh.setColorAt(i,col);
  });
  fMesh.receiveShadow=true;dungeonGroup.add(fMesh);
  // 墙体（实例化）
  const wGeo=new THREE.BoxGeometry(TILE,3.4,TILE);
  const wMat=new THREE.MeshStandardMaterial({map:wallTex,normalMap:FX.normal?wallPBR.normalMap:null,normalScale:new THREE.Vector2(1.0,1.0),roughnessMap:FX.normal?wallPBR.roughnessMap:null,roughness:FX.normal?1:.96,metalness:.03});
  wMat.color.setHex(0x7e8899);wMat.userData.baseNormal=wallPBR.normalMap;wMat.userData.baseRough=wallPBR.roughnessMap;wMat.userData.fallbackRough=.96;fxMats.push(wMat);
  const wMesh=new THREE.InstancedMesh(wGeo,wMat,walls.length);
  const capGeo=new THREE.BoxGeometry(TILE+.18,.28,TILE+.18);
  const capMat=new THREE.MeshStandardMaterial({color:0x6a655b,roughness:FX.normal?1:.95,roughnessMap:FX.normal?wallPBR.roughnessMap:null,normalMap:FX.normal?wallPBR.normalMap:null,normalScale:new THREE.Vector2(.16,.16)});
  capMat.color.setHex(0x586372);capMat.userData.baseNormal=wallPBR.normalMap;capMat.userData.baseRough=wallPBR.roughnessMap;capMat.userData.fallbackRough=.95;fxMats.push(capMat);
  const capMesh=new THREE.InstancedMesh(capGeo,capMat,walls.length);
  walls.forEach(([x,y],i)=>{
    dummy.rotation.set(0,0,0);
    dummy.position.set(wx(x+.5),1.7,wz(y+.5));dummy.updateMatrix();wMesh.setMatrixAt(i,dummy.matrix);
    dummy.position.y=3.5;dummy.updateMatrix();capMesh.setMatrixAt(i,dummy.matrix);
  });
  wMesh.castShadow=wMesh.receiveShadow=true;capMesh.castShadow=true;
  dungeonGroup.add(wMesh);dungeonGroup.add(capMesh);
  wallSys={wMesh,capMesh,walls,cur:[]};
  buildLPPropsIntoDungeon();
  for(const t of props.torches)buildTorch(t);
  // 楼梯
  buildStairs();
  // 玩家模型
  if(playerMesh)disposeLPInstance(playerMesh);
  playerMesh=buildPlayerMesh();if(playerMesh)scene.add(playerMesh);
  playerMesh.visible=true;
  emberCenter.set(wx(player.x),0,wz(player.y));
}
let wallSys=null;
const _wallDummy=new THREE.Object3D();
function updateWallOcclusion(){
  if(!wallSys)return;
  const px=player.x,py=player.y,d=_wallDummy;
  let vx=camera.position.x-wx(px),vz=camera.position.z-wz(py);const vl=Math.hypot(vx,vz)||1;vx/=vl;vz/=vl;
  const wallH=3.4,capH=3.5;
  let changed=false;
  wallSys.walls.forEach(([x,y],i)=>{
    const gx=(x+.5)-px,gz=(y+.5)-py;
    const along=gx*vx+gz*vz,perp=Math.abs(gx*vz-gz*vx);
    const occ=(along>0.55&&along<9.8&&perp<3.3);
    const target=occ?0.075:1;
    let cur=wallSys.cur[i]===undefined?1:wallSys.cur[i];
    const nxt=cur+(target-cur)*0.3;
    if(Math.abs(nxt-cur)<0.0015){if(cur===target)return;wallSys.cur[i]=target;}else wallSys.cur[i]=nxt;
    const s=wallSys.cur[i];changed=true;
    d.rotation.set(0,0,0);d.scale.set(1,s,1);
    d.position.set(wx(x+.5),wallH*s/2,wz(y+.5));d.updateMatrix();
    wallSys.wMesh.setMatrixAt(i,d.matrix);
    d.position.y=(wallH+.12)*s;d.updateMatrix();
    wallSys.capMesh.setMatrixAt(i,d.matrix);
  });
  if(changed){wallSys.wMesh.instanceMatrix.needsUpdate=true;wallSys.capMesh.instanceMatrix.needsUpdate=true;}
}
function tileShade(x,y){const h=(x*73856093^y*19349663)>>>0;return(h%100)/100;}
const LP_FIRE_Y=1.45;
function buildTorch(t){
  const g=new THREE.Group();
  const spr=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTex,color:0xff7a20,blending:THREE.AdditiveBlending,depthWrite:false,opacity:.2}));
  spr.position.y=LP_FIRE_Y+.2;spr.scale.set(1.55,1.55,1);g.add(spr);
  const spr2=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTex,color:0xffb050,blending:THREE.AdditiveBlending,depthWrite:false,opacity:.24}));
  spr2.position.y=LP_FIRE_Y+.16;spr2.scale.set(.78,.78,1);g.add(spr2);
  g.position.set(wx(t.x),0,wz(t.y));dungeonGroup.add(g);
  torchLights.push({x:t.x,y:t.y,px:wx(t.x),pz:wz(t.y),fireY:LP_FIRE_Y,seed:R(0,100),spr,spr2,crystal:null,base:8.5});
}
function buildStairs(){
  // 传送门：白玉台阶 + 青色符文环 + 旋涡光柱
  const x=wx(stairs.x+.5),z=wz(stairs.y+.5);
  const g=new THREE.Group();
  const smat=new THREE.MeshToonMaterial({color:0x8e9ab0,gradientMap:toonGradient});
  for(let i=0;i<3;i++){
    const st=new THREE.Mesh(new THREE.CylinderGeometry(1.15-i*.2,1.25-i*.2,.12,24),smat);
    st.position.y=.06+i*.1;st.castShadow=true;g.add(st);
  }
  const vortex=new THREE.Mesh(new THREE.CircleGeometry(.8,32),
    new THREE.MeshBasicMaterial({color:0x40b0e0,transparent:true,opacity:.55,blending:THREE.AdditiveBlending,depthWrite:false}));
  vortex.rotation.x=-Math.PI/2;vortex.position.y=.34;g.add(vortex);
  stairsRing=new THREE.Mesh(new THREE.RingGeometry(.88,1.02,48),
    new THREE.MeshBasicMaterial({color:0x50c8ff,transparent:true,opacity:.9,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,depthWrite:false}));
  stairsRing.rotation.x=-Math.PI/2;stairsRing.position.y=.36;g.add(stairsRing);
  stairsBeam=new THREE.Mesh(new THREE.CylinderGeometry(.55,.8,4.5,20,1,true),
    new THREE.MeshBasicMaterial({color:0x70d0ff,transparent:true,opacity:.16,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,depthWrite:false}));
  stairsBeam.position.y=2.4;g.add(stairsBeam);
  g.userData.vortex=vortex;
  stairsMesh=g;g.position.set(x,0,z);dungeonGroup.add(g);
}

/* ---------------- 角色模型工厂 ---------------- */
let toonGradient=null;
function initToon(){
  const c=document.createElement("canvas");c.width=4;c.height=1;
  const g=c.getContext("2d");
  [110,170,220,255].forEach((v,i)=>{g.fillStyle=`rgb(${v},${v},${v})`;g.fillRect(i,0,1,1);});
  toonGradient=new THREE.CanvasTexture(c);
  toonGradient.minFilter=toonGradient.magFilter=THREE.NearestFilter;
  toonGradient.generateMipmaps=false;
}
function stdMat(color,metal=0,rough=.8,emissive=0,ei=0){
  return new THREE.MeshToonMaterial({color,gradientMap:toonGradient,emissive,emissiveIntensity:ei});
}
let outlineMat=null;
function addOutline(g){
  if(!outlineMat)outlineMat=new THREE.MeshBasicMaterial({color:0x3a3028,side:THREE.BackSide});
  const adds=[];
  g.traverse(o=>{if(o.isMesh&&o.geometry&&!o.userData.isOutline)adds.push(o);});
  for(const o of adds){
    const shell=new THREE.Mesh(o.geometry,outlineMat);
    shell.scale.setScalar(1.05);shell.userData.isOutline=true;
    o.add(shell);
  }
}
function box(w,h,d,mat,x=0,y=0,z=0){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);m.castShadow=true;return m;}
function sph(r,mat,x=0,y=0,z=0,ws=8,hs=6){const m=new THREE.Mesh(new THREE.SphereGeometry(r,ws,hs),mat);m.position.set(x,y,z);m.castShadow=true;return m;}
function collectMats(g){const mats=[];g.traverse(o=>{if(o.material&&o.material.emissive)mats.push(o.material);});g.userData.mats=mats;return g;}
function makeHpBar(y,w=.9){
  const g=new THREE.Group();g.position.y=y;
  const bg=new THREE.Sprite(new THREE.SpriteMaterial({color:0x000000,opacity:.75,transparent:true,depthWrite:false}));
  bg.scale.set(w,.09,1);g.add(bg);
  const fg=new THREE.Sprite(new THREE.SpriteMaterial({color:0xc02818,depthWrite:false}));
  fg.scale.set(w-.05,.055,1);fg.center.set(0,.5);fg.position.x=-(w-.05)/2;g.add(fg);
  g.userData.fg=fg;g.userData.w=w-.05;return g;
}
/* ===== 精细骨骼模型管线（GLTF · 贴图 · 骨骼动画） =====
   Soldier: Mixamo 冒险者（CC 允许创作使用）  Robot: Tomás Laulhé / three.js（CC-BY） */
const rigAssets={};
const RIG_URLS={
  soldier:"https://media.doubao.com/space/api/box/stream/download/all_by_mount_point/Pl4gb8iHjoXkQPxcF9xcQNjOnil",
  robot:"https://media.doubao.com/space/api/box/stream/download/all_by_mount_point/Bse7baqsVol47nxnV3GcLNSOnAe"
};
async function loadRigAssets(){
  await loadLPAssets();
  LP_VFX.setAtlas(LP_ASSETS.atlasTex);
  LP_VFX.setQualityScale(LP_MOBILE.qualityMode==="low"?0.68:1.0);
}
function rigInstance(kind,height){
  return makeLPInstance(kind,{height,shadow:LP_MOBILE.qualityMode==="high"});
}
function rigPlay(wrap,name,fade=0.14,once=false,ts=1){
  return lpPlay(wrap,name,fade,once,ts);
}
function rigTint(){}
function rigBone(wrap,sub){if(!wrap||!wrap.userData.rig)return null;const b=wrap.userData.rig.bones;return b[sub]||null;}
function rigSwordSwing(){}
function rigAttachWeapon(){}

function buildPlayerMesh(){
  const clsId=(player&&player.cls)||"slayer";
  const modelKey=CLASS_MODEL_MAP[clsId]||"slayer";
  const wrap=makeLPInstance(modelKey,{shadow:LP_MOBILE.qualityMode==="high"});
  if(!wrap)return buildBlockPlayer();
  wrap.userData.clsId=clsId;
  wrap.userData.atkLatch=false;
  wrap.userData.isLP=true;
  wrap.userData._wtypeCache=activeWeaponType();
  syncHeroWeaponVisual(wrap, wrap.userData._wtypeCache, { clsId, shadow: LP_MOBILE.qualityMode==="high" });
  const col=CLASSES[clsId]?parseInt(CLASSES[clsId].color.replace("#","0x"),16):0xe8c16a;
  const ring=new THREE.Mesh(new THREE.RingGeometry(.44,.49,32),new THREE.MeshBasicMaterial({color:col,transparent:true,opacity:.26,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide}));
  ring.rotation.x=-Math.PI/2;ring.position.y=.03;wrap.add(ring);
  return wrap;
}
function buildBlockPlayer(){
  const g=new THREE.Group();
  const ivory=stdMat(0xf4ecd8),gold=stdMat(0xffd870),teal=stdMat(0x3fb8c8),
    skin=stdMat(0xffd8b0),hair=stdMat(0xf0d060),dark=stdMat(0x4a4038),white=stdMat(0xf8f8f0);
  // 腿（长靴 + 白裤）
  const legL=new THREE.Group();legL.position.set(-.13,.72,0);
  legL.add(box(.15,.55,.17,white,0,-.28,0));legL.add(box(.16,.3,.19,dark,0,-.42,0));
  legL.add(box(.17,.1,.23,gold,0,-.55,.02));g.add(legL);
  const legR=new THREE.Group();legR.position.set(.13,.72,0);
  legR.add(box(.15,.55,.17,white,0,-.28,0));legR.add(box(.16,.3,.19,dark,0,-.42,0));
  legR.add(box(.17,.1,.23,gold,0,-.55,.02));g.add(legR);
  // 躯干（白金旅装 + 青宝石）
  const torso=new THREE.Group();torso.position.y=.95;g.add(torso);
  torso.add(box(.48,.55,.3,ivory,0,.12,0));
  torso.add(box(.5,.09,.32,gold,0,.28,0));
  torso.add(box(.5,.07,.32,gold,0,-.1,0));
  torso.add(sph(.07,stdMat(0x60d8f0,0,.5,0x60d8f0,.8),0,.16,.17));
  torso.add(box(.14,.34,.05,teal,-.14,.1,.16));
  torso.add(sph(.13,ivory,-.33,.36,0));torso.add(sph(.13,ivory,.33,.36,0));
  torso.add(sph(.1,gold,-.33,.42,0));torso.add(sph(.1,gold,.33,.42,0));
  // 头（金发旅者）
  const head=new THREE.Group();head.position.y=1.5;g.add(head);
  head.add(sph(.155,skin,0,.05,0));
  const hairTop=sph(.175,hair,0,.13,-.02);hairTop.scale.y=.8;head.add(hairTop);
  head.add(box(.3,.12,.1,hair,0,.16,.08));
  const braid=box(.08,.34,.08,hair,0,-.02,-.2);braid.rotation.x=.25;head.add(braid);
  head.add(box(.05,.05,.03,gold,.12,.2,.05));
  // 眼睛（青色）
  head.add(sph(.022,stdMat(0x30a0b0),-.055,.06,.135));head.add(sph(.022,stdMat(0x30a0b0),.055,.06,.135));
  // 手臂
  const armL=new THREE.Group();armL.position.set(-.36,1.28,0);
  armL.add(box(.12,.46,.14,ivory,0,-.22,0));armL.add(box(.13,.1,.15,gold,0,-.42,0));g.add(armL);
  const armR=new THREE.Group();armR.position.set(.36,1.28,0);
  armR.add(box(.12,.46,.14,ivory,0,-.22,0));armR.add(box(.13,.1,.15,gold,0,-.42,0));g.add(armR);
  // 银白辉光剑
  const sword=new THREE.Group();sword.position.set(0,-.48,.06);
  sword.add(box(.06,.82,.02,stdMat(0xe8f0ff,0,.5,0x80d0ff,.5),0,.5,0));
  sword.add(box(.22,.05,.06,gold,0,.08,0));
  sword.add(box(.05,.16,.05,dark,0,-.04,0));
  sword.rotation.x=Math.PI/2*.7;armR.add(sword);
  // 青金披风
  const cape=new THREE.Mesh(new THREE.PlaneGeometry(.56,.9,1,4),teal);
  cape.material.side=THREE.DoubleSide;
  cape.position.set(0,1.32,-.19);cape.rotation.x=.25;g.add(cape);
  const capeTrim=new THREE.Mesh(new THREE.PlaneGeometry(.56,.08),gold);
  capeTrim.material.side=THREE.DoubleSide;capeTrim.position.set(0,-.41,.001);cape.add(capeTrim);
  g.userData.parts={legL,legR,armL,armR,torso,head,cape,sword};
  collectMats(g);addOutline(g);return g;
}
function monsterModelKey(m){
  if(m.boss||m.type==="boss")return "skel_warrior";
  if(m.type==="mage")return "skel_mage";
  if(m.type==="crawler")return "creep";
  return (m.d>=4&&!m.elite&&((Math.floor(m.x*7+m.y*13)%3)===0))?"skel_rogue":"skel_warrior";
}
function makeRiggedMonster(m){
  const mk=monsterModelKey(m);
  const boss=m.boss||m.type==="boss";
  const cfgH=(MODEL_CFG[mk]&&MODEL_CFG[mk].h)||1.85;
  const h=boss?3.2:(m.type==="crawler"?(m.elite?1.3:1.02):(m.elite?cfgH*1.12:undefined));
  const opts={height:h,shadow:LP_MOBILE.qualityMode==="high",boss};
  if(boss){opts.tint=0x8a2a1a;opts.tintAmt=0.18;}
  else if(m.elite){opts.tint=m.affix==="灼炎"?0xc03818:m.affix==="迅捷"?0x2878c8:0x2a8c58;opts.tintAmt=0.24;}
  const wrap=makeLPInstance(mk,opts);
  if(!wrap)return null;
  const effH=h||cfgH;
  if(!boss){
    const hpY=m.type==="crawler"?effH*1.25:effH*1.16;
    const hp=makeHpBar(hpY,m.elite?1.05:.82);wrap.add(hp);m.hpBar=hp;
    if(m.elite)hp.userData.fg.material.color.set(0xe8862a);
  }
  if(m.elite||boss){
    const rm=makeTileMesh("circle",boss?3.4:1.75,boss?0xe04028:0xf0b840,boss?.4:.28,true);
    rm.position.y=.04;wrap.add(rm);wrap.userData.ring=rm;
  }
  wrap.userData.parts={};
  wrap.userData.mobModel=mk;
  return wrap;
}
function buildMonsterMesh(m){
  const g=makeRiggedMonster(m);
  if(g)return g;
  return buildBlockMonster(m);
}
function buildBlockMonster(m){
  const g=new THREE.Group();let h=1.6;
  if(m.type==="crawler"){
    // 元素史莱姆：果冻体 + 大眼睛 + 元素装饰
    const elems=[
      {n:"水史莱姆",c:0x60c8f0,d:0x3aa8e0},{n:"火史莱姆",c:0xf08050,d:0xe05030},
      {n:"雷史莱姆",c:0xc080f0,d:0x9050d0},{n:"冰史莱姆",c:0xa0e8f0,d:0x60c0e0},
      {n:"草史莱姆",c:0x90d060,d:0x50a030}];
    const el=m.elite?elems[1]:pick(elems);
    m.name=(m.elite?m.name.replace(/之 .*/,""):m.name.includes("史莱姆")?el.n:el.n);
    if(!m.elite)m.name=el.n;else m.name=m.affix+"之 "+el.n;
    m.color="#"+el.c.toString(16).padStart(6,"0");
    const bodyMat=new THREE.MeshToonMaterial({color:el.c,gradientMap:toonGradient,transparent:true,opacity:.92});
    const b=sph(.46,bodyMat,0,.4,0,16,12);b.scale.set(1,.82,1);g.add(b);
    // 顶部高光
    const hi=sph(.14,stdMat(0xffffff,0,.5,0xffffff,.35),-.13,.68,.12);hi.scale.set(1,.4,1);hi.castShadow=false;g.add(hi);
    // 眼睛（白底 + 黑瞳）
    for(const s of[-1,1]){
      const eyeW=sph(.09,stdMat(0xf8f8f8),s*.17,.44,.36);eyeW.scale.z=.4;g.add(eyeW);
      g.add(sph(.04,stdMat(0x202028),s*.17,.44,.415));
    }
    // 元素装饰
    if(el.n==="火史莱姆"){const fin=new THREE.Mesh(new THREE.ConeGeometry(.1,.3,5),stdMat(el.d,0,.5,el.d,.6));fin.position.set(0,.82,0);g.add(fin);}
    else if(el.n==="冰史莱姆"){for(let i=0;i<3;i++){const sp=new THREE.Mesh(new THREE.ConeGeometry(.06,.22,4),stdMat(0xd0f0ff,0,.5,0xa0e0ff,.4));sp.position.set(-.15+i*.15,.78,0);g.add(sp);}}
    else if(el.n==="雷史莱姆"){const bolt=box(.07,.26,.07,stdMat(0xe0c0ff,0,.5,0xc080f0,.7),0,.85,0);bolt.rotation.z=.4;g.add(bolt);}
    else if(el.n==="草史莱姆"){const leaf=box(.2,.05,.1,stdMat(0x50a030),0,.85,0);leaf.rotation.z=.5;g.add(leaf);}
    else{const drop=sph(.09,stdMat(el.d,0,.5,el.d,.4),0,.84,0);drop.scale.y=1.4;g.add(drop);}
    g.userData.slimeBody=b;h=1.05;
  }else if(m.type==="mage"){
    // 深渊法师：紫袍漂浮 + 面具 + 水晶法杖
    const robe=stdMat(0x6050c0),trim=stdMat(0xc0a0f0);
    const cone=new THREE.Mesh(new THREE.ConeGeometry(.42,1.2,10),robe);cone.position.y=.6;cone.castShadow=true;g.add(cone);
    const hem=new THREE.Mesh(new THREE.CylinderGeometry(.42,.44,.08,10),trim);hem.position.y=.06;g.add(hem);
    g.add(sph(.18,robe,0,1.28,0));
    const hat=new THREE.Mesh(new THREE.ConeGeometry(.2,.42,8),robe);hat.position.y=1.52;hat.rotation.z=.15;g.add(hat);
    const mask=sph(.13,stdMat(0xf0ead8),0,1.26,.1);mask.scale.set(.85,1.15,.5);g.add(mask);
    const eye=stdMat(0xa060ff,0,.5,0xa060ff,2.5);
    g.add(sph(.035,eye,-.05,1.28,.21));g.add(sph(.035,eye,.05,1.28,.21));
    const staff=new THREE.Group();staff.position.set(.36,.75,0);
    staff.add(box(.05,1.5,.05,stdMat(0x3a2a50),0,0,0));
    const crystal=new THREE.Mesh(new THREE.OctahedronGeometry(.14),stdMat(0x90e0ff,0,.5,0x80d0ff,1.6));
    crystal.position.y=.88;staff.add(crystal);g.userData.crystal=crystal;
    staff.add(sph(.06,stdMat(0xc0a0f0),0,.72,0));
    g.add(staff);g.userData.staff=staff;h=1.95;
  }else if(m.boss){
    // 遗迹守卫：铜金机械巨人 + 独眼 + 核心
    const armor=stdMat(0xc0a060),joint=stdMat(0x6a6258),core=stdMat(0x60e0f0,0,.5,0x60e0f0,1.5);
    const legL=new THREE.Group();legL.position.set(-.22,.85,0);
    legL.add(box(.24,.6,.28,joint,0,-.3,0));legL.add(box(.3,.18,.42,armor,0,-.68,.05));g.add(legL);
    const legR=new THREE.Group();legR.position.set(.22,.85,0);
    legR.add(box(.24,.6,.28,joint,0,-.3,0));legR.add(box(.3,.18,.42,armor,0,-.68,.05));g.add(legR);
    const torso=new THREE.Group();torso.position.y=1.1;g.add(torso);
    torso.add(box(.85,.8,.55,armor,0,.2,0));
    torso.add(box(.6,.3,.6,joint,0,-.25,0));
    torso.add(box(.3,.3,.08,core,0,.25,.3));
    torso.add(box(.9,.12,.6,stdMat(0x8a7040),0,.55,0));
    torso.add(box(.5,.25,.45,armor,-.6,.45,0));torso.add(box(.5,.25,.45,armor,.6,.45,0));
    // 独眼巨头
    const head=new THREE.Group();head.position.y=1.95;g.add(head);
    head.add(box(.5,.4,.45,armor,0,0,0));
    const eyeC=new THREE.Mesh(new THREE.CylinderGeometry(.13,.13,.06,16),stdMat(0x2a2018));
    eyeC.rotation.x=Math.PI/2;eyeC.position.set(0,.02,.24);head.add(eyeC);
    head.add(sph(.085,stdMat(0xffa030,0,.5,0xffa030,2.5),0,.02,.27));
    // 粗臂铁拳
    const armL=new THREE.Group();armL.position.set(-.68,1.55,0);
    armL.add(box(.22,.55,.26,joint,0,-.3,0));armL.add(box(.34,.32,.36,armor,0,-.68,0));g.add(armL);
    const armR=new THREE.Group();armR.position.set(.68,1.55,0);
    armR.add(box(.22,.55,.26,joint,0,-.3,0));armR.add(box(.34,.32,.36,armor,0,-.68,0));g.add(armR);
    g.scale.setScalar(1.9);h=4.2;
    g.userData.parts={legL,legR,armL,armR,torso,head};
  }else{
    // 丘丘人：皮草帽裙 + 白面具 + 木棒
    const skin=stdMat(0xd8a878),fur=stdMat(0x8a6a48),maskM=stdMat(0xf0ead8);
    const legL=new THREE.Group();legL.position.set(-.11,.62,0);legL.add(box(.13,.5,.14,skin,0,-.26,0));g.add(legL);
    const legR=new THREE.Group();legR.position.set(.11,.62,0);legR.add(box(.13,.5,.14,skin,0,-.26,0));g.add(legR);
    const torso=new THREE.Group();torso.position.y=.85;g.add(torso);
    torso.add(box(.38,.4,.26,skin,0,.12,0));
    torso.add(box(.42,.16,.3,fur,0,-.06,0));
    torso.add(box(.4,.1,.28,stdMat(0x6a8a3a),0,.02,0));
    torso.add(sph(.13,skin,-.26,.3,0));torso.add(sph(.13,skin,.26,.3,0));
    const head=new THREE.Group();head.position.y=1.36;g.add(head);
    head.add(sph(.18,skin,0,0,0));
    const mask=sph(.16,maskM,0,.02,.06);mask.scale.set(.95,1.1,.55);head.add(mask);
    head.add(sph(.04,stdMat(0x202028),-.06,.04,.17));head.add(sph(.04,stdMat(0x202028),.06,.04,.17));
    head.add(box(.03,.1,.02,stdMat(0xc05030),0,-.06,.17));
    const earL=new THREE.Mesh(new THREE.ConeGeometry(.05,.2,5),skin);earL.position.set(-.2,.06,0);earL.rotation.z=1;head.add(earL);
    const earR=earL.clone();earR.position.x=.2;earR.rotation.z=-1;head.add(earR);
    const armL=new THREE.Group();armL.position.set(-.3,1.16,0);armL.add(box(.1,.44,.12,skin,0,-.22,0));g.add(armL);
    const armR=new THREE.Group();armR.position.set(.3,1.16,0);armR.add(box(.1,.44,.12,skin,0,-.22,0));g.add(armR);
    const club=new THREE.Group();club.position.set(0,-.44,.04);
    club.add(box(.07,.55,.07,fur,0,.3,0));
    club.add(box(.14,.24,.14,stdMat(0x6a4a28),0,.62,0));
    club.rotation.x=1.1;armR.add(club);
    g.scale.setScalar(.92);h=1.8;
    g.userData.parts={legL,legR,armL,armR,torso,head};
  }
  // 血条
  if(!m.boss){
    const hb=makeHpBar(h+.25,m.elite?1.1:.85);g.add(hb);m.hpBar=hb;
    if(m.elite)hb.userData.fg.material.color.set(0xe8862a);
  }
  if(m.elite||m.boss){
    const ring=new THREE.Mesh(new THREE.RingGeometry(m.boss?.9:.5,m.boss?1.05:.6,32),
      new THREE.MeshBasicMaterial({color:m.boss?0xe05030:0xf0d048,transparent:true,opacity:.55,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,depthWrite:false}));
    ring.rotation.x=-Math.PI/2;ring.position.y=.07;g.add(ring);g.userData.ring=ring;
  }
  g.position.set(wx(m.x),0,wz(m.y));
  collectMats(g);addOutline(g);return g;
}

/* ---------------- 投射物 / 掉落物 ---------------- */
let _beamGradTex=null;
function getBeamGradTex(){
  if(_beamGradTex)return _beamGradTex;
  const c=document.createElement("canvas");c.width=16;c.height=128;const g=c.getContext("2d");
  const gr=g.createLinearGradient(0,128,0,0);
  gr.addColorStop(0,"rgba(255,255,255,0.95)");gr.addColorStop(0.25,"rgba(255,255,255,0.55)");gr.addColorStop(0.7,"rgba(255,255,255,0.16)");gr.addColorStop(1,"rgba(255,255,255,0)");
  g.fillStyle=gr;g.fillRect(0,0,16,128);
  _beamGradTex=new THREE.CanvasTexture(c);return _beamGradTex;
}
function disposeTransientGroup(o){
  if(!o) return;
  if(o.parent) o.parent.remove(o);
  const mats=new Set(), geos=new Set();
  o.traverse(c=>{
    // 注意：Sprite 的 geometry 为 Three 全局共享单例不可 dispose；SkinnedMesh 骨骼几何为 GLB 模板共享不可 dispose
    if(c.geometry && !c.isSprite && !c.isSkinnedMesh && !(c.geometry.userData&&c.geometry.userData.sharedGeo) && !geos.has(c.geometry)){geos.add(c.geometry);c.geometry.dispose();}
    if(c.material && !c.userData.isOutline){(Array.isArray(c.material)?c.material:[c.material]).forEach(m=>{if(m)mats.add(m);});}
  });
  mats.forEach(m=>{try{m.dispose();}catch(e){}});
}
let _projCoreGeo=null;
function makeProjectileMesh(color){
  if(!_projCoreGeo){_projCoreGeo=new THREE.SphereGeometry(.1,8,8);_projCoreGeo.userData.sharedGeo=true;}
  const g=new THREE.Group();
  const core=new THREE.Mesh(_projCoreGeo,new THREE.MeshBasicMaterial({color:0xffffff}));
  const glow=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTex,color,blending:THREE.AdditiveBlending,depthWrite:false,transparent:true,opacity:.8}));
  glow.scale.set(.82,.82,1);g.add(core,glow);
  return g;
}
function makeDropMesh(d){
  const g=new THREE.Group();
  if(d.kind==="item"){
    const c=new THREE.Color(RARITY[d.item.rar].color),isLeg=d.item.rar>=3,bh=isLeg?5.6:2.8;
    const beam=new THREE.Mesh(new THREE.CylinderGeometry(isLeg?.14:.09,isLeg?.19:.13,bh,12,1,true),
      new THREE.MeshBasicMaterial({map:getBeamGradTex(),color:c,transparent:true,opacity:isLeg?.65:.38,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,depthWrite:false}));
    beam.position.y=bh/2;g.add(beam);
    const ring=makeTileMesh("circle",isLeg?1.5:.95,c.getHex(),isLeg?.45:.28,true);
    ring.position.y=.05;g.add(ring);g.userData.ringMesh=ring;
    let icon;
    const mat=stdMat(c.getHex(),.7,.35,c.getHex(),.6);
    const slot=d.item.slot;
    if(d.item.isGem){icon=new THREE.Mesh(new THREE.OctahedronGeometry(.28,0),mat);}
    else if(slot==="weapon"){icon=new THREE.Group();icon.add(box(.07,.7,.03,mat,0,0,0));icon.add(box(.24,.05,.06,mat,0,-.25,0));}
    else if(slot==="ring"){icon=new THREE.Mesh(new THREE.TorusGeometry(.2,.06,8,16),mat);}
    else if(slot==="amulet"){icon=sph(.18,mat);}
    else{icon=box(.4,.4,.12,mat);}
    icon.position.y=.75;g.add(icon);g.userData.icon=icon;
  }else if(d.kind==="gold"){
    const mat=stdMat(0xf0d048,.9,.3,0xf0d048,.35);
    for(let i=0;i<3;i++){const cc=new THREE.Mesh(new THREE.CylinderGeometry(.14,.14,.05,10),mat);
      cc.position.set(R(-.12,.12),.04+i*.05,R(-.12,.12));g.add(cc);}
  }else{
    const glass=stdMat(0xc02020,.2,.2,0xff3020,.7);
    g.add(sph(.14,glass,0,.18,0));
    g.add(box(.07,.1,.07,stdMat(0x8a7a5a,.5,.6),0,.34,0));
  }
  g.position.set(wx(d.x),0,wz(d.y));
  return g;
}

/* ---------------- 粒子系统 ---------------- */
const PMAX=1400,pData=[];let pGeo,pPts;
function initParticles(){
  pGeo=new THREE.BufferGeometry();
  pGeo.setAttribute("position",new THREE.BufferAttribute(new Float32Array(PMAX*3),3));
  pGeo.setAttribute("color",new THREE.BufferAttribute(new Float32Array(PMAX*3),3));
  const mat=new THREE.PointsMaterial({size:.14,map:glowTex,vertexColors:true,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending});
  pPts=new THREE.Points(pGeo,mat);pPts.frustumCulled=false;scene.add(pPts);
  for(let i=0;i<PMAX;i++){pData.push({on:false,t:0,life:1,x:0,y:-999,z:0,vx:0,vy:0,vz:0,r:1,g:1,b:1,grav:0});
    pGeo.attributes.position.setY(i,-999);}
}
const _c=new THREE.Color();
function spawnP(x,y,z,vx,vy,vz,hex,life,grav=4){
  if(!LP_VFX.ready)return;
  LP_VFX._emit(true,{tile:TILE_IDX.star,mode:0,x,y,z,vx,vy,vz,gy:-grav,life,sx0:.14,sy0:.14,sx1:.03,sy1:.03,color:hex,intensity:1.5,vrot:4});
}
function spawnBurst(tx,ty,hex,n=12,spd=2){ if(LP_VFX.ready)LP_VFX.burst(tx,ty,hex,n,spd); }
function spawnTrail(tx,ty,hex){ if(LP_VFX.ready)LP_VFX.trail(tx,ty,hex); }
function updateParticles(dt){
  if(LP_VFX.ready){LP_VFX.update(dt);return;}
  const pos=pGeo.attributes.position,col=pGeo.attributes.color;
  for(let i=0;i<PMAX;i++){
    const p=pData[i];if(!p.on)continue;
    p.t+=dt;
    if(p.t>=p.life){p.on=false;pos.setY(i,-999);continue;}
    p.vy-=p.grav*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;
    if(p.y<.03){p.y=.03;p.vy*=-.3;}
    pos.setXYZ(i,p.x,p.y,p.z);
    const k=1-p.t/p.life;
    col.setXYZ(i,p.r*k,p.g*k,p.b*k);
  }
  pos.needsUpdate=true;col.needsUpdate=true;
}
/* 环境余烬 */
let emberPts,emberData=[],emberCenter=new THREE.Vector3();
function initEmbers(){
  const g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.BufferAttribute(new Float32Array(180*3),3));
  const mat=new THREE.PointsMaterial({size:.055,map:glowTex,color:0xd0f0ff,transparent:true,opacity:.65,depthWrite:false,blending:THREE.AdditiveBlending});
  emberPts=new THREE.Points(g,mat);emberPts.frustumCulled=false;scene.add(emberPts);
  for(let i=0;i<180;i++)emberData.push({ox:R(-20,20),oz:R(-20,20),y:R(0,6),spd:R(.15,.5),ph:R(0,6.28)});
}
function updateEmbers(dt,time){
  const pos=emberPts.geometry.attributes.position;
  emberCenter.set(wx(player.x),0,wz(player.y));
  for(let i=0;i<180;i++){
    const e=emberData[i];e.y+=e.spd*dt;if(e.y>6)e.y=0;
    pos.setXYZ(i,emberCenter.x+e.ox+Math.sin(time*.4+e.ph)*.8,e.y,emberCenter.z+e.oz+Math.cos(time*.3+e.ph)*.8);
  }
  pos.needsUpdate=true;
}
/* ---------------- 刀光 / 冲击环 / 闪光 ---------------- */
function arcGeo(rIn,rOut,arc){
  const pts=[],idx=[];
  for(let i=0;i<=14;i++){
    const a=-arc/2+arc*i/14;
    pts.push(Math.cos(a)*rIn,0,Math.sin(a)*rIn,Math.cos(a)*rOut,0,Math.sin(a)*rOut);
    if(i<14){const b=i*2;idx.push(b,b+1,b+2,b+1,b+3,b+2);}
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(pts,3));g.setIndex(idx);g.computeVertexNormals();return g;
}
function slashFX(tx,ty,face,color){ LP_VFX.slash(tx,ty,face,color||0xf0d08a,1); }
function spinFX(tx,ty){ LP_VFX.spin(tx,ty,0xe8e0c8,1.6); }
function ringFX(tx,ty,color,radius,life){ LP_VFX.ring(tx,ty,color||0x6ab8ff,radius||3,life||0.45); }

function flashLight(tx,ty,color,intensity,life){
  const f=flashPool.find(f=>f.t>=f.life)||flashPool[0];
  f.light.color.set(color);f.light.position.set(wx(tx),1.6,wz(ty));
  f.t=0;f.life=life;f.base=intensity;
}
function updateFX(dt){
  for(const f of fxRings){
    f.t+=dt;const k=f.t/f.life;
    if(k>=1){scene.remove(f.mesh);f.mesh.geometry.dispose();f.gone=true;continue;}
    if(f.grow)f.mesh.scale.setScalar(lerp(.2,f.radius,Math.sqrt(k)));
    else if(f.slash)f.mesh.scale.setScalar(1+k*.5);
    else if(f.spin)f.mesh.scale.setScalar(1+k*.6);
    f.mesh.material.opacity=(1-k)*.9;
  }
  fxRings=fxRings.filter(f=>!f.gone);
  for(const f of flashPool){
    if(f.t<f.life){f.t+=dt;f.light.intensity=(f.base||0)*Math.max(0,1-f.t/f.life);}
    else f.light.intensity=0;
  }
}

/* ---------------- 每帧动画 ---------------- */
const _v=new THREE.Vector3();
const _animFrustum=new THREE.Frustum(),_animFrMat=new THREE.Matrix4(),_animSphere=new THREE.Sphere(new THREE.Vector3(),3.2);
function projectToScreen(x,y,z){
  _v.set(x,y,z).project(camera);
  return{x:(_v.x*.5+.5)*VW,y:(-_v.y*.5+.5)*VH,behind:_v.z>1};
}
function orient(g,face){g.rotation.y=Math.atan2(Math.cos(face),Math.sin(face))+(g.userData.faceOffset||0);}
function flashMats(g,white,blue){
  const mats=g.userData.mats;if(!mats||!mats.length)return;
  const state=white?"w":blue?"b":"n";
  if(g.userData.fs===state)return;g.userData.fs=state;
  for(const mt of mats){
    if(!mt.emissive)continue;
    if(state==="w"){mt.emissive.setHex(0xb82814);mt.emissiveIntensity=0.34;}
    else if(state==="b"){mt.emissive.setHex(0x2468b8);mt.emissiveIntensity=0.30;}
    else{mt.emissive.setHex(mt.userData.e0||0);mt.emissiveIntensity=mt.userData.i0!==undefined?mt.userData.i0:1;}
  }
}
const _origCollect=collectMats;
collectMats=function(g){
  _origCollect(g);
  for(const mt of g.userData.mats){mt.userData.e0=mt.emissive.getHex();mt.userData.i0=mt.emissiveIntensity;}
  return g;
};
function animateHumanoid(g,parts,moving,atkAnim,time,dt){
  const t=time*10;
  if(parts.legL){
    const sw=moving?Math.sin(t)*.55:0;
    parts.legL.rotation.x=lerp(parts.legL.rotation.x,sw,.4);
    parts.legR.rotation.x=lerp(parts.legR.rotation.x,-sw,.4);
  }
  if(parts.armL)parts.armL.rotation.x=lerp(parts.armL.rotation.x,moving?-Math.sin(t)*.35:Math.sin(time*2)*.05,.3);
  if(parts.armR){
    const atk=-Math.sin(atkAnim*Math.PI)*2.3;
    parts.armR.rotation.x=lerp(parts.armR.rotation.x,atkAnim>0?atk:(moving?Math.sin(t)*.3:-.25),.55);
  }
  if(parts.torso)parts.torso.position.y=(parts.torso.userData.y0??(parts.torso.userData.y0=parts.torso.position.y))+(moving?Math.abs(Math.sin(t))*.05:Math.sin(time*2)*.015);
  if(parts.cape)parts.cape.rotation.x=.3+(moving?.35:.08)+Math.sin(time*3)*.08;
}
const _fgSteps=[0.35,0.4,0.45,0.5,0.6,0.75,1.0];
function frameGuardTick(){
  const st=fxState._fg;if(!st||!fxState.aoPass)return;
  if(!st.enabled||SHOT||!FX.ao)return;
  const a=fxState.frames;if(a.length<30)return;
  const now=performance.now();
  if(now-st.lastAdjMs<650)return;
  const sorted=a.slice().sort((x,y)=>x-y);
  // 用最近帧间隔低分位估算屏幕原生刷新周期（5.56ms=180Hz, 6.94ms=144Hz, 16.67ms=60Hz）
  const p05=sorted[Math.floor(sorted.length*0.05)];
  const median=sorted[Math.floor(sorted.length*0.5)];
  if(!st.calibrated){
    if(fxState.frames.length>=100){
      const p05c=sorted[Math.floor(sorted.length*0.05)];
      const p90c=sorted[Math.floor(sorted.length*0.90)];
      const ratio=p90c/Math.max(0.5,p05c);
      st.unlocked=!(p05c>=4.1&&p05c<=17.5&&ratio<1.28); // 区分 vsync 锁相与手动 --disable-gpu-vsync
      st.baseRaf=st.unlocked?5.56:(p05c<9?Math.min(p05c,8.4):p05c);
      st.calibrated=true;st.lastAdjMs=now;
    }
    return;
  }
  const vp=st.baseRaf;
  const hiBar=st.unlocked?6.6:Math.min(20,vp*1.45); // vsync 下抓掉到更低刷新率档位(如180->90Hz)；无锁下抓持续>6.6ms
  let miss=0;for(let i=0;i<a.length;i++)if(a[i]>hiBar)miss++;
  const missRate=miss/a.length;
  const medBudget=st.unlocked?5.65:(vp<9?Math.max(5.85,vp*1.06):vp*1.06);
  const upMed=st.unlocked?5.3:vp*1.03;
  let idx=_fgSteps.findIndex(v=>v>=st.cur-0.001);if(idx<0)idx=_fgSteps.length-1;
  if((missRate>0.05||median>medBudget)&&idx>0){
    if(fxState._applyAoScale)fxState._applyAoScale(Math.max(0.35,_fgSteps[idx-1]));
    st.lastAdjMs=now;st.coolUp=now+2800;
  }else if(st.cur<st.base-0.01&&now>st.coolUp&&missRate<0.01&&median<upMed){
    st.lastAdjMs=now;st.coolUp=now+2600;
    if(fxState._applyAoScale)fxState._applyAoScale(Math.min(st.base,_fgSteps[Math.min(_fgSteps.length-1,idx+1)]));
  }
}
function _lpClips(rc){return rc.actions;}
function updatePlayerSkeleton(dt,time,PR){
  if(player.dead){
    if(!PR.dead)lpPlay(playerMesh,"Death",0.08,true,1.1,{force:true});
    lpTickRig(playerMesh,dt);return;
  }
  if(player.spinT>0){
    lpPlay(playerMesh,"Whirl",0.09,false,1.45);
    lpTickRig(playerMesh,dt);return;
  }
  if(player.atkAnim>0.85&&!PR.atkLatch){
    PR.atkLatch=true;
    const _wt=(typeof activeWeaponType==="function")?activeWeaponType():null;
    const ck0=player._castKind||(_wt==="bow"?"bow":(_wt==="wand"||_wt==="staff"||player.cls==="witch"?"cast":"slash"));
    let clipName=null, animTag=ck0;
    if(ck0==="whirl")clipName="2H_Melee_Attack_Spinning";
    else if(ck0==="bow"||_wt==="bow"&&ck0!=="cast"&&ck0!=="raise"){clipName="1H_Ranged_Shoot";animTag="bow";}
    else if(ck0==="raise")clipName="Spellcast_Raise";
    else if(_wt==="wand"||_wt==="staff"||ck0==="cast"){clipName="Spellcast_Shoot";animTag="cast";}
    else if(_wt==="dagger"){clipName="Dualwield_Melee_Attack_Slice";animTag="slash";}
    else if(_wt==="axe"||_wt==="mace"){
      PR.swingAlt=!PR.swingAlt;clipName=PR.swingAlt?"2H_Melee_Attack_Slice":"2H_Melee_Attack_Chop";animTag="slash";
    }else if(_wt==="sword"){clipName="1H_Melee_Attack_Slice_Diagonal";animTag="slash";}
    else {
      if(player.cls==="assassin")clipName="Dualwield_Melee_Attack_Slice";
      else if(player.cls==="slayer"||player.cls==="marauder"){PR.swingAlt=!PR.swingAlt;clipName=PR.swingAlt?"2H_Melee_Attack_Slice":"2H_Melee_Attack_Chop";}
      else clipName="1H_Melee_Attack_Slice_Diagonal";
    }
    const act=clipName&&PR.actions[clipName];
    const dur=act?act.getClip().duration:0.9;
    const targetDur=animTag==="bow"?0.32:animTag==="raise"?0.5:(_wt==="axe"||_wt==="mace"?0.4:0.35);
    const ts=clamp(dur/targetDur,0.9,3.2);
    lpPlay(playerMesh,animTag,0.07,true,ts,{clipKey:clipName||undefined,lockRatio:0.86});
  }else if(player.atkAnim<=0.12)PR.atkLatch=false;
  if(PR.lockT<=0){
    const _iwt=(typeof activeWeaponType==="function")?activeWeaponType():null;
    const _isem=player.moving?"Run":(typeof heroIdleSemanticForWeapon==="function"?heroIdleSemanticForWeapon(_iwt):"Idle");
    lpPlay(playerMesh,_isem,0.16,false,player.moving?1.28:1);
  }
  lpTickRig(playerMesh,dt);
}
function updateMonsterSkeleton(g,m,dt,inView){
  const R=g.userData.rig;if(!R)return;
  if(!inView&&!m.boss){R._skipDt=(R._skipDt||0)+dt;return;}
  const stepDt=Math.min(0.12,dt+(R._skipDt||0));R._skipDt=0;
  const isMage=m.type==="mage",isCreep=R.modelKey==="creep",isBow=R.modelKey==="skel_rogue";
  if(m.atkAnim>0.85&&!R.atkLatch){
    R.atkLatch=true;
    if(isCreep){
      lpPlay(g,"Attack",0.07,true,3.4,{clipKey:"Bite_Action",lockRatio:0.25});
    }else if(isMage){
      const act=R.actions["Spellcast_Shoot"],dur=act?act.getClip().duration:1;
      lpPlay(g,"Cast",0.08,true,clamp(dur/0.62,1,2.6),{clipKey:"Spellcast_Shoot",lockRatio:0.65});
    }else if(isBow){
      const act=R.actions["1H_Ranged_Shoot"],dur=act?act.getClip().duration:1;
      lpPlay(g,"Bow",0.08,true,clamp(dur/0.5,1,2.6),{clipKey:"1H_Ranged_Shoot",lockRatio:0.7});
    }else{
      R.swingAlt=!R.swingAlt;const ck=R.swingAlt?"1H_Melee_Attack_Slice_Diagonal":"2H_Melee_Attack_Slice";
      const act=R.actions[ck],dur=act?act.getClip().duration:0.9;
      lpPlay(g,"Slash",0.08,true,clamp(dur/0.55,1,3),{clipKey:ck,lockRatio:0.72});
    }
  }else if(m.atkAnim<=0.12)R.atkLatch=false;
  if(R.lockT<=0){
    const runTs=isCreep?2.5:(m.spd>2.2?1.3:1.05);
    lpPlay(g,m.moving?"Run":"Idle",0.15,false,m.moving?runTs:1);
  }
  lpTickRig(g,stepDt);
}
const _camLook=new THREE.Vector3();
function updateIsoCamera(dt,snap){
  let dy=camYawTarget-camYaw;while(dy>Math.PI)dy-=Math.PI*2;while(dy<-Math.PI)dy+=Math.PI*2;
  camYaw+=dy*(snap?1:(1-Math.exp(-9*dt)));
  if(Math.abs(dy)<0.0005)camYaw=camYawTarget;
  camYawCur=camYaw;
  dirLight.intensity=1.75;
  const aspect=VW/Math.max(1,VH);
  const aspectComp=aspect<1?Math.min(1.62,Math.pow(1/aspect,0.42)):1;
  const zEff=zoom*aspectComp;
  const horiz=10.8*zEff,h=9.2*zEff;
  const px=wx(player.x),pz=wz(player.y);
  const sa=Math.sin(camYaw),ca=Math.cos(camYaw);
  _v.set(px+sa*horiz,h,pz+ca*horiz);
  if(snap)camera.position.copy(_v);
  else{const k=1-Math.exp(-12*dt);camera.position.lerp(_v,k);}
  shake=Math.max(0,shake-dt*1.4);
  if(shake>0){camera.position.x+=R(-1,1)*shake*.5;camera.position.y+=R(-1,1)*shake*.3;camera.position.z+=R(-1,1)*shake*.5;}
  const fwdBias=horiz*(LP_MOBILE.isTouchUI?0.085:0.025);
  _camLook.set(px+sa*fwdBias,.5,pz+ca*fwdBias);
  camera.lookAt(_camLook);
  camera.updateMatrixWorld();
}
function applyLPQuality(mode){
  const t=LP_MOBILE.tier(mode),pr=window.lpEffectivePixelRatio?window.lpEffectivePixelRatio(mode):1;
  renderer.setPixelRatio(pr);renderer.setSize(VW,VH);
  if(composer.setPixelRatio)composer.setPixelRatio(pr);composer.setSize(VW,VH);
  renderer.shadowMap.enabled=!!t.shadow;dirLight.castShadow=!!t.shadow;
  setFX("ao",!!t.ao&&!LP_MOBILE.isMobile);
  if(window.lpApplyLowPostFx)window.lpApplyLowPostFx(mode);
  LP_VFX.setQualityScale(t.vfx);
  scene.traverse(o=>{if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(mm=>{mm.needsUpdate=true;});});
  if(playerMesh)playerMesh.traverse(o=>{if(o.isMesh)o.castShadow=!!t.shadow;});
  for(const m of monsters)if(m.mesh)m.mesh.traverse(o=>{if(o.isMesh)o.castShadow=!!t.shadow;});
}
function renderFrame(dt,time){
  frameGuardTick();
  // 玩家（按职业懒同步模型：换职/预设/读档全覆盖）
  if(playerMesh&&playerMesh.userData.clsId!==player.cls){
    disposeLPInstance(playerMesh);
    playerMesh=buildPlayerMesh();
    if(playerMesh)scene.add(playerMesh);
  }
  if(playerMesh){
    playerMesh.position.set(wx(player.x),0,wz(player.y));
    if(playerMesh.userData.rig){const _cwt=activeWeaponType();if(playerMesh.userData._wtypeCache!==_cwt){playerMesh.userData._wtypeCache=_cwt;syncHeroWeaponVisual(playerMesh,_cwt,{clsId:player.cls,shadow:LP_MOBILE.qualityMode==="high"});}}
    if(player.spinT<=0)orient(playerMesh,player.face);
    const PR=playerMesh.userData.rig;
    if(PR)updatePlayerSkeleton(dt,time,PR);
    else animateHumanoid(playerMesh,playerMesh.userData.parts,player.moving,player.atkAnim,time,dt);
    flashMats(playerMesh,player.hurtT>0.235,false);
    playerMesh.rotation.x=0;
  }

  // 怪物
  camera.updateMatrixWorld();
  _animFrMat.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  _animFrustum.setFromProjectionMatrix(_animFrMat);
  for(const m of monsters){
    const g=m.mesh;if(!g)continue;
    g.position.set(wx(m.x),0,wz(m.y));
    orient(g,m.face);
    _animSphere.center.set(g.position.x,1,g.position.z);
    const inView=SHOT||_animFrustum.intersectsSphere(_animSphere);
    if(g.userData.rig){
      updateMonsterSkeleton(g,m,dt,inView);
    }else if(inView&&g.userData.parts&&Object.keys(g.userData.parts).length)animateHumanoid(g,g.userData.parts,m.moving,m.atkAnim,time+m.animT,dt);
    if(g.userData.slimeBody){
      const hop=m.moving?Math.abs(Math.sin(time*7+m.animT)):0;
      g.position.y=hop*.42;
      const sq=1-hop*.22;
      g.userData.slimeBody.scale.set(1+(1-sq)*.8,.82*sq,1+(1-sq)*.8);
    }
    if(g.userData.crystal)g.userData.crystal.rotation.y+=dt*2;
    if(g.userData.ring)g.userData.ring.rotation.z+=dt*.8;
    flashMats(g,m.hitT>0.1,m.slowT>0);
    if(m.hpBar){m.hpBar.userData.fg.scale.x=m.hpBar.userData.w*clamp(m.hp/m.maxhp,0,1);
      m.hpBar.visible=m.aggro||m.hp<m.maxhp;}
    if(m.elite&&gameState!=="title"){
      if(!m.nameEl){
        const el=document.createElement("div");el.className="dmgNum mobName";
        el.style.cssText+=";color:#f0d048;font-size:11px;letter-spacing:1px";el.textContent=m.name;
        document.body.appendChild(el);m.nameEl=el;
      }
      const s=projectToScreen(wx(m.x),m.boss?4.1:(m.type==='crawler'?1.55:2.55),wz(m.y));
      m.nameEl.style.transform=`translate(${s.x}px,${s.y}px) translate(-50%,-100%)`;
      m.nameEl.style.display=(s.behind||s.x<-140||s.x>VW+140||s.y<-140||s.y>VH+140)?"none":"block";
    }
    if(m.boss){
      const bw=$("bossBarWrap");
      if(m.aggro&&!m.dead){bw.style.display="block";$("bossName").textContent=m.name;
        $("bossBarFill").style.width=clamp(m.hp/m.maxhp*100,0,100)+"%";}
      else bw.style.display="none";
    }
  }
  // 投射物
  for(const p of projectiles)if(p.mesh)p.mesh.position.set(wx(p.x),.95,wz(p.y));
  // 掉落
  for(const d of drops){
    if(!d.mesh)continue;
    d.mesh.position.set(wx(d.x),0,wz(d.y));
    if(d.mesh.userData.icon){d.mesh.userData.icon.rotation.y+=dt*2;
      d.mesh.userData.icon.position.y=.75+Math.sin((d.t||0)*3)*.12;}
    if(d.mesh.userData.ringMesh)d.mesh.userData.ringMesh.rotation.z+=dt*.45;
    if(d.kind==="item"&&d.item.rar>=2&&LP_VFX.ready){d._spT=(d._spT||0)+dt;if(d._spT>0.55){d._spT=0;LP_VFX.dropSparkle(d.x,d.y,RARITY[d.item.rar].color);}}
    if(d.kind==="item"&&d.item.rar>=2&&gameState!=="title"){
      if(!d.nameEl){
        const el=document.createElement("div");el.className="dmgNum mobName";
        el.style.cssText+=`;color:${RARITY[d.item.rar].color};font-size:11px`;el.textContent=d.item.name;
        document.body.appendChild(el);d.nameEl=el;
      }
      const s=projectToScreen(wx(d.x),1.9,wz(d.y));
      d.nameEl.style.transform=`translate(${s.x}px,${s.y}px) translate(-50%,-100%)`;
      d.nameEl.style.display=(!d.mesh.visible||s.behind||s.x<-180||s.x>VW+180||s.y<-100||s.y>VH+80)?"none":"block";
    }
  }
  // 火炬水晶与光晕动画（光池分配在 renderFrame 统一执行，shot 与 play 一致）
  for(let i=0;i<torchLights.length;i++){
    const t=torchLights[i];
    if(t.crystal){t.crystal.rotation.y+=dt*1.2;t.crystal.position.y=1.85+Math.sin(time*1.6+t.seed)*.09;}
    t.spr.material.opacity=.27+Math.sin(time*2+t.seed)*.05;
    t.spr2.material.opacity=.3+Math.sin(time*3+t.seed)*.05;
  }
  // 楼梯
  if(stairsRing){
    stairsRing.rotation.z+=dt*.6;
    const c=bossAlive?0xb080f0:0x50c8ff;
    if(stairsMesh&&stairsMesh.userData.vortex)stairsMesh.userData.vortex.rotation.z-=dt*1.5;
    stairsRing.material.color.set(c);stairsBeam.material.color.set(c);
    stairsBeam.material.opacity=(bossAlive?.08:.16)+Math.sin(time*2)*.04;
  }
  updateParticles(dt);updateEmbers(dt,time);updateFX(dt);updateWallOcclusion();
  if(LP_VFX.ready&&gameState!=="title"&&player){for(const t of torchLights){if(Math.hypot(t.x-player.x,t.y-player.y)<12.5)LP_VFX.torchTick(t,time,dt);}}
  // 伤害飘字
  for(const f of floaters){
    const s=projectToScreen(wx(f.x),1.9+f.t*1.2,wz(f.y));
    const sc=f.size>=20&&f.t<.18?1+(0.18-f.t)*3:1;
    f.el.style.transform=`translate(${s.x+f.ox}px,${s.y}px) translate(-50%,-50%) scale(${sc})`;
    f.el.style.opacity=1-f.t/1.1;
    f.el.style.display=s.behind?"none":"block";
  }
  // 相机
  if(gameState==="title"){
    const a=time*.1,cx=wx(player.x),cz=wz(player.y);
    camera.position.set(cx+Math.cos(a)*15,12,cz+Math.sin(a)*15);
    camera.lookAt(cx,1,cz);
    dirLight.intensity=1.65;
  }else{
    dirLight.intensity=1.65;
    updateIsoCamera(dt,false);
  }
  // 每帧更新主光与随身灯跟随（保证 shot 静止截图与实战光照完全一致）
  if(player){
    const px0=wx(player.x),pz0=wz(player.y);
    const _lsa=Math.sin(camYaw),_lca=Math.cos(camYaw);
    dirLight.position.set(px0+_lsa*9.5,12.5,pz0+_lca*9.5);dirLight.target.position.set(px0,0,pz0);dirLight.target.updateMatrixWorld();
    if(scene.userData.fillLight){const fl=scene.userData.fillLight;fl.position.set(px0-_lsa*7+_lca*5,8.5,pz0-_lca*7-_lsa*5);fl.target.position.set(px0,0.8,pz0);fl.target.updateMatrixWorld();fl.intensity=0.5;}
    playerLight.position.set(px0,2.7,pz0);
    playerLight.color.set(player.buffT>0?0xff7030:0xffbf78);
    playerLight.intensity=player.buffT>0?11:7;
    updateTorchPool(dt,time);
  }
  let _ci=0;
  {
    const _put=(ex,ey,rad,op)=>{const cm=contactPool[_ci++];if(!cm)return;
      cm.visible=true;cm.position.set(wx(ex),.02,wz(ey));cm.scale.set(rad*2.3,rad*2.3,1);cm.material.opacity=op;};
    if(player&&!player.dead)_put(player.x,player.y,.68,.56);
    for(const m of monsters)if(!m.dead&&m.mesh)_put(m.x,m.y,(m.r||.3)*1.2,m.boss?.72:m.elite?.62:.5);
  }
  for(; _ci<contactPool.length;_ci++)contactPool[_ci].visible=false;
  if(SHOT){updateIsoCamera(dt,true);}
  renderer.info.reset();
  if(renderer.__directDraw)renderer.render(scene,camera);else composer.render();
  window.__frameDrawStats={calls:renderer.info.render.calls,tris:renderer.info.render.triangles};
  if(SHOT||!_mmLastDraw||performance.now()-_mmLastDraw>=50)drawMinimap();
}

function updateTorchPool(dt,time){
  if(!torchPool.length||!player)return;
  const nowMs=performance.now();
  const moved=Math.abs(player.x-_torchSortX)+Math.abs(player.y-_torchSortY);
  if(nowMs-_torchSortT>80||moved>.4||!_torchNearest.length){
    _torchSortT=nowMs;_torchSortX=player.x;_torchSortY=player.y;
    // 无分配求最近 6 个：小规模插入排序到长度 6 的复用数组
    _torchNearest.length=0;
    for(let i=0;i<torchLights.length;i++){
      const t=torchLights[i];
      const d=(t.x-player.x)*(t.x-player.x)+(t.y-player.y)*(t.y-player.y);
      t._d=d;
      let k=_torchNearest.length;
      while(k>0&&_torchNearest[k-1]._d>d){_torchNearest[k]=_torchNearest[k-1];k--;}
      _torchNearest[k]=t;
      if(_torchNearest.length>6)_torchNearest.length=6;
    }
    // 目标槽位：保留仍在最近 6 中的原槽位（避免相邻火把争槽闪烁），其余槽位按距离递补
    const used=new Set();
    for(const s of torchPool){s.target=null;if(s.t&&_torchNearest.includes(s.t)&&!used.has(s.t)){s.target=s.t;used.add(s.t);}}
    let ni=0;
    for(const s of torchPool){
      if(s.target)continue;
      while(ni<_torchNearest.length&&used.has(_torchNearest[ni]))ni++;
      s.target=ni<_torchNearest.length?_torchNearest[ni++]:null;
    }
  }
  for(const s of torchPool){
    if(SHOT){
      s.t=s.target;s.fade=s.t?1:0;
    }else{
      if(s.t!==s.target){
        s.fade=Math.max(0,s.fade-dt*6);
        if(s.fade<=0.01){s.t=s.target;s.fade=s.t?Math.min(1,dt*6):0;}
      }else if(s.t){
        s.fade=Math.min(1,s.fade+dt*5);
      }
    }
    const cur=s.t;
    if(cur){
      s.light.position.set(cur.px,2.2,cur.pz);
      s.light.intensity=cur.base*(1+Math.sin(time*9+cur.seed)*.13+Math.sin(time*23+cur.seed*2)*.07)*s.fade;
      if(cur.spr){const fl=1+Math.sin(time*11+cur.seed)*.1+Math.sin(time*27+cur.seed)*.05;cur.spr.scale.set(1.55*fl,1.55*fl,1);}
      if(s.fade>0.4){}
    }else s.light.intensity=0;
  }
}

/* ---------------- 输入（3D 拾取） ---------------- */
const raycaster=new THREE.Raycaster(),groundPlane=new THREE.Plane(new THREE.Vector3(0,1,0),0);
cv.style.touchAction="none";
function pickWorld(e){
  const r=cv.getBoundingClientRect();
  const nx=((e.clientX-r.left)/r.width)*2-1,ny=-((e.clientY-r.top)/r.height)*2+1;
  raycaster.setFromCamera({x:nx,y:ny},camera);
  const hitP=new THREE.Vector3();
  raycaster.ray.intersectPlane(groundPlane,hitP);
  return{x:hitP.x/TILE+MW/2,y:hitP.z/TILE+MH/2,nx,ny};
}
// 鼠标键位统一由 initBuildSystem 中的 onCanvasPointerDownBuild 处理（支持左/中/右键改绑技能，屏蔽右键菜单）
cv.addEventListener("pointermove",e=>{const w=pickWorld(e);aimWorld={x:w.x,y:w.y};});
// 滚轮缩放与滚轮技能由 v12 统一处理
// 键盘快捷键与技能释放统一由 initBuildSystem 的 handleBuildKeyDown 处理

/* ---------------- WASD / 方向键移动（使用 e.code 物理键位，中文输入法下同样生效） ---------------- */
const moveKeys=new Set();
const MOVE_KEY_CODES=new Set(["KeyW","KeyA","KeyS","KeyD","ArrowUp","ArrowDown","ArrowLeft","ArrowRight"]);
window.addEventListener("keydown",e=>{
  if(!MOVE_KEY_CODES.has(e.code))return;
  if(gameState==="play"&&!e.ctrlKey&&!e.altKey&&!e.metaKey)e.preventDefault();
  moveKeys.add(e.code);
});
window.addEventListener("keyup",e=>{moveKeys.delete(e.code);});
window.addEventListener("blur",()=>{moveKeys.clear();});
document.addEventListener("visibilitychange",()=>{if(document.hidden)moveKeys.clear();});
function keyboardMoveVec(){
  if(!moveKeys.size||gameState!=="play")return null;
  if($("invPanel").style.display==="block"||$("charPanel").style.display==="block"||$("buildPanel").style.display==="block"||rebindCapture)return null;
  const on=(a,b)=>moveKeys.has(a)||moveKeys.has(b);
  const ix=(on("KeyD","ArrowRight")?1:0)-(on("KeyA","ArrowLeft")?1:0);
  const iy=(on("KeyW","ArrowUp")?1:0)-(on("KeyS","ArrowDown")?1:0);
  if(!ix&&!iy)return null;
  // 从当前相机矩阵推导屏幕右向量与水平前向向量（世界 XZ 平面），保证屏幕按哪走哪
  const e=camera.matrixWorld.elements;
  let rx=e[0],rz=e[2],rl=Math.hypot(rx,rz)||1;rx/=rl;rz/=rl;
  let fx=-e[8],fz=-e[10],fl=Math.hypot(fx,fz)||1;fx/=fl;fz/=fl;
  const wxv=rx*ix+fx*iy,wzv=rz*ix+fz*iy,l=Math.hypot(wxv,wzv)||1;
  return{x:wxv/l,y:wzv/l};
}

/* ---------------- 虚拟摇杆 ---------------- */
const joy={dx:0,dy:0,id:-1};
const joyOn=()=>joy.id!==-1;
if("ontouchstart" in window||navigator.maxTouchPoints>0)document.body.classList.add("touch");
const joyEl=$("joystick"),joyKnob=$("joyKnob");
function joySet(e){
  const r=joyEl.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
  let dx=(e.clientX-cx)/(r.width/2),dy=(e.clientY-cy)/(r.height/2);
  const l=Math.hypot(dx,dy);if(l>1){dx/=l;dy/=l;}
  joy.dx=dx;joy.dy=dy;
  joyKnob.style.transform=`translate(${dx*r.width*.32}px,${dy*r.height*.32}px)`;
}
joyEl.addEventListener("pointerdown",e=>{e.preventDefault();audio();joy.id=e.pointerId;
  try{joyEl.setPointerCapture(e.pointerId);}catch(err){}joySet(e);});
joyEl.addEventListener("pointermove",e=>{if(e.pointerId===joy.id)joySet(e);});
const joyEnd=e=>{if(e.pointerId===joy.id){joy.id=-1;joy.dx=joy.dy=0;joyKnob.style.transform="";}};
joyEl.addEventListener("pointerup",joyEnd);
joyEl.addEventListener("pointercancel",joyEnd);

/* ---------------- HUD / 面板 ---------------- */
const RINGTITLES=["秘境旅者","遗迹猎人","星辉征服者","天空传说"];
let _hudRefs=null,_hudCache={};
function _txt(el,v){if(_hudCache[el.id+":t"]!==v){_hudCache[el.id+":t"]=v;el.textContent=v;}}
function _sty(el,k,v){const key=el.id+":"+k;if(_hudCache[key]!==v){_hudCache[key]=v;el.style[k]=v;}}
function updateHUD(){ if(!player)return; updateBuildHUDImpl(); }
function log(html,keep=false){
  const el=$("log");if(keep&&el.children.length>5)el.removeChild(el.firstChild);
  const d=document.createElement("div");d.innerHTML=html;el.appendChild(d);
  while(el.children.length>6)el.removeChild(el.firstChild);
  setTimeout(()=>{d.style.transition="opacity 1s";d.style.opacity=0;setTimeout(()=>d.remove(),1000);},6000);
}
function flashDepth(txt){const el=$("levelFlash");el.textContent=txt;el.style.opacity=1;setTimeout(()=>el.style.opacity=0,1800);}
function togglePanel(id){
  if (id === "charPanel") id = "invPanel";
  const el=$(id),show=el.style.display!=="block";
  $("invPanel").style.display="none";$("charPanel").style.display="none";
  if($("buildPanel"))$("buildPanel").style.display="none";
  $("tooltip").style.display="none";hideBuildTip();
  if(show){
    el.style.display="block";
    if(id==="invPanel")renderInv();else if(id==="charPanel")renderChar();else if(id==="buildPanel")renderBuildPanel();
  }
}
$("btnInv").addEventListener("click",()=>togglePanel("invPanel"));
$("btnChar").addEventListener("click",()=>togglePanel("charPanel"));
function itemTooltip(it,cmp){
  let h=`<div class="tt-name" style="color:${RARITY[it.rar].color}">${it.name}</div>
    <div class="tt-type">${RARITY[it.rar].name} · ${SLOTS[it.slot].name} · 物品等级 ${it.ilvl}</div>`;
  if(it.dmg)h+=`<div class="tt-base">攻击力：${it.dmg}</div>`;
  if(it.armor)h+=`<div class="tt-base">护甲：${it.armor}</div>`;
  for(const a of it.aff)h+=`<div class="tt-aff">${AFFIXES[a.k].fmt(a.v)}</div>`;
  if(it.legTxt)h+=`<div class="tt-leg">「 ${it.legTxt} 」</div>`;
  if(cmp){
    const cur=player.equip[it.slot];h+=`<div class="tt-cmp">`;
    if(it.slot==="weapon"){const cd=cur&&cur.dmg?cur.dmg:0;
      h+=`对比已装备：攻击 ${cd} → ${it.dmg||0} <span style="color:${(it.dmg||0)>=cd?"#7aff8a":"#ff8a70"}">(${((it.dmg||0)-cd)>=0?"+":""}${(it.dmg||0)-cd})</span>`;}
    else if(cur){const ca=cur.armor||0;h+=`对比已装备：护甲 ${ca} → ${it.armor||0}`;}
    else h+="当前部位未装备";
    h+=`<br>出售价值：${it.gold} 金币</div>`;
  }
  return h;
}
function showTip(html,x,y){
  const tt=$("tooltip");tt.innerHTML=html;tt.style.display="block";
  const w=tt.offsetWidth,h=tt.offsetHeight;
  tt.style.left=clamp(x+16,4,VW-w-8)+"px";tt.style.top=clamp(y-h-10,4,VH-h-8)+"px";
}
function makeSlot(it,onClick,cmp=true){
  const d=document.createElement("div");d.className="slot"+(it?"":" empty");
  if(it){
    d.innerHTML=`<span style="filter:drop-shadow(0 0 4px ${RARITY[it.rar].color})">${SLOTS[it.slot].ico}</span><span class="ilv">${it.ilvl}</span>`;
    d.style.borderColor=RARITY[it.rar].color;d.style.boxShadow=`inset 0 0 10px ${RARITY[it.rar].color}22`;
    d.addEventListener("mousemove",e=>showTip(itemTooltip(it,cmp),e.clientX,e.clientY));
    d.addEventListener("mouseleave",()=>$("tooltip").style.display="none");
    d.addEventListener("click",e=>{onClick();showTip(itemTooltip(it,cmp),e.clientX,e.clientY);});
  }
  return d;
}
function renderInv() {
  normalizeLight(player);
  if (!player.inv) player.inv = [];
  if (player.inv.length > POE_INV_MAX) player.inv.length = POE_INV_MAX;
  const s = stats();
  const ip = $("invPanel");
  const wrap = document.createElement("div");
  wrap.className = "poeHubWrap";
  wrap.innerHTML = POE_UI.renderEquipHubHtml(poeHubCtx(s));
  ip.innerHTML = "";
  ip.appendChild(wrap);
}

$("sellWhite").addEventListener("click",()=>sellRarity(0));
$("sellBlue").addEventListener("click",()=>sellRarity(1));
function sellRarity(r){
  const its=player.inv.filter(i=>i.rar===r);
  if(!its.length){log("没有可出售的"+RARITY[r].name+"装备");return;}
  const g=its.reduce((a,i)=>a+i.gold,0);
  player.inv=player.inv.filter(i=>i.rar!==r);
  player.gold+=g;sfx("gold");renderInv();
  log("出售 "+its.length+" 件"+RARITY[r].name+"装备，获得 <span style='color:#f0d048'>"+g+"</span> 金币");
}
function renderChar(){
  const s=stats();
  const rows=[["等级",player.level+"（击杀 "+player.kills+"）"],
    ["力量",s.str+" → 提升攻击",player.points>0?"str":null],
    ["敏捷",s.dex+" → 提升暴击/法力",player.points>0?"dex":null],
    ["智慧",s.int+" → 法术伤害/法力/护盾",player.points>0?"int":null],
    ["体能",s.vit+" → 提升生命",player.points>0?"vit":null],
    ["────────","────────"],["攻击力",Math.round(s.dmg)],
    ["生命上限",s.maxhp],["能量护盾",s.es+"（脱战充能）"],["法力上限",s.maxmp+"（可用 "+s.usableMp+"，保留 "+s.resMp+"）"],
    ["护甲",Math.round(s.armor)+"（减伤 "+Math.round(s.armor*1.6/(100+s.armor*1.6)*100)+"%）"],
    ["暴击率",s.crit.toFixed(1)+"%"],["攻击速度","+"+s.as.toFixed(0)+"%"],
    ["移动速度","+"+s.ms.toFixed(0)+"%"],["生命偷取",s.ls+"%"],
    ["剩余属性点","<b style='color:#7aff8a'>"+player.points+"</b>"]];
  $("charStats").innerHTML=rows.map(([k,v,plus])=>
    `<div class="row"><span>${k}</span><span><b>${v}</b>${plus?` <span class="plus" data-stat="${plus}">+</span>`:""}</span></div>`).join("")
    +`<div class="statNote">每级获得 5 属性点 + 1 天赋点 · 点击 + 分配</div><div style="margin-top:10px;text-align:center"><button class="bpBtn gold" id="btnOpenBuildFromChar">打开技能 / 键位 / 星盘天赋构筑 (K)</button></div>`;
  $("charStats").querySelectorAll(".plus").forEach(b=>b.addEventListener("click",()=>{
    if(player.points<=0)return;player.points--;player[b.dataset.stat]++;recalc();sfx("buff");renderChar();
  }));
}
/* ---------------- 小地图 ---------------- */
const mm=$("minimap").getContext("2d");
let _mmBase=null,_mmDirty=true,_mmLastDraw=-1e9,_mmGenToken=0;
function drawMinimap(force){
  const nowMs=performance.now();
  if(!force&&!SHOT&&nowMs-_mmLastDraw<50)return;
  _mmLastDraw=nowMs;
  if(!_mmBase||_mmBaseToken!==_mmGenToken){_mmBase=document.createElement("canvas");_mmBase.width=_mmBase.height=132;_mmDirty=true;_mmBaseToken=_mmGenToken;}
  if(_mmDirty){
    const bg=_mmBase.getContext("2d");bg.clearRect(0,0,132,132);
    const sc=132/MW;bg.fillStyle="#4a3a26";
    for(let y=0;y<MH;y++)for(let x=0;x<MW;x++)if(explored[y][x]&&grid[y][x]===1)bg.fillRect(x*sc,y*sc,sc+.5,sc+.5);
    _mmDirty=false;
  }
  mm.clearRect(0,0,132,132);
  mm.drawImage(_mmBase,0,0);
  const sc=132/MW;
  if(explored[stairs.y][stairs.x]){mm.fillStyle=bossAlive?"#b080f0":"#50c8ff";mm.fillRect(stairs.x*sc-1,stairs.y*sc-1,4,4);}
  for(const m of monsters){if(!explored[Math.floor(m.y)]?.[Math.floor(m.x)])continue;
    mm.fillStyle=m.boss?"#ff5030":m.elite?"#f0d048":"#c04040";
    mm.fillRect(m.x*sc-1,m.y*sc-1,m.boss?4:2.5,m.boss?4:2.5);}
  mm.fillStyle="#7ab0ff";mm.beginPath();mm.arc(player.x*sc,player.y*sc,2.5,0,Math.PI*2);mm.fill();
}
/* ---------------- 存档 ---------------- */
const SAVE_KEY="astral_realms_online_test_save_v1";
/* =========================================================================
   星辉秘境 v12 · Build UI、键位绑定捕获、输入分发与初始化
   所有函数声明；事件监听与 DOM 初始化统一在 initBuildSystem() 中执行。
   ========================================================================= */

let buildPanelTab = "skills";
let buildSelectedSlot = 0;
let buildSupportSocket = 0;
let rebindCapture = null;
let rebindHandlers = null;
let buildToastText = "";
let buildToastErr = false;
let _buildInited = false;
let lastSkillBarKeySig = "";

function setBuildToast(msg, isErr = false) {
  buildToastText = msg || "";
  buildToastErr = !!isErr;
}

function anyBuildBlocking() {
  if (rebindCapture) return true;
  const bp = document.getElementById("buildPanel");
  if (bp && bp.style.display === "block") return true;
  const ip = document.getElementById("invPanel");
  if (ip && ip.style.display === "block") return true;
  return false;
}

/* ---------------- 独立暗金 Tooltip ---------------- */
function showBuildTip(html, x, y) {
  const tip = $("buildTip");
  if (!tip) return;
  tip.innerHTML = html;
  tip.style.display = "block";
  tip.style.left = "-9999px"; tip.style.top = "0px";
  const w = tip.offsetWidth || 300, h = tip.offsetHeight || 160;
  let lx = x + 18, ly = y - h - 16;
  if (lx + w > window.innerWidth - 8) lx = x - w - 16;
  lx = Math.max(8, Math.min(window.innerWidth - w - 8, lx));
  if (ly < 8) ly = Math.min(window.innerHeight - h - 8, y + 20);
  ly = Math.max(8, ly);
  tip.style.left = Math.round(lx) + "px";
  tip.style.top = Math.round(ly) + "px";
}
function hideBuildTip() { const t = $("buildTip"); if (t) t.style.display = "none"; }

function skillGemHtml(color, ico, supColor = false) {
  const innerBg = supColor
    ? "background:radial-gradient(circle at 35% 30%, #c8ffd8, #3aa862 55%, #14522a 100%);box-shadow:inset 0 0 6px rgba(0,0,0,.6)"
    : `background:radial-gradient(circle at 35% 28%, #fff2d0 0%, ${color} 38%, #1b140c 92%);box-shadow:inset 0 0 7px rgba(0,0,0,.7)`;
  const outerBg = supColor ? "background:linear-gradient(135deg,#d8e8dc,#4e7a5c)" : "background:linear-gradient(135deg,#e8d49c,#6e5732)";
  return `<span class="gemHex ${supColor ? "gemSupHex" : ""}" style="${outerBg}"><span class="gemHexInner" style="${innerBg}"><span class="glyph">${ico}</span></span></span>`;
}
function supportMiniDotsHtml(sl) {
  if (!sl || !sl.skill) return `<div class="supdots"><i></i><i></i></div>`;
  const sk = SKILL_MAP[sl.skill];
  const a = sl.sup && sl.sup[0], b = sl.sup && sl.sup[1];
  return `<div class="supdots"><i class="${a ? "on" : ""} ${sl.sup[0] === "coc" || sl.sup[0] === "cwdt" ? "coc" : ""}" style="${a && SUPPORT_MAP[a] ? "background:" + SUPPORT_MAP[a].color + ";" : ""}"></i><i class="${b ? "on" : ""} ${sl.sup[1] === "coc" || sl.sup[1] === "cwdt" ? "coc" : ""}" style="${b && SUPPORT_MAP[b] ? "background:" + SUPPORT_MAP[b].color + ";" : ""}"></i></div>`;
}

function skillTooltipHtml(sk, spec, footerText) {
  let h = `<div class="btTitle" style="color:${sk.color}">${sk.ico} ${sk.name}</div>`;
  h += `<div class="btSub">${sk.tags.map(t => `<span class="btTag">${SKILL_ICO_TAG(t)}</span>`).join("")}</div>`;
  h += `<div class="btLine">${sk.desc}</div>`;
  h += `<div class="btLine" style="color:#b8a888;margin-top:5px">基础：蓝耗 ${sk.mp} · 冷却 ${sk.cd}s${sk.tags.includes("aura") ? ` · 保留法力 ${sk.reservePct}%` : ""}${sk.dmgMul ? ` · 伤害倍率 ${Math.round(sk.dmgMul * 100)}%` : ""}</div>`;
  if (spec) {
    h += `<div class="btSpec">`;
    if (spec.isAura) {
      h += `状态：${player.slots[spec.slotIdx] && player.slots[spec.slotIdx].on ? "<b style='color:#ffd86a'>已开启</b>" : "未开启"} · 基础保留 ${sk.reservePct}%<br>`;
      h += `当前法力保留合计：${player.statsCacheRes || stats().resMp} / ${stats().maxmp}（可用 ${stats().usableMp}）`;
    } else if (spec.isMinion) {
      h += `召唤伤害加成：×${spec.minionDmgMul.toFixed(2)} · 幽魂上限：<b>${spec.minionCap}</b> 只<br>当前存活幽魂：${minions.length} 只 · 蓝耗 <b>${spec.mpCost}</b> · 冷却 <b>${spec.cd.toFixed(2)}s</b>`;
    } else if (sk.tags.includes("buff")) {
      h += `增益：7 秒 攻速 +35% / 移速 +30% / 伤害 +25%<br>蓝耗 <b>${spec.mpCost}</b> · 冷却 <b>${spec.cd.toFixed(2)}s</b>`;
    } else {
      h += `面板均伤/发：<b>${Math.round(spec.rawPerHit)}</b> · 暴击率 <b>${spec.critChance.toFixed(1)}%</b> · 暴伤 <b>${spec.critMult.toFixed(2)}×</b><br>`;
      h += `蓝耗 <b>${spec.mpCost}</b> · 冷却 <b>${spec.cd.toFixed(2)}s</b>`;
      if (spec.projCount) h += ` · 投射物 <b>${spec.projCount}</b>`;
      if (spec.aoeR && !spec.projCount) h += ` · 范围 <b>${spec.aoeR.toFixed(1)}</b> 格`;
      if (spec.pierce > 0) h += `<br>穿透 <b>${spec.pierce}</b>`;
      if (spec.chains > 0) h += ` · 弹射/跳跃 <b>${spec.chains}</b> 次`;
      if (spec.supIds.length) {
        h += `<br>已连辅助：${spec.supIds.map(id => `<span style="color:#7ef0a0">${SUPPORT_MAP[id].name}</span>`).join(" · ")}`;
      }
    }
    h += `</div>`;
  }
  if (sk.tags.includes("coc")) h += `<div class="btWarn">已连接 CoC</div>`;
  if (footerText) h += `<div class="btSub" style="margin:6px 0 0;color:#e8c878">${footerText}</div>`;
  return h;
}

function supportTooltipHtml(sp, reason = null, slotSk = null) {
  let h = `<div class="btTitle" style="color:${sp.color}">${sp.ico} ${sp.name}（辅助宝石）</div>`;
  h += `<div class="btSub">蓝耗倍率 ×${sp.mpMul} · ${sp.short}</div>`;
  h += `<div class="btLine">${sp.desc}</div>`;
  if (slotSk) {
    const ok = slotSk ? supDefAllowCheck(sp, slotSk, null) : true;
    if (ok === true) h += `<div class="btSpec" style="color:#8ef0a8">✓ 可连携到【${slotSk.name}】</div>`;
    else h += `<div class="btWarn">不可连携：${ok}</div>`;
  } else if (reason) h += `<div class="btWarn">${reason}</div>`;
  h += `<div class="btSub" style="margin:5px 0 0;color:#e8c878">点击镶嵌到当前选中的辅助孔位</div>`;
  return h;
}

function talentTooltipHtml(id) {
  try { const _ph = poeRenderTalentTooltip(id); if (_ph) return _ph; } catch (e) {}
  const n = TALENT_MAP[id];
  if (!n) return "";
  const lit = (player.talents || []).indexOf(id) >= 0;
  const c = canAllocTalent(id, player);
  let h = `<div class="btTitle" style="color:${TALENT_GROUP_COLOR[n.group]}">${n.keystone ? "✦ 关键天赋 · " : "星点 · "}${n.name}</div>`;
  h += `<div class="btLine">${n.desc}</div>`;
  if (lit) h += `<div class="btSpec" style="color:#ffd86a">✓ 已点亮</div>`;
  else if (c.ok) h += `<div class="btSpec" style="color:#8effb0">可点亮（点击消耗 1 天赋点，当前剩余 ${player.talentPoints}）</div>`;
  else h += `<div class="btWarn">未解锁：${c.why}</div>`;
  return h;
}

/* ---------------- 药水（保留槽 4 兼容，也可自由绑定到任意键/鼠标键） ---------------- */
function usePotion() {
  if (gameState !== "play" || player.dead) return false;
  if (player.potionCd > 0) return false;
  if (player.potions <= 0) {
    if (performance.now() - mpShortToastT > 1200) { mpShortToastT = performance.now(); addFloater(player.x, player.y - 0.6, "没有药水了", "#ff8a70", 14); }
    return false;
  }
  const s = stats();
  player.potions--; player.potionCd = 1; player.hp = Math.min(s.maxhp, player.hp + s.maxhp * 0.55);
  sfx("potion"); spawnBurst(player.x, player.y, 0xff4060, 22, 2.5); addFloater(player.x, player.y, "生命药水 +" + Math.round(s.maxhp * 0.55), "#7aff8a", 14);
  return true;
}

/* ---------------- HUD 技能栏与刷新（9 格：0..7 技能槽 + 8 药水） ---------------- */
function primaryBindLabelForAction(action, slotIdx) {
  const list = inputsForAction(action, player);
  if (list.length) {
    // 优先展示鼠标键（直观展示鼠标左右中键绑定成果）
    list.sort((a, b) => (/^Mouse/.test(b) ? 1 : 0) - (/^Mouse/.test(a) ? 1 : 0));
    return shortBind(list[0]);
  }
  return "未绑";
}

function buildSkillBar() {
  _hudRefs = null; _hudCache = {};
  const bar = $("skillBar");
  if (!bar || !player) return;
  normalizeLight(player);
  bar.innerHTML = "";
  for (let i = 0; i < 9; i++) {
    const d = document.createElement("div");
    d.className = "skill"; d.id = "sk" + i;
    if (i < 8) {
      const sl = player.slots[i];
      const sk = sl.skill ? SKILL_MAP[sl.skill] : null;
      const spec = sk ? calcSkillSpec(i) : null;
      if (!sk) {
        d.classList.add("skillEmpty");
        d.innerHTML = `<span class="key">${primaryBindLabelForAction(i)}</span><span class="ico">◇</span><div class="cdmask" style="height:0"></div><div class="cdnum"></div>`;
        d.dataset.maxcd = "1";
      } else {
        const isAura = sk.tags.includes("aura");
        if (isAura && sl.on) d.classList.add("auraOn");
        if (!POE_DATA.canSkillUseWeapon(sk, activeWeaponType())) d.classList.add("wMismatch");
        d.innerHTML = `<div class="skGlow" style="background:radial-gradient(circle at 50% 40%,${sk.color},transparent 74%)"></div>
          ${isAura ? `<span class="auraDot"></span>` : ""}
          <span class="key">${primaryBindLabelForAction(i)}</span>
          <span class="ico">${sk.ico}</span>
          <span class="cost">${isAura ? (sk.reservePct + "%") : (spec ? spec.mpCost : sk.mp)}</span>
          <span class="cnt"></span>${supportMiniDotsHtml(sl)}
          <div class="cdmask" style="height:0"></div><div class="cdnum"></div>`;
        d.dataset.maxcd = String(spec ? Math.max(0.25, spec.cd) : sk.cd || 1);
      }
      d.addEventListener("pointerdown", e => {
        e.preventDefault(); e.stopPropagation(); audio(); hideBuildTip();
        if (e.button === 2) {
          buildSelectedSlot = i; buildSupportSocket = 0;
          openBuildPanel("skills", true);
          return;
        }
        if (e.button === 1) return;
        castSlot(i, { discrete: true });
      });
      d.addEventListener("pointerenter", e => {
        const sk2 = sl.skill ? SKILL_MAP[sl.skill] : null;
        if (!sk2) { showBuildTip(`<div class="btTitle">空技能槽 ${i + 1}</div><div class="btLine">空技能槽：把技能石镶进身上装备的孔位即可自动获得技能（按 I 打开装备台镶嵌，或按 K 在技能页研习技能石）。</div><div class="btSub" style="color:#e8c878">左键打开技能库 · 右键也可打开</div>`, e.clientX, e.clientY); return; }
        const bindsTxt = inputsForAction(i, player).map(inputLabel).join(" / ") || "未绑定按键";
        showBuildTip(skillTooltipHtml(sk2, calcSkillSpec(i), `绑定键位：${bindsTxt} · 左键释放 · 右键打开连携面板`), e.clientX, e.clientY);
      });
      d.addEventListener("pointermove", e => {
        const sk2 = sl.skill ? SKILL_MAP[sl.skill] : null;
        const bindsTxt = inputsForAction(i, player).map(inputLabel).join(" / ") || "未绑定按键";
        if (sk2) showBuildTip(skillTooltipHtml(sk2, calcSkillSpec(i), `绑定键位：${bindsTxt} · 左键释放 · 右键打开连携面板`), e.clientX, e.clientY);
      });
      d.addEventListener("pointerleave", hideBuildTip);
    } else {
      // 药水格
      d.style.borderColor = "#8a4838";
      d.innerHTML = `<div class="skGlow" style="background:radial-gradient(circle at 50% 45%,#ff4050,transparent 74%);opacity:.24"></div>
        <span class="key">${primaryBindLabelForAction("potion")}</span><span class="ico">🧪</span><span class="cnt"></span>
        <div class="cdmask" style="height:0"></div><div class="cdnum"></div>`;
      d.dataset.maxcd = "1";
      d.addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); audio(); usePotion(); });
      d.addEventListener("pointerenter", e => {
        const bl = inputsForAction("potion", player).map(inputLabel).join(" / ") || "未绑定";
        showBuildTip(`<div class="btTitle" style="color:#ff8a80">🧪 生命药水</div><div class="btLine">立即回复 55% 最大生命，冷却 1 秒。剩余药水 <b>${player.potions}</b> 瓶（击杀怪物掉落，走近自动拾取）。</div><div class="btSub" style="color:#e8c878">当前绑定：${bl}（可在键位面板改绑到鼠标中键等）</div>`, e.clientX, e.clientY);
      });
      d.addEventListener("pointerleave", hideBuildTip);
    }
    bar.appendChild(d);
  }
}

function updateBuildHUDImpl() {
  normalizeLight(player);
  const s = stats();
  if (!_hudRefs) {
    const r = {
      hpLiq: document.querySelector("#hpOrb .liquid"), mpLiq: document.querySelector("#mpOrb .liquid"),
      hpText: $("hpText"), mpText: $("mpText"), pLevel: $("pLevel"), pGold: $("pGold"), pGoldLv: $("pGoldLv"),
      expFill: $("expFill"), hurt: $("hurtFlash"), sk: [], mpRes: $("mpReserveBar"),
      pEs: $("pEsText"), pRes: $("pResText"), pCls: $("pClassNm")
    };
    r.hpLiq.id = "hpLiq"; r.mpLiq.id = "mpLiq";
    if (r.mpRes) r.mpRes.id = "mpReserveBar";
    for (let i = 0; i < 9; i++) {
      const el = $("sk" + i);
      if (el) {
        r.sk[i] = { el, mask: el.querySelector(".cdmask"), num: el.querySelector(".cdnum"), cnt: el.querySelector(".cnt") };
        if (r.sk[i].mask) r.sk[i].mask.id = "skm" + i;
        if (r.sk[i].num) r.sk[i].num.id = "skn" + i;
        if (r.sk[i].cnt) r.sk[i].cnt.id = "skc" + i;
      }
    }
    _hudRefs = r;
  }
  const r = _hudRefs;
  _sty(r.hpLiq, "height", clamp(player.hp / s.maxhp * 100, 0, 100) + "%");
  _sty(r.mpLiq, "height", clamp(player.mp / Math.max(1, s.maxmp) * 100, 0, 100) + "%");
  if (r.mpRes) _sty(r.mpRes, "height", (s.resFrac * 100).toFixed(1) + "%");
  _txt(r.hpText, Math.ceil(player.hp) + " / " + s.maxhp);
  _txt(r.mpText, Math.floor(player.mp) + " / " + s.usableMp);
  _txt(r.pLevel, String(player.level));
  _txt(r.pGold, fmt(player.gold));
  _txt(r.pGoldLv, RINGTITLES[clamp(Math.floor((depth - 1) / 5), 0, 3)]);
  if (r.pEs) _txt(r.pEs, Math.round(player.shield || 0) + "/" + s.es);
  if (r.pRes) _txt(r.pRes, String(s.resMp));
  const cls = CLASSES[player.cls] || CLASSES.slayer;
  if (r.pCls) {
    _txt(r.pCls, cls.name + " · " + cls.spec);
    const cCol = cls.color;
    if (_hudCache.clsColor !== cCol) { _hudCache.clsColor = cCol; r.pCls.style.color = cCol; }
  }
  const need = Math.round(60 * Math.pow(player.level, 1.45));
  _sty(r.expFill, "width", clamp(player.exp / need * 100, 0, 100) + "%");
  const hf = Math.max(0, parseFloat(r.hurt.style.opacity || 0) - 0.04);
  if (hf > 0 || _hudCache.hurtPos) r.hurt.style.opacity = hf;
  _hudCache.hurtPos = hf > 0;

  for (let i = 0; i < 9; i++) {
    const it = r.sk[i]; if (!it || !it.mask || !it.num) continue;
    if (i < 8) {
      const sl = player.slots[i];
      const sk = sl && sl.skill ? SKILL_MAP[sl.skill] : null;
      const cd = player.cds[i] || 0, max = parseFloat(it.el.dataset.maxcd || "1") || 1;
      _sty(it.mask, "height", clamp(cd / max * 100, 0, 100) + "%");
      _txt(it.num, cd > 0.06 ? (cd < 1 ? cd.toFixed(1) : String(Math.ceil(cd))) : "");
      const bc = sl && sl.on ? "#ffd970" : (!sk ? "#5a4a32" : (player.mp < ((calcSkillSpecFastCost(i, sk)))) ? "#5a4335" : "#6d5a3b");
      _sty(it.el, "borderColor", bc);
    } else {
      const cd = player.potionCd || 0;
      _sty(it.mask, "height", clamp(cd * 100, 0, 100) + "%");
      _txt(it.num, "");
      if (it.cnt) _txt(it.cnt, String(player.potions));
    }
  }
}
// 蓝耗不足边框快速计算（不构造 features 数组减少 GC）
function calcSkillSpecFastCost(i, sk) {
  if (!sk || sk.tags.includes("aura")) return 0;
  let mpMul = 1;
  const sl = player.slots[i];
  if (sl && sl.sup) for (const sid of sl.sup) if (sid && SUPPORT_MAP[sid]) mpMul *= SUPPORT_MAP[sid].mpMul;
  return Math.max(1, Math.round(sk.mp * mpMul));
}

/* ---------------- 输入分发（统一走 player.binds） ---------------- */
function triggerInputAction(code, extra = {}) {
  if (gameState !== "play" || player.dead || anyBuildBlocking()) return;
  const action = player.binds ? player.binds[code] : undefined;
  if (action === undefined) return;
  if (action === "move") {
    const w = aimWorld || { x: player.x + Math.cos(player.face || 0) * 2, y: player.y + Math.sin(player.face || 0) * 2 };
    // 射线优先精确点中怪物模型
    let mob = null;
    if (extra.nx !== undefined && typeof raycaster !== "undefined") {
      raycaster.setFromCamera({ x: extra.nx, y: extra.ny }, camera);
      const meshes = monsters.filter(m => !m.dead && m.mesh).map(m => m.mesh);
      const hits = raycaster.intersectObjects(meshes, true);
      if (hits.length) { let o = hits[0].object; while (o && !o.userData.mob) o = o.parent; if (o && o.userData.mob) mob = o.userData.mob; }
    }
    const shiftHeld = heldInputs.has("ShiftLeft") || heldInputs.has("ShiftRight");
    if (mob && !shiftHeld) {
      player.target = mob; player.path = []; player.repathT = 0;
      if (dist(mob, player) < basicAttackRange() && player.atkT <= 0) playerAttack(mob);
      return;
    }
    tryBasicAttackOrMoveAtGround(w.x, w.y, false, (extra.nx !== undefined && !mob) ? { nx: extra.nx, ny: extra.ny } : null);
  } else if (action === "potion") {
    usePotion();
  } else if (typeof action === "number") {
    castSlot(action, extra);
  }
}

function handleBuildKeyDown(e) {
  if (rebindCapture) return;
  const tag = (e.target && e.target.tagName) || "";
  if ((tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") && e.key !== "Escape") return;
  if (e.key === "F2" || e.code === "F2") return;

  if (e.code === "Escape") {
    $("invPanel").style.display = "none";
    $("charPanel").style.display = "none";
    if ($("buildPanel")) $("buildPanel").style.display = "none";
    $("tooltip").style.display = "none";
    hideBuildTip();
    heldInputs.clear();
    return;
  }
  if (gameState !== "play") return;
  heldInputs.add(e.code);
  if (RESERVED_BIND_CODES.has(e.code)) {
    if (!e.repeat) {
      if (e.code === "KeyI") { hideBuildTip(); togglePanel("invPanel"); }
      else if (e.code === "KeyC") { hideBuildTip(); togglePanel("charPanel"); }
      else if (e.code === "KeyK" || e.code === "KeyB") { hideBuildTip(); openBuildPanel(buildPanelTab, false); }
    }
    return;
  }
  // 空格、Tab 等阻止浏览器默认滚动/焦点行为
  e.preventDefault();
  if (!e.repeat) triggerInputAction(e.code, { discrete: true });
}
function handleBuildKeyUp(e) { heldInputs.delete(e.code); }

/* ---------------- 改键捕获（支持键盘 / 鼠标左中右侧键 / 滚轮） ---------------- */
function actionDisplayName(action) {
  if (action === "move") return "🚶 移动 / 普攻";
  if (action === "potion") return "🧪 生命药水";
  if (typeof action === "number") {
    const sl = player.slots[action];
    const sk = sl && sl.skill ? SKILL_MAP[sl.skill] : null;
    return `技能槽 ${action + 1}：${sk ? sk.ico + " " + sk.name : "（空槽）"}`;
  }
  return String(action);
}
function beginRebindAction(action) {
  if (typeof action === "number") {
    const sl = player.slots[action];
    if (!sl || !sl.skill) { setBuildToast("该技能槽为空，请先放入主动技能石再改绑按键。", true); if ($("buildPanel").style.display === "block") renderBuildPanel(); return; }
  }
  if (rebindCapture) stopRebindCapture();
  heldInputs.clear();
  rebindCapture = { action };
  const ov = $("rebindOverlay");
  $("rebindTargetName").textContent = actionDisplayName(action);
  $("rebindErr").textContent = "";
  ov.style.display = "flex";
  hideBuildTip();

  const onKey = (e) => {
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.code === "Escape") { stopRebindCapture(); return; }
    if (e.repeat) return;
    finishRebindAttempt(e.code);
  };
  const onPointer = (e) => {
    if (e.target && e.target.closest && e.target.closest("[data-cancel-rebind]")) {
      e.preventDefault(); e.stopImmediatePropagation();
      stopRebindCapture(); return;
    }
    e.preventDefault(); e.stopImmediatePropagation();
    const code = MOUSE_BTN_MAP[e.button];
    if (!code) { $("rebindErr").textContent = "该鼠标按键暂不支持绑定"; return; }
    finishRebindAttempt(code);
  };
  const onWheel = (e) => {
    e.preventDefault(); e.stopImmediatePropagation();
    const code = e.deltaY < 0 ? "WheelUp" : "WheelDown";
    if (!rebindHandlers || rebindHandlers.lastWheel && performance.now() - rebindHandlers.lastWheel < 250) return;
    if (rebindHandlers) rebindHandlers.lastWheel = performance.now();
    finishRebindAttempt(code);
  };
  const onContext = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  rebindHandlers = { onKey, onPointer, onWheel, onContext, lastWheel: 0 };
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("pointerdown", onPointer, true);
  window.addEventListener("mousedown", onContext, true);
  window.addEventListener("contextmenu", onContext, true);
  window.addEventListener("wheel", onWheel, { passive: false, capture: true });
}
function finishRebindAttempt(code) {
  if (!rebindCapture) return;
  const action = rebindCapture.action;
  const prevBinds = Object.assign({}, player.binds || {});
  const r = rebindInput(code, action, player);
  if (!r.ok) {
    $("rebindErr").textContent = "✕ " + r.msg + " — 请换一个键（Esc 取消）";
    sfx("hurt", 0.4);
    return;
  }
  stopRebindCapture();
  buildSkillBar();
  if ($("buildPanel") && $("buildPanel").style.display === "block") renderBuildPanel();
  // 提示交换详情
  const displacedKey = Object.keys(prevBinds).find(k => k !== code && prevBinds[k] !== undefined && player.binds[k] !== prevBinds[k] && player.binds[k] === prevBinds[code]);
  let msg = `键位已改：<b style="color:#ffd86a">${inputLabel(code)}</b> → <b>${actionDisplayName(action)}</b>`;
  if (prevBinds[code] !== undefined && prevBinds[code] !== action) {
    msg += `（原 ${inputLabel(code)} 的【${actionDisplayName(prevBinds[code])}】已自动交换到腾出的按键）`;
  }
  log(msg, true);
}
function stopRebindCapture() {
  if (rebindHandlers) {
    window.removeEventListener("keydown", rebindHandlers.onKey, true);
    window.removeEventListener("pointerdown", rebindHandlers.onPointer, true);
    window.removeEventListener("mousedown", rebindHandlers.onContext, true);
    window.removeEventListener("contextmenu", rebindHandlers.onContext, true);
    window.removeEventListener("wheel", rebindHandlers.onWheel, true);
  }
  rebindHandlers = null;
  rebindCapture = null;
  const ov = $("rebindOverlay"); if (ov) ov.style.display = "none";
  heldInputs.clear();
  // 吞掉改键结束瞬间残余的一次 click，防止误触底层按钮
  const swallow = (ev) => { ev.preventDefault(); ev.stopImmediatePropagation(); };
  window.addEventListener("click", swallow, true);
  setTimeout(() => window.removeEventListener("click", swallow, true), 90);
}

/* ---------------- Build 大面板打开 / 切换 / 渲染 ---------------- */
function openBuildPanel(tab = "skills", forceOpen = false) {
  const bp = $("buildPanel");
  if (!bp) return;
  const alreadyOpen = bp.style.display === "block";
  buildPanelTab = tab || buildPanelTab;
  if (forceOpen || !alreadyOpen) {
    $("invPanel").style.display = "none"; $("charPanel").style.display = "none";
    $("tooltip").style.display = "none"; hideBuildTip();
    bp.style.display = "block";
  } else if (!forceOpen && alreadyOpen) {
    bp.style.display = "none"; hideBuildTip();
    return;
  }
  renderBuildPanel();
}
function renderBuildPanel() {
  const bp = $("buildPanel");
  if (!bp || bp.style.display !== "block") return;
  normalizeLight(player);
  bp.querySelectorAll(".bpTab").forEach(b => b.classList.toggle("on", b.dataset.bptab === buildPanelTab));
  for (const t of ["skills", "binds", "class"]) {
    const pg = $("bpPage_" + t);
    if (pg) { pg.style.display = (t === buildPanelTab) ? "block" : "none"; pg.classList.toggle("on", t === buildPanelTab); }
  }
  const container = $("bpPage_" + buildPanelTab);
  if (!container) return;
  const scrollTop = container.scrollTop;
  if (buildPanelTab === "skills") container.innerHTML = renderSkillsPageHtml();
  else if (buildPanelTab === "binds") container.innerHTML = renderBindsPageHtml();
  else container.innerHTML = renderClassPageHtml();
  container.scrollTop = scrollTop;
  // 天赋星点悬停事件（每次 innerHTML 替换后委派绑定在容器上已在外部绑定一次即可，此处不需要重复绑）
}

function toastBarHtml() {
  return `<div class="bpToast" style="display:${buildToastText ? "block" : "none"};${buildToastErr ? "border-color:#a85444;background:rgba(74,24,18,.65);color:#ffc4b4" : ""}">${buildToastText}</div>`;
}

function renderSkillsPageHtml() {
  return POE_UI.renderPoeSkillsPageHtml(poeSkillsPageCtx());
}

function renderBindsPageHtml() {
  let h = toastBarHtml();
  h += `<div class="bpSectionTitle" style="margin-top:0">一键键位方案 <span class="bpMiniNote">点任意槽位再按新键即可改绑；WASD / 系统键保留不占用。移动端推摇杆/按技能钮时自动战斗会让位。</span></div>`;
  h += `<div class="schemeRow">
    <button class="bpBtn gold" data-keyscheme="default">🎮 标准 ARPG（左键移动普攻 / 右键主技能 / 中键控场）</button>
    <button class="bpBtn blue" data-keyscheme="mouseattack">🖱️ 左键主攻流（左键主输出技能按住连放 / Tab 辅助移动）</button>
  </div>`;
  h += `<div class="bpHint" style="margin-bottom:10px">
    <b>改绑方式</b>：点击右侧「改绑」后，直接按下你想用的<b>键盘键、鼠标左键、鼠标中键、鼠标右键</b>或滚轮即可；也可以直接点每行的 <b>[左] [中] [右]</b> 一键绑定到鼠标对应按键。<br>
    <b>自动交换</b>：新键若已被占用，系统会把被顶掉的技能/移动自动换到腾出的键上，永不丢键。<b>WASD / 方向键</b>移动始终保留；<b>按住 Shift</b> 原地施法/攻击不走位。
  </div>`;

  const rowHtml = (action, icon, title, sub) => {
    const inputs = inputsForAction(action, player).map(k => `<span class="keyCap" title="${inputLabel(k)}">${inputLabel(k)}</span>`).join("");
    const dataTarget = action;
    return `<div class="bindRow">
      <div><div class="bindActionName"><span style="font-size:18px">${icon}</span> ${title}</div><div class="bindActionSub">${sub}</div></div>
      <div class="bindKeyList">${inputs || `<span class="keyCap none">未绑定</span>`}</div>
      <div class="bindBtnGroup">
        <button class="bpBtn sm" data-act="quickmouse" data-mouse="MouseLeft" data-target="${dataTarget}" title="绑定到鼠标左键">左键</button>
        <button class="bpBtn sm" data-act="quickmouse" data-mouse="MouseMiddle" data-target="${dataTarget}" title="绑定到鼠标中键">中键</button>
        <button class="bpBtn sm" data-act="quickmouse" data-mouse="MouseRight" data-target="${dataTarget}" title="绑定到鼠标右键">右键</button>
        <button class="bpBtn gold sm" data-act="rebind" data-target="${dataTarget}">改绑…</button>
      </div>
    </div>`;
  };

  h += rowHtml("move", "🚶", "移动 / 普攻（默认鼠标左键）", "点击地面走过去，点击怪物追击普攻；按住不放持续跟随光标。可改绑到任意键，也可换成左键放技能。");
  for (let i = 0; i < 8; i++) {
    const sl = player.slots[i];
    const sk = sl.skill ? SKILL_MAP[sl.skill] : null;
    const supTxt = sl.sup.filter(Boolean).map(id => SUPPORT_MAP[id].name).join(" + ");
    h += rowHtml(i, sk ? sk.ico : "◇", `槽位 ${i + 1}：${sk ? sk.name : "（空槽）"}`, sk ? `${sk.tags.map(t => SKILL_ICO_TAG(t)).join("·")}${supTxt ? " · 连携：" + supTxt : ""}` : "先在「技能与辅助」放入主动技能石后才能绑定技能键");
  }
  h += rowHtml("potion", "🧪", "生命药水（默认 Q）", "立即回复 55% 最大生命。也可以绑到鼠标中键/侧键实现无缝喝药。");
  return h;
}

function renderClassPageHtml() {
  return renderPoeClassPageCompact();
}

function renderTalentSvgHtml() {
  return poeRenderTalentSvg();
}

/* ---------------- Build 面板事件委派（只在 initBuildSystem 绑定一次） ---------------- */
function onBuildPanelClick(e) {
  const t = e.target;
  if (!t || !t.closest) return;
  const bp = $("buildPanel");
  const _poeX = t.closest("[data-poe-x]");
  if (_poeX) { if (poeUiPoeXAction(_poeX)) return; }
  const _poeGem = t.closest("[data-poe-gem]");
  if (_poeGem) { poeUiPickSkillGem(_poeGem.dataset.poeGem); return; }
  const _poeSup = t.closest("[data-poe-sup]");
  if (_poeSup) { poeUiPickSupport(_poeSup.dataset.poeSup); return; }
  const _poeClearSup = t.closest("[data-poe-clearsup]");
  if (_poeClearSup) { poeUiClearSupport(); return; }
  const _poeOpenHub = t.closest("[data-poe-hubopen]");
  if (_poeOpenHub) { $("buildPanel").style.display = "none"; $("invPanel").style.display = "block"; renderInv(); return; }

  const tabBtn = t.closest("[data-bptab]");
  if (tabBtn) { buildPanelTab = tabBtn.dataset.bptab; buildToastText = ""; renderBuildPanel(); return; }

  const socketBtn = t.closest("[data-socketpick]");
  if (socketBtn) {
    buildSelectedSlot = +socketBtn.dataset.slot; buildSupportSocket = +socketBtn.dataset.socketpick; buildToastText = "";
    POE_SKILL_LIB_TAB = "sup"; POE_HUB.skillLibTab = "sup";
    renderBuildPanel(); return;
  }
  const setSock = t.closest("[data-set-socket]");
  if (setSock) { buildSupportSocket = +setSock.dataset.setSocket; buildToastText = ""; renderBuildPanel(); return; }

  const clearSup = t.closest("[data-clear-sup]");
  if (clearSup) { equipSupportToSlotBuild(buildSelectedSlot, buildSupportSocket, null); buildToastText = ""; renderBuildPanel(); return; }

  const actBtn = t.closest("[data-act]");
  if (actBtn) {
    const act = actBtn.dataset.act;
    if (act === "rebind") { beginRebindAction(actBtn.dataset.target === "move" ? "move" : actBtn.dataset.target === "potion" ? "potion" : (isNaN(+actBtn.dataset.target) ? actBtn.dataset.target : +actBtn.dataset.target)); return; }
    if (act === "quickmouse") {
      const mouse = actBtn.dataset.mouse;
      let target = actBtn.dataset.target;
      if (target !== "move" && target !== "potion") target = +target;
      const r = rebindInput(mouse, target, player);
      if (!r.ok) setBuildToast("✕ " + r.msg, true);
      else setBuildToast(`已绑定：${inputLabel(mouse)} → ${actionDisplayName(target)}${Object.values(player.binds).indexOf("move") < 0 ? "（移动已自动移至 Tab）" : ""}`);
      buildSkillBar(); renderBuildPanel(); return;
    }
    if (act === "aura") { toggleAuraSlot(+actBtn.dataset.slot); setBuildToast("已切换光环开关"); renderBuildPanel(); return; }
    if (act === "giftal") { player.talentPoints = (player.talentPoints || 0) + 10; sfx("level", 0.5); setBuildToast("沙盒补给：天赋点 +10（剩余 " + player.talentPoints + " 点）"); renderBuildPanel(); return; }
    if (act === "resettal") { resetTalentsBuild(player); setBuildToast("星盘已重置，天赋点已全额返还。"); renderBuildPanel(); return; }
    if (act === "respecstat") { const rf = respecStatsBuild(player); setBuildToast("属性点已免费洗回基础值，返还 " + rf + " 点属性点。"); renderBuildPanel(); return; }
    return;
  }

  const gemBtn = t.closest("[data-gem]");
  if (gemBtn) {
    const sid = gemBtn.dataset.gem;
    const sl = player.slots[buildSelectedSlot];
    const prevSup = (sl.sup || []).filter(Boolean).slice();
    grantSkillToSlotBuild(buildSelectedSlot, sid);
    const newSup = player.slots[buildSelectedSlot].sup.filter(Boolean);
    const removed = prevSup.filter(x => newSup.indexOf(x) < 0);
    setBuildToast(`槽位 ${buildSelectedSlot + 1} 已装备【${SKILL_MAP[sid].name}】` + (removed.length ? `，不兼容的辅助【${removed.map(id => SUPPORT_MAP[id].name).join("、")}】已自动卸下` : ""), false);
    renderBuildPanel(); return;
  }

  const supBtn = t.closest("[data-sup]");
  if (supBtn) {
    const sid = supBtn.dataset.sup;
    const r = equipSupportToSlotBuild(buildSelectedSlot, buildSupportSocket, sid);
    if (!r.ok) { setBuildToast("✕ 无法镶嵌：" + r.why, true); renderBuildPanel(); return; }
    setBuildToast(`槽位 ${buildSelectedSlot + 1} 辅助孔 ${buildSupportSocket + 1} 已镶嵌【${SUPPORT_MAP[sid].name}】`);
    sfx("pickup", 0.6);
    renderBuildPanel(); return;
  }

  const card = t.closest("[data-slotcard]");
  if (card) { buildSelectedSlot = +card.dataset.slotcard; buildToastText = ""; renderBuildPanel(); return; }

  const ksBtn = t.closest("[data-keyscheme]");
  if (ksBtn) {
    const mode = ksBtn.dataset.keyscheme;
    if (mode === "default") { player.binds = defaultBinds(); setBuildToast("已恢复标准 ARPG 键位：左键移动普攻、右键槽2技能、中键槽3技能、1-4 等键盘快捷键。"); }
    else {
      player.binds = { MouseLeft: 0, MouseRight: 1, MouseMiddle: 2, Digit1: 3, Digit2: 4, Digit3: 5, Space: 6, KeyR: 7, KeyQ: "potion", Tab: "move" };
      setBuildToast("已切换为【左键主攻流】：按住鼠标左键连续释放槽位 1 主输出技能！右键/中键放副技能，按住 Tab（或 WASD）辅助移动。");
    }
    buildSkillBar(); renderBuildPanel(); return;
  }

  const prBtn = t.closest("[data-preset]");
  if (prBtn) {
    const r = applyPresetBuild(prBtn.dataset.preset, player);
    setBuildToast(r.msg, !r.ok);
    sfx("level", 0.6); ringFX(player.x, player.y, 0xffd86a, 5, 0.6); spawnBurst(player.x, player.y, 0xffd86a, 36, 3.5);
    renderBuildPanel(); return;
  }

  const clsBtn = t.closest("[data-cls]");
  if (clsBtn) {
    switchPlayerClass(clsBtn.dataset.cls, clsBtn.dataset.keep === "1");
    setBuildToast(`已切换为【${CLASSES[player.cls].name} · ${CLASSES[player.cls].spec}】`);
    renderBuildPanel(); return;
  }

  const lgBtn = t.closest("[data-legend]");
  if (lgBtn) {
    grantLegendForBuild(lgBtn.dataset.legend, player);
    setBuildToast("已穿上传奇装备，特殊效果立即生效！可在背包 I 查看属性。");
    sfx("level", 0.5);
    renderBuildPanel(); return;
  }

  const stBtn = t.closest("[data-addstat]");
  if (stBtn) {
    autoAllocStatsBuild(stBtn.dataset.addstat);
    renderBuildPanel(); return;
  }
}

/* =========================================================================
   星辉秘境 PoE 构筑运行时（本文件内容会被构建器原样注入主模块作用域）
   - 装备孔驱动技能（技能石 / 辅助石镶嵌进装备孔 → 学会技能 / 连携强化）
   - 共享星盘（6 职业出发点 + 跨区绕路）由 lp-poe-data.js 提供数据逻辑
   - 武器类型决定技能能否释放；装备有力量/敏捷/智慧属性需求
   - 吃鸡式装备台：左侧装备栏 + 右侧背包（由 lp-poe-ui.js 渲染）
   ========================================================================= */

const POE_HUB = {
  selWhere: "equip", selKey: "weapon", msg: "", msgErr: false, filter: "all",
  prefGemUid: 0, targetSockIdx: -1, sockIdxIdx: 0, targetEq: "auto", uiState: { targetEq: "auto" },
  skillLibTab: "active", showSkillHelp: false, talSel: null, talZoom: 0
};
let _poeInited = false;
let _poeSyncing = false;
let _poeGearGroupsCache = [];
const POE_INV_MAX = 20;

function poeDeps() { return { SKILL_MAP, SUPPORT_MAP, canSupport }; }
function poeToastHtml() { return (typeof toastBarHtml === "function") ? toastBarHtml() : ""; }

/* ---------------- 属性需求与武器判定 ---------------- */
// 标记装备 _reqFail（不依赖 stats()，防递归）；力敏智来自：属性点 + 职业加成 + 天赋（+ 未失败装备的力敏智词缀，两遍收敛）
function poeMarkReqFailsImpl(cls, T) {
  if (!player) return;
  const c = cls || CLASSES[player.cls] || CLASSES.slayer;
  const b = c.bonus || {};
  const t = T || {};
  const base = {
    str: (player.str || 10) + (b.str || 0) + (t.str || 0),
    dex: (player.dex || 10) + (b.dex || 0) + (t.dex || 0),
    int: (player.int || 10) + (b.int || 0) + (t.int || 0)
  };
  let attrs = base;
  for (let pass = 0; pass < 3; pass++) {
    const add = { str: 0, dex: 0, int: 0 };
    for (const k in player.equip) {
      const it = player.equip[k];
      if (!it || it.isGem) continue;
      if (it.slot === "weapon" && !it.wtype) it.wtype = POE_DATA.inferWeaponType(it);
      if (!it.req) it.req = (it.slot === "weapon" && it.wtype && !it.arch) ? POE_DATA.computeItemReq(it) : POE_DATA.computeItemReq(it);
      const ok = pass === 0 ? true : POE_DATA.isItemReqMet(it, attrs);
      it._reqFail = !ok;
      if (ok && Array.isArray(it.aff)) {
        for (const a of it.aff) {
          if (a.k === "str" || a.k === "dex" || a.k === "int") add[a.k] += a.v;
        }
      }
    }
    attrs = { str: base.str + add.str, dex: base.dex + add.dex, int: base.int + add.int };
  }
  for (const k in player.equip) {
    const it = player.equip[k];
    if (!it || it.isGem) continue;
    it._reqFail = !POE_DATA.isItemReqMet(it, attrs);
  }
}

// 当前手持武器类型（武器未穿 / 属性不达标 / 未识别 → null）
function activeWeaponType() {
  if (!player || !player.equip) return null;
  const w = player.equip.weapon;
  if (!w || w.isGem) return null;
  if (w._reqFail) return null;
  // 复用 stats 内的需求判定：若 stats 尚未跑过本轮，主动确认一次
  if (w.req && typeof w.req === "object") {
    const s = stats();
    const attrs = { str: s.str, dex: s.dex, int: s.int };
    if (!POE_DATA.isItemReqMet(w, attrs)) return null;
  }
  return w.wtype || POE_DATA.inferWeaponType(w);
}

function poeBasicRangeForWeapon(wt) {
  if (wt === "bow") return 10.5;
  if (wt === "wand" || wt === "staff") return 9.5;
  return 1.85;
}
function basicAttackRange() { return poeBasicRangeForWeapon(activeWeaponType()); }

/* ---------------- 装备/宝石标准化辅助 ---------------- */
function poeFinalizeItem(it) {
  if (!it || it.isGem) return it;
  const deps = poeDeps();
  if (it.slot === "weapon" && !it.wtype) it.wtype = POE_DATA.inferWeaponType(it.base || it.name);
  POE_DATA.normalizeItemSockets(it, deps);
  if (it.slot !== "weapon" && !it.arch) POE_DATA.finalizeGeneratedItem(it, deps);
  if (!it.req) {
    const deps2 = deps;
    // 先由 slot 决定 arch（饰品 none），再算需求
    if (it.slot !== "weapon" && !it.arch) it.arch = POE_DATA.rollArmorArch(it.slot);
    it.req = POE_DATA.computeItemReq(it);
  }
  return it;
}

/* ---------------- 装备孔驱动技能 ---------------- */
function poeAutoBindSlot(i) {
  const sl = player.slots && player.slots[i];
  if (!sl || !sl.skill) return null;
  const ex = inputsForAction(i, player);
  if (ex.length) return ex[0];
  const sk = SKILL_MAP[sl.skill];
  if (sk && sk.tags.includes("aura")) return null; // 光环为开关型，不需要常驻快捷键
  const cands = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "KeyE", "KeyF", "KeyT", "KeyG", "KeyZ", "KeyX", "KeyV"];
  for (const k of cands) {
    if (RESERVED_BIND_CODES.has(k)) continue;
    if (player.binds && player.binds[k] !== undefined) continue;
    const r = rebindInput(k, i, player);
    if (r.ok) return k;
  }
  const fb = fallbackKeyForAction(i, player.binds || {});
  const r2 = rebindInput(fb, i, player);
  return r2.ok ? fb : null;
}
function remapSlotBinds(oldSlots, newSlots) {
  const b = player.binds || (player.binds = {});
  for (const k of Object.keys(b)) {
    if (typeof b[k] !== "number") continue;
    const oldSl = oldSlots[b[k]];
    if (!oldSl || !oldSl.skill) { delete b[k]; continue; }
    const nIdx = newSlots.findIndex(x => x && x.skill === oldSl.skill);
    if (nIdx >= 0) b[k] = nIdx; else delete b[k];
  }
}

// 由当前已穿戴且属性达标的装备孔宝石重建 8 个技能槽（PoE：技能来自装备孔）
function syncSkillSlotsFromGear(force) {
  if (!player || _poeSyncing) return false;
  if (!force && !player._gearDriven) return false;
  const deps = poeDeps();
  const sig = POE_DATA.computeSocketGemSig(player, deps);
  if (!force && player._socketSig === sig) return false;
  const s = stats();
  const attrs = { str: s.str, dex: s.dex, int: s.int };
  const groups = POE_DATA.collectEquippedSocketGroups(player, attrs, deps);
  if (!groups.length && !player._gearDriven) { player._socketSig = sig; return false; }
  _poeSyncing = true;
  try {
    player._socketSig = sig;
    const oldSlots = (player.slots || []).map(x => x ? { skill: x.skill, sup: (x.sup || []).slice(), on: !!x.on } : { skill: null, sup: [null, null], on: false });
    const newSlots = [];
    const usedOld = [];
    for (const g of groups) {
      let oi = -1;
      for (let i = 0; i < oldSlots.length; i++) {
        if (usedOld.indexOf(i) >= 0) continue;
        if (oldSlots[i].skill === g.skill) { oi = i; break; }
      }
      let sl;
      if (oi >= 0) {
        usedOld.push(oi);
        sl = { skill: g.skill, sup: [g.sup[0] || null, g.sup[1] || null], on: oldSlots[oi].on };
      } else {
        sl = { skill: g.skill, sup: [g.sup[0] || null, g.sup[1] || null], on: false };
      }
      const sk = SKILL_MAP[g.skill];
      if (!sk || !sk.tags.includes("aura")) sl.on = false;
      newSlots.push(sl);
      if (newSlots.length >= 8) break;
    }
    const gearDrivenNow = groups.length > 0;
    while (newSlots.length < 8) newSlots.push({ skill: null, sup: [null, null], on: false });
    const changed = JSON.stringify(oldSlots) !== JSON.stringify(newSlots);
    player.slots = newSlots;
    player._gearDriven = gearDrivenNow;
    if (changed) {
      remapSlotBinds(oldSlots, newSlots);
      const bound = [];
      for (let i = 0; i < 8; i++) {
        const sl = player.slots[i];
        if (sl && sl.skill && !inputsForAction(i, player).length) {
          const k = poeAutoBindSlot(i);
          if (k) bound.push(SKILL_MAP[sl.skill].name + " → " + inputLabel(k));
        }
      }
      player._poeBoundNow = bound;
      // 自动清理指向空槽的键位
      for (const k of Object.keys(player.binds || {})) {
        const v = player.binds[k];
        if (typeof v === "number" && (!player.slots[v] || !player.slots[v].skill)) delete player.binds[k];
      }
      buildSkillBar();
    } else {
      player._poeBoundNow = [];
    }
    return changed;
  } finally {
    _poeSyncing = false;
  }
}

// 装备/镶嵌任何变动后统一走这里（重算属性 → 重新从装备孔同步技能 → 刷新 UI）
function poeAfterGearChange() {
  if (!player) return;
  player._socketSig = "";
  if (!player._gearDriven && POE_DATA.hasSocketedGemsOnEquipped(player, poeDeps())) player._gearDriven = true;
  recalc(false);
  player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps());
  buildSkillBar();
  if ($("invPanel") && $("invPanel").style.display === "block") renderInv();
  if ($("buildPanel") && $("buildPanel").style.display === "block") { try { renderBuildPanel(); } catch (e) {} }
}

/* ---------------- 新开局：0 技能纯普攻 + 初始带孔旧剑 + 背包几颗技能石 ---------------- */
function applyFreshStartBuildState() {
  const p = player;
  if (!p) return;
  p.slots = [];
  for (let i = 0; i < 8; i++) p.slots.push({ skill: null, sup: [null, null], on: false });
  p.binds = { MouseLeft: "move", KeyQ: "potion" };
  p.cds = [0, 0, 0, 0, 0, 0, 0, 0];
  p.talents = [];
  p.talentPoints = 6;
  p._gearDriven = false;
  p._poeSandboxGems = true;
  p._socketSig = "";
  p._poeBoundNow = [];
  const sw = {
    uid: 0, slot: "weapon", rar: 0, ilvl: 1, name: "旅人的旧剑", base: "旅人的旧剑", dmg: 8, aff: [], gold: 5,
    wtype: "sword", maxSockets: 3, socketCount: 2, sockets: [null, null], req: {}
  };
  p.equip = { weapon: sw };
  p.inv = [];
  const starter = [["skill", "whirlwind"], ["skill", "fireball"], ["skill", "icespear"], ["sup", "gmp"]];
  for (const [kind, id] of starter) {
    if (kind === "skill" && SKILL_MAP[id]) p.inv.push(POE_DATA.makeSkillGemItem(id, itemUid++, 1, SKILL_MAP));
    else if (kind === "sup" && SUPPORT_MAP[id]) p.inv.push(POE_DATA.makeSupportGemItem(id, itemUid++, 1, SUPPORT_MAP));
  }
  p.gold = 100;
}

/* ---------------- 预设流派：确保手持武器能释放主力技能 ---------------- */
function poeEnsurePresetWeaponMatch(p) {
  let need = null, firstNeed = null;
  for (const sl of (p.slots || [])) {
    if (!sl || !sl.skill) continue;
    const sk = SKILL_MAP[sl.skill];
    if (!sk) continue;
    const wt = POE_DATA.skillWtypesOf(sk);
    if (wt.indexOf("any") >= 0) continue;
    if (!firstNeed) firstNeed = wt.slice();
    need = need === null ? wt.slice() : need.filter(x => wt.indexOf(x) >= 0);
  }
  if (need === null) return false;
  if (!need.length) need = firstNeed.slice();
  const wOk = it => !!(it && it.slot === "weapon" && need.indexOf(it.wtype || POE_DATA.inferWeaponType(it)) >= 0);
  let w = p.equip.weapon;
  if (wOk(w)) { if (!w.wtype) w.wtype = POE_DATA.inferWeaponType(w); return false; }
  let nw = null;
  const bi = (p.inv || []).findIndex(wOk);
  if (bi >= 0) { nw = p.inv.splice(bi, 1)[0]; }
  else {
    const b = POE_DATA.POE_WEAPON_BASES.find(x => need.indexOf(x.wtype) >= 0) || POE_DATA.POE_WEAPON_BASES[0];
    const ilvl = Math.max(1, p.level || 1);
    nw = {
      uid: itemUid++, slot: "weapon", rar: 1, ilvl, name: b.name, base: b.name, wtype: b.wtype,
      dmg: Math.round((8 + ilvl * 2.6) * 1.05), aff: [], gold: 40, req: {}
    };
    POE_DATA.finalizeGeneratedItem(nw, poeDeps());
    nw.req = {};
  }
  if (!nw.wtype) nw.wtype = POE_DATA.inferWeaponType(nw);
  POE_DATA.normalizeItemSockets(nw, poeDeps());
  if (w) { if (p.inv.length < POE_INV_MAX) p.inv.push(w); else spawnDrop({ kind: "item", item: w, x: p.x + 0.4, y: p.y }); }
  p.equip.weapon = nw;
  return true;
}

/* ---------------- 基础攻击（近战 / 弓·魔杖·法杖远程普攻） ---------------- */
function poePlayerBasicAttack(m, pt) {
  if (gameState !== "play" || player.dead || player.atkT > 0) return false;
  const wt = activeWeaponType();
  if (wt === "bow" || wt === "wand" || wt === "staff") {
    const s = stats();
    player.atkT = 1 / Math.max(0.35, s.atkSpd);
    player.atkAnim = 1;
    player._castKind = wt === "bow" ? "bow" : "cast";
    let ang = player.face || 0;
    if (m && !m.dead) ang = Math.atan2(m.y - player.y, m.x - player.x);
    else if (pt && typeof pt.x === "number") ang = Math.atan2(pt.y - player.y, pt.x - player.x);
    else if (player.target && !player.target.dead) ang = Math.atan2(player.target.y - player.y, player.target.x - player.x);
    player.face = ang;
    const isBow = wt === "bow";
    const hex = isBow ? 0xa8e8b8 : (wt === "wand" ? 0xffd86a : 0x8ae8ff);
    const tags = isBow ? ["attack", "proj", "phys"] : ["spell", "lightning"];
    const dmg = s.dmg * conditionalDamageMul(tags, s, false);
    const p = {
      x: player.x + Math.cos(ang) * 0.55, y: player.y + Math.sin(ang) * 0.55,
      dx: Math.cos(ang), dy: Math.sin(ang),
      spd: isBow ? 22 : 18, dmg, friendly: true, basicAtk: true,
      color: isBow ? "#d8ffd0" : "#ffe8b0", hex, life: isBow ? 0.95 : 0.78, r: isBow ? 0.18 : 0.22,
      aoe: 0, pierce: 0, chains: 0, hits: [], spec: null
    };
    p.mesh = makeProjectileMesh(hex);
    p.mesh.position.set(wx(p.x), 0.85, wz(p.y));
    scene.add(p.mesh);
    projectiles.push(p);
    sfx(isBow ? "swing" : "fire", 0.55);
    return true;
  }
  let tgt = m;
  if (!tgt || tgt.dead) {
    tgt = nearestMonsterInRange(poeBasicRangeForWeapon(wt));
  }
  if (!tgt) return false;
  playerAttackBuildImpl(tgt);
  return true;
}

/* ---------------- 几何小工具（技能用） ---------------- */
function poeAngleNorm(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

/* ---------------- 背包与装备操作 ---------------- */
function poeHubItem(where, key) {
  if (where === "equip") {
    if (player.equip[key]) return player.equip[key];
    const k = Object.keys(player.equip).find(x => String(player.equip[x].uid) === String(key));
    return k ? player.equip[k] : null;
  }
  return player.inv.find(x => x && String(x.uid) === String(key)) || null;
}
function poeFindBagGem(kind, id) {
  return player.inv.find(x => x && x.isGem && x.gemKind === kind && (kind === "skill" ? x.skillId === id : x.supId === id));
}
function poeFindFreeSocketItem(preferredEq) {
  const order = (preferredEq && preferredEq !== "auto") ? [preferredEq] : ["weapon", "chest", "helm", "gloves", "boots", "ring", "amulet"];
  for (const k of order) {
    const it = player.equip[k];
    if (!it || it.isGem) continue;
    POE_DATA.normalizeItemSockets(it, poeDeps());
    if (it.sockets.some(g => !g)) return k;
  }
  return null;
}
function poeAcquireGem(gemKind, id) {
  const bag = poeFindBagGem(gemKind, id);
  if (bag) return { ok: true, gem: bag, fromBag: true };
  const sandboxOn = player._poeSandboxGems !== false;
  if (sandboxOn) {
    const g = gemKind === "skill" ? POE_DATA.makeSkillGemItem(id, itemUid++, 1, SKILL_MAP) : POE_DATA.makeSupportGemItem(id, itemUid++, 1, SUPPORT_MAP);
    return { ok: true, gem: g, fromBag: false };
  }
  if ((player.gold || 0) >= 50) {
    player.gold -= 50;
    const g = gemKind === "skill" ? POE_DATA.makeSkillGemItem(id, itemUid++, 1, SKILL_MAP) : POE_DATA.makeSupportGemItem(id, itemUid++, 1, SUPPORT_MAP);
    return { ok: true, gem: g, fromBag: false };
  }
  return { ok: false, msg: "金币不足（需 50 金），背包里也没有这颗宝石" };
}
function poeEmbedGem(gemItem, where, key, tIdx) {
  const deps = poeDeps();
  let it = null;
  if (where === "equip") it = player.equip[key] || poeHubItem("equip", key);
  else it = player.inv.find(x => x && !x.isGem && String(x.uid) === String(key));
  if (!it || it.isGem) return { ok: false, msg: "目标装备不存在" };
  POE_DATA.normalizeItemSockets(it, deps);
  if (!it.sockets.length) return { ok: false, msg: "这件装备没有孔位，先用 🔨 开孔" };
  const ti = (typeof tIdx === "number" && tIdx >= 0) ? tIdx : -1;
  let idx = (ti >= 0 && ti < it.sockets.length && it.sockets[ti] === null) ? ti : it.sockets.findIndex(g => !g);
  if (idx < 0) return { ok: false, msg: "这件装备没有空孔了" };
  const entry = POE_DATA.gemItemToSocketEntry(gemItem);
  if (!entry) return { ok: false, msg: "无效的宝石" };
  it.sockets[idx] = entry;
  if (entry.gemKind === "sup") {
    const groups = POE_DATA.collectItemSocketGroups(it, deps);
    const connected = groups.some(g => g.sup[0] === entry.supId || g.sup[1] === entry.supId);
    if (!connected) {
      it.sockets[idx] = null;
      return { ok: false, msg: "该辅助石与这件装备上的主动技能不兼容（需先镶入可连携的主动技能石）" };
    }
  }
  // 消耗宝石（若它在背包里）
  const bi = player.inv.indexOf(gemItem);
  if (bi >= 0) player.inv.splice(bi, 1);
  const name = (entry.gemKind === "skill" ? (SKILL_MAP[entry.skillId].name + " 技能石") : (SUPPORT_MAP[entry.supId].name + " 辅助石"));
  player._gearDriven = true;
  poeAfterGearChange();
  const bound = player._poeBoundNow || [];
  return {
    ok: true,
    msg: `已把【${name}】镶入「${it.name}」第 ${idx + 1} 孔` + (entry.gemKind === "skill" ? (bound.length ? `，学会技能并自动绑定 ${bound.join("、")}` : "，技能已就位") : "，已连给该装备上的主动技能"),
    item: it
  };
}
function poeUnsockItem(where, key, tIdx) {
  const it = poeHubItem(where, key);
  if (!it || it.isGem) return;
  POE_DATA.normalizeItemSockets(it, poeDeps());
  const g = it.sockets[tIdx];
  if (!g) { POE_HUB.msg = "这个孔本来就是空的"; POE_HUB.msgErr = true; return; }
  if (player.inv.length >= POE_INV_MAX) { POE_HUB.msg = "背包已满，无法取下宝石"; POE_HUB.msgErr = true; return; }
  const gemItem = POE_DATA.socketEntryToGemItem(g, itemUid++, 1, SKILL_MAP, SUPPORT_MAP);
  player.inv.push(gemItem);
  it.sockets[tIdx] = null;
  poeAfterGearChange();
  POE_HUB.msg = `已从「${it.name}」取下【${gemItem.name}】，放回背包`;
  POE_HUB.msgErr = false;
  sfx("pickup", 0.5);
}
function poeDrill(where, key) {
  const it = poeHubItem(where, key);
  if (!it || it.isGem) return;
  POE_DATA.normalizeItemSockets(it, poeDeps());
  const maxS = it.maxSockets || POE_DATA.defaultMaxSockets(it.slot);
  if (it.sockets.length >= maxS) { POE_HUB.msg = `「${it.name}」已达到孔数上限（${maxS} 孔）`; POE_HUB.msgErr = true; return; }
  if ((player.gold || 0) < 50) { POE_HUB.msg = "金币不足（开孔需 50 金）"; POE_HUB.msgErr = true; return; }
  player.gold -= 50;
  it.sockets.push(null);
  it.socketCount = it.sockets.length;
  POE_HUB.msg = `🔨 开孔成功！「${it.name}」现在有 ${it.sockets.length} 个孔`;
  POE_HUB.msgErr = false;
  sfx("buff", 0.5);
}
function poeEquipFromBag(uid) {
  // 1 换 1 换装净占用不变，背包满时也应允许换装
  const idx = player.inv.findIndex(x => x && String(x.uid) === String(uid));
  if (idx < 0) return;
  const it = player.inv[idx];
  if (it.isGem) { POE_HUB.msg = "宝石不能直接穿戴：请镶进装备孔（或到技能页研习）"; POE_HUB.msgErr = true; return; }
  poeFinalizeItem(it);
  const slot = it.slot;
  const old = player.equip[slot];
  player.inv.splice(idx, 1);
  if (old) {
    if (player.inv.length < POE_INV_MAX) player.inv.push(old);
    else spawnDrop({ kind: "item", item: old, x: player.x + 0.4, y: player.y });
  }
  player.equip[slot] = it;
  poeAfterGearChange();
  const s = stats();
  const attrs = { str: s.str, dex: s.dex, int: s.int };
  const fail = !POE_DATA.isItemReqMet(it, attrs);
  POE_HUB.msg = fail
    ? `已穿上「${it.name}」，但属性需求未达标（${POE_DATA.itemReqMissingText(it, attrs)}），装备暂未生效`
    : `已穿上「${it.name}」`;
  POE_HUB.msgErr = fail;
  POE_HUB.selWhere = "equip"; POE_HUB.selKey = slot; POE_HUB.sockIdxIdx = 0;
  sfx("pickup", 0.6);
}
function poeUnequip(key) {
  const it = player.equip[key];
  if (!it) return;
  if (player.inv.length >= POE_INV_MAX) { POE_HUB.msg = "背包已满，无法卸下"; POE_HUB.msgErr = true; return; }
  delete player.equip[key];
  player.inv.push(it);
  poeAfterGearChange();
  POE_HUB.msg = `已卸下「${it.name}」到背包`;
  POE_HUB.msgErr = false;
  POE_HUB.selWhere = "bag"; POE_HUB.selKey = it.uid; POE_HUB.sockIdxIdx = 0;
  sfx("pickup", 0.5);
}
function poeSellBagItem(uid) {
  const idx = player.inv.findIndex(x => x && String(x.uid) === String(uid));
  if (idx < 0) return;
  const it = player.inv[idx];
  player.inv.splice(idx, 1);
  const g = it.gold || 10;
  player.gold = (player.gold || 0) + g;
  if (POE_HUB.selWhere === "bag" && String(POE_HUB.selKey) === String(uid)) { POE_HUB.selWhere = "equip"; POE_HUB.selKey = "weapon"; }
  POE_HUB.msg = `出售「${it.name}」获得 ${g} 金币`;
  POE_HUB.msgErr = false;
  sfx("gold");
  poeAfterGearChange();
}
function poeSellRarity(r) {
  const its = player.inv.filter(i => i && !i.isGem && i.rar === r);
  if (!its.length) { POE_HUB.msg = "没有可出售的" + RARITY[r].name + "装备"; POE_HUB.msgErr = true; return; }
  const g = its.reduce((a, i) => a + (i.gold || 8), 0);
  player.inv = player.inv.filter(i => !(i && !i.isGem && i.rar === r));
  player.gold = (player.gold || 0) + g;
  POE_HUB.msg = `出售 ${its.length} 件${RARITY[r].name}装备，获得 ${g} 金币`;
  POE_HUB.msgErr = false;
  sfx("gold");
  poeAfterGearChange();
}

/* ---------------- 装备台点击处理（#invPanel 事件委派） ---------------- */
function poeHubClick(e) {
  const t = e.target;
  if (!t || !t.closest) return;
  const pxEl = t.closest("[data-poe-x]");
  if (pxEl) { e.preventDefault(); poeUiPoeXAction(pxEl); return; }
  const closeEl = t.closest("[data-close]");
  if (closeEl) {
    const el = document.getElementById(closeEl.dataset.close);
    if (el) el.style.display = "none";
    hideBuildTip();
    e.preventDefault();
    return;
  }
  const btn = t.closest("[data-poe-hub]");
  if (!btn) return;
  e.preventDefault();
  const parts = String(btn.dataset.poeHub).split(":");
  const act = parts[0];
  POE_HUB.msg = ""; POE_HUB.msgErr = false;
  if (act === "selEquip") { POE_HUB.selWhere = "equip"; POE_HUB.selKey = parts[1]; POE_HUB.sockIdxIdx = 0; }
  if (act === "selBag") {
    POE_HUB.selWhere = "bag"; POE_HUB.selKey = +parts[1]; POE_HUB.sockIdxIdx = 0;
    if (e.detail >= 2) {
      const dbIt = player.inv.find(x => x && String(x.uid) === String(parts[1]));
      if (dbIt && !dbIt.isGem) { poeEquipFromBag(+parts[1]); if ($("invPanel") && $("invPanel").style.display === "block") renderInv(); return; }
    }
  }
  else if (act === "filter") { POE_HUB.filter = parts[1] || "all"; }
  else if (act === "sortbag") {
    player.inv.sort((a, b) => {
      if (a.isGem !== b.isGem) return a.isGem ? 1 : -1;
      if (a.rar !== b.rar) return b.rar - a.rar;
      return (b.gold || 0) - (a.gold || 0);
    });
    POE_HUB.msg = "背包已整理（按品质与价值排序，宝石在后）";
  }
  else if (act === "sockpick") { POE_HUB.sockIdxIdx = Math.max(0, +parts[1] || 0); }
  else if (act === "addstat") {
    if (player.points <= 0) { POE_HUB.msg = "没有剩余属性点"; POE_HUB.msgErr = true; }
    else { autoAllocStatsBuild(parts[1]); POE_HUB.msg = "已分配 1 点属性点（剩余 " + player.points + "）"; sfx("buff", 0.4); poeAfterGearChange(); }
  }
  else if (act === "sellrar") { poeSellRarity(+parts[1]); }
  else if (act === "unequip") { poeUnequip(parts[1]); }
  else if (act === "equipbag") { poeEquipFromBag(+parts[1]); }
  else if (act === "sellbaguid") { poeSellBagItem(+parts[1]); }
  else if (act === "drill") { poeDrill(parts[1], parts[2]); }
  else if (act === "unsock") { poeUnsockItem(parts[1], parts[2], +parts[3] || 0); }
  else if (act === "embedbag") {
    const gemUid = +parts[1];
    const dest = parts[2];
    const destKey = parts[3];
    const tIdx = +parts[4];
    const gem = player.inv.find(x => x && x.isGem && x.uid === gemUid);
    if (!gem) { POE_HUB.msg = "背包里找不到这颗宝石"; POE_HUB.msgErr = true; }
    else {
      const r = poeEmbedGem(gem, dest, destKey, tIdx);
      POE_HUB.msg = r.msg; POE_HUB.msgErr = !r.ok;
      if (r.ok) { sfx("pickup", 0.6); POE_HUB.selWhere = dest; POE_HUB.selKey = dest === "equip" ? destKey : +destKey; }
    }
  }
  if ($("invPanel") && $("invPanel").style.display === "block") renderInv();
  if ((act === "selBag" || act === "selEquip") && e.detail < 2 && document.body.classList.contains("lp-mobile")) {
    setTimeout(() => {
      try {
        const dc = document.querySelector("#invPanel .poeColDetail");
        const sc = document.querySelector("#invPanel .poeHubWrap");
        if (dc && sc && act === "selBag") {
          const dr = dc.getBoundingClientRect(), sr = sc.getBoundingClientRect();
          if (dr.top < sr.top + 40 || dr.bottom > sr.bottom) sc.scrollTop += (dr.top - sr.top) - 8;
        }
      } catch (_e) {}
    }, 30);
  }
}

/* ---------------- 技能页（buildPanel）里的宝石操作 ---------------- */
function poeFindHostItemForSkill(skillId) {
  const deps = poeDeps();
  const order = ["weapon", "chest", "helm", "gloves", "boots", "ring", "amulet"];
  for (const k of order) {
    const it = player.equip[k];
    if (!it || it.isGem) continue;
    POE_DATA.normalizeItemSockets(it, deps);
    const groups = POE_DATA.collectItemSocketGroups(it, deps);
    if (groups.some(g => g.skill === skillId)) return k;
  }
  return null;
}
function poeUiPickSkillGem(skillId) {
  const sk = SKILL_MAP[skillId];
  if (!sk) return;
  const acq = poeAcquireGem("skill", skillId);
  if (!acq.ok) { setBuildToast("✕ " + acq.msg, true); renderBuildPanel(); return; }
  const slotKey = poeFindFreeSocketItem(POE_HUB.targetEq || "auto");
  if (slotKey) {
    const r = poeEmbedGem(acq.gem, "equip", slotKey, -1);
    if (r.ok) { setBuildToast(r.msg, false); sfx("pickup", 0.6); renderBuildPanel(); return; }
    setBuildToast("✕ " + r.msg, true); renderBuildPanel(); return;
  }
  // 身上装备没有空孔 → 回退到手动直配当前选中槽位
  const ok = grantSkillToSlotBuild(buildSelectedSlot, skillId);
  if (ok) {
    player._gearDriven = false;
    player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps());
    const kb = poeAutoBindSlot(buildSelectedSlot);
    setBuildToast(`槽位 ${buildSelectedSlot + 1} 已装备【${sk.name}】` + (kb ? `，自动绑定快捷键 ${inputLabel(kb)}` : "") + "（装备暂无空孔，当前为手动搭配模式）", false);
    sfx("pickup", 0.5);
  }
  buildSkillBar();
  renderBuildPanel();
}
function poeUiPickSupport(supId) {
  const sp = SUPPORT_MAP[supId];
  if (!sp) return;
  const selSl = player.slots[buildSelectedSlot];
  const selSk = selSl && selSl.skill ? SKILL_MAP[selSl.skill] : null;
  if (!selSk) { setBuildToast("✕ 请先为槽位 " + (buildSelectedSlot + 1) + " 选择主动技能", true); renderBuildPanel(); return; }
  const otherSocketSup = selSl.sup[buildSupportSocket === 0 ? 1 : 0];
  const chk = supDefAllowCheck(sp, selSk, otherSocketSup);
  if (chk !== true) { setBuildToast("✕ 无法镶嵌：" + chk, true); renderBuildPanel(); return; }
  if (player._gearDriven) {
    const hostKey = poeFindHostItemForSkill(selSk.id);
    if (hostKey) {
      const acq = poeAcquireGem("sup", supId);
      if (!acq.ok) { setBuildToast("✕ " + acq.msg, true); renderBuildPanel(); return; }
      const r = poeEmbedGem(acq.gem, "equip", hostKey, -1);
      if (r.ok) { setBuildToast(r.msg, false); sfx("pickup", 0.6); renderBuildPanel(); return; }
      setBuildToast("✕ " + r.msg, true); renderBuildPanel(); return;
    }
  }
  const acq2 = poeAcquireGem("sup", supId);
  if (!acq2.ok) { setBuildToast("✕ " + acq2.msg, true); renderBuildPanel(); return; }
  const r = equipSupportToSlotBuild(buildSelectedSlot, buildSupportSocket, supId);
  if (!r.ok) { setBuildToast("✕ 无法镶嵌：" + r.why, true); renderBuildPanel(); return; }
  player._gearDriven = false;
  player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps());
  setBuildToast(`槽位 ${buildSelectedSlot + 1} 辅助孔 ${buildSupportSocket + 1} 已镶嵌【${sp.name}】`);
  sfx("pickup", 0.6);
  buildSkillBar();
  renderBuildPanel();
}
function poeUiClearSupport() {
  const selSl = player.slots[buildSelectedSlot];
  const selSk = selSl && selSl.skill ? SKILL_MAP[selSl.skill] : null;
  const curSup = selSl ? selSl.sup[buildSupportSocket] : null;
  if (!curSup) { equipSupportToSlotBuild(buildSelectedSlot, buildSupportSocket, null); renderBuildPanel(); return; }
  if (player._gearDriven && selSk) {
    const hostKey = poeFindHostItemForSkill(selSk.id);
    const host = hostKey ? player.equip[hostKey] : null;
    if (host) {
      POE_DATA.normalizeItemSockets(host, poeDeps());
      const si = host.sockets.findIndex(g => g && g.gemKind === "sup" && g.supId === curSup);
      if (si >= 0 && player.inv.length < POE_INV_MAX) {
        player.inv.push(POE_DATA.socketEntryToGemItem(host.sockets[si], itemUid++, 1, SKILL_MAP, SUPPORT_MAP));
        host.sockets[si] = null;
        poeAfterGearChange();
        setBuildToast(`已从「${host.name}」取下【${SUPPORT_MAP[curSup].name}】辅助石，放回背包`, false);
        renderBuildPanel();
        return;
      }
    }
  }
  equipSupportToSlotBuild(buildSelectedSlot, buildSupportSocket, null);
  player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps());
  setBuildToast("已卸下辅助石", false);
  renderBuildPanel();
}
function poeUiPoeXAction(actionEl) {
  const act = actionEl.dataset.poeX;
  if (act === "togglesandbox") {
    player._poeSandboxGems = (player._poeSandboxGems === false);
    setBuildToast("研习模式：" + (player._poeSandboxGems ? "开（点击未拥有的技能石可免费研习并直接镶嵌）" : "关（未拥有的技能石需 50 金购买或打怪掉落）"), false);
    renderBuildPanel();
    return true;
  }
  if (act === "openhub") {
    $("buildPanel").style.display = "none";
    $("invPanel").style.display = "block";
    renderInv();
    return true;
  }
  if (act === "picktarget") {
    POE_HUB.targetEq = actionEl.dataset.tgt || "auto";
    POE_HUB.uiState.targetEq = POE_HUB.targetEq;
    renderBuildPanel();
    return true;
  }
  if (act === "skilllibtab") {
    POE_SKILL_LIB_TAB = actionEl.dataset.libtab === "sup" ? "sup" : "active";
    POE_HUB.skillLibTab = POE_SKILL_LIB_TAB;
    renderBuildPanel();
    return true;
  }
  if (act === "skillhelp") {
    POE_HUB.showSkillHelp = !POE_HUB.showSkillHelp;
    renderBuildPanel();
    return true;
  }
  if (act === "jumpgearslot") {
    buildSelectedSlot = Math.max(0, Math.min(7, +actionEl.dataset.slot || 0));
    buildSupportSocket = 0;
    renderBuildPanel();
    return true;
  }
  if (act === "openauto") {
    poeSetAutoSheet(true);
    return true;
  }
  if (act === "openbuildskill") {
    $("invPanel").style.display = "none";
    openBuildPanel("skills", true);
    return true;
  }
  if (act === "talzoom") {
    POE_HUB.talZoom = ((POE_HUB.talZoom || 0) + 1) % 3;
    renderBuildPanel();
    return true;
  }
  if (act === "talclose") {
    POE_HUB.talSel = null;
    renderBuildPanel();
    return true;
  }
  if (act === "talalloc") {
    const id = actionEl.dataset.id;
    if (id && TALENT_MAP[id]) {
      const r = allocTalentBuild(id);
      if (r && r.ok) { POE_HUB.talSel = id; sfx("buff", 0.5); setBuildToast("✦ 点亮星点【" + TALENT_MAP[id].name + "】"); }
      else setBuildToast("✕ 无法点亮：" + ((r && r.why) || "不可达"), true);
      renderBuildPanel();
    }
    return true;
  }
  return false;
}

/* ---------------- 装备台渲染入口 ctx ---------------- */
function poeHubCtx(s) {
  const deps = poeDeps();
  const st = s || stats();
  const cls = CLASSES[player.cls] || CLASSES.slayer;
  poeMarkReqFailsImpl(cls, st.T);
  const attrs = { str: st.str, dex: st.dex, int: st.int };
  const groups = POE_DATA.collectEquippedSocketGroups(player, attrs, deps);
  _poeGearGroupsCache = groups;
  return {
    player, s: st, SLOTS, RARITY, SKILL_MAP, SUPPORT_MAP, deps, hub: POE_HUB,
    rarityColor: it => (RARITY[it && it.rar] || RARITY[0]).color,
    affName: k => (AFFIXES[k] ? AFFIXES[k].name : k),
    clsIco: cls.ico || "⚔️",
    curWeaponType: activeWeaponType(),
    portrait: (() => { try { return renderHeroPortrait(player.cls, activeWeaponType()) || ""; } catch (e) { return ""; } })(),
    autoOn: !!(POE_AUTO_CFG && POE_AUTO_CFG.on),
    fmtAff: (a) => (a && AFFIXES[a.k] && typeof AFFIXES[a.k].fmt === "function") ? AFFIXES[a.k].fmt(a.v) : (a ? (String(a.k) + " +" + a.v) : ""),
    recommendTargets: (gemIt) => poeRecommendEmbedTargets(gemIt)
  };
}
function poeSkillsPageCtx() {
  const s = stats();
  const deps = poeDeps();
  const cls = CLASSES[player.cls] || CLASSES.slayer;
  poeMarkReqFailsImpl(cls, s.T);
  const attrs = { str: s.str, dex: s.dex, int: s.int };
  const gearGroups = POE_DATA.collectEquippedSocketGroups(player, attrs, deps);
  _poeGearGroupsCache = gearGroups;
  return {
    player, s, SLOTS, SKILL_DEFS, SUPPORT_DEFS, SKILL_MAP, SUPPORT_MAP, SKILL_ICO_TAG,
    buildSelectedSlot, buildSupportSocket, inputsForAction, inputLabel, actionDisplayName,
    supDefAllowCheck, calcSkillSpec, stats, skillGemHtml, tagLabel: SKILL_ICO_TAG,
    currentWeaponType: activeWeaponType(),
    skillLibTab: POE_SKILL_LIB_TAB,
    talentMap: TALENT_MAP,
    showHelp: !!POE_HUB.showSkillHelp,
    uiState: { targetEq: POE_HUB.targetEq || "auto" },
    gearGroups: gearGroups.map(g => ({ skill: g.skill, itemName: g.itemName, equipKey: g.equipKey })),
    toastHtml: () => poeToastHtml()
  };
}

/* ---------------- 初始化（在 window.D 建立后由主 IIFE 调用） ---------------- */
function initPoeSystems() {
  if (_poeInited) return;
  _poeInited = true;
  const ip = $("invPanel");
  if (ip) ip.addEventListener("click", poeHubClick);
  // 旧入口按钮文案对齐新界面
  try {
    const _mob = (typeof LP_MOBILE !== "undefined" && LP_MOBILE && LP_MOBILE.isMobile);
    const bc = $("btnChar"), bi = $("btnInv"), bb = $("btnBuild");
    if (bc) bc.textContent = _mob ? "装备" : "装备 C";
    if (bi) bi.textContent = _mob ? "装备" : "背包 I";
    if (bb) bb.textContent = _mob ? "技能" : "技能 K";
  } catch (e) {}
  // 修复移动端技能图标字段（原先误用 .icon 导致永远是「技能」）
  try {
    if (typeof LP_MOBILE !== "undefined" && LP_MOBILE.api) {
      LP_MOBILE.api.skillIcon = (id) => (SKILL_MAP[id] && SKILL_MAP[id].ico) || "⚔️";
      LP_MOBILE.api.basicAttack = (pt) => poePlayerBasicAttack(null, pt);
      LP_MOBILE.api.canUseSkill = (skId) => POE_DATA.canSkillUseWeapon(skId, activeWeaponType());
    }
  } catch (e) {}
  try { poeBuildAutoDom(); } catch (e) {}
}
/* ---------------- 星盘 Tooltip / SVG 渲染 ctx ---------------- */
function poeTalentCtx() {
  return {
    player, TALENT_NODES, TALENT_MAP, TALENT_GROUP_COLOR, canAllocTalent,
    isTalentLit: (id, p) => POE_DATA.isTalentLit(id, p || player),
    esc: POE_UI.esc
  };
}
function poeRenderTalentTooltip(id) { return POE_UI.renderPoeTalentTooltip(poeTalentCtx(), id); }
function poeRenderTalentSvg() { return POE_UI.renderPoeTalentSvgHtml(poeTalentCtx()); }

/* ---------------- 测试/调试辅助：直接发宝石·给装备 ---------------- */
function poeGiveGem(kind, id) {
  const g = kind === "skill" ? POE_DATA.makeSkillGemItem(id, itemUid++, 1, SKILL_MAP) : POE_DATA.makeSupportGemItem(id, itemUid++, 1, SUPPORT_MAP);
  player.inv.push(g);
  return g;
}
function poeGiveTestItem(slot, rar, wtype, socketCount) {
  const it = { uid: itemUid++, slot, rar: rar || 0, ilvl: Math.max(1, player.level || 1), aff: [], base: "" };
  if (slot === "weapon") {
    const b = (POE_DATA.POE_WEAPON_BASES.find(x => x.wtype === (wtype || "bow")) || POE_DATA.POE_WEAPON_BASES[0]);
    it.base = b.name; it.name = b.name; it.wtype = b.wtype; it.dmg = 12;
  } else {
    const b = BASES[slot] || ["测试装备"];
    it.base = b[0]; it.name = b[0];
    if (slot !== "ring" && slot !== "amulet") it.armor = 6;
  }
  if (typeof socketCount === "number") {
    it.maxSockets = POE_DATA.defaultMaxSockets(slot);
    it.socketCount = Math.min(it.maxSockets, socketCount);
    it.sockets = new Array(it.socketCount).fill(null);
  }
  POE_DATA.finalizeGeneratedItem(it, poeDeps());
  it.req = {};
  player.inv.push(it);
  return it;
}
function poeEquipItemDirect(uid) {
  const idx = player.inv.findIndex(x => x && String(x.uid) === String(uid));
  if (idx < 0) return false;
  const it = player.inv[idx];
  if (it.isGem) return false;
  player.inv.splice(idx, 1);
  const old = player.equip[it.slot];
  if (old) player.inv.push(old);
  player.equip[it.slot] = it;
  poeAfterGearChange();
  return true;
}

function poeTalentLitCount(p) {
  let n = 0;
  const list = (p && p.talents) || [];
  for (const id of list) { const t = TALENT_MAP[id]; if (t && !t.isStart) n++; }
  return n;
}


/* =========================================================================
   移动端自动化、一键构筑助手、手动施法/标签共鸣提示与统一 HUD（低模移动版）
   - 自动只做下限保底：不自动使用 CoC/CWDT 触发机关、不自动点 Keystone/功能性机制天赋、不自动下层
   - 手动最高优先：WASD/摇杆/按住手动技能键立即打断自动追击，松手后宽限 0.85s 再恢复
   - 手动配技与同标签共鸣让手动上限明显高于一键自动（数值见 calcSkillSpec 补丁）
   ========================================================================= */
let POE_AUTO_CFG = POE_AUTO.normalizeAutoCfg(null);
let POE_SKILL_LIB_TAB = "active";
const POE_ENG = {
  loaded: false, manualGraceT: 0, castT: 0, pathT: 0, auraT: 1.5, lootT: 0, moveSkillT: 0,
  autoTarget: null, tickN: 0, sheetOpen: false, toastTimer: null
};

function poeLoadAutoCfg() {
  try {
    const raw = localStorage.getItem(POE_AUTO.AUTO_CFG_KEY);
    POE_AUTO_CFG = POE_AUTO.normalizeAutoCfg(raw ? JSON.parse(raw) : null);
  } catch (_e) { POE_AUTO_CFG = POE_AUTO.normalizeAutoCfg(null); }
  POE_ENG.loaded = true;
}
function poeSaveAutoCfg() {
  try { localStorage.setItem(POE_AUTO.AUTO_CFG_KEY, JSON.stringify(POE_AUTO_CFG)); } catch (_e) {}
}

function poeAutoNotify(msg, isErr) {
  try { log(`<span style="color:${isErr ? "#ff9a80" : "#ffe08a"}">${msg}</span>`); } catch (_e) {}
  try {
    let el = document.getElementById("poeAutoFloatToast");
    if (!el) {
      el = document.createElement("div");
      el.id = "poeAutoFloatToast";
      document.body.appendChild(el);
    }
    el.textContent = String(msg || "").replace(/<[^>]+>/g, "");
    el.classList.toggle("err", !!isErr);
    el.classList.add("show");
    if (POE_ENG.toastTimer) clearTimeout(POE_ENG.toastTimer);
    POE_ENG.toastTimer = setTimeout(() => { try { el.classList.remove("show"); } catch (_e) {} }, 3200);
  } catch (_e) {}
}

function poeSetAutoOn(on) {
  POE_AUTO_CFG.on = !!on;
  poeSaveAutoCfg();
  poeAutoSyncDom();
  try { renderInv(); } catch (_e) {}
  poeAutoNotify(on ? "自动战斗已开启（点摇杆或技能键立即手动接管）" : "自动战斗已暂停", false);
  if (on) sfx("buff", 0.4);
}

function poeSetAutoSheet(open) {
  POE_ENG.sheetOpen = !!open;
  poeAutoSyncDom();
}

/* ---------------- 无损宝石迁移工具 ---------------- */
function poeRecommendEmbedTargets(gemIt) {
  const out = [];
  if (!gemIt || !gemIt.isGem) return out;
  const deps = poeDeps();
  const order = ["weapon", "chest", "helm", "gloves", "boots", "ring", "amulet"];
  for (const k of order) {
    const eIt = player.equip[k];
    if (!eIt || eIt.isGem) continue;
    POE_DATA.normalizeItemSockets(eIt, deps);
    const freeIdx = eIt.sockets.findIndex(g => !g);
    if (freeIdx < 0) continue;
    let good = gemIt.gemKind === "skill";
    if (gemIt.gemKind === "sup" && SUPPORT_MAP[gemIt.supId]) {
      const sp = SUPPORT_MAP[gemIt.supId];
      good = eIt.sockets.some(g => {
        if (!g || g.gemKind !== "skill") return false;
        const sk = SKILL_MAP[g.skillId];
        return sk && canSupport(sp, sk) === true;
      });
    }
    out.push({ key: k, idx: freeIdx, itemName: eIt.name, good });
  }
  out.sort((a, b) => (b.good ? 1 : 0) - (a.good ? 1 : 0));
  return out.slice(0, 9);
}

function poeCurAttrs() {
  const s = stats();
  return { str: s.str, dex: s.dex, int: s.int };
}

// 一键配装：只穿属性达标且评分更高的装备；旧装备被换到背包前记录孔中宝石，事后优先无损迁移回身上装备孔
function poeExecAutoEquip() {
  const s = stats();
  const attrs = { str: s.str, dex: s.dex, int: s.int };
  const profile = POE_AUTO.buildProfile(player, SKILL_MAP, activeWeaponType());
  const moves = POE_AUTO.planAutoEquip(player, profile, attrs, POE_DATA, SLOTS);
  if (!moves.length) return { n: 0, msg: "当前背包没有明显更强且属性达标的装备，保持现有配装" };

  const displacedItems = [];
  let swapped = 0;
  for (const mv of moves) {
    try {
      const idx = player.inv.findIndex(x => x && !x.isGem && String(x.uid) === String(mv.uid));
      if (idx < 0) continue;
      const bagIt = player.inv[idx];
      const curAttrs = poeCurAttrs();
      if (!POE_DATA.isItemReqMet(bagIt, curAttrs)) continue;
      const oldIt = player.equip[mv.slot] || null;
      const oldHadGems = !!(oldIt && oldIt.sockets && oldIt.sockets.some(g => !!g));
      poeEquipItemDirect(bagIt.uid);
      if (oldIt && oldHadGems) displacedItems.push(oldIt);
      swapped++;
    } catch (_e) {}
  }

  // 无损迁移：先从被换下装备收集孔位记录（不立即清除），放进身上达标装备的空孔后再清除原孔位
  let movedGems = 0, leftGems = 0;
  const skillRecs = [], supRecs = [];
  for (const src of displacedItems) {
    if (!src.sockets) continue;
    src.sockets.forEach((g, gi) => {
      if (!g) return;
      const rec = { src, gi, g };
      if (g.gemKind === "skill") skillRecs.push(rec); else supRecs.push(rec);
    });
  }
  const slotOrder = ["weapon", "chest", "helm", "gloves", "boots", "ring", "amulet"];
  const freeSocketsOnGear = (preferActiveForSup) => {
    const list = [];
    const curA = poeCurAttrs();
    for (const k of slotOrder) {
      const it = player.equip[k];
      if (!it || it.isGem || !POE_DATA.isItemReqMet(it, curA)) continue;
      POE_DATA.normalizeItemSockets(it, poeDeps());
      it.sockets.forEach((g, gi) => { if (!g) list.push({ it, key: k, gi }); });
    }
    return list;
  };
  const placeRec = (rec, onlyCompatibleHost) => {
    const cands = freeSocketsOnGear();
    for (const c of cands) {
      if (rec.g.gemKind === "sup" && onlyCompatibleHost) {
        const sp = SUPPORT_MAP[rec.g.supId];
        if (!sp) continue;
        const hasCompatActive = c.it.sockets.some(g => g && g.gemKind === "skill" && SKILL_MAP[g.skillId] && canSupport(sp, SKILL_MAP[g.skillId]) === true);
        if (!hasCompatActive) continue;
      }
      // 确认原孔还是这颗宝石，才执行迁移
      if (rec.src.sockets[rec.gi] !== rec.g) continue;
      c.it.sockets[c.gi] = rec.g;
      rec.src.sockets[rec.gi] = null;
      movedGems++;
      return true;
    }
    return false;
  };
  for (const r of skillRecs) placeRec(r, false);
  for (const r of supRecs) { if (!placeRec(r, true)) leftGems++; }
  // 把背包里多余散落的技能石也尽量镶进身上空孔（优先当前武器可用技能），空位不足则原样留背包
  try {
    const wtNow = activeWeaponType();
    const bagGems = player.inv.filter(x => x && x.isGem);
    const skGems = bagGems.filter(g => g.gemKind === "skill").sort((a, b) => {
      const aw = POE_DATA.canSkillUseWeapon(a.skillId, wtNow) ? 1 : 0, bw = POE_DATA.canSkillUseWeapon(b.skillId, wtNow) ? 1 : 0;
      return bw - aw;
    });
    for (const g of skGems.slice(0, 4)) {
      const r = poeEmbedGem(g, "equip", "auto", -1);
      if (!r.ok) break;
    }
  } catch (_e) {}

  player._gearDriven = true;
  poeAfterGearChange();
  recalc(false);
  buildSkillBar();
  const tail = leftGems ? `，${leftGems} 颗未适配辅助石保留在原装备上（无丢失）` : (movedGems ? `，无损迁移 ${movedGems} 颗宝石` : "");
  return { n: swapped, msg: swapped ? `一键配装完成：换上 ${swapped} 件更优装备${tail}` : `背包中没有属性达标的更优散件${leftGems ? `；宝石均已妥善保留` : ""}` };
}

// 一键配技能与辅助：只挑当前武器可释放的技能；不碰 CoC/CWDT；设置 _gearDriven=false 保持稳定不被装备孔覆盖
function poeExecAutoSkills() {
  let wt = activeWeaponType();
  if (!wt) { try { poeExecAutoEquip(); } catch (_e) {} wt = activeWeaponType(); }
  if (!wt) return { n: 0, msg: "请先穿上一件属性达标的武器再配技能" };

  const bagSkillIds = new Set(), bagSupIds = new Set(), slotSkillIds = new Set(), slotSupIds = new Set();
  for (const g of (player.inv || [])) {
    if (g && g.isGem) { if (g.gemKind === "skill") bagSkillIds.add(g.skillId); else bagSupIds.add(g.supId); }
  }
  const prevAuraOn = {};
  for (const sl of (player.slots || [])) {
    if (!sl || !sl.skill) continue;
    slotSkillIds.add(sl.skill);
    if (sl.on) prevAuraOn[sl.skill] = true;
    for (const sid of (sl.sup || [])) if (sid) slotSupIds.add(sid);
  }
  const sandboxOn = player._poeSandboxGems !== false;
  const allowSkills = SKILL_DEFS.filter(sk => sk && (sandboxOn || bagSkillIds.has(sk.id) || slotSkillIds.has(sk.id)));
  const allowSupMap = {};
  for (const id of Object.keys(SUPPORT_MAP)) {
    const sp = SUPPORT_MAP[id];
    if (id === "coc" || id === "cwdt") continue; // 触发机关保留给手动精配
    if (sandboxOn || bagSupIds.has(id) || slotSupIds.has(id)) allowSupMap[id] = sp;
  }
  const preset = (PRESET_BUILDS || []).find(p => p.cls === player.cls) || (PRESET_BUILDS || [])[0];
  const plan = POE_AUTO.planAutoSkills(player, SKILL_MAP, allowSupMap, allowSkills, wt, POE_DATA, supDefAllowCheck, preset ? preset.slots : null);

  player._gearDriven = false;
  for (let i = 0; i < 8; i++) player.slots[i] = { skill: null, sup: [null, null], on: false };
  let put = 0;
  plan.slice(0, 8).forEach((p, i) => {
    if (!p || !p.id || !player.slots[i]) return;
    if (grantSkillToSlotBuild(i, p.id)) {
      put++;
      const sk = SKILL_MAP[p.id];
      if (sk && sk.tags.includes("aura")) player.slots[i].on = !!prevAuraOn[p.id];
      for (let j = 0; j < 2; j++) {
        if (p.sup && p.sup[j]) equipSupportToSlotBuild(i, j, p.sup[j]);
      }
      poeAutoBindSlot(i);
    }
  });
  player._gearDriven = false;
  player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps());
  recalc(false);
  buildSkillBar();
  if ($("buildPanel") && $("buildPanel").style.display === "block") { try { renderBuildPanel(); } catch (_e) {} }
  return { n: put, msg: `一键配技完成：已按【${(POE_DATA.WEAPON_TYPES[wt] || {}).name || wt}】适配 ${put} 个技能与连携辅助（未含 CoC 触发机关，手动精配同系标签伤害更高）` };
}

function poeExecAutoTalents() {
  const prof = POE_AUTO.buildProfile(player, SKILL_MAP, activeWeaponType());
  const ids = POE_AUTO.planAutoTalents(player, TALENT_NODES, TALENT_MAP, (id, fake) => canAllocTalent(id, fake), prof, player.talentPoints || 0);
  let added = 0;
  for (const id of ids) {
    try {
      const r = allocTalentBuild(id);
      if (r && r.ok) added++; else break;
    } catch (_e) { break; }
  }
  const stN = poeExecAutoStats();
  recalc(false);
  return { n: added, msg: `一键点天赋完成：新点亮 ${added} 个星点（跳过了 Keystone 基石与「机」功能性天赋，留给你手动构筑取舍）` + (stN.n ? `，并分配 ${stN.n} 点属性点` : "") };
}

function poeExecAutoStats() {
  let pts = player.points || 0;
  if (pts <= 0) return { n: 0, msg: "没有剩余属性点" };
  // 1) 若背包里有差一点属性就能穿的高分装备，优先补对应属性
  const reqFocus = { str: 0, dex: 0, int: 0 };
  try {
    for (const it of player.inv) {
      if (!it || it.isGem || !it.req) continue;
      for (const k of ["str", "dex", "int"]) {
        const need = it.req[k] || 0;
        const cur = stats()[k] || 0;
        if (need > cur && need - cur <= 30) reqFocus[k] = Math.max(reqFocus[k], need - cur);
      }
    }
  } catch (_e) {}
  let n = 0;
  const bump = (k) => { player[k] = (player[k] || 10) + 1; player.points = Math.max(0, (player.points || 0) - 1); pts--; n++; };
  for (const k of ["str", "dex", "int"]) {
    while (pts > 0 && reqFocus[k] > 0) {
      bump(k); reqFocus[k]--;
      if (n % 5 === 0) { try { recalc(false); } catch (_e) {} }
    }
  }
  const wt = activeWeaponType();
  const mainK = (wt === "bow" || wt === "dagger") ? "dex" : (wt === "wand" || wt === "staff") ? "int" : "str";
  let i = 0;
  while (pts > 0) {
    // 主属性为主、穿插体能提升生存
    bump((i % 4 === 3) ? "vit" : mainK);
    i++;
  }
  recalc(false);
  poeAfterGearChange();
  return { n, msg: `已分配 ${n} 点属性点` };
}

function poeMagnetLoot(radius) {
  const R = radius || 12;
  let n = 0;
  try {
    for (const d of (drops || [])) {
      if (!d || d.got) continue;
      if (dist(d, player) > R) continue;
      if (d.kind === "item" && player.inv.length >= POE_INV_MAX && !(d.item && d.item.isGem)) continue;
      const ang = Math.random() * 6.28;
      d.x = player.x + Math.cos(ang) * 0.3;
      d.y = player.y + Math.sin(ang) * 0.3;
      if (d.mesh) { d.mesh.position.x = wx(d.x); d.mesh.position.z = wz(d.y); }
      n++;
    }
    updateDrops(0.02);
  } catch (_e) {}
  return n;
}

function poeRunOneKey(kind) {
  try {
    sfx("click", 0.4);
    if (kind === "toggle") { poeSetAutoOn(!POE_AUTO_CFG.on); return; }
    if (kind === "sheet") { poeSetAutoSheet(!POE_ENG.sheetOpen); return; }
    if (kind === "close") { poeSetAutoSheet(false); return; }
    if (kind && kind.startsWith("cfg:")) {
      const k = kind.slice(4);
      if (Object.prototype.hasOwnProperty.call(POE_AUTO_CFG, k) && k !== "on") {
        POE_AUTO_CFG[k] = !POE_AUTO_CFG[k];
        poeSaveAutoCfg();
        poeAutoSyncDom();
      }
      return;
    }
    let r = null;
    if (kind === "full") {
      try { poeExecAutoEquip(); } catch (_e1) {}
      try { poeExecAutoSkills(); } catch (_e2) {}
      try { poeExecAutoTalents(); } catch (_e3) {}
      POE_AUTO_CFG = POE_AUTO.normalizeAutoCfg({ on: true, atk: true, skills: true, potion: true, loot: true, chase: true });
      poeSaveAutoCfg();
      poeAutoSyncDom();
      r = { msg: "一键全托管就绪：装备/技能/天赋已配齐，自动战斗已开启！想打更高伤害可手动专精同系技能吃共鸣。" };
    } else if (kind === "equip") {
      r = poeExecAutoEquip();
      try { buildSkillBar(); } catch (_e) {}
    } else if (kind === "skills") {
      r = poeExecAutoSkills();
    } else if (kind === "talents") {
      r = poeExecAutoTalents();
      if ($("buildPanel") && $("buildPanel").style.display === "block") { try { renderBuildPanel(); } catch (_e) {} }
    } else if (kind === "respec_talents") {
      try { resetTalentsBuild(player); } catch (_e) {}
      r = poeExecAutoTalents();
      if ($("buildPanel") && $("buildPanel").style.display === "block") { try { renderBuildPanel(); } catch (_e) {} }
    } else if (kind === "stats") {
      r = poeExecAutoStats();
    } else if (kind === "loot") {
      const n = poeMagnetLoot(13);
      r = { msg: n ? `已吸取附近 ${n} 件掉落物` : "附近没有可拾取的掉落（或装备背包已满）" };
    }
    poeAutoSyncDom();
    if (r && r.msg) poeAutoNotify(r.msg, false);
  } catch (_e) {
    poeAutoNotify("操作未完成，请稍后再试", true);
  }
}

/* ---------------- 自动战斗主循环 ---------------- */
function poeAutoCastBestSkill() {
  const wt = activeWeaponType();
  const near = [];
  for (const m of (monsters || [])) {
    if (!m || m.dead) continue;
    const d = dist(m, player);
    if (d <= 14.5) near.push({ m, d });
  }
  if (!near.length) return;
  near.sort((a, b) => a.d - b.d);
  const m0 = near[0];
  POE_ENG.moveSkillT = Math.max(0, (POE_ENG.moveSkillT || 0) - 0.13);

  let best = null; // { i, tx, ty, val }
  for (let i = 0; i < 8; i++) {
    const sl = player.slots[i];
    if (!sl || !sl.skill) continue;
    const sk = SKILL_MAP[sl.skill];
    if (!sk || (sk.tags && sk.tags.includes("aura"))) continue;
    if (player.cds[i] > 0) continue;
    if (!POE_DATA.canSkillUseWeapon(sk, wt)) continue;

    const spec = calcSkillSpec(i, { auto: true });
    if (!spec) continue;
    const isFreeTrigger = false;
    if (!isFreeTrigger && player.mp < spec.mpCost) continue;
    const tags = sk.tags || [];

    // 1) 狂暴增益：无 Buff 且周围有怪时优先开
    if (tags.includes("buff")) {
      if (player.buffT > 1.2 || m0.d > 9) continue;
      const val = 1e6 + spec.rawPerHit;
      if (!best || val > best.val) best = { i, tx: player.x, ty: player.y, val };
      continue;
    }

    // 2) 位移冲刺技：只在远处有怪需要拉近距离时朝怪方向冲，不乱闪
    if (tags.includes("move") || spec.isMove) {
      if (POE_ENG.moveSkillT <= 0 && m0.d >= 5.6 && m0.d <= 12 && player.mp >= spec.mpCost + 22) {
        const cr = spec.castRange || 6;
        const tx = m0.m.x, ty = m0.m.y;
        best = best && best.val > 2e5 ? best : { i, tx, ty, val: 18000, isMove: true };
      }
      continue;
    }

    // 3) 自我中心圆环类（旋风斩/冰霜新星/雷霆震击）：必须怪物已在圈内
    const isSelfNova = (sk.id === "whirlwind" || sk.id === "frostnova" || sk.id === "mace_slam" || (tags.includes("aoe") && !tags.includes("ground") && !tags.includes("proj") && !tags.includes("melee") && sk.id !== "cleave"));
    if (isSelfNova) {
      const rr = (spec.aoeR || sk.aoe || 2.8) * 0.88;
      let cnt = 0, sumHpVal = 0;
      for (const it of near) if (it.d <= rr + (it.m.r || 0.3)) { cnt++; sumHpVal += (it.m.hp || 30); }
      if (!cnt) continue;
      const val = spec.rawPerHit * (1 + (cnt - 1) * 0.85);
      if (!best || (!best.isMove && val > best.val)) best = { i, tx: player.x, ty: player.y, val };
      continue;
    }

    // 4) 影袭（闪现突袭至固定距离）：保证落点靠近目标
    if (sk.id === "shadow_strike") {
      const cr = spec.castRange || 4.5;
      for (const it of near) {
        const lo = Math.max(1.4, cr - (spec.aoeR || 1.8) * 0.7);
        const hi = cr + (spec.aoeR || 1.8) * 0.5;
        if (it.d >= lo && it.d <= hi) {
          const val = spec.rawPerHit * 1.25;
          if (!best || (!best.isMove && val > best.val)) best = { i, tx: it.m.x, ty: it.m.y, val };
        }
      }
      continue;
    }

    // 5) 投射/落点/近战方向技：射程内找最佳目标（地面 AOE 优先怪群中心）
    const cr = sk.tags.includes("melee") ? Math.max(2.2, spec.castRange || sk.range || 2.8) : Math.min(12.5, spec.castRange || sk.range || 10);
    for (const it of near) {
      if (it.d > cr) continue;
      let pack = 1;
      if (sk.tags.includes("aoe") || sk.tags.includes("ground")) {
        let c = 0;
        const pr = Math.max(1.6, spec.aoeR || 2.4);
        for (const jt of near) if (Math.hypot(jt.m.x - it.m.x, jt.m.y - it.m.y) <= pr) c++;
        pack = Math.min(4.2, 1 + (c - 1) * 0.75);
      }
      const pc = spec.projCount > 1 ? Math.min(2.1, 1 + (spec.projCount - 1) * 0.28) : 1;
      const val = spec.rawPerHit * pack * pc * (it.m.boss ? 1.5 : 1);
      if (!best || (!best.isMove && val > best.val)) best = { i, tx: it.m.x, ty: it.m.y, val };
    }
  }

  if (best) {
    const ok = castSlot(best.i, { auto: true, tx: best.tx, ty: best.ty });
    if (ok && best.isMove) POE_ENG.moveSkillT = 1.8;
  }
}

function poeAutoTick(dt) {
  if (!POE_AUTO_CFG || !POE_AUTO_CFG.on) return;
  if (typeof gameState === "undefined" || gameState !== "play" || !player || player.dead) return;
  if (anyBuildBlocking()) return;
  try { const cp = $("charPanel"); if (cp && cp.style.display === "block") return; } catch (_e) {}

  // 1) 保命喝药（不受手动移动宽限影响）
  if (POE_AUTO_CFG.potion) {
    try {
      const st = stats();
      if (st.maxhp > 0 && player.hp / st.maxhp < 0.45 && player.potions > 0 && player.potionCd <= 0) usePotion();
    } catch (_e) {}
  }

  // 2) 手动输入绝对优先：WASD / 摇杆 / 按住手动按键 → 立即清空自动目标与路径
  let manualNow = false;
  try { manualNow = !!keyboardMoveVec() || !!joyOn() || (typeof heldInputs !== "undefined" && heldInputs.size > 0); } catch (_e) {}
  if (manualNow) {
    player.target = null;
    player.path = [];
    POE_ENG.autoTarget = null;
    POE_ENG.manualGraceT = 0.85;
    return;
  }
  if (POE_ENG.manualGraceT > 0) {
    POE_ENG.manualGraceT = Math.max(0, POE_ENG.manualGraceT - dt);
    player.target = null;
    player.path = [];
    return;
  }

  // 3) 光环自动补开（只开不存在的，绝不把已开的关掉）
  POE_ENG.auraT -= dt;
  if (POE_AUTO_CFG.skills && POE_ENG.auraT <= 0) {
    POE_ENG.auraT = 5.0;
    try {
      for (let i = 0; i < 8; i++) {
        const sl = player.slots[i];
        if (!sl || !sl.skill || sl.on) continue;
        const sk = SKILL_MAP[sl.skill];
        if (sk && sk.tags && sk.tags.includes("aura") && POE_DATA.canSkillUseWeapon(sk, activeWeaponType())) { toggleAuraSlot(i); break; }
      }
    } catch (_e) {}
  }

  // 4) 扫描周围怪物
  let nearest = null, nearestD = 999, closeThreats = 0;
  for (const m of (monsters || [])) {
    if (!m || m.dead) continue;
    const d = dist(m, player);
    if (d < 7) closeThreats++;
    if (d < nearestD) { nearestD = d; nearest = m; }
  }

  // 5) 近处掉落直接轻磁吸（走路经过就顺手吸进包，满包装备不吸）
  POE_ENG.lootT -= dt;
  if (POE_AUTO_CFG.loot && POE_ENG.lootT <= 0) {
    POE_ENG.lootT = 0.45;
    poeMagnetLoot(closeThreats > 0 ? 2.4 : 4.2);
  }

  // 6) 追击与普攻目标（交给原生 player.target 追击/索敌节流）
  const engageR = 13;
  let chaseM = (nearest && nearestD <= engageR) ? nearest : null;
  // 若玩家自己点了某个怪（非自动设置的 target），优先尊重玩家点选的目标
  if (player.target && !player.target.dead && player.target !== POE_ENG.autoTarget) {
    const md = dist(player.target, player);
    if (md < 18) chaseM = player.target;
  }

  if (chaseM) {
    POE_ENG.lootT = Math.max(POE_ENG.lootT, 0.2);
    if (POE_AUTO_CFG.atk) {
      if (player.target !== chaseM) player.target = chaseM;
      POE_ENG.autoTarget = chaseM;
    } else {
      if (player.target === POE_ENG.autoTarget) player.target = null;
      POE_ENG.autoTarget = null;
      POE_ENG.pathT -= dt;
      const stopD = 4.0;
      if (nearestD > stopD && POE_ENG.pathT <= 0) {
        POE_ENG.pathT = 0.65;
        try { player.path = smoothPath(player.x, player.y, findPath(player.x, player.y, chaseM.x, chaseM.y)); } catch (_e) {}
      } else if (nearestD <= stopD) {
        player.path = [];
      }
    }
  } else {
    if (player.target === POE_ENG.autoTarget) player.target = null;
    POE_ENG.autoTarget = null;
    // 附近没有要打的怪时，自动走去拾取附近的高价值掉落（不自动下楼，把下层选择权留给玩家）
    if (POE_AUTO_CFG.loot) {
      POE_ENG.pathT -= dt;
      if (POE_ENG.pathT <= 0 && (!player.path || player.path.length < 2)) {
        POE_ENG.pathT = 0.8;
        let bestD = null, bestSc = -1;
        for (const d of (drops || [])) {
          if (!d || d.got) continue;
          const dd = dist(d, player);
          if (dd > 12 || dd < 1.1) continue;
          if (d.kind === "item" && player.inv.length >= POE_INV_MAX) continue;
          let sc = 20 - dd;
          if (d.kind === "gold") sc = 16 - dd * 1.5;
          else if (d.kind === "potion") sc = 28 - dd;
          else if (d.item) sc = (d.item.isGem ? 34 : 22 + (d.item.rar || 0) * 8) - dd;
          if (sc > bestSc) { bestSc = sc; bestD = d; }
        }
        if (bestD) {
          try { player.path = smoothPath(player.x, player.y, findPath(player.x, player.y, bestD.x, bestD.y)); } catch (_e) {}
        }
      }
    }
  }

  // 7) 自动释放技能（非光环、非 CoC 派生、显式传 auto:true 与怪物坐标）
  POE_ENG.castT -= dt;
  if (POE_AUTO_CFG.skills && POE_ENG.castT <= 0) {
    POE_ENG.castT = 0.13;
    try { poeAutoCastBestSkill(); } catch (_e) {}
  }
}

/* ---------------- 自动化与手动收益 HUD DOM / 样式 ---------------- */
const POE_HUD_CSS = `
#poeAutoDock{position:fixed;z-index:24;display:none;align-items:center;gap:6px;pointer-events:auto;user-select:none;-webkit-user-select:none}
#buildPanel .bpToast{position:absolute !important;top:50px;left:50%;transform:translateX(-50%);z-index:60;pointer-events:none;width:max-content;max-width:min(560px,90%);padding:7px 14px;border-radius:8px;border:1px solid rgba(210,165,85,.55);background:rgba(30,23,16,.95);color:#f6deb0;font-size:12.5px;line-height:1.35;box-shadow:0 8px 24px rgba(0,0,0,.55);white-space:normal;text-align:center}
#buildPanel .bpPage{position:absolute}
body:not(.is-title) #poeAutoDock{display:flex;top:auto;right:14px;bottom:14px}
#poeAutoDock button{touch-action:manipulation;cursor:pointer;font-family:"Microsoft YaHei","PingFang SC",sans-serif;font-weight:800;border-radius:10px;border:1px solid #6d5634;background:linear-gradient(180deg,#292015,#17120c);color:#d8c59a;box-shadow:0 4px 14px rgba(0,0,0,.55),inset 0 0 8px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;gap:5px}
#poeAutoToggle{height:34px;padding:0 12px;font-size:13px;letter-spacing:1px}
#poeAutoToggle .adot{width:7px;height:7px;border-radius:50%;background:#6d5d43;box-shadow:none}
#poeAutoToggle.on{background:linear-gradient(180deg,#6a4c1d,#3a280d);border-color:#f0c86a;color:#fff0c4;box-shadow:0 0 14px rgba(240,200,106,.45),inset 0 0 8px rgba(255,214,106,.25)}
#poeAutoToggle.on .adot{background:#ffe07a;box-shadow:0 0 6px #ffd24d}
#poeAutoGear{width:34px;height:34px;font-size:16px;color:#e8c878}
#poeAutoGear.open{border-color:#f0c86a;background:#3d2d12;color:#fff0c4}

#poeAutoSheet{position:fixed;z-index:45;width:min(310px,calc(100vw - 20px));max-height:58dvh;overflow-y:auto;touch-action:pan-y;box-sizing:border-box;padding:10px 11px 12px;border-radius:12px;background:linear-gradient(170deg,rgba(30,23,15,.97),rgba(15,11,8,.98));border:1px solid #b89552;box-shadow:0 0 0 2px rgba(12,9,6,.85),0 16px 44px rgba(0,0,0,.8);color:#e6d8b8;font:12px/1.45 "Microsoft YaHei","PingFang SC",sans-serif;display:none}
#poeAutoSheet.open{display:block}
.poeAsHead{display:flex;justify-content:space-between;align-items:center;margin-bottom:7px}
.poeAsTitle{font-size:14px;font-weight:800;color:#f2d48b;letter-spacing:1px}
.poeAsX{width:28px;height:28px;border-radius:8px;border:1px solid #7d6237;background:#241b10;color:#f0d48f;font-size:15px;cursor:pointer;touch-action:manipulation}
.poeAsInfo{padding:6px 8px;border-radius:8px;background:rgba(56,41,19,.55);border:1px solid rgba(200,160,82,.35);font-size:11px;line-height:1.55;color:#e3cf9f;margin-bottom:8px}
.poeAsGrid2{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px}
.poeAsChip{padding:7px 8px;border-radius:8px;border:1px solid #4e3f29;background:#1a140d;color:#cbb990;font-size:12px;font-weight:700;text-align:center;cursor:pointer;touch-action:manipulation}
.poeAsChip.on{background:linear-gradient(180deg,#5a4119,#32230c);border-color:#e8c16a;color:#ffe7ad;box-shadow:inset 0 0 8px rgba(232,193,106,.15)}
.poeAsSecT{font-size:11px;color:#b8a378;margin:4px 0 5px;font-weight:700}
.poeAsBtns{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.poeAsBtn{padding:8px 6px;border-radius:8px;border:1px solid #6d5836;background:linear-gradient(180deg,#2f2417,#1a130c);color:#f0d694;font-size:12px;font-weight:700;cursor:pointer;touch-action:manipulation;text-align:center}
.poeAsBtn.gold{background:linear-gradient(180deg,#6b4f1e,#36260e);border-color:#e8c16a;color:#fff1cc}
.poeAsFoot{margin-top:7px;font-size:10.5px;color:#a39272;line-height:1.5}

#poeAutoFloatToast{position:fixed;left:50%;top:84px;transform:translate(-50%,-8px);z-index:120;max-width:min(88vw,480px);padding:8px 14px;border-radius:10px;background:rgba(26,20,12,.95);border:1px solid #d8b468;color:#ffe7ad;font:600 12px/1.45 "Microsoft YaHei",sans-serif;box-shadow:0 8px 26px rgba(0,0,0,.7);opacity:0;pointer-events:none;transition:all .2s;text-align:center}
#poeAutoFloatToast.show{opacity:1;transform:translate(-50%,0)}
#poeAutoFloatToast.err{border-color:#b85a4a;color:#ffc4b4}

#skillBar .skill.resOn{box-shadow:0 0 0 2px rgba(255,208,92,.85),0 0 14px rgba(255,196,60,.45),inset 0 0 12px rgba(255,196,60,.25) !important}
#skillBar .skill.wMismatch{filter:saturate(.45) brightness(.72)}

/* ---------- 移动端 HUD 精简与统一暗金风（高优先级，顺序无关） ---------- */
body.lp-mobile div#playerPlate{display:flex !important;align-items:center !important;flex-wrap:nowrap !important;gap:6px !important;padding:3px 8px !important;border-radius:8px !important;background:rgba(24,18,12,.9) !important;border:1px solid rgba(200,164,92,.55) !important;box-shadow:0 3px 12px rgba(0,0,0,.5) !important;max-width:46vw !important;min-height:0 !important;height:26px !important;box-sizing:border-box !important;overflow:hidden !important;z-index:13}
body.lp-mobile div#playerPlate .nm{display:flex !important;align-items:center !important;font-size:11px !important;margin:0 !important;white-space:nowrap !important;overflow:hidden !important;max-width:46% !important}
body.lp-mobile div#playerPlate #pClassBadge{display:none !important}
body.lp-mobile div#playerPlate .lv{display:inline-block !important;font-size:10px !important;margin:0 !important;white-space:nowrap !important;overflow:hidden !important;text-overflow:ellipsis !important;max-width:34% !important}
body.lp-mobile div#playerPlate .lv.lvEs,body.lp-mobile div#playerPlate .lv:nth-of-type(3){display:none !important}
body.lp-mobile div#playerPlate .lv:nth-child(3){display:none !important}
body.lp-mobile div#playerPlate .gd{display:inline-block !important;font-size:10.5px !important;margin:0 0 0 auto !important;color:#f2d068 !important;white-space:nowrap !important;flex:0 0 auto !important}
body.lp-mobile div#playerPlate .gd,body.lp-mobile div#playerPlate #pGold{flex:0 0 auto}
body.lp-mobile #lpVitals{top:38px !important;left:8px !important;width:142px !important;z-index:12}
body.lp-mobile #lpVitals .bar{height:9px !important;border-radius:4px !important;margin-bottom:3px !important}
body.lp-mobile #lpVitals .bar span{font-size:8.5px !important;top:-1.5px !important}

body.lp-mobile #mapWrap #minimap{display:block !important}
body.lp-mobile #mapWrap #sysBtns{display:flex !important;flex-direction:row !important;flex-wrap:nowrap !important;align-items:center !important;justify-content:flex-end !important;gap:4px !important;width:max-content !important;margin-top:5px !important;margin-left:auto !important;margin-right:0 !important;padding:0 !important}
body.lp-mobile #mapWrap #sysBtns #btnChar{display:none !important}
body.lp-mobile #mapWrap #sysBtns .sysBtn{margin:0 !important;min-height:25px !important;height:25px !important;padding:0 7px !important;font-size:10.5px !important;line-height:1 !important;border-radius:6px !important;background:linear-gradient(180deg,#2c2115,#18120b) !important;border:1px solid rgba(200,164,92,.55) !important;color:#eed08c !important;box-shadow:0 2px 8px rgba(0,0,0,.45) !important;white-space:nowrap !important;flex:0 0 auto !important}
body.lp-mobile #mapWrap #sysBtns #lpBtnQuality{min-width:54px}
body.lp-mobile #log{background:rgba(18,14,10,.55) !important;border-radius:6px !important;padding:2px 6px !important;font-size:9.5px !important;line-height:1.35 !important;max-height:34px !important;max-width:38vw !important}

/* 自动胶囊定位：避开 8 个审计元素（竖屏在技能轮盘上方右侧、横屏在右侧按钮栏与药瓶之间） */
body.lp-mobile #poeAutoDock{right:10px;left:auto;top:auto;bottom:calc(188px + env(safe-area-inset-bottom))}
body.lp-mobile #poeAutoSheet{right:10px;left:auto;bottom:calc(230px + env(safe-area-inset-bottom));top:auto}
@media (orientation: portrait) and (max-width: 370px) {
  body.lp-mobile #poeAutoDock{bottom:calc(170px + env(safe-area-inset-bottom))}
  body.lp-mobile #poeAutoSheet{bottom:calc(212px + env(safe-area-inset-bottom))}
}
@media (orientation: landscape) {
  body.lp-mobile #poeAutoDock{right:16px;left:auto;top:136px;bottom:auto}
  body.lp-mobile #poeAutoSheet{right:14px;left:auto;top:178px;bottom:auto;max-height:calc(100dvh - 190px)}
}

/* ---------- 构筑面板 / 装备台 暗金铜铁统一风格覆盖 ---------- */
#buildPanel .bpHead{gap:8px !important;padding:10px 14px !important;border-bottom:1px solid #3d311f !important;background:linear-gradient(180deg,rgba(78,56,25,.32),rgba(20,16,11,.2)) !important;flex-wrap:nowrap !important}
#buildPanel .bpTitle{font-size:17px !important;letter-spacing:1px !important}
#buildPanel .bpSub{display:none !important}
#buildPanel .bpTabs{margin-left:6px !important;gap:5px !important}
#buildPanel .bpTab{padding:7px 12px !important;border-radius:7px !important;font-size:12.5px !important;background:#1c1610 !important;border:1px solid #4e3f29 !important;color:#cbb990 !important}
#buildPanel .bpTab.on{background:linear-gradient(180deg,#6b5024,#3b2b12) !important;border-color:#e8c16a !important;color:#fff0c8 !important}
#bpCloseBtn{background:#241b11 !important;border-color:#7a6136 !important;color:#f0d48f !important}
body.lp-mobile #buildPanel{width:calc(100vw - 10px) !important;height:90dvh !important;max-height:90dvh !important;border-radius:12px}
body.lp-mobile #buildPanel .bpHead{padding:8px 9px !important;gap:5px !important}
body.lp-mobile #buildPanel .bpTitle{font-size:15px !important}
body.lp-mobile #buildPanel .bpTab{padding:7px 8px !important;font-size:12px !important}
#buildPanel .bpBody{height:calc(100% - 54px) !important;padding:0 !important}
#buildPanel .bpPage{padding:10px 12px 18px !important;touch-action:pan-y}
body.lp-mobile #buildPanel .bpPage{touch-action:pan-y !important}
#buildPanel .bpBtn.blue{border-color:#8a7040 !important;background:linear-gradient(180deg,#302517,#1c150c) !important;color:#e8d098 !important}
#buildPanel .bpBtn.green{border-color:#5c8a62 !important;background:linear-gradient(180deg,#1e3522,#121e15) !important;color:#a8ecc0 !important}
#buildPanel .bpHint{background:rgba(34,26,16,.55);border:1px solid rgba(110,88,52,.3);border-radius:8px;padding:6px 9px;margin-bottom:8px;font-size:11.5px;color:#c7b690;line-height:1.55}
#buildTip{background:linear-gradient(165deg,rgba(26,20,13,.97),rgba(14,11,8,.98)) !important;border-color:#b89552 !important;color:#e8dcc4 !important}
#rebindOverlay .rbBox{background:linear-gradient(170deg,#211a11,#110d09) !important;border-color:#b89552 !important;color:#e6d8b8 !important}
#rebindOverlay .rbDesc{font-size:11.5px !important;line-height:1.55 !important;color:#c7b690 !important}

/* 键位页移动端紧凑 */
body.lp-mobile .bindRow{grid-template-columns:1fr !important;gap:5px !important;padding:8px 9px !important;margin-bottom:6px !important}
body.lp-mobile .bindActionSub{display:none !important}
body.lp-mobile .bindBtnGroup{display:flex !important;flex-wrap:nowrap !important;gap:4px !important}
body.lp-mobile .bindBtnGroup .bpBtn{flex:1 !important;padding:6px 4px !important;font-size:11px !important}
body.lp-mobile .schemeRow{display:grid !important;grid-template-columns:1fr !important;gap:6px !important}
body.lp-mobile .schemeRow .bpBtn{white-space:normal !important;font-size:11.5px !important}

/* 装备台配色与布局全面暗金化 */
#invPanel.panel{background:radial-gradient(ellipse at 50% 0%,#241b11 0%,#14100b 68%,#0b0907 100%) !important;border-color:#9c7c46 !important;color:#e6d8b8 !important}
#invPanel .poeHubWrap{max-height:90vh;overflow-y:auto;padding:12px 14px 16px;touch-action:pan-y}
.poeHubHead{display:flex;justify-content:space-between;align-items:center;gap:10px;padding-bottom:8px;margin-bottom:8px;border-bottom:1px solid #3d311f}
.poeHubHeadL{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.poeHubTitle{font-size:17px;font-weight:800;color:#f2d48b;letter-spacing:1px}
.poeGoldPill{background:#2a2110;border-color:#8a6f2a;color:#ffd86a}
.poePtPill{background:#1f2b1e;border-color:#6d8a52;color:#c8f0a0}
#invPanel .poeCloseX{background:#241b11 !important;border:1px solid #8a6f3a !important;color:#f2d48b !important;border-radius:50% !important;width:36px !important;height:36px !important;font-size:17px !important}
.poeHubMsg{padding:6px 10px;font-size:12px;border-radius:7px;margin-bottom:8px;background:#262815;border-color:#7d7a36;color:#ffe89a}
.poeHubMsg.err{background:#2a1512;border-color:#8a4034;color:#ffb0a0}
.poeHubGrid{display:grid;grid-template-columns:minmax(280px,1fr) minmax(290px,1.08fr) minmax(270px,1fr);gap:10px;align-items:start}
.poeCol{background:rgba(28,22,15,.78);border:1px solid #3d311f;border-radius:10px;padding:10px;box-sizing:border-box;min-width:0}
.poeColHead{display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:13px;font-weight:800;color:#f0d18a;margin-bottom:8px}
.poeColHead small{font-size:10.5px;color:#a49372;font-weight:400}
.poeWtBadge{font-size:11px;padding:1px 7px;border:1px solid;border-radius:999px;background:#1a140c}
.poeDoll{display:grid !important;grid-template-columns:repeat(4,1fr) !important;grid-template-rows:repeat(3,74px) !important;gap:6px !important}
.poeDollCell{position:relative;border:1px solid #4a3b25;border-radius:9px;background:linear-gradient(170deg,#1e170e,#120e09);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:4px 3px;box-sizing:border-box;min-width:0;min-height:0;overflow:hidden;cursor:pointer;transition:border-color .12s}
.poeDollCell:hover{border-color:#c8a45c}
.poeDollCell.sel{border-color:#e8c16a !important;box-shadow:0 0 0 2px rgba(232,193,106,.3),inset 0 0 12px rgba(232,193,106,.12) !important}
.poeDollCell.reqFail{border-color:#a84034 !important}
.poeDollCell .poeSlotPos{position:absolute;top:2px;left:5px;font-size:9.5px;color:#a89672}
.poeDollCell .poeCellIcoBox{display:flex;align-items:center;justify-content:center;margin-top:5px}
.poeDollCell .poeCellName{font-size:10px;color:#e2d2ae;margin-top:1px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.poeDollCell .poeCellSocks{margin-top:1px}
.poeDollCell .poeFailBadge{position:absolute;top:2px;right:2px;font-size:8px;background:#5a1414;color:#ffb0a0;border-radius:3px;padding:0 3px}
.poeDollCell.empty .poeCellName{color:#7d6e52}
.poeAvatarCell{background:radial-gradient(circle at 50% 42%,rgba(102,74,32,.32),rgba(20,15,10,.96) 78%) !important;border-color:#7d6338 !important;padding:2px 4px !important;cursor:pointer}
.poeAvatarImgBox{flex:1;min-height:0;width:100%;display:flex;align-items:center;justify-content:center;overflow:hidden}
.poeAvatarImg{height:100%;width:100%;object-fit:contain;display:block;filter:drop-shadow(0 4px 8px rgba(0,0,0,.7))}
.poeAvatarFallback{font-size:38px}
.poeAvatarCap{font-size:10.5px;color:#f0d48b;font-weight:700;white-space:nowrap;margin-top:1px}
.poeAutoMiniCell.autoOn{border-color:#e8c16a;background:linear-gradient(170deg,#3a2b10,#1e1608) !important}
.poeAutoMiniIco{font-size:22px;line-height:1.2}
.poeSockDots{display:inline-flex;gap:2px}
.poeSockDots i{width:6px !important;height:6px !important;border-radius:50%;display:inline-block;background:#0b0906;border:1px solid #6d5b3b}
.poeSockDots i.sd:not(.empty){border-color:rgba(255,255,255,.45)}
.poeSockDots i.sd.empty{background:#0b0906;border-color:#5c4d34}

.poeAttrStrip{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin-top:8px}
.poeAttrPill{display:flex;align-items:center;justify-content:center;gap:3px;padding:4px 2px;border-radius:7px;background:#1a140d;border:1px solid #3d311f;font-size:10.5px;color:#cbb990;flex-wrap:nowrap}
.poeAttrPill b{color:#f2d48b;font-size:11.5px}
.poeAttrPill .poePlusBtn{padding:0 5px;font-size:12px;line-height:16px;border-radius:4px;background:#2a3a1c;border-color:#6d8a52;color:#c8f0a0;cursor:pointer}
.poeQuickLine{margin-top:7px;font-size:10.5px;color:#b8a682;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

.poeBagTools{display:flex;flex-wrap:wrap;gap:4px}
.poeToolBtn{background:#211a11;border-color:#5a482d;color:#d8c59a;border-radius:6px;padding:3px 7px;font-size:11px;cursor:pointer}
.poeToolBtn.on{background:#3a2c12;border-color:#e8c16a;color:#ffe08a;font-weight:700}
.poeToolBtn.inline{margin-left:6px;padding:1px 6px;font-size:10px}
.poeBagGrid{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
.poeBagGrid .poeSlot{width:auto;height:auto;aspect-ratio:1/1;min-height:0;background:linear-gradient(170deg,#1e170e,#120e09);border:1px solid #3d311f;border-radius:8px;display:flex;align-items:center;justify-content:center;position:relative;cursor:pointer;padding:3px;box-sizing:border-box}
.poeBagGrid .poeSlot.sel{border-color:#e8c16a !important;box-shadow:0 0 0 2px rgba(232,193,106,.35),inset 0 0 12px rgba(232,193,106,.15) !important}
.poeBagGrid .poeSlot.empty{opacity:.35;border-style:dashed;cursor:default}
.poeGemCorner{position:absolute;left:3px;top:1px;font-size:9px;color:#e8c16a;font-weight:700}
.poeGemCorner.sup{color:#8ae8a8}
.poeBagSocketMini{position:absolute;bottom:2px;left:0;right:0;display:flex;justify-content:center;gap:2px}
.poeBagSocketMini i{width:5px;height:5px;border-radius:50%;background:#15100b;border:1px solid #6d5b3b;display:inline-block}
.poeBagSocketMini i.sk{background:#e8c16a;border-color:#e8c16a}
.poeBagSocketMini i.sp{background:#5be38a;border-color:#5be38a}
.poeBagReqDot{position:absolute;right:3px;top:3px;width:6px;height:6px;border-radius:50%;background:#e85a4a}
.poeBagFoot{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-top:7px;font-size:10.5px;color:#a49372}
.poeBagSellRow{display:flex;gap:4px}

.poeDetailCard{background:rgba(20,15,10,.92) !important;border:1px solid #4a3b25 !important;border-radius:10px;padding:10px}
.poeDetailEmpty{color:#b8a682;font-size:12px;line-height:1.8;padding:14px 4px;text-align:center}
.poeDetTitleRow{display:flex;gap:9px;align-items:center}
.poeDetIcon{width:48px;height:48px;border-radius:9px;background:#19130c;border:1px solid #4a3b25;display:flex;align-items:center;justify-content:center;flex:0 0 auto}
.poeDetName{font-size:14px;font-weight:800;line-height:1.3}
.poeDetSub{font-size:11px;color:#a49372;margin-top:2px}
.poeDetDesc{font-size:11.5px;color:#d8c9aa;line-height:1.55;margin-top:6px}
.poeGemInfoLine{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px;margin-top:8px;font-size:11.5px;color:#cbb990;padding:5px 8px;border-radius:7px;background:#1c1610;border:1px solid #3d311f}
.poeGemInfoLine .ok{color:#8ae8a8;font-weight:700}
.poeGemInfoLine .bad{color:#ff8a70;font-weight:700}
.poeReqBox{margin-top:8px;padding:5px 8px;border-radius:7px;font-size:11px;display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;line-height:1.5}
.poeReqBox.ok{background:#182215;border-color:#4a7a42;color:#b8ecc0}
.poeReqBox.bad{background:#291412;border-color:#8a4034;color:#ffb0a0}
.poeReqRight{margin-left:auto;color:#e8d098}
.poeReqMissing{font-size:11px;color:#ff8a70;margin-top:4px}
.poeAffList{margin-top:6px;font-size:11.5px;line-height:1.6;color:#d8c9a6}
.poeLegTxt{margin-top:5px;font-size:11px;color:#ffb86a;line-height:1.5;border-left:2px solid #c88a3a;padding-left:6px}
.poeBenchBox{margin-top:8px;padding:8px;border-radius:9px;background:#17120c;border:1px solid #3d311f}
.poeBenchTitle{font-size:12px;font-weight:800;color:#f0d18a;margin-bottom:4px;display:flex;justify-content:space-between;align-items:center}
.poeBenchTitle small{font-size:10.5px;color:#a49372;font-weight:400}
.poeSocketChain{margin:6px 0;display:flex;align-items:center;justify-content:center;gap:3px;padding:6px 4px;border-radius:8px;background:#120e09;border:1px solid #33291b;overflow-x:auto}
.poeSockNodeWrap{display:flex;flex-direction:column;align-items:center;gap:2px;min-width:38px;flex:0 0 auto}
.poeSocketCircle{width:34px;height:34px;border-radius:50%;background:#1a140d;border:2px solid #5c4a2e;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;color:#e6d8b8}
.poeSocketCircle.filled{background:#221b10}
.poeSocketCircle.sel{border-color:#ffd86a}
.poeSockNodeLb{font-size:9px;color:#b8a682;line-height:1.1;white-space:nowrap}
.poeSockBridge{flex:1 1 8px;min-width:6px;height:2px;background:repeating-linear-gradient(90deg,#7d6338 0 3px,transparent 3px 6px)}
.poeSockPlus{font-size:14px;color:#a89672}
.poeSockActionRow{display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-top:4px}
.poeGemPickList{display:flex;flex-wrap:wrap;gap:4px}
.poeGemChip{background:#241c11;border:1px solid #6d5634;color:#eed08c;border-radius:6px;padding:3px 7px;font-size:10.5px;cursor:pointer}
.poeGemChip.sup{background:#192618;border-color:#4e7a4e;color:#b8f0c8}
.poeEmbedGrid{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-top:4px}
.poeEmbedBtn{padding:5px 6px;border-radius:6px;font-size:10.5px;background:#211a11;border:1px solid #5a482d;color:#e6d4ab;cursor:pointer;text-align:left;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.poeEmbedBtn.good{background:#1b2c19;border-color:#5a9a5e;color:#c8f8d4}
.poeEmbedBtn small{font-size:9.5px;color:#b8a682;margin-left:3px}
.poeDetBtns{display:flex;gap:6px;flex-wrap:wrap;margin-top:9px}
.poeBtn{background:#241b11;border:1px solid #6d5634;color:#f0d694;border-radius:7px;padding:6px 11px;font-size:12px;cursor:pointer;font-weight:700}
.poeBtn.gold{background:linear-gradient(180deg,#5a4119,#2e210d);border-color:#c89f52;color:#ffe7ad}
.poeBtn.danger{background:#291613;border-color:#8a4a42;color:#ffab9c}
.poeBtn.sm{padding:4px 8px;font-size:11px}

/* ---------- 技能页两段式 ---------- */
.poeSkillTopBar{display:flex;align-items:center;flex-wrap:wrap;gap:5px;margin-bottom:6px}
.poeTopSpacer{flex:1}
.poeChip{display:inline-block;padding:2px 8px;border-radius:999px;font-size:10.5px;border:1px solid #5a482d;color:#d8c59a;background:#1c1610;white-space:nowrap}
.poeChip.gold{border-color:#c8a45c;color:#ffd86a;background:#2a210c}
.poeChip.green{border-color:#5a9a5e;color:#a8f0c0;background:#162815}
.poeChip.red{border-color:#b85a4a;color:#ffb0a0;background:#2a1414}
.poeChip.orange{border-color:#a87a2a;color:#ffcf80;background:#2a1e0c}
.poeChip.blue{border-color:#8a7040;color:#e8d098;background:#211a10}
.poeChipBtn{padding:3px 8px;border-radius:999px;font-size:10.5px;border:1px solid #5a482d;background:#1c1610;color:#cbb990;cursor:pointer}
.poeChipBtn.on{border-color:#e8c16a;color:#ffe08a;background:#332710}
.poeManualStrip{display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px 10px;padding:5px 9px;border-radius:8px;background:rgba(44,32,15,.65);border:1px solid rgba(200,164,92,.32);font-size:11px;color:#d8c59a;margin-bottom:6px}
.poeManualStrip .goldTxt{color:#ffd86a}
.poeResNow{font-weight:700}
.poeQuickRow{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}
.poeSlotGrid8{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:8px}
.poeMiniSlot{margin:0 !important;padding:5px 6px !important;border-radius:9px !important;flex-direction:column !important;gap:2px !important;background:linear-gradient(160deg,#241c12,#15100a) !important;border:1px solid #4a3b25 !important;min-height:88px;justify-content:flex-start !important}
.poeMiniSlot.sel{border-color:#e8c16a !important;background:linear-gradient(160deg,#3a2b12,#1d160b) !important;box-shadow:0 0 12px rgba(232,193,106,.2) !important}
.poeMiniSlot.wMismatch{border-color:#8a4034 !important}
.poeMsTop{width:100%;display:flex;justify-content:space-between;align-items:center;font-size:9.5px;color:#b8a682}
.poeMsIdx{color:#e8c16a;font-weight:800}
.poeMsKey{max-width:60px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.poeMsIcon{margin:1px 0}
.poeMsIcon .gemHex{width:26px !important;height:28px !important}
.poeEmptyIco{font-size:20px;color:#6d5d43}
.poeMsName{font-size:11.5px;font-weight:700;color:#f0dfc0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.poeMsSupRow{min-height:11px;display:flex;align-items:center;gap:3px;justify-content:center;font-size:9px}
.poeSupDotMini{width:7px;height:7px;border-radius:50%;background:#5be38a;border:1px solid #1e4229;display:inline-block}
.poeAuraMini{font-size:9px;color:#a89672}
.poeAuraMini.on{color:#ffd86a;font-weight:700}
.poeMsNoSup{color:#ff8a70;font-size:9px}

.poeSelBar{padding:7px 9px;border-radius:10px;background:rgba(26,20,13,.9);border:1px solid #4a3b25;margin-bottom:9px}
.poeSelLine{display:flex;align-items:center;flex-wrap:wrap;gap:5px;margin-bottom:5px}
.poeSelLine:last-of-type{margin-bottom:4px}
.poeSelTitle{font-size:12.5px;color:#ffe4a3;margin-right:2px}
.poeSelKeyLabel{font-size:11px;color:#cbb990;margin-left:auto}
.poeSupSockChip{padding:4px 8px;border-radius:7px;font-size:11px;border:1px solid #4a5c42;background:#172015;color:#a8d8b0;cursor:pointer}
.poeSupSockChip.sel{border-color:#e8c16a;background:#3a2c12;color:#ffe08a;box-shadow:0 0 0 1px rgba(232,193,106,.4)}
.poeSupSockChip:not(.filled){background:#1b150e;border-style:dashed;color:#b8a682}
.poeSelSpecLine{font-size:10.5px;color:#cbb990;line-height:1.45}
.poeSelSpecLine b{color:#ffe08a}

.poeLibBar{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:7px;border-bottom:1px solid #3d311f;padding-bottom:7px}
.poeLibTabs{display:flex;gap:5px}
.poeLibTab{padding:7px 12px;border-radius:8px;font-size:12px;font-weight:700;border:1px solid #4e3f29;background:#1c1610;color:#cbb990;cursor:pointer}
.poeLibTab.on{background:linear-gradient(180deg,#6b5024,#3b2b12);border-color:#e8c16a;color:#fff0c8}
.poeHelpBox{font-size:11px;line-height:1.6;color:#cbb990;background:#1d170e;border:1px solid #4a3b25;border-radius:8px;padding:7px 9px;margin-bottom:8px}
.poeGemPoolWrap{margin-bottom:8px}
.poeSkillGemGrid,.poeSupGemGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(165px,1fr));gap:6px}
.poeGemCard{display:flex !important;flex-direction:row !important;align-items:center !important;gap:7px !important;padding:6px 8px !important;border-radius:9px !important;background:linear-gradient(180deg,#1e170e,#140f0a) !important;border:1px solid #443722 !important;text-align:left !important;min-height:48px;box-sizing:border-box}
.poeGemCard:hover{border-color:#c8a45c !important}
.poeGemCard.on{border-color:#e8c16a !important;box-shadow:0 0 0 1px rgba(232,193,106,.3),inset 0 0 10px rgba(232,193,106,.1) !important}
.poeGemCard.dis{opacity:.52 !important}
.poeGemCard.wDim .poeGemCardTx .gName{color:#c8a898}
.poeGemCard .gemHex{width:28px !important;height:30px !important;flex:0 0 auto}
.poeGemCardTx{min-width:0;flex:1;line-height:1.3}
.poeGemCardTx .gName{font-size:12px !important;font-weight:700 !important;color:#f0dfc0 !important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:0 !important}
.poeGemCardTx .gTag{font-size:10px !important;color:#b8a682 !important;margin-top:3px !important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block}
.poeInSlotTag{font-size:9px;color:#ffd86a;font-weight:400;margin-left:3px}
.poeMiniWT{font-size:9.5px;color:#c8f0a0}
.poeMiniWT.bad{color:#ffb0a0}
.poeReasonTxt{color:#ff9a80}
.poeAdvBox{margin-top:4px;border:1px solid #3d311f;border-radius:8px;padding:6px 9px;background:rgba(24,19,12,.65);font-size:11.5px;color:#cbb990}
.poeAdvBox summary{cursor:pointer;color:#d8c59a;font-weight:700;outline:none;touch-action:manipulation}
.poeTargetRow{display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin-top:7px}
.poeOwnedSkillRow{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}
.poeOwnedSkillRow small{color:#a49372;margin-left:2px}

/* ---------- 职业/星盘页星盘优先紧凑化 ---------- */
.poeTalHead{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:6px}
.poeTalTitle{font-size:14px;font-weight:800;color:#f0d18a}
.poeTalTools{display:flex;flex-wrap:wrap;gap:5px;align-items:center;margin-bottom:7px}
body:not(.lp-mobile) .talentWrap{overflow:visible !important;max-height:none !important;border-color:#33291b !important;background:#0f0c08 !important}
body.lp-mobile .talentWrap{overflow:auto !important;border:1px solid #33291b !important;border-radius:10px;background:#0f0c08;max-height:50dvh !important;touch-action:pan-x pan-y !important;-webkit-overflow-scrolling:touch}
#talentSvg .tnode .hitC{fill:transparent;stroke:none;pointer-events:all}
.poeTalSelBox{margin:0 0 8px;padding:7px 9px;border-radius:9px;background:#221a0f;border:1px solid #7d6338;font-size:11.5px;color:#e6d4ab;line-height:1.5}
.poePresMiniGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px}
.poeClsMiniGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(235px,1fr));gap:7px}

/* 移动端星盘双指/横向滚动区域按钮确保 manipulation */
body.lp-mobile #talentSvg [data-tal]{touch-action:manipulation}

/* ---------- 移动端装备台重排：纸娃娃 → 详情镶嵌 → 背包（纵向单列，方格宽敞） ---------- */
@media (max-width: 1080px) {
  .poeHubGrid{grid-template-columns:minmax(260px,1fr) minmax(270px,1.1fr);gap:10px}
  .poeColDetail{grid-column:1 / -1}
}
body.lp-mobile #invPanel .poeHubWrap{max-height:calc(90dvh - 4px);padding:10px 9px 14px}
body.lp-mobile .poeHubGrid{display:flex !important;flex-direction:column !important;gap:10px}
body.lp-mobile .poeColEquip{order:1}
body.lp-mobile .poeColDetail{order:2}
body.lp-mobile .poeColBag{order:3}
body.lp-mobile .poeDoll{grid-template-rows:repeat(3,68px) !important;gap:6px !important}
body.lp-mobile .poeCol{padding:9px 8px}
body.lp-mobile .poeBagGrid{gap:6px}
body.lp-mobile .poeHubTitle{font-size:15px}
body.lp-mobile .poeSkillGemGrid,body.lp-mobile .poeSupGemGrid{grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}
body.lp-mobile .poeGemCard{padding:5px 6px !important;gap:5px !important;min-height:44px}
body.lp-mobile .poeGemCardTx .gName{font-size:11.5px !important}
body.lp-mobile .poeGemCardTx .gTag{font-size:9.5px !important}
body.lp-mobile .poeSlotGrid8{gap:5px}
body.lp-mobile .poeMiniSlot{min-height:84px;padding:4px 4px !important}
body.lp-mobile .poeMsName{font-size:10.5px}
body.lp-mobile .poeSelKeyLabel{margin-left:0}
body.lp-mobile .poeLibTab{padding:7px 9px;font-size:11.5px}
body.lp-mobile .poeTalentLayoutMobile{display:block !important}
body.lp-mobile .talentSide{margin-top:8px;font-size:11px !important;line-height:1.55 !important;padding:8px !important}
body.lp-mobile .poePresMiniGrid{grid-template-columns:repeat(2,minmax(0,1fr))}
body.lp-mobile .poeClsMiniGrid{grid-template-columns:1fr}
`;

function poeAutoSyncDom() {
  try {
    const dock = document.getElementById("poeAutoDock");
    const sheet = document.getElementById("poeAutoSheet");
    const tgl = document.getElementById("poeAutoToggle");
    const gr = document.getElementById("poeAutoGear");
    if (tgl) {
      tgl.classList.toggle("on", !!POE_AUTO_CFG.on);
      tgl.innerHTML = `<i class="adot"></i><span>${POE_AUTO_CFG.on ? "自动中" : "自动"}</span>`;
      tgl.title = POE_AUTO_CFG.on ? "自动战斗开启中：点击暂停（摇杆/手动按键可随时接管）" : "点击开启自动战斗";
    }
    if (gr) gr.classList.toggle("open", !!POE_ENG.sheetOpen);
    if (sheet) sheet.classList.toggle("open", !!POE_ENG.sheetOpen);
    if (sheet) {
      sheet.querySelectorAll("[data-cfgkey]").forEach(btn => {
        const k = btn.getAttribute("data-cfgkey");
        btn.classList.toggle("on", !!POE_AUTO_CFG[k]);
      });
      const info = sheet.querySelector("#poeAsInfo");
      if (info && (!POE_ENG.sheetOpen || POE_ENG.tickN % 4 === 0)) {
        const res = POE_AUTO.computeTagResonance(player, SKILL_MAP, SUPPORT_MAP, TALENT_MAP);
        info.innerHTML = `<b>手动加成</b>：手动释放 +18%伤/+5%暴<br><b style="color:${res.color}">${res.ico} 共鸣</b>：${res.tier ? `${esc2Html(res.bestName)}${res.tierLabel}（+${Math.round(res.dmg * 100)}%伤/+${Math.round(res.crit * 100)}%暴）` : `${esc2Html(res.bestName)}积累中`} <span style="color:#a8987a">${res.score}分</span>`;
      }
    }
  } catch (_e) {}
}
function esc2Html(x) { return String(x == null ? "" : x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

function poeBuildAutoDom() {
  try { poeLoadAutoCfg(); } catch (_e) {}
  if (!document.getElementById("poeHudPolishCss")) {
    const st = document.createElement("style");
    st.id = "poeHudPolishCss";
    st.textContent = POE_HUD_CSS;
    document.head.appendChild(st);
  }
  // 再次确保在 lpMobileCss 之后（同 specificity 时后加载优先）
  const st0 = document.getElementById("poeHudPolishCss");
  if (st0 && st0.parentNode && st0.parentNode.lastChild !== st0) st0.parentNode.appendChild(st0);

  if (!document.getElementById("poeAutoDock")) {
    const dock = document.createElement("div");
    dock.id = "poeAutoDock";
    dock.innerHTML = `<button type="button" id="poeAutoToggle" data-poe-auto="toggle"></button><button type="button" id="poeAutoGear" class="poeAutoGear" data-poe-auto="sheet" title="自动设置与一键助手">⚙</button>`;
    document.body.appendChild(dock);
  }
  if (!document.getElementById("poeAutoSheet")) {
    const sh = document.createElement("div");
    sh.id = "poeAutoSheet";
    sh.innerHTML = `
      <div class="poeAsHead"><span class="poeAsTitle">自动与一键助手</span><button type="button" class="poeAsX" data-poe-auto="close">✕</button></div>
      <div class="poeAsInfo" id="poeAsInfo"></div>
      <div class="poeAsSecT">自动战斗细项（总开关：右下「自动」按钮）</div>
      <div class="poeAsGrid2">
        <button type="button" class="poeAsChip" data-cfgkey="chase" data-poe-auto="cfg:chase">自动追击</button>
        <button type="button" class="poeAsChip" data-cfgkey="atk" data-poe-auto="cfg:atk">自动普攻</button>
        <button type="button" class="poeAsChip" data-cfgkey="skills" data-poe-auto="cfg:skills">自动放技能</button>
        <button type="button" class="poeAsChip" data-cfgkey="potion" data-poe-auto="cfg:potion">自动喝药</button>
        <button type="button" class="poeAsChip" data-cfgkey="loot" data-poe-auto="cfg:loot">自动拾取</button>
        <button type="button" class="poeAsChip" data-poe-auto="toggle">切换总开关</button>
      </div>
      <div class="poeAsSecT">一键构筑助手（也可在背包/技能页点对应按钮）</div>
      <div class="poeAsBtns">
        <button type="button" class="poeAsBtn gold" data-poe-auto="full" style="grid-column:1 / -1">⚡ 一键全托管（配装+配技+天赋+开自动）</button>
        <button type="button" class="poeAsBtn" data-poe-auto="equip">一键配装</button>
        <button type="button" class="poeAsBtn" data-poe-auto="skills">一键配技能</button>
        <button type="button" class="poeAsBtn" data-poe-auto="talents">一键点天赋</button>
        <button type="button" class="poeAsBtn" data-poe-auto="stats">一键加属性</button>
        <button type="button" class="poeAsBtn" data-poe-auto="loot">吸取附近掉落</button>
        <button type="button" class="poeAsBtn" data-poe-auto="respec_talents">洗点重配天赋</button>
      </div>
      <div class="poeAsFoot">手动优先：推摇杆、按 WASD 或按住技能键立即接管。自动不点 Keystone/功能性天赋、不配 CoC 机关、不自动进下一层；手动专精同标签技能吃「共鸣」与手动加成，伤害上限明显更高。</div>
    `;
    document.body.appendChild(sh);
  }
  poeAutoSyncDom();

  if (!POE_ENG._bound) {
    POE_ENG._bound = true;
    document.addEventListener("click", e => {
      try {
        const b = e.target && e.target.closest ? e.target.closest("[data-poe-auto]") : null;
        if (!b) return;
        e.preventDefault();
        e.stopPropagation();
        poeRunOneKey(b.dataset.poeAuto);
      } catch (_err) {}
    }, true);
    // 点面板/场景空白处且不在自动面板内时，收起自动设置浮层（不收起 dock）
    document.addEventListener("pointerdown", e => {
      if (!POE_ENG.sheetOpen) return;
      try {
        const t = e.target;
        if (t && t.closest && (t.closest("#poeAutoSheet") || t.closest("#poeAutoGear"))) return;
        if (t && t.closest && t.closest("#buildPanel, #invPanel")) return; // 面板内点按钮不收起
        poeSetAutoSheet(false);
      } catch (_e) {}
    }, true);
    setInterval(() => {
      try {
        POE_ENG.tickN++;
        if (POE_ENG.tickN < 30) { const st = document.getElementById("poeHudPolishCss"); if (st && st.parentNode && st.parentNode.lastElementChild !== st) st.parentNode.appendChild(st); }
        if (POE_AUTO_CFG.on || POE_ENG.sheetOpen || POE_ENG.tickN % 3 === 0) { poeAutoSyncDom(); poeAutoDecorateSkillBar(); }
        poeAutoCenterStarMapIfNeeded();
      } catch (_e) {}
    }, 260);
  }
}

// 轻量给技能栏标记当前吃共鸣的技能（不重建 DOM、不干扰移动端连发监听）
function poeAutoDecorateSkillBar() {
  if (typeof gameState === "undefined" || gameState !== "play" || !player) return;
  const bar = document.getElementById("skillBar");
  if (!bar || !bar.children || bar.children.length !== 9) return;
  const res = POE_AUTO.computeTagResonance(player, SKILL_MAP, SUPPORT_MAP, TALENT_MAP);
  for (let i = 0; i < 8; i++) {
    const el = bar.children[i];
    if (!el || !el.classList) continue;
    const sl = player.slots[i];
    const sk = sl && sl.skill ? SKILL_MAP[sl.skill] : null;
    const on = !!(res.tier > 0 && sk && POE_AUTO.skillMatchesResonance(sk.tags, res));
    if (el.classList.contains("resOn") !== on) el.classList.toggle("resOn", on);
  }
}

// 移动端打开星盘时自动横向定位到本职业出发点（不碰 scrollTop，避免影响测试与滚轮位置）
function poeAutoCenterStarMapIfNeeded() {
  try {
    if (!$("buildPanel") || $("buildPanel").style.display !== "block" || buildPanelTab !== "class") return;
    const key = player.cls + "|" + (document.body.classList.contains("lp-mobile") ? "m" : "d");
    if (POE_ENG._centeredKey === key) return;
    const wrap = document.querySelector("#bpPage_class .talentWrap");
    const tid = (POE_DATA.CLASS_START_TALENT && POE_DATA.CLASS_START_TALENT[player.cls]) || (typeof CLASS_START_TALENT !== "undefined" && CLASS_START_TALENT[player.cls]);
    const n = tid && TALENT_MAP[tid];
    if (wrap && n) {
      const svgEl = wrap.querySelector("svg");
      const svgW = svgEl ? svgEl.getBoundingClientRect().width : 680;
      const targetLeft = n.x * (svgW / 1060) - wrap.clientWidth / 2;
      if (document.body.classList.contains("lp-mobile")) wrap.scrollLeft = Math.max(0, targetLeft);
      POE_ENG._centeredKey = key;
    }
  } catch (_e) {}
}

function poeTalentEffBrief(n) {
  if (!n) return "";
  if (n.isStart) return "职业出发点（已自动点亮，向相邻星区延伸）";
  const L = { str: "力量", dex: "敏捷", vit: "体能", int: "智慧", physPct: "物理伤", elemPct: "元素伤", spellPct: "法术伤", allDmgPct: "全伤", critAdd: "暴击率", critMultAdd: "暴伤倍", asPct: "攻速", msPct: "移速", cdrPct: "冷却缩减", esPct: "护盾%", armorPct: "护甲%", hpPct: "生命%", mpFlat: "法力", lsAdd: "吸血%", projAdd: "额外投射", aoeAdd: "范围%", resEff: "抗保留", auraEff: "光环效果", minionDmg: "召唤伤", minionCap: "幽魂上限" };
  const arr = [];
  for (const k in (n.eff || {})) {
    if (!n.eff[k] || String(k).startsWith("ks_")) continue;
    if (L[k]) arr.push(`${L[k]} +${n.eff[k]}${k === "mpFlat" ? "" : (["str", "dex", "vit", "int", "lsAdd"].includes(k) ? (k === "lsAdd" ? "%" : "") : "%")}`);
  }
  let t = arr.slice(0, 4).join(" · ");
  if (n.keystone) t = "【Keystone 基石】 " + (t || "改变核心机制") + "（建议手动斟酌后点）";
  else if (n.fn) t = "【功能性机制】 " + (t ? t + " · " : "") + "提供特殊战斗机制";
  return t || "特殊机制节点";
}

// 紧凑版职业/天赋页：星盘优先、预设与职业卡片去长文、传奇试穿折叠收纳，保留所有测试 DOM 契约
function renderPoeClassPageCompact() {
  normalizeLight(player);
  const s = stats(), T = s.T;
  const clsCur = CLASSES[player.cls] || CLASSES.slayer;
  const lit = poeTalentLitCount(player);
  let h = (typeof toastBarHtml === "function") ? toastBarHtml() : "";

  // 1. 星盘天赋（置顶，手机上不用再翻过 12 张卡才看到星盘）
  h += `<div class="poeTalHead"><span class="poeTalTitle">✦ 共享星盘 <small style="font-size:11.5px;color:#cbb990;font-weight:400">可用 <b style="color:#ffd86a">${player.talentPoints || 0}</b> 点 · 已点亮 ${lit} 颗</small></span></div>`;
  h += `<div class="poeTalTools">
    <button type="button" class="bpBtn gold sm" data-poe-auto="talents">✦ 一键点天赋</button>
    <button type="button" class="bpBtn sm" data-poe-auto="respec_talents">重配天赋</button>
    <button type="button" class="bpBtn sm" data-poe-x="talzoom">缩放</button>
    <button type="button" class="bpBtn sm" data-act="giftal">+10点</button>
    <button type="button" class="bpBtn sm" data-act="resettal">重置星盘</button>
    <button type="button" class="bpBtn sm" data-act="respecstat">洗属性点</button>
    <button type="button" class="bpBtn sm" data-poe-auto="stats">一键加属性(${player.points || 0})</button>
  </div>`;

  const selId = POE_HUB.talSel;
  const selN = selId && TALENT_MAP[selId] ? TALENT_MAP[selId] : null;
  if (selN) {
    const isLit = POE_DATA.isTalentLit(selN.id, player) || (player.talents || []).includes(selN.id);
    const c = selN.isStart ? { ok: false, why: "出发点自动点亮" } : canAllocTalent(selN.id, player);
    h += `<div class="poeTalSelBox">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
        <b style="color:#ffe08a;font-size:13px">${esc2Html(selN.name)}</b>
        <div style="display:flex;gap:5px;align-items:center">
          ${isLit ? `<span style="color:#8ae8a8;font-size:11px">✓ 已点亮</span>` : `<button type="button" class="bpBtn gold sm" data-poe-x="talalloc" data-id="${selN.id}" ${c.ok ? '' : 'style="opacity:.45" disabled'}>${c.ok ? "点亮（消耗1点）" : "暂不可点"}</button>`}
          <button type="button" class="bpBtn sm" data-poe-x="talclose">收起</button>
        </div>
      </div>
      <div style="margin-top:3px;color:#ffd86a">${esc2Html(poeTalentEffBrief(selN))}</div>
      ${selN.desc ? `<div style="color:#cbb990;font-size:11px;margin-top:2px">${esc2Html(selN.desc).slice(0, 110)}</div>` : ""}
      ${(!isLit && !c.ok && c.why) ? `<div style="color:#ff9a80;font-size:10.5px;margin-top:2px">${esc2Html(c.why)}</div>` : ""}
    </div>`;
  } else {
    h += `<div class="bpHint" style="margin-bottom:6px">手机点星点先看详情再点「点亮」，桌面单击直接点亮。6 职业共享一张星网，沿相邻连线可跨区绕路点别的职业星点；Keystone 与「机」字功能性节点改变机制，建议手动搭配。</div>`;
  }

  const zWidths = ["100%", "680px", "980px"];
  const svgW = (document.body.classList.contains("lp-mobile") && (POE_HUB.talZoom || 0) % 3 === 0) ? "680px" : zWidths[(POE_HUB.talZoom || 0) % 3];
  h += `<div class="talentLayout"><div class="talentWrap"><div style="width:${svgW};min-width:${svgW};margin:0 auto">${renderTalentSvgHtml()}</div></div>`;
  h += `<div class="talentSide">
    <div style="font-weight:700;color:#f0d18a;margin-bottom:4px">${clsCur.ico} ${clsCur.name} · ${clsCur.spec}</div>
    <div>天赋四维：力+${T.str || 0} 敏+${T.dex || 0} 体+${T.vit || 0} 智+${T.int || 0}</div>
    <div>物理 +${T.physPct}% · 元素 +${T.elemPct}% · 法术 +${T.spellPct}%</div>
    <div>全伤 +${T.allDmgPct}% · 暴击 +${T.critAdd}% · 暴伤 +${T.critMultAdd.toFixed(2)}×</div>
    <div>额外投射 +${s.projCount} · 范围 +${T.aoeAdd}% · 冷却 ${s.cdr}%</div>
    <div>护盾上限 <span style="color:#8ae8ff">${s.es}</span> · 能量保留效率 ${s.resEff}%</div>
    <div style="margin-top:5px;border-top:1px solid #33291b;padding-top:5px">
      <span class="bpMiniNote">剩余属性点 ${player.points}：</span>
      ${["str", "dex", "vit", "int"].map(k => `<button type="button" class="bpBtn sm" data-addstat="${k}">${{ str: "力", dex: "敏", vit: "体", int: "智" }[k]}+1</button>`).join(" ")}
    </div>
  </div></div>`;

  // 2. 一键流派预设（6 张紧凑按钮卡，保留 6 个 [data-preset]）
  h += `<div class="bpSectionTitle" style="margin-top:12px">⚡ 一键流派预设 <span class="bpMiniNote">测试/参考构筑：包含技能、辅助、天赋与属性分配</span></div>`;
  h += `<div class="poePresMiniGrid">`;
  for (const pr of PRESET_BUILDS) {
    h += `<button type="button" class="bpBtn" data-preset="${pr.id}" title="${esc2Html(pr.desc)}" style="flex-direction:column;align-items:flex-start;padding:8px 10px;white-space:normal;text-align:left">
      <span style="font-weight:800;color:#ffe7ad">${pr.icon} ${esc2Html(pr.name)}</span>
      <small style="font-size:10px;color:#cbb990">${esc2Html((CLASSES[pr.cls] || {}).name || pr.cls)} · ${esc2Html(pr.tag || "")}</small>
    </button>`;
  }
  h += `</div>`;

  // 3. 职业基底与专精（6 个紧凑小卡）
  h += `<div class="bpSectionTitle">🧭 职业出发点切换 <span class="bpMiniNote">共享星盘不锁职业，换职业只改变出发点与基础被动</span></div>`;
  h += `<div class="poeClsMiniGrid">`;
  for (const k of Object.keys(CLASSES)) {
    const c = CLASSES[k];
    const cur = player.cls === k;
    h += `<div class="clsCard${cur ? " cur" : ""}" style="${cur ? "border-color:#e8c16a" : ""}">
      <div class="cHead" style="color:${c.color};font-weight:700;font-size:13px">${c.ico} ${c.name} · ${c.spec} ${cur ? `<small style="color:#ffd86a;font-size:10px">当前</small>` : ""}</div>
      <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:6px">
        <button type="button" class="bpBtn sm ${cur ? "" : "gold"}" data-cls="${k}" data-keep="0">${cur ? "套用本职业推荐" : "切换并配推荐"}</button>
        <button type="button" class="bpBtn sm" data-cls="${k}" data-keep="1">仅换基底被动</button>
      </div>
    </div>`;
  }
  h += `</div>`;

  // 4. 传奇试穿折叠收纳（DOM 完整保留 [data-legend]）
  h += `<details class="poeAdvBox" style="margin-top:10px"><summary>💎 传奇特效装备试穿（点开体验机制）</summary><div class="legTrialGrid" style="margin-top:8px">`;
  for (const L of LEGEND_EXTRAS) {
    h += `<div class="legTrialItem"><div style="display:flex;justify-content:space-between;align-items:center;gap:6px"><span class="ln">✦ ${esc2Html(L.name)}</span><button type="button" class="bpBtn sm gold" data-legend="${L.key}">穿上</button></div><div class="ld">${SLOTS[L.slot].name} · ${esc2Html(L.leg)}</div></div>`;
  }
  h += `</div></details>`;
  return h;
}

/* ---------------- 标题页职业选择卡 ---------------- */
function renderStartClassPicker() {
  const box = $("startClassPicker");
  if (!box) return;
  let h = `<div class="scTitle">选 择 启 程 职 业（进入游戏后按 K 可随时免费换职业与洗点）</div><div class="scPickGrid">`;
  for (const k of Object.keys(CLASSES)) {
    const c = CLASSES[k];
    h += `<div class="scPickCard${selectedStartClass === k ? " on" : ""}" data-startcls="${k}" style="${selectedStartClass === k ? "border-color:" + c.color : ""}">
      <div class="cn" style="color:${c.color}">${c.ico} ${c.name} · ${c.spec}</div>
      <div class="cd2">${c.passives[0]}</div>
    </div>`;
  }
  h += `</div>`;
  box.innerHTML = h;
}

/* ---------------- 画布鼠标与全局键盘初始化（替换原 pointerdown / keydown / wheel） ---------------- */
function onCanvasPointerDownBuild(e) {
  if (rebindCapture) return;
  if (gameState !== "play" || player.dead) return;
  if (anyBuildBlocking()) return;
  audio();
  const w = pickWorld(e);
  aimWorld = { x: w.x, y: w.y };
  const code = MOUSE_BTN_MAP[e.button] || "MouseUnknown";
  if (code === "MouseUnknown") return;
  e.preventDefault();
  hideBuildTip();
  heldInputs.add(code);
  triggerInputAction(code, { nx: w.nx, ny: w.ny, isMouse: true, button: e.button, discrete: true });
}

function initBuildSystem() {
  if (_buildInited) return;
  _buildInited = true;
  normalizeLight(player);

  // 面板事件绑定（一次）
  $("buildPanel").addEventListener("click", onBuildPanelClick);
  $("bpCloseBtn").addEventListener("click", () => { $("buildPanel").style.display = "none"; hideBuildTip(); });
  // 星盘 SVG 事件委派（pointerover / pointerout / click 绑在外层 talentWrap 容器，innerHTML 替换不失效）
  document.addEventListener("pointerover", e => {
    if (e.pointerType === "touch") return;
    const t = e.target && e.target.closest ? e.target.closest("[data-tal]") : null;
    if (t) showBuildTip(talentTooltipHtml(t.dataset.tal), e.clientX, e.clientY);
    const g = e.target && e.target.closest ? e.target.closest("[data-gem],[data-sup]") : null;
    if (g && $("buildPanel").style.display === "block") {
      if (g.dataset.gem && SKILL_MAP[g.dataset.gem]) showBuildTip(skillTooltipHtml(SKILL_MAP[g.dataset.gem], null, "点击将此主动技能石装入槽位 " + (buildSelectedSlot + 1)), e.clientX, e.clientY);
      else if (g.dataset.sup && SUPPORT_MAP[g.dataset.sup]) {
        const sl = player.slots[buildSelectedSlot];
        const sk = sl && sl.skill ? SKILL_MAP[sl.skill] : null;
        showBuildTip(supportTooltipHtml(SUPPORT_MAP[g.dataset.sup], g.dataset.reason || null, sk), e.clientX, e.clientY);
      }
    }
  });
  document.addEventListener("pointerout", e => {
    const t = e.target && e.target.closest ? e.target.closest("[data-tal],[data-gem],[data-sup]") : null;
    if (t && (!e.relatedTarget || !e.relatedTarget.closest || !e.relatedTarget.closest("[data-tal],[data-gem],[data-sup]"))) hideBuildTip();
  });
  // 天赋星点点击（独立分支放 document 委派，点击面板其它区域不受影响）
  document.addEventListener("click", e => {
    const t = e.target && e.target.closest ? e.target.closest("[data-tal]") : null;
    if (t && $("buildPanel").style.display === "block") {
      const id = t.dataset.tal;
      if (document.body.classList.contains("lp-mobile")) {
        if (POE_HUB.talSel === id && !POE_DATA.isTalentLit(id, player) && canAllocTalent(id, player).ok) {
          const rr = allocTalentBuild(id);
          if (rr && rr.ok) { setBuildToast("✦ 点亮星点【" + TALENT_MAP[id].name + "】", false); sfx("buff", 0.4); POE_HUB.talSel = id; }
        } else {
          POE_HUB.talSel = id;
          hideBuildTip();
        }
        renderBuildPanel();
        return;
      }
      const r = allocTalentBuild(id);
      if (!r.ok) setBuildToast("✕ 无法点亮【" + TALENT_MAP[id].name + "】：" + r.why, true);
      else { setBuildToast("✦ 点亮星点【" + TALENT_MAP[id].name + "】" + (TALENT_MAP[id].keystone ? "（关键天赋已激活！）" : ""), false); sfx("buff", 0.5); }
      renderBuildPanel();
      return;
    }
    const sc = e.target && e.target.closest ? e.target.closest("[data-startcls]") : null;
    if (sc) {
      selectedStartClass = sc.dataset.startcls;
      // 立即作用到开局角色对象：标题页未开局时直接切换角色基底与初始连携/键位
      if (player && gameState !== "play") {
        player.cls = selectedStartClass;
        applyFreshStartBuildState();
        recalc(true);
      }
      renderStartClassPicker();
      audio(); sfx("buff", 0.4);
    }
  });

  // 系统按钮
  const bb = $("btnBuild");
  if (bb) bb.addEventListener("click", e => { e.stopPropagation(); audio(); openBuildPanel(buildPanelTab, false); });
  const clsBadge = $("pClassBadge");
  if (clsBadge) { clsBadge.style.cursor = "pointer"; clsBadge.addEventListener("click", () => { audio(); openBuildPanel("skills", true); }); }
  $("charPanel").addEventListener("click", e => {
    if (e.target && e.target.id === "btnOpenBuildFromChar") { $("charPanel").style.display = "none"; openBuildPanel("class", true); }
  });

  // 画布右键/中键默认行为屏蔽（右键不弹浏览器菜单、中键不触发自动滚动）
  cv.addEventListener("contextmenu", e => e.preventDefault());
  cv.addEventListener("auxclick", e => { if (e.button === 1) e.preventDefault(); });
  cv.addEventListener("mousedown", e => { if (e.button === 1 || e.button === 2) e.preventDefault(); });
  cv.addEventListener("pointerdown", onCanvasPointerDownBuild);

  // 滚轮：绑定后放技能，未绑定或按住 Ctrl 时缩放视角
  cv.addEventListener("wheel", e => {
    if (anyBuildBlocking() || gameState !== "play") return;
    const code = e.deltaY < 0 ? "WheelUp" : "WheelDown";
    const bound = player.binds && player.binds[code] !== undefined;
    if (bound && !e.ctrlKey) {
      e.preventDefault();
      const now = performance.now();
      if (!cv._lastWheelCast || now - cv._lastWheelCast > 95) {
        cv._lastWheelCast = now;
        triggerInputAction(code, { discrete: true });
      }
    } else {
      zoom = clamp(zoom + e.deltaY * 0.0009, 0.65, 1.7);
    }
  }, { passive: false });

  // 统一键盘与鼠标抬起
  window.addEventListener("keydown", handleBuildKeyDown);
  window.addEventListener("keyup", handleBuildKeyUp);
  window.addEventListener("pointerup", e => {
    const code = MOUSE_BTN_MAP[e.button];
    if (code) heldInputs.delete(code);
  });
  window.addEventListener("pointercancel", () => heldInputs.clear());
  window.addEventListener("blur", () => { heldInputs.clear(); if (rebindCapture) stopRebindCapture(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) { heldInputs.clear(); if (rebindCapture) stopRebindCapture(); } });

  renderStartClassPicker();
  buildSkillBar();
  ensureAuraVisuals();
}

function saveGame(){
  if(!player||player.dead)return;
  try{
    const p={...player,path:[],target:null,mesh:undefined,nameEl:undefined,cds:[0,0,0,0,0,0,0,0],potionCd:0};
    localStorage.setItem(SAVE_KEY,JSON.stringify({p,depth,itemUid}));
  }catch(e){}
}
function loadGame(){
  try{
    const d=JSON.parse(localStorage.getItem(SAVE_KEY));
    if(!d||!d.p)return false;
    player=Object.assign(newPlayer(),d.p);player.path=[];player.target=null;player.dead=false;normalizeBuildState(player);
    player._gearDriven=false; player._socketSig=POE_DATA.computeSocketGemSig(player, poeDeps());
    if (POE_DATA.hasSocketedGemsOnEquipped(player, poeDeps())) player._gearDriven=true;
    depth=d.depth;itemUid=d.itemUid||1;
    recalc(true);genLevel(depth);onStartGameBuild(false);
    log("欢迎回来，远征继续。");return true;
  }catch(e){return false;}
}
/* ---------------- 流程与主循环 ---------------- */
function startGame(fresh){
  if(fresh){player=newPlayer();depth=1;recalc(true);
    player.equip.weapon={uid:0,slot:"weapon",rar:0,ilvl:1,name:"旅人的旧剑",base:"旅人的旧剑",dmg:8,aff:[],gold:5,wtype:"sword",req:{}};
    recalc(true);genLevel(1);
    log("WASD/方向键或点击地面移动，点击怪物攻击。愿星辉指引你的道路。",true);
  }
  $("titleScreen").style.display="none";$("deathScreen").style.display="none";
  onStartGameBuild(fresh);
  document.body.classList.remove("is-title");
  gameState="play";
}
$("btnNew").addEventListener("click",()=>{audio();startGame(true);});
$("btnContinue").addEventListener("click",()=>{audio();if(loadGame())startGame(false);else startGame(true);});
$("btnRevive").addEventListener("click",()=>{
  player.gold=Math.floor(player.gold*.9);
  player.dead=false;player.hp=1;recalc(true);
  genLevel(depth);
  $("deathScreen").style.display="none";
  log("<span style='color:#7aff8a'>你在营火旁醒来，深渊仍在等待。</span>");
});
/* ===== 帧时间采样与逐项开关：只动渲染 ===== */
function trackFrame(ms){
  const st=fxState;st.frames.push(ms);if(st.frames.length>120)st.frames.shift();
  if(BENCH)st.benchBuf.push(ms);
  const a=st.frames.slice().sort((x,y)=>x-y);
  st.ms=a.reduce((x,y)=>x+y,0)/a.length;
  st.p95=a[Math.min(a.length-1,Math.floor(a.length*.95))];
  st.fps=1000/Math.max(.01,st.ms);
  if(st.pv&&st.frames.length%10===0)st.pv();
}
function waitFrames(n){return new Promise(res=>{let k=0;const f=()=>{if(++k>=n)res();else requestAnimationFrame(f);};requestAnimationFrame(f);});}
function refreshFX(){
  for(const m of fxMats){
    m.normalMap=FX.normal?(m.userData.baseNormal||null):null;
    m.roughnessMap=FX.normal?(m.userData.baseRough||null):null;
    m.roughness=FX.normal?1:(m.userData.fallbackRough??.95);
    m.needsUpdate=true;
  }
  if(fxState.aoPass)fxState.aoPass.enabled=FX.ao;
  if(fxState.bloomPass)fxState.bloomPass.enabled=FX.bloom;
  if(window.lpSyncDrawPath)window.lpSyncDrawPath();
  if(scene)scene.fog=FX.fog?fxState.fog:null;
  const want=FX.aces?THREE.ACESFilmicToneMapping:THREE.LinearToneMapping;
  if(renderer&&renderer.toneMapping!==want){
    renderer.toneMapping=want;
    scene.traverse(o=>{const m=o.material;if(m)(Array.isArray(m)?m:[m]).forEach(mm=>{mm.needsUpdate=true;});});
  }
}
function setFX(k,on){FX[k]=!!on;refreshFX();
  const el=document.querySelector("input[data-fx=\""+k+"\"]");if(el)el.checked=!!on;}
const FX_LABEL={normal:"PBR 法线/粗糙度",ao:"接触阴影(AO+接地)",fog:"距离雾 (Fog)",aces:"ACES 影调",bloom:"克制 Bloom"};
function initFXUI(){
  if(document.getElementById("fxPanel"))return;
  const css=document.createElement("style");
  css.textContent=".fxp{position:fixed;left:14px;top:104px;z-index:60;width:244px;padding:10px 12px;border-radius:10px;background:rgba(16,14,20,.82);border:1px solid #6a5f4a55;color:#cfc4ab;font:12px/1.75 ui-monospace,Menlo,monospace;display:none}.fxp.on{display:block}.fxp h4{margin:0 0 6px;font-size:12px;letter-spacing:1px;color:#d8c9a0}.fxp label{display:flex;align-items:center;gap:6px;cursor:pointer}.fxp input{accent-color:#c8a45c;margin:0}.fxp .rd{white-space:nowrap;margin-top:8px;padding-top:6px;border-top:1px solid #6a5f4a33;color:#a89c84}.fxp .rd b{color:#e3d4ac}.fxp .btns{display:flex;gap:8px;margin-top:7px}.fxp .btns button{flex:1;background:#262019;border:1px solid #5a4d38;color:#d8c9a0;border-radius:5px;padding:3px 0;font:11px inherit;cursor:pointer}.fxp .btns button:hover{border-color:#c8a45c}.fxp .hint{color:#9c917c;font-size:11px;line-height:1.5;margin-top:6px}.fxp .guard{margin-top:6px;padding-top:5px;border-top:1px solid #6a5f4a33;color:#b9c7b2}";
  document.head.appendChild(css);
  const box=document.createElement("div");box.className="fxp";box.id="fxPanel";
  box.innerHTML="<h4>渲染精修 · 逐项开关</h4>"+Object.keys(FX_LABEL).map(k=>"<label><input type=\"checkbox\" data-fx=\""+k+"\">"+FX_LABEL[k]+"</label>").join("")+"<div class='guard'><label><input type='checkbox' id='fxGuard'> 帧预算守护（不关任何效果）</label></div><div class='rd'>帧 <b id='fxMs'>--</b> ms · p95 <b id='fxP95'>--</b> · <b id='fxFps'>--</b> fps<br>AO 精度 <b id='fxAoScale'>--</b>%</div><div class='btns'><button type='button' data-fxa='all'>全开</button><button type='button' data-fxa='none'>全关</button></div><div class='hint'>F2 显示/隐藏 · 五项全开已按 180Hz 预算优化<br>守护仅微调 AO 内部精度 · 不改玩法</div>";
  document.body.appendChild(box);
  box.querySelectorAll("input[data-fx]").forEach(el=>{el.checked=!!FX[el.dataset.fx];el.addEventListener("change",()=>setFX(el.dataset.fx,el.checked));});
  box.querySelectorAll("[data-fxa]").forEach(b=>b.addEventListener("click",()=>{const on=b.dataset.fxa==="all";for(const k in FX)setFX(k,on);}));
  const fgEl=document.getElementById("fxGuard");
  if(fgEl){fgEl.checked=!!(fxState._fg&&fxState._fg.enabled);fgEl.addEventListener("change",()=>{if(fxState._fg){fxState._fg.enabled=fgEl.checked;if(!fgEl.checked&&fxState._applyAoScale){fxState._fg.cur=fxState._fg.base;fxState._applyAoScale(fxState._fg.base);}}});}
  fxState.pv=()=>{const a=document.getElementById("fxMs");if(!a)return;a.textContent=fxState.ms.toFixed(1);document.getElementById("fxP95").textContent=fxState.p95.toFixed(1);document.getElementById("fxFps").textContent=fxState.fps.toFixed(0);const g=document.getElementById("fxAoScale");if(g&&fxState._fg)g.textContent=Math.round(fxState._fg.cur*100);};
  if(QS.get("fxui")==="1")box.classList.add("on");
  window.addEventListener("keydown",e=>{if(e.key==="F2"){e.preventDefault();box.classList.toggle("on");}});
  window.__fx={FX,setFX,refreshFX,state:fxState,setFrameGuard:(on)=>{if(fxState._fg)fxState._fg.enabled=!!on;if(on&&fxState._applyAoScale){fxState._fg.lastAdjMs=performance.now();}},getFrameGuard:()=>fxState._fg?{enabled:fxState._fg.enabled,scale:+fxState._fg.cur.toFixed(3),base:+fxState._fg.base.toFixed(3)}:null};
}
async function runBench(){
  const cfgs=[["全部关闭",{normal:false,ao:false,fog:false,aces:false,bloom:false}],["+法线贴图",{normal:true}],["+接触阴影",{ao:true}],["+距离雾",{fog:true}],["+ACES",{aces:true}],["+Bloom（全开）",{bloom:true}]];
  const res=[];
  for(const [name,cfg] of cfgs){
    Object.assign(FX,{normal:false,ao:false,fog:false,aces:false,bloom:false},cfg);
    refreshFX();await waitFrames(30);
    fxState.benchBuf=[];await waitFrames(40);
    const a=fxState.benchBuf.slice().sort((x,y)=>x-y);
    const avg=a.reduce((x,y)=>x+y,0)/Math.max(1,a.length);
    res.push({name,avg:+avg.toFixed(2),p95:+a[Math.min(a.length-1,Math.floor(a.length*.95))].toFixed(2),n:a.length});
  }
  document.body.dataset.bench=JSON.stringify(res);
  document.title="BENCH "+JSON.stringify(res);
}
let _lastLoopMs=0;
function loop(){
  requestAnimationFrame(loop);
  const _nowMs=performance.now();if(_lastLoopMs)trackFrame(_nowMs-_lastLoopMs);_lastLoopMs=_nowMs;
  let dt=Math.min(.05,clock.getDelta());
  const time=clock.elapsedTime;
  if(hitStop>0){hitStop-=dt;dt*=.08;}
  if(gameState==="play"&&!window.__qaPause){update(dt);updateHUD();}
  renderFrame(dt,time);
}
(async()=>{
try{
  initTextures();initPBRTextures();initToon();initEngine();
  await loadRigAssets();
  player=newPlayer();recalc(true);
  genLevel(1); // 标题背景地牢
  buildSkillBar();
  if(localStorage.getItem(SAVE_KEY))$("btnContinue").style.display="inline-block";
  $("loading").style.display="none";
  window.__gameReady=true;
  if(SHOT||BENCH){
    reseed();try{startGame(true);}catch(e){console.warn(e);}
    gameState="shot";document.body.classList.remove("is-title");
    $("titleScreen").style.display="none";
    try{updateHUD();}catch(e){}
  }
  initFXUI();refreshFX();
  LP_AUDIO.attach({ensureAC:()=>audio(),getMaster:()=>master,getVerb:()=>verb,getNoise:()=>noiseBuf});
  LP_MOBILE.bindAPI({
    castSlot:(i,o)=>castSlot(i,o),
    usePotion:()=>usePotion(),
    getGameState:()=>gameState,
    getPlayer:()=>player,
    getMonsters:()=>monsters,
    getStats:()=>recalc(),
    getJoy:()=>joy,
    skillIcon:(id)=>(SKILL_MAP[id]&&SKILL_MAP[id].ico)||"⚔️",
    basicAttack:(pt)=>poePlayerBasicAttack(null,pt),
    canUseSkill:(skId)=>POE_DATA.canSkillUseWeapon(skId, activeWeaponType()),
    ensureAudio:()=>audio(),
    applyQuality:(m)=>applyLPQuality(m),
    cycleCamYaw:()=>{camYawTarget+=Math.PI/4;},
    screenToWorldDir:(dx,dy)=>{
      const e=camera.matrixWorld.elements;
      let rx=e[0],rz=e[2];const rl=Math.hypot(rx,rz)||1;rx/=rl;rz/=rl;
      let fx=-e[8],fz=-e[10];const fl=Math.hypot(fx,fz)||1;fx/=fl;fz/=fl;
      const x=rx*dx-fx*dy,y=rz*dx-fz*dy,l=Math.hypot(x,y)||1;return{x:x/l,y:y/l};
    }
  });
  if(window.lpApplyLowPostFx)window.lpApplyLowPostFx(LP_MOBILE.qualityMode);
  else if(LP_MOBILE.qualityMode==="low"){FX.ao=false;if(fxState.aoPass)fxState.aoPass.enabled=false;}
  if(BENCH)runBench();
  initBuildSystem();
  window.D={get player(){return player},get monsters(){return monsters},get drops(){return drops},
    get projectiles(){return projectiles},get gameState(){return gameState},
    get depth(){return depth},set depth(v){depth=v},
    get bossAlive(){return bossAlive},set bossAlive(v){bossAlive=v},
    get stairs(){return stairs},get renderer(){return renderer},get camera(){return camera},get composer(){return composer},
    get zoom(){return zoom},get rigAssets(){return rigAssets},get playerMesh(){return playerMesh},genLevel,findPath,wx,wz,reveal,genItem,togglePanel,stats,castSkill,startPlay:()=>{reseed();startGame(true);},reseed,
    SKILL_DEFS,SUPPORT_DEFS,CLASSES,TALENT_NODES,PRESET_BUILDS,LEGEND_EXTRAS,
    castSlot,castSlotById:(id,opts)=>{const i=(player.slots||[]).findIndex(sl=>sl&&sl.skill===id);return i>=0?castSlot(i,opts||{}):false;},
    calcSkillSpec,usePotion,rebindInput,switchPlayerClass,applyPresetBuild,grantLegendForBuild,
    grantSkillToSlotBuild,equipSupportToSlotBuild,allocTalentBuild,resetTalentsBuild,respecStatsBuild,
    toggleAuraSlot,openBuildPanel,renderBuildPanel,buildSkillBar,beginRebindAction,stopRebindCapture,
    triggerCoC,triggerCWDT,buildHitStats,inputsForAction,normalizeBuildState,pickMobAtNdc,canSupport,canAllocTalent,
    get buildSlots(){return player.slots;},get inputMap(){return player.binds;},get binds(){return player.binds;},
    get rebindCapture(){return rebindCapture;},get heldInputs(){return heldInputs;},
    get minions(){return minions;},get grounds(){return grounds;},get delayedMeteors(){return delayedFalls;},
    get reservedBindCodes(){return Array.from(RESERVED_BIND_CODES);},
    triggerInput:(code,opts)=>triggerInputAction(code,opts||{}),
    applyBuildStatTest:()=>{return stats();},worldToScreen:(x,y,z=0)=>{const v=new THREE.Vector3(wx(x),z,wz(y)).project(camera);const r=cv.getBoundingClientRect();return{x:r.left+(v.x+1)/2*r.width,y:r.top+(1-v.y)/2*r.height};},
    spawnMonster,spawnDrop,hurtPlayer,killMonster,damageMonster,recalc,walkable,saveGame,loadGame,
    resetArenaBuild:()=>{clearMinionsAndGrounds();heldInputs.clear();for(const k in cocIcd)delete cocIcd[k];for(const k in cwdtIcd)delete cwdtIcd[k];Object.keys(buildHitStats).forEach(k=>buildHitStats[k]=0);},
    gameTick:(dt)=>{updateBuildCombat(dt);updateMonsters(dt);updateProjectiles(dt);}};
  initPoeSystems();
  const __dExtra={
    LP_VFX,LP_AUDIO,LP_MOBILE,
    poe: {
      DATA: POE_DATA, UI: POE_UI, hub: POE_HUB,
      activeWeaponType, poeEmbedGem, poeAcquireGem, poeFindFreeSocketItem, syncSkillSlotsFromGear,
      applyFreshStartBuildState, poeAfterGearChange, renderInv, poeMarkReqFailsImpl,
      learnSkill: poeUiPickSkillGem, pickSupport: poeUiPickSupport, clearSupport: poeUiClearSupport,
      basicAttack: (pt) => poePlayerBasicAttack(null, pt),
      giveGem: poeGiveGem, giveItem: poeGiveTestItem, equipItem: poeEquipItemDirect,
      socketGemIntoEquip: (gemKind, id, eqKey, tIdx) => {
        const a = poeAcquireGem(gemKind, id);
        if (!a.ok) return a;
        const key = eqKey || poeFindFreeSocketItem("auto");
        if (!key) return { ok: false, msg: "没有带空孔的装备" };
        return poeEmbedGem(a.gem, "equip", key, tIdx);
      },
      talentLitCount: (p) => poeTalentLitCount(p || player),
      renderPortrait: (cls, wt) => renderHeroPortrait(cls || (player && player.cls), wt !== undefined ? wt : activeWeaponType()),
      autoRun: (kind) => poeRunOneKey(kind),
      autoTick: (dt) => poeAutoTick(dt),
      autoCfg: (patch) => { if (patch) { POE_AUTO_CFG = POE_AUTO.normalizeAutoCfg(Object.assign({}, POE_AUTO_CFG, patch)); poeSaveAutoCfg(); } poeAutoSyncDom(); return Object.assign({}, POE_AUTO_CFG); },
      execAutoEquip: poeExecAutoEquip, execAutoSkills: poeExecAutoSkills, execAutoTalents: poeExecAutoTalents, execAutoStats: poeExecAutoStats,
      magnetLoot: poeMagnetLoot, openAutoSheet: (open) => poeSetAutoSheet(open !== false)
    },
    spawnTypedMob:(type,x,y,elite=false,boss=false)=>{
      const fx0=Math.floor(x),fy0=Math.floor(y);
      let sx=fx0,sy=fy0,found=false;
      outer:for(let r=0;r<=5;r++){for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){if(D.walkable(fx0+dx,fy0+dy)){sx=fx0+dx;sy=fy0+dy;found=true;break outer;}}}
      if(!found)return null;
      const before=monsters.length;
      spawnMonster(sx+.5,sy+.5,1,!!boss);
      if(monsters.length===before)return null;
      const m=monsters[monsters.length-1];
      const info={
        skel:{name:elite?"坚韧之 骸骨剑士":"骸骨剑士",hp:90,dmg:7,spd:1.7,range:1.3,r:.32,color:"#d85040",atkCd:1.3},
        mage:{name:"骸骨咒术师",hp:70,dmg:9,spd:1.3,range:6,r:.3,color:"#a855f7",atkCd:2.1,ranged:true},
        crawler:{name:"深渊魔虫",hp:55,dmg:5,spd:2.4,range:1.1,r:.26,color:"#e05a3a",atkCd:.9},
        boss:{name:"骸骨君王",hp:600,dmg:18,spd:1.5,range:1.8,r:.6,color:"#ff5a26",atkCd:1.8}
      }[type]||{name:"骸骨剑士",hp:90,dmg:7,spd:1.7,range:1.3,r:.32,color:"#d85040",atkCd:1.3};
      Object.assign(m,info,{type,elite:!!elite,boss:!!boss,d:1,maxhp:info.hp,hp:info.hp,affix:elite?"坚韧":null});
      if(m.mesh)disposeLPInstance(m.mesh);
      m.mesh=buildMonsterMesh(m);m.mesh.userData.mob=m;scene.add(m.mesh);
      return m;
    },
    setQualityMode:m=>LP_MOBILE.setQualityMode(m),
    setCamYaw:v=>{camYaw=+v||0;camYawTarget=camYaw;camYawCur=camYaw;},
    cycleCamYaw:()=>{camYawTarget+=Math.PI/4;},
    vfxStats:()=>({ready:LP_VFX.ready,add:LP_VFX.buckets?LP_VFX.buckets.add.n:0,alpha:LP_VFX.buckets?LP_VFX.buckets.alpha.n:0,instAdd:LP_VFX.buckets?LP_VFX.buckets.add.geo.instanceCount:0,peakAdd:LP_VFX.stats.peakAdd,peakAlpha:LP_VFX.stats.peakAlpha,total:LP_VFX.stats.spawnedTotal,updCalls:LP_VFX.stats.updCalls||0,lastDt:LP_VFX.stats.lastDt||0,uMapOk:!!(LP_VFX.buckets&&LP_VFX.buckets.add.mat.uniforms.uMap.value),qualityScale:LP_VFX.qualityScale}),
    lpStats:()=>({loaded:LP_ASSETS.loaded,stats:LP_ASSETS.stats,modelKeys:Object.keys(LP_ASSETS.models),propKeys:Object.keys(LP_ASSETS.propGeos),playerModel:playerMesh?playerMesh.userData.clsId:null,playerModelKey:playerMesh&&playerMesh.userData.rig?playerMesh.userData.rig.modelKey:null}),
    rigDurations:(mk)=>{const m=LP_ASSETS.models[mk||"slayer"];if(!m)return{};const o={};for(const c of m.gltf.animations)o[c.name]=+c.duration.toFixed(3);return o;},
    closeAllPanels:()=>{for(const id of ["buildPanel","invPanel","charPanel","tooltip","buildTip"]){const e=document.getElementById(id);if(e)e.style.display="none";}if(rebindCapture)stopRebindCapture();},
    screenToWorldDir:(dx,dy)=>{const e=camera.matrixWorld.elements;let rx=e[0],rz=e[2],rl=Math.hypot(rx,rz)||1;rx/=rl;rz/=rl;let fx=-e[8],fz=-e[10],fl=Math.hypot(fx,fz)||1;fx/=fl;fz/=fl;const x=rx*dx-fx*dy,y=rz*dx-fz*dy,l=Math.hypot(x,y)||1;return{x:x/l,y:y/l};},
    rebuildPlayerMeshNow:()=>{if(playerMesh)disposeLPInstance(playerMesh);playerMesh=buildPlayerMesh();if(playerMesh)scene.add(playerMesh);return !!playerMesh;},
    nextFloorQA:()=>{depth++;genLevel(depth);return depth;},
    getDepthQA:()=>depth,
    updateDropsQA:(dt)=>{updateDrops(dt);},
    clearBattlefieldQA:()=>{
      for(const m of monsters.slice()){if(m.mesh)disposeLPInstance(m.mesh);if(m.nameEl&&m.nameEl.remove)try{m.nameEl.remove();}catch(e){}}
      monsters.length=0;
      for(const c of (typeof corpses!=="undefined"?corpses:[])){if(c.mesh)disposeLPInstance(c.mesh);if(c.nameEl&&c.nameEl.remove)try{c.nameEl.remove();}catch(e){}}
      if(typeof corpses!=="undefined")corpses.length=0;
      for(const d of drops){if(d.mesh)disposeTransientGroup(d.mesh);if(d.nameEl&&d.nameEl.remove)try{d.nameEl.remove();}catch(e){}}
      drops.length=0;
      for(const p of projectiles){if(p.mesh)disposeTransientGroup(p.mesh);}
      projectiles.length=0;
      for(const f of fxRings){if(f.mesh)disposeTransientGroup(f.mesh);}
      fxRings.length=0;
      for(const m of (typeof delayedFalls!=="undefined"?delayedFalls:[])){if(m.warnRing)disposeTransientGroup(m.warnRing);if(m.rock&&m.rock.parent)m.rock.parent.remove(m.rock);}
      if(typeof delayedFalls!=="undefined")delayedFalls.length=0;
      document.querySelectorAll(".mobName").forEach(el=>el.remove());
      return {monsters:monsters.length,drops:drops.length,projs:projectiles.length};
    }
  };
  Object.assign(window.D,__dExtra);
  Object.defineProperties(window.D,{
    camYaw:{configurable:true,enumerable:true,get:()=>camYaw,set:v=>{camYaw=+v||0;camYawTarget=camYaw;camYawCur=camYaw;}},
    isMobile:{configurable:true,enumerable:true,get:()=>LP_MOBILE.isMobile},
    qualityMode:{configurable:true,enumerable:true,get:()=>LP_MOBILE.qualityMode},
    monsters:{configurable:true,enumerable:true,get:()=>monsters,set:v=>{if(Array.isArray(v)){monsters.length=0;for(const x of v)monsters.push(x);}}},
    drops:{configurable:true,enumerable:true,get:()=>drops,set:v=>{if(Array.isArray(v)){drops.length=0;for(const x of v)drops.push(x);}}},
    corpses:{configurable:true,enumerable:true,get:()=>corpses},
    projectiles:{configurable:true,enumerable:true,get:()=>projectiles},
    depth:{configurable:true,enumerable:true,get:()=>depth,set:v=>{if(Number.isFinite(+v))depth=Math.max(1,Math.floor(+v));}}
  });
  loop();
}catch(err){
  $("loadErr").style.display="block";
  $("loadErr").textContent="3D 引擎初始化失败："+err.message+"（需要支持 WebGL 的浏览器）";
  console.error(err);
}
})();

