// 《星辉秘境》低模秘境版（Low-Poly 3D 斜45°等距 + 移动触控 + CC0骨骼/粒子）构建器
// 输入：render-qa/build/src-polished-v12.html（只读，绝不修改原文件）
// 输出：lowpoly/src/src-lowpoly-generated.html（补丁后源码留档） + versions/星辉秘境-3D低模移动版.html（单文件离线包）
// 绝不触碰受保护文件：星辉秘境-3D渲染精修版.html / v11 / v12 / 2D像素版。
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { applyPoePatches } from "./src/poe-build-patches.js";

const LP_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(LP_DIR, "..");
const BUILD_DIR = path.join(ROOT, "render-qa", "build");
const requireFromBuild = createRequire(path.join(BUILD_DIR, "package.json"));
const { buildSync } = requireFromBuild("esbuild");
const SRC_HTML = path.join(BUILD_DIR, "src-polished-v12.html");

const PROTECTED = new Set([
  path.resolve("C:/Users/Jay/Doubao/chats/2026-12-29/new-chat/星辉秘境-3D渲染精修版.html").toLowerCase(),
  path.resolve(path.join(ROOT, "render-qa/versions/星辉秘境-3D-v12-BD构筑版.html")).toLowerCase(),
  path.resolve(path.join(ROOT, "render-qa/versions/星辉秘境-3D-v11-移动修复版.html")).toLowerCase(),
  path.resolve(path.join(ROOT, "versions/星辉秘境-2D像素移动版.html")).toLowerCase()
]);

const outFile = path.resolve(process.argv[2] || path.join(ROOT, "versions", "星辉秘境-3D低模移动版.html"));
if (PROTECTED.has(outFile.toLowerCase())) throw new Error("禁止覆盖受保护文件: " + outFile);
fs.mkdirSync(path.dirname(outFile), { recursive: true });

let html = fs.readFileSync(SRC_HTML, "utf8");
const origLen = html.length;

function cnt(s) { return html.split(s).length - 1; }
function rep(oldStr, newStr, expected = 1) {
  const c = cnt(oldStr);
  if (c !== expected) throw new Error(`[rep] 期望 ${expected} 处，实得 ${c} 处：${oldStr.slice(0, 130)}`);
  html = html.split(oldStr).join(newStr);
}
function repRange(startMarker, endMarker, newInner, label = "") {
  const cs = cnt(startMarker), ce = cnt(endMarker);
  if (cs !== 1 || ce !== 1) throw new Error(`[repRange:${label}] 标记不唯一 start=${cs} end=${ce} (${startMarker.slice(0, 45)} -> ${endMarker.slice(0, 45)})`);
  const s = html.indexOf(startMarker), e = html.indexOf(endMarker, s + startMarker.length);
  if (e <= s) throw new Error(`[repRange:${label}] 结束标记在起始标记之前`);
  html = html.slice(0, s) + newInner + html.slice(e);
}
function replaceSpanInclusive(startTag, endTag, newFull, label = "") {
  const cs = cnt(startTag), ce = cnt(endTag);
  if (cs !== 1 || ce < 1) throw new Error(`[replaceSpan:${label}] 标记数异常 start=${cs} end=${ce}`);
  const s = html.indexOf(startTag), e = html.indexOf(endTag, s + startTag.length);
  if (e <= s) throw new Error(`[replaceSpan:${label}] 区间无效`);
  html = html.slice(0, s) + (typeof newFull === "function" ? newFull() : newFull) + html.slice(e + endTag.length);
}

// ================= 1. HTML 头、离线化、标题与暗黑金辉 UI =================
rep('<link rel="stylesheet" href="https://miaoda.feishu.cn/fonts/css2?family=Noto+Serif+SC:wght@600;900&display=swap">', "<!-- 低模版离线运行：移除外部字体请求 -->");
rep("<title>星辉秘境 · Astral Realm</title>", "<title>星辉秘境 · 3D低模秘境版</title>");
rep("</head>", `<style id="lpLowpolyStyle">
.panel{background:linear-gradient(170deg,rgba(26,20,15,.97),rgba(14,11,8,.98)) !important;border:1px solid #8a6b3c !important;border-radius:12px !important;color:#e8dcc4 !important;box-shadow:0 12px 40px rgba(0,0,0,.62),inset 0 0 36px rgba(0,0,0,.45) !important}
.panel h3{color:#e8c16a !important;text-shadow:0 1px 4px #000 !important}
.panel .closeX{color:#c8b28a !important}
#tooltip{background:linear-gradient(170deg,rgba(26,20,15,.97),rgba(14,11,8,.98)) !important;border:1px solid #8a6b3c !important;color:#e8dcc4 !important}
#tooltip .tt-type{color:#c8b494 !important}#tooltip .tt-base{color:#d8c8a8 !important}#tooltip .tt-cmp{border-top-color:#6a563888 !important;color:#c8b494 !important}
#tooltip .tt-aff{color:#7aa8ff !important}
#hud .skill .supdots span{display:inline-block}
body.lp-mobile #buildPanel .bpHead{flex-wrap:wrap;gap:6px;padding:8px 10px}
body.lp-mobile #buildPanel .bpTab{padding:7px 10px;font-size:13px}
body.lp-mobile #buildPanel .bpBody{padding:8px !important}
</style>
</head>`);

// ================= 2. 基础模块与 FX / 雾距 =================
rep('import {clone as skClone} from "three/addons/utils/SkeletonUtils.js";',
`import {clone as skClone} from "three/addons/utils/SkeletonUtils.js";
import {loadLPAssets, LP_ASSETS, MODEL_CFG, CLASS_MODEL_MAP, makeLPInstance, disposeLPInstance, lpPlay, lpTickRig, getPropGeo} from "./lp-assets.js";
import {LP_VFX, makeTileMesh, TILE_IDX} from "./lp-vfx.js";
import {LP_AUDIO} from "./lp-audio.js";
import {LP_MOBILE} from "./lp-mobile.js";`);
rep("const FX={normal:true,ao:true,fog:true,aces:true,bloom:true};",
`LP_MOBILE.detect();
const FX={normal:true,ao:LP_MOBILE.qualityMode==="high",fog:true,aces:true,bloom:true};`);
rep("fog:new THREE.Fog(0x101722,7,28)", "fog:new THREE.Fog(0x0f1420,26,60)");

// ================= 3. 奇幻主题命名（m.type 原字符串不动） =================
rep(`    skel:{name:"盗宝团斥候",hp:26,dmg:7,spd:1.7,range:1.3,xp:14,r:.32,color:"#c8c0b0",atkCd:1.3},
    mage:{name:"盗宝团术士",hp:18,dmg:9,spd:1.3,range:6,xp:20,r:.3,color:"#a07ae0",atkCd:2.1,ranged:true},
    crawler:{name:"史莱姆",hp:14,dmg:5,spd:3.1,range:1.1,xp:11,r:.26,color:"#c05040",atkCd:.9},
    boss:{name:["遗迹守卫 · 原型机","遗迹重机 · 苍铠","恒常机关 · 核心"][((d/5)|0)%3],hp:260,dmg:18,spd:1.5,range:1.8,xp:220,r:.6,color:"#e05030",atkCd:1.8}`,
`    skel:{name:"骸骨剑士",hp:26,dmg:7,spd:1.7,range:1.3,xp:14,r:.34,color:"#d8d0c0",atkCd:1.3},
    mage:{name:"骸骨咒术师",hp:18,dmg:9,spd:1.3,range:6,xp:20,r:.32,color:"#b478ff",atkCd:2.1,ranged:true},
    crawler:{name:"深渊魔虫",hp:14,dmg:5,spd:3.1,range:1.1,xp:11,r:.3,color:"#d86a4a",atkCd:.9},
    boss:{name:["骸骨君王 · 莱昂哈特","深渊骨皇 · 玛尔加斯","灰烬骸骨领主 · 维萨尔"][((d/5)|0)%3],hp:260,dmg:18,spd:1.5,range:1.8,xp:220,r:.6,color:"#e05030",atkCd:1.8}`);
rep("巨大的机械轰鸣回荡在遗迹中……", "深渊骨潮的低吼与碎骨声在遗迹中回荡……");

// ================= 4. 飘字聚合防重影 =================
rep(`function addFloater(x,y,txt,color,size=14){
  const el=document.createElement("div");el.className="dmgNum";
  el.textContent=txt;el.style.color=color;el.style.fontSize=size+"px";
  document.body.appendChild(el);
  floaters.push({x,y,txt,color,size,t:0,el,ox:R(-14,14)});
}`, `let _floaterLaneSeq=0;
function addFloater(x,y,txt,color,size=14){
  const str=String(txt),mNum=str.match(/(\\d+)/),isCrit=str.indexOf("暴击")>=0;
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
}`);

// ================= 5. 技能语义标记 + 音效/枪口火光注入（不碰伤害蓝耗冷却） =================
rep(`  const aim = resolveAimTarget(spec, opts);
  const dirAng = aim.ang;`, `  const aim = resolveAimTarget(spec, opts);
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
  }catch(_ae){}`);

// ================= 6. 闪电、陨石、地面领域、光环、辅助施法音效 =================
repRange("function spawnBeamFX(x1, y1, x2, y2, hex = 0x9ef4ff, life = 0.25) {",
`/* ---------------- 陨石与地面持续伤害领域 ---------------- */`,
`function spawnBeamFX(x1, y1, x2, y2, hex = 0x9ef4ff, life = 0.25) {
  LP_VFX.lightning(x1, y1, x2, y2, hex, Math.max(0.18, life));
}

`, "beamfx");

repRange("function spawnMeteorStrike(tx, ty, spec, isTriggered, opts) {",
`function updateMeteors(dt) {`,
`let _magmaTex = null;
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

`, "meteor-spawn");

rep(`    m.warnRing.material.opacity = 0.4 + 0.4 * Math.sin(m.t * 30) + k * 0.2;`,
`    m.warnRing.material.opacity = 0.55 + 0.35 * Math.sin(m.t * 34);`);
rep(`    m.warnRing.scale.setScalar(0.85 + 0.15 * Math.sin(m.t * 20));`,
`    m.warnRing.scale.setScalar(0.85 + 0.15 * k); m.warnRing.rotation.z += dt * 2.4;`);
rep(`    if (Math.random() < 0.6) spawnTrail(m.rock.position.x / TILE + MW / 2, m.rock.position.z / TILE + MH / 2, 0xff7a30);`,
`    m._mtAcc = (m._mtAcc || 0) + dt; if (m._mtAcc >= 0.026) { m._mtAcc = 0; LP_VFX.meteorTrail(m.rock.position.x, m.rock.position.y, m.rock.position.z, 0.03); }`);
rep(`      spawnBurst(tx, ty, 0xff7a20, 56, 5.5);
      spawnBurst(tx, ty, 0xffd080, 28, 4);`,
`      LP_VFX.meteorImpact(tx, ty, spec.aoeR);
      LP_AUDIO.fire(1, true);`);
rep(`      m.rock.geometry.dispose(); m.rock.material.dispose();`,
`      m.rock.geometry.dispose(); m.rock.material.dispose();`);

rep(`    if (g.fxT <= 0) {
      g.fxT = 0.22;
      const a = Math.random() * 6.28, rr = Math.sqrt(Math.random()) * g.r * 0.85;
      const px = g.x + Math.cos(a) * rr, py = g.y + Math.sin(a) * rr;
      spawnBurst(px, py, g.type === "poison" ? 0x8aff40 : 0xff7a28, 2, 1.3);
    }`,
`    if (g.fxT <= 0) { g.fxT = 0.07; LP_VFX.groundTick(g, dt); }`);

repRange("function ensureAuraVisuals() {",
`function toggleAuraSlot(slotIdx) {`,
`function ensureAuraVisuals() {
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

`, "aura-vis");

// ================= 7. 召唤物、尸体、资源安全释放 =================
rep(`  const wrap = rigInstance("soldier", 1.78);
  if (!wrap) return null;
  wrap.traverse(o => {
    if (o.isMesh) {
      o.castShadow = false;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        m.transparent = true; m.opacity = 0.8;
        m.color.lerp(new THREE.Color(0x7ce8ff), 0.82);
        if (m.emissive) { m.emissive.setHex(0x1e90c8); m.emissiveIntensity = 0.85; }
        m.needsUpdate = true;
      }
    }
  });`,
`    const wrap = makeLPInstance("skel_minion", { ghost: true, height: 1.82, shadow: false });
    if (!wrap) return null;
    wrap.userData.parts = {};`);

rep(`    const Rg = mn.mesh.userData.rig;
    if (Rg) {
      rigPlay(mn.mesh, mn.moving ? "Run" : "Idle");
      Rg.mixer.update(dt);
      if (mn.atkAnim > 0) rigSwordSwing(mn.mesh, 1 - mn.atkAnim);
    }`,
`    const Rg = mn.mesh.userData.rig;
    if (Rg) {
      if (mn.atkAnim > 0.85 && !Rg.atkLatch) {
        Rg.atkLatch = true;
        const ck = "1H_Melee_Attack_Slice_Diagonal";
        const dur = Rg.actions[ck] ? Rg.actions[ck].getClip().duration : 0.8;
        lpPlay(mn.mesh, "Slash", 0.07, true, clamp(dur / 0.5, 1, 3), { clipKey: ck, lockRatio: 0.65 });
      } else if (mn.atkAnim <= 0.1) Rg.atkLatch = false;
      if (Rg.lockT <= 0) lpPlay(mn.mesh, mn.moving ? "Run" : "Idle", 0.15, false, mn.moving ? 1.25 : 1);
      lpTickRig(mn.mesh, dt);
    }`);

rep(`function disposeObj3D(o) {
  if (!o) return;
  o.traverse(c => { if (c.geometry) c.geometry.dispose(); if (c.material && c.userData.ownMat) c.material.dispose(); });
  if (o.parent) o.parent.remove(o);
}`, `function disposeObj3D(o) {
  if (!o) return;
  if (o.userData && o.userData.rig) { disposeLPInstance(o); return; }
  o.traverse(c => { if (c.geometry) c.geometry.dispose(); if (c.material && c.userData.ownMat) c.material.dispose(); });
  if (o.parent) o.parent.remove(o);
}`);

rep(`  for(const m of monsters)if(m.mesh)scene.remove(m.mesh);`,
`  for(const m of monsters)if(m.mesh)disposeLPInstance(m.mesh);`);
rep(`  for(const c of corpses)if(c.mesh)scene.remove(c.mesh);`,
`  for(const c of corpses)if(c.mesh)disposeLPInstance(c.mesh);`);

repRange("function updateCorpses(dt){", "let scene,camera,renderer,composer,bloomPass,clock;",
`function updateCorpses(dt){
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
`);

// ================= 8. 摇杆方向随镜头方位旋转 =================
rep(`      const sp=Math.min(1,(len-dead)/(1-dead))*s.spd;
      const vx=joy.dx/len*sp*dt,vy=joy.dy/len*sp*dt;`,
`      const sp=Math.min(1,(len-dead)/(1-dead))*s.spd;
      // 摇杆 dx/dy 是屏幕坐标（右/下），按当前相机矩阵换算为地面世界方向（45°斜视角下“推哪走哪”）
      const e=camera.matrixWorld.elements;
      let rx=e[0],rz=e[2];const rl=Math.hypot(rx,rz)||1;rx/=rl;rz/=rl;
      let fx=-e[8],fz=-e[10];const fl=Math.hypot(fx,fz)||1;fx/=fl;fz/=fl;
      const nxr=(rx*joy.dx-fx*joy.dy)/len,nzr=(rz*joy.dx-fz*joy.dy)/len;
      const vx=nxr*sp*dt,vy=nzr*sp*dt;`);

// ================= 9. 受击闪烁改暖红微光（保留贴图与剪影） =================
repRange("function flashMats(g,white,blue){", "const _origCollect=collectMats;",
`function flashMats(g,white,blue){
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
`, "flashmats");
rep("flashMats(playerMesh,player.hurtT>0,false);", "flashMats(playerMesh,player.hurtT>0.235,false);");
rep("flashMats(g,m.hitT>0,m.slowT>0);", "flashMats(g,m.hitT>0.1,m.slowT>0);");

// ================= 10. 引擎画质、灯光与雾 =================
rep("camera=new THREE.PerspectiveCamera(46,VW/VH,.1,120);", "camera=new THREE.PerspectiveCamera(40,VW/VH,.1,140);");
rep("renderer.setPixelRatio(Math.min(1.75,window.devicePixelRatio||1));",
`renderer.setPixelRatio(LP_MOBILE.qualityMode==="low"?Math.min(1.1,window.devicePixelRatio||1):Math.min(1.6,window.devicePixelRatio||1));`);
rep("renderer.shadowMap.enabled=true;", "renderer.shadowMap.enabled=(LP_MOBILE.qualityMode==='high');");
rep("dirLight.castShadow=true;", "dirLight.castShadow=(LP_MOBILE.qualityMode==='high');");
rep("scene.add(new THREE.HemisphereLight(0x8ea8c8,0x2a2118,.44));", "scene.add(new THREE.HemisphereLight(0xa8c4f0,0x3c2e22,.58));");
rep("dirLight=new THREE.DirectionalLight(0xffd5a0,1.15);", "dirLight=new THREE.DirectionalLight(0xffd8a0,1.65);");
rep("dirLight.intensity=1.15;", "dirLight.intensity=1.65;", 2);
rep("for(let i=0;i<6;i++){const l=new THREE.PointLight(0x70d8ff,0,12,1.8);l.position.set(0,-20,0);scene.add(l);torchPool.push({light:l,t:null,target:null,fade:0});}",
`for(let i=0;i<6;i++){const l=new THREE.PointLight(0xff9a48,0,13,1.7);l.position.set(0,-20,0);scene.add(l);torchPool.push({light:l,t:null,target:null,fade:0});}`);
rep("scene.environmentIntensity=0.18;", "scene.environmentIntensity=0.3;");
rep("const fillLight=new THREE.DirectionalLight(0x6f9fd8,.2);", "const fillLight=new THREE.DirectionalLight(0x6f9fd8,.38);");
rep("initParticles();initEmbers();", "initParticles();initEmbers();LP_VFX.init(scene,wx,wz,LP_MOBILE.qualityMode===\"low\"?0.68:1.0);");
rep("function updateParticles(dt){\n  const pos=pGeo.attributes.position,col=pGeo.attributes.color;",
`function updateParticles(dt){
  if(LP_VFX.ready){LP_VFX.update(dt);return;}
  const pos=pGeo.attributes.position,col=pGeo.attributes.color;`);
// 石板与墙面调成深邃冷青玄武岩色调（保留贴图细节，让发光粒子在黑石上真正亮起来）
rep("fMat.userData.baseNormal=floorPBR.normalMap;",
`fMat.color.setHex(0x6c7788);fMat.userData.baseNormal=floorPBR.normalMap;`);
rep("wMat.userData.baseNormal=wallPBR.normalMap;",
`wMat.color.setHex(0x7e8899);wMat.userData.baseNormal=wallPBR.normalMap;`);
rep("capMat.userData.baseNormal=wallPBR.normalMap;",
`capMat.color.setHex(0x586372);capMat.userData.baseNormal=wallPBR.normalMap;`);
rep("let VW=window.innerWidth,VH=window.innerHeight;",
`let VW=window.innerWidth,VH=window.innerHeight;
let camYaw=Math.PI/4,camYawTarget=Math.PI/4,camYawCur=Math.PI/4;
{const qy=QS.get("camyaw");if(qy!==null&&isFinite(+qy)){camYaw=camYawTarget=camYawCur=+qy;}}`);

// ================= 11. 地牢道具、遮挡与火炬 =================
rep(`if(dungeonGroup){scene.remove(dungeonGroup);
    dungeonGroup.traverse(o=>{if(o.geometry)o.geometry.dispose();});}`,
`if(dungeonGroup){scene.remove(dungeonGroup);
    dungeonGroup.traverse(o=>{
      if(o.isInstancedMesh&&o.dispose)o.dispose();
      if(o.geometry&&!o.userData.sharedGeo)o.geometry.dispose();
      if(o.material&&o.userData.ownMat)(Array.isArray(o.material)?o.material:[o.material]).forEach(mm=>mm.dispose());
    });}`);

repRange("  // 石柱\n", "  buildStairs();", `  buildLPPropsIntoDungeon();
  for(const t of props.torches)buildTorch(t);
  // 楼梯
`, "dungeon-props");

rep(`  if(!playerMesh){playerMesh=buildPlayerMesh();scene.add(playerMesh);}`,
`  if(playerMesh)disposeLPInstance(playerMesh);
  playerMesh=buildPlayerMesh();if(playerMesh)scene.add(playerMesh);`);

repRange("function updateWallOcclusion(){", "function tileShade(x,y){",
`function updateWallOcclusion(){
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
`, "wall-occl");

repRange("function buildTorch(t){", "function buildStairs(){",
`const LP_FIRE_Y=1.45;
function buildTorch(t){
  const g=new THREE.Group();
  const spr=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTex,color:0xff7a20,blending:THREE.AdditiveBlending,depthWrite:false,opacity:.2}));
  spr.position.y=LP_FIRE_Y+.2;spr.scale.set(1.55,1.55,1);g.add(spr);
  const spr2=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTex,color:0xffb050,blending:THREE.AdditiveBlending,depthWrite:false,opacity:.24}));
  spr2.position.y=LP_FIRE_Y+.16;spr2.scale.set(.78,.78,1);g.add(spr2);
  g.position.set(wx(t.x),0,wz(t.y));dungeonGroup.add(g);
  torchLights.push({x:t.x,y:t.y,px:wx(t.x),pz:wz(t.y),fireY:LP_FIRE_Y,seed:R(0,100),spr,spr2,crystal:null,base:8.5});
}
`, "build-torch");

rep(`      s.light.intensity=cur.base*(1+Math.sin(time*2+cur.seed)*.18)*s.fade;`,
`      s.light.intensity=cur.base*(1+Math.sin(time*9+cur.seed)*.13+Math.sin(time*23+cur.seed*2)*.07)*s.fade;
      if(cur.spr){const fl=1+Math.sin(time*11+cur.seed)*.1+Math.sin(time*27+cur.seed)*.05;cur.spr.scale.set(1.55*fl,1.55*fl,1);}
      if(s.fade>0.4){}`);

// 在 buildDungeon 前插入地牢道具 InstancedMesh 构建器
rep("function buildDungeon(){",
`function buildLPPropsIntoDungeon(){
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
function buildDungeon(){`);

// ================= 12. 模型装配与动画 =================
repRange("async function loadRigAssets(){", "function rigInstance(kind,height){",
`async function loadRigAssets(){
  await loadLPAssets();
  LP_VFX.setAtlas(LP_ASSETS.atlasTex);
  LP_VFX.setQualityScale(LP_MOBILE.qualityMode==="low"?0.68:1.0);
}
`, "load-lp-assets");

repRange("function rigInstance(kind,height){", "function buildPlayerMesh(){",
`function rigInstance(kind,height){
  return makeLPInstance(kind,{height,shadow:LP_MOBILE.qualityMode==="high"});
}
function rigPlay(wrap,name,fade=0.14,once=false,ts=1){
  return lpPlay(wrap,name,fade,once,ts);
}
function rigTint(){}
function rigBone(wrap,sub){if(!wrap||!wrap.userData.rig)return null;const b=wrap.userData.rig.bones;return b[sub]||null;}
function rigSwordSwing(){}
function rigAttachWeapon(){}

`, "rig-helpers");

repRange("function buildPlayerMesh(){", "function buildBlockPlayer(){",
`function buildPlayerMesh(){
  const clsId=(player&&player.cls)||"slayer";
  const modelKey=CLASS_MODEL_MAP[clsId]||"slayer";
  const wrap=makeLPInstance(modelKey,{shadow:LP_MOBILE.qualityMode==="high"});
  if(!wrap)return buildBlockPlayer();
  wrap.userData.clsId=clsId;
  wrap.userData.atkLatch=false;
  wrap.userData.isLP=true;
  const col=CLASSES[clsId]?parseInt(CLASSES[clsId].color.replace("#","0x"),16):0xe8c16a;
  const ring=new THREE.Mesh(new THREE.RingGeometry(.44,.49,32),new THREE.MeshBasicMaterial({color:col,transparent:true,opacity:.26,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide}));
  ring.rotation.x=-Math.PI/2;ring.position.y=.03;wrap.add(ring);
  return wrap;
}
`, "build-player");

repRange("/* 精细人形怪：盗宝团（Soldier 骨架）/ 遗迹守卫（Robot 骨架） */", "function buildBlockMonster(m){",
`function monsterModelKey(m){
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
`, "monster-models");

// ================= 13. 投射物与掉落光柱升级 =================
repRange("function makeProjectileMesh(color){", "/* ---------------- 粒子系统 ---------------- */",
`let _beamGradTex=null;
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
    if(slot==="weapon"){icon=new THREE.Group();icon.add(box(.07,.7,.03,mat,0,0,0));icon.add(box(.24,.05,.06,mat,0,-.25,0));}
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

`, "drops-proj");

// ================= 14. 粒子基础函数转发 LP_VFX（16 技能自动继承） =================
rep(`function spawnP(x,y,z,vx,vy,vz,hex,life,grav=4){
  const p=pData.find(p=>!p.on);if(!p)return;
  _c.set(hex);
  Object.assign(p,{on:true,t:0,life,x,y,z,vx,vy,vz,r:_c.r,g:_c.g,b:_c.b,grav});
}
function spawnBurst(tx,ty,hex,n=12,spd=2){
  for(let i=0;i<n;i++){
    const a=R(0,Math.PI*2),v=R(.3,1)*spd;
    spawnP(wx(tx),R(.3,.9),wz(ty),Math.cos(a)*v,R(1,3.2),Math.sin(a)*v,hex,R(.3,.8));
  }
}
function spawnTrail(tx,ty,hex){
  if(CH(.7))spawnP(wx(tx)+R(-.08,.08),.9,wz(ty)+R(-.08,.08),R(-.2,.2),R(.2,.8),R(-.2,.2),hex,R(.2,.4),0);
}`, `function spawnP(x,y,z,vx,vy,vz,hex,life,grav=4){
  if(!LP_VFX.ready)return;
  LP_VFX._emit(true,{tile:TILE_IDX.star,mode:0,x,y,z,vx,vy,vz,gy:-grav,life,sx0:.14,sy0:.14,sx1:.03,sy1:.03,color:hex,intensity:1.5,vrot:4});
}
function spawnBurst(tx,ty,hex,n=12,spd=2){ if(LP_VFX.ready)LP_VFX.burst(tx,ty,hex,n,spd); }
function spawnTrail(tx,ty,hex){ if(LP_VFX.ready)LP_VFX.trail(tx,ty,hex); }`);

// 投射物拖尾密插值：高速弹体在原 0.035s 间隔跨约 1.8m，3 路回溯插值成连续光带
rep(`if (p._trailT <= 0) { p._trailT = 0.035; spawnTrail(p.x, p.y, p.hex || (p.friendly !== false ? 0xff9040 : 0xb070ff)); }`,
`if (p._trailT <= 0) { p._trailT = 0.012; const _hc = p.hex || (p.friendly !== false ? 0xff9040 : 0xb070ff); for (let _s = 0; _s < 3; _s++) { const _f = _s / 3; spawnTrail(p.x - p.dx * p.spd * 0.012 * _f, p.y - p.dy * p.spd * 0.012 * _f, _hc); } }`);

repRange("function slashFX(tx,ty,face,color){", "function flashLight(tx,ty,color,intensity,life){",
`function slashFX(tx,ty,face,color){ LP_VFX.slash(tx,ty,face,color||0xf0d08a,1); }
function spinFX(tx,ty){ LP_VFX.spin(tx,ty,0xe8e0c8,1.6); }
function ringFX(tx,ty,color,radius,life){ LP_VFX.ring(tx,ty,color||0x6ab8ff,radius||3,life||0.45); }

`, "base-fx-rings");

// ================= 15. renderFrame 角色/怪物/投射物/掉落/镜头/接触阴影 =================
repRange("function renderFrame(dt,time){", "  // 怪物\n  camera.updateMatrixWorld();",
`function renderFrame(dt,time){
  frameGuardTick();
  // 玩家（按职业懒同步模型：换职/预设/读档全覆盖）
  if(playerMesh&&playerMesh.userData.clsId!==player.cls){
    disposeLPInstance(playerMesh);
    playerMesh=buildPlayerMesh();
    if(playerMesh)scene.add(playerMesh);
  }
  if(playerMesh){
    playerMesh.position.set(wx(player.x),0,wz(player.y));
    if(player.spinT<=0)orient(playerMesh,player.face);
    const PR=playerMesh.userData.rig;
    if(PR)updatePlayerSkeleton(dt,time,PR);
    else animateHumanoid(playerMesh,playerMesh.userData.parts,player.moving,player.atkAnim,time,dt);
    flashMats(playerMesh,player.hurtT>0.235,false);
    playerMesh.rotation.x=0;
  }

`, "rf-player");

rep(`    g.position.set(wx(m.x),m.type==="mage"?Math.sin(time*2+m.animT)*.08+.06:0,wz(m.y));`,
`    g.position.set(wx(m.x),0,wz(m.y));`);
rep(`    if(g.userData.rig){
      const R=g.userData.rig,isRobot=m.type==="boss";
      if(inView){
        if(isRobot&&m.atkAnim>0)rigPlay(g,"Punch",0.08,true);
        else if(m.moving)rigPlay(g,isRobot?"Walking":"Run");
        else rigPlay(g,"Idle");
        R.mixer.update(Math.min(.25,dt+(R._skipDt||0)));R._skipDt=0;
        if(!isRobot&&m.atkAnim>0)rigSwordSwing(g,1-m.atkAnim);
      }else R._skipDt=(R._skipDt||0)+dt;
    }else if(inView&&g.userData.parts&&Object.keys(g.userData.parts).length)animateHumanoid(g,g.userData.parts,m.moving,m.atkAnim,time+m.animT,dt);`,
`    if(g.userData.rig){
      updateMonsterSkeleton(g,m,dt,inView);
    }else if(inView&&g.userData.parts&&Object.keys(g.userData.parts).length)animateHumanoid(g,g.userData.parts,m.moving,m.atkAnim,time+m.animT,dt);`);
rep("projectToScreen(wx(m.x),2.5,wz(m.y))", "projectToScreen(wx(m.x),m.boss?4.1:(m.type==='crawler'?1.55:2.55),wz(m.y))");
rep("  for(const p of projectiles)if(p.mesh)p.mesh.position.set(wx(p.x),.95,wz(p.y));",
`  for(const p of projectiles)if(p.mesh)p.mesh.position.set(wx(p.x),.95,wz(p.y));`);
rep("    if(d.kind===\"item\"&&d.item.rar>=2&&gameState!==\"title\"){",
`    if(d.mesh.userData.ringMesh)d.mesh.userData.ringMesh.rotation.z+=dt*.45;
    if(d.kind==="item"&&d.item.rar>=2&&LP_VFX.ready){d._spT=(d._spT||0)+dt;if(d._spT>0.55){d._spT=0;LP_VFX.dropSparkle(d.x,d.y,RARITY[d.item.rar].color);}}
    if(d.kind==="item"&&d.item.rar>=2&&gameState!=="title"){`);

rep(`    const px=wx(player.x),pz=wz(player.y);
    _v.set(px,13.5*zoom,pz+9.2*zoom);
    camera.position.lerp(_v,.09);
    shake=Math.max(0,shake-dt*1.4);
    if(shake>0)camera.position.add(new THREE.Vector3(R(-1,1)*shake*.6,R(-1,1)*shake*.4,R(-1,1)*shake*.6));
    camera.lookAt(px,.5,pz-1.2);
  }`,
`    updateIsoCamera(dt,false);
  }`);
rep(`  if(SHOT){
    const sx=wx(player.x),sz=wz(player.y);
    camera.position.set(sx+1.15,11.4,sz+8.6*zoom);
    camera.lookAt(sx,.6,sz-1.2);
  }`, `  if(SHOT){updateIsoCamera(dt,true);}`);
rep(`  if(FX.ao){
    const _put=`, `  {
    const _put=`);

rep("if(camera)camera.position.set(wx(player.x),13.5*zoom,wz(player.y)+9.2*zoom);",
`if(camera){const _hh=10.8*zoom,_hh2=9.2*zoom;camera.position.set(wx(player.x)+Math.sin(camYaw)*_hh,_hh2,wz(player.y)+Math.cos(camYaw)*_hh);camera.lookAt(wx(player.x),.6,wz(player.y));}`);
rep("const smat=new THREE.MeshToonMaterial({color:0xe8e0d0,gradientMap:toonGradient});", "const smat=new THREE.MeshToonMaterial({color:0x8e9ab0,gradientMap:toonGradient});");

// ================= 16. 注入共享动画与镜头辅助函数 =================
rep("function renderFrame(dt,time){",
`function _lpClips(rc){return rc.actions;}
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
    const ck0=player._castKind||((player.cls==="ranger")?"bow":(player.cls==="witch"?"cast":"slash"));
    let clipName=null;
    if(ck0==="bow")clipName="1H_Ranged_Shoot";
    else if(ck0==="raise")clipName="Spellcast_Raise";
    else if(ck0==="slash"){
      if(player.cls==="assassin")clipName="Dualwield_Melee_Attack_Slice";
      else if(player.cls==="slayer"||player.cls==="marauder"){
        PR.swingAlt=!PR.swingAlt;clipName=PR.swingAlt?"2H_Melee_Attack_Slice":"2H_Melee_Attack_Chop";
      }else clipName="1H_Melee_Attack_Slice_Diagonal";
    }else clipName="Spellcast_Shoot";
    const act=clipName&&PR.actions[clipName];
    const dur=act?act.getClip().duration:0.9;
    const targetDur=ck0==="bow"?0.32:ck0==="raise"?0.52:0.36;
    const ts=clamp(dur/targetDur,0.9,3.2);
    lpPlay(playerMesh,ck0,0.07,true,ts,{clipKey:clipName||undefined,lockRatio:0.86});
  }else if(player.atkAnim<=0.12)PR.atkLatch=false;
  if(PR.lockT<=0)lpPlay(playerMesh,player.moving?"Run":"Idle",0.16,false,player.moving?1.28:1);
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
  const hi=mode==="high";
  renderer.setPixelRatio(hi?Math.min(1.6,window.devicePixelRatio||1):Math.min(1.1,window.devicePixelRatio||1));
  renderer.setSize(VW,VH);composer.setSize(VW,VH);
  renderer.shadowMap.enabled=hi;dirLight.castShadow=hi;
  setFX("ao",hi&&!LP_MOBILE.isMobile);
  LP_VFX.setQualityScale(hi?1.0:0.68);
  scene.traverse(o=>{if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(mm=>{mm.needsUpdate=true;});});
  if(playerMesh)playerMesh.traverse(o=>{if(o.isMesh)o.castShadow=hi;});
  for(const m of monsters)if(m.mesh)m.mesh.traverse(o=>{if(o.isMesh)o.castShadow=hi;});
}
function renderFrame(dt,time){`, 1);

// ================= 17. 启动接线、音频/触控/测试接口扩展 =================
rep("  initFXUI();refreshFX();",
`  initFXUI();refreshFX();
  LP_AUDIO.attach({ensureAC:()=>audio(),getMaster:()=>master,getVerb:()=>verb,getNoise:()=>noiseBuf});
  LP_MOBILE.bindAPI({
    castSlot:(i,o)=>castSlot(i,o),
    usePotion:()=>usePotion(),
    getGameState:()=>gameState,
    getPlayer:()=>player,
    getMonsters:()=>monsters,
    getStats:()=>recalc(),
    getJoy:()=>joy,
    skillIcon:(id)=>(SKILL_MAP[id]&&SKILL_MAP[id].icon)||"⚔️",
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
  if(LP_MOBILE.qualityMode==="low"){FX.ao=false;if(fxState.aoPass)fxState.aoPass.enabled=false;}`);
rep("    gameTick:(dt)=>{updateBuildCombat(dt);updateMonsters(dt);updateProjectiles(dt);}};",
`    gameTick:(dt)=>{updateBuildCombat(dt);updateMonsters(dt);updateProjectiles(dt);}};
  const __dExtra={
    LP_VFX,LP_AUDIO,LP_MOBILE,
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
  });`);

// 屏外精英铭牌/掉落铭牌剔除（防离屏 transform 撑大文档滚动宽度并省 DOM 样式计算）
rep("      m.nameEl.style.transform=`translate(${s.x}px,${s.y}px) translate(-50%,-100%)`;\n      m.nameEl.style.display=s.behind?\"none\":\"block\";",
    "      m.nameEl.style.transform=`translate(${s.x}px,${s.y}px) translate(-50%,-100%)`;\n      m.nameEl.style.display=(s.behind||s.x<-140||s.x>VW+140||s.y<-140||s.y>VH+140)?\"none\":\"block\";", 1);
rep("      d.nameEl.style.display=s.behind?\"none\":\"block\";",
    "      d.nameEl.style.display=(!d.mesh.visible||s.behind||s.x<-180||s.x>VW+180||s.y<-100||s.y>VH+80)?\"none\":\"block\";", 1);

// ================= 20. GPU 内存与掉落物治理（防长时刷图越玩越卡） =================
rep("  if (p.life <= 0) { scene.remove(p.mesh); projectiles.splice(i, 1); }",
    "  if (p.life <= 0) { disposeTransientGroup(p.mesh); projectiles.splice(i, 1); }", 1);
rep("  for(const d of drops)if(d.mesh)scene.remove(d.mesh);",
    "  for(const d of drops){if(d.mesh)disposeTransientGroup(d.mesh);if(d.nameEl)d.nameEl.remove();}", 1);
rep("  for(const p of projectiles)if(p.mesh)scene.remove(p.mesh);",
    "  for(const p of projectiles)if(p.mesh)disposeTransientGroup(p.mesh);", 1);
rep("  for(const r of fxRings)if(r.mesh)scene.remove(r.mesh);",
    "  for(const r of fxRings)if(r.mesh)disposeTransientGroup(r.mesh);", 1);
rep("    for(const m of delayedFalls){if(m.warnRing&&m.warnRing.parent)m.warnRing.parent.remove(m.warnRing);if(m.rock&&m.rock.parent)m.rock.parent.remove(m.rock);}",
    "    for(const m of delayedFalls){if(m.warnRing)disposeTransientGroup(m.warnRing);if(m.rock&&m.rock.parent)m.rock.parent.remove(m.rock);}", 1);

// 掉落物寿命 + 地面数量上限 + 拾取安全释放（保护高稀有度传奇不被顶掉）
repRange("function spawnDrop(d){", "/* ---------------- 主更新 ---------------- */",
`function spawnDrop(d){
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

`, "drops-lifecycle");

// 真实整帧 draw call / 三角形统计（composer 多 pass 合并口径）
rep("  renderer=new THREE.WebGLRenderer({canvas:cv,antialias:true,powerPreference:\"high-performance\"});",
    "  renderer=new THREE.WebGLRenderer({canvas:cv,antialias:true,powerPreference:\"high-performance\"});\n  renderer.info.autoReset=false;", 1);
rep("  composer.render();",
    "  renderer.info.reset();composer.render();window.__frameDrawStats={calls:renderer.info.render.calls,tris:renderer.info.render.triangles};", 1);

rep("测试版 v12 · BD构筑+自由键位", "低模秘境 v13 · 斜45°等距 · CC0奇幻骨骼 · 移动触控");

// 测试专用：__qaPause=true 时暂停游戏推进但照常渲染（用于确定性抓帧，正常游玩恒为 undefined）
rep(`if(gameState==="play"){update(dt);updateHUD();}`, `if(gameState==="play"&&!window.__qaPause){update(dt);updateHUD();}`);

// 光源随等距镜头方位旋转，保证正面（玩家可见面）始终有主光塑形、眼缝火光清晰
rep(`scene.add(new THREE.HemisphereLight(0xa8c4f0,0x3c2e22,.58));`,
`scene.add(new THREE.HemisphereLight(0xa2bce0,0x3a2e24,.6));`);
rep(`  fillLight.position.set(-9,7,-8);scene.add(fillLight);scene.add(fillLight.target);`,
`  scene.userData.fillLight=fillLight;fillLight.position.set(6,8,6);scene.add(fillLight);scene.add(fillLight.target);`);
rep(`    dirLight.position.set(px0+7.5,11.5,pz0+5.5);dirLight.target.position.set(px0,0,pz0);dirLight.target.updateMatrixWorld();`,
`    const _lsa=Math.sin(camYaw),_lca=Math.cos(camYaw);
    dirLight.position.set(px0+_lsa*9.5,12.5,pz0+_lca*9.5);dirLight.target.position.set(px0,0,pz0);dirLight.target.updateMatrixWorld();
    if(scene.userData.fillLight){const fl=scene.userData.fillLight;fl.position.set(px0-_lsa*7+_lca*5,8.5,pz0-_lca*7-_lsa*5);fl.target.position.set(px0,0.8,pz0);fl.target.updateMatrixWorld();fl.intensity=0.5;}`);
// 所有屏幕内可见火盆（不限于 6 盏点光池）均发射分层火焰粒子
rep(`  updateParticles(dt);updateEmbers(dt,time);updateFX(dt);updateWallOcclusion();`,
`  updateParticles(dt);updateEmbers(dt,time);updateFX(dt);updateWallOcclusion();
  if(LP_VFX.ready&&gameState!=="title"&&player){for(const t of torchLights){if(Math.hypot(t.x-player.x,t.y-player.y)<12.5)LP_VFX.torchTick(t,time,dt);}}`);

// ================= 17.9 PoE 构筑系统补丁（装备孔技能 / 武器限制 / 共享星盘 / 吃鸡装备台 / 辅助石） =================
applyPoePatches({
  rep, repRange,
  readSrc: (name) => fs.readFileSync(path.join(LP_DIR, "src", name), "utf8")
});

// ================= 18. esbuild 离线单文件打包 =================
const modOpen = '<script type="module">';
const ms = html.indexOf(modOpen);
const me = html.indexOf("</script>", ms + modOpen.length);
if (ms < 0 || me < 0) throw new Error("找不到 <script type=\"module\"> 块");
const entryJs = html.slice(ms + modOpen.length, me);

const entryPath = path.join(LP_DIR, "src", "_entry-lowpoly.js");
fs.writeFileSync(entryPath, entryJs, "utf8");

const srcOutHtml = path.join(LP_DIR, "src", "src-lowpoly-generated.html");
fs.writeFileSync(srcOutHtml, html, "utf8"); // 补丁后源码留档（便于审计 diff）

const esbuildRes = buildSync({
  entryPoints: [entryPath],
  bundle: true,
  format: "iife",
  platform: "browser",
  minify: true,
  target: ["es2020"],
  write: false,
  logLevel: "warning",
  absWorkingDir: BUILD_DIR,
  nodePaths: [path.join(BUILD_DIR, "node_modules")]
});
const bundleCode = esbuildRes.outputFiles[0].text
  .replace(/<\/script/gi, "<\\/script")
  .replace(/<!--/g, "<\\!--");

// 从 HTML 中删除 importmap 和 module 块、删除 15 秒外链报错定时器脚本
replaceSpanInclusive('<script type="importmap">', "</script>", "", "importmap");
replaceSpanInclusive(modOpen, "</script>", `<script>\n${bundleCode}\n</script>`, "module-bundle");
if (html.includes("<script>setTimeout(function(){")) replaceSpanInclusive("<script>setTimeout(function(){", "</script>", "", "vendor-timeout");

if (html.includes("https://cdn.jsdelivr.net") || html.includes("miaoda.feishu.cn")) {
  throw new Error("单文件产物中仍包含外部 CDN/字体 URL 引用");
}

fs.writeFileSync(outFile, html, "utf8");

// 构建报告
const tBuild = new Date().toISOString();
const man = JSON.parse(fs.readFileSync(path.join(LP_DIR, "assets_out", "asset-manifest.json"), "utf8"));
const report = {
  builtAt: tBuild,
  outFile,
  srcOutHtml,
  srcTemplate: SRC_HTML,
  srcTemplateBytes: origLen,
  patchedModuleBytes: entryJs.length,
  bundleJsBytes: Buffer.byteLength(bundleCode, "utf8"),
  htmlBytes: Buffer.byteLength(html, "utf8"),
  htmlMB: +(Buffer.byteLength(html, "utf8") / 1048576).toFixed(3),
  htmlGzipKB: Math.round(zlib.gzipSync(Buffer.from(html, "utf8")).length / 1024),
  assetContainer: { rawBytes: man.rawBytes, deflatedBytes: man.deflatedBytes, models: man.counts },
  allAssetsInlined: true,
  externalScriptOrLinkLeft: /<script[^>]+src=|<link[^>]+href=["']http/i.test(html)
};
fs.writeFileSync(path.join(LP_DIR, "build-report.json"), JSON.stringify(report, null, 2), "utf8");
console.log("[LP-BUILD] OK ->", outFile);
console.log(`[LP-BUILD] 单文件 HTML = ${report.htmlBytes} B (${report.htmlMB} MiB), gzip 估算 = ${report.htmlGzipKB} KB, 外部 script/link = ${report.externalScriptOrLinkLeft}`);



