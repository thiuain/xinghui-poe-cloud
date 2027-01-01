// 《星辉秘境》2D 渲染档专项：真 Canvas 2D 像素俯视与 3D 低模共用同一套玩法/UI/存档，运行时切换
// 校验：2D 接管状态、地图烘焙与出帧、点击拾取换算、摇杆方向映射、切换过渡动画、飘字定位、移动端默认 2D、零报错
import { launchLP } from "./lp-harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const html = process.argv[2] || path.resolve(HERE, "..", "versions", "星辉秘境-3D低模移动版.html");
const outDir = path.join(HERE, "test-out", "2d");
fs.mkdirSync(outDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function record(id, name, pass, detail) {
  results.push({ id, name, pass: !!pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} [${id}] ${name}${pass ? "" : " -> " + JSON.stringify(detail).slice(0, 1200)}`);
}
async function test(id, name, fn) {
  try { const d = await fn(); const ok = d && typeof d === "object" && "pass" in d ? d.pass : !!d; record(id, name, ok, d); return ok; }
  catch (e) { record(id, name, false, { exception: String(e.stack || e) }); return false; }
}
const infoJs = `(()=>{const t=D.twoD(),c=document.getElementById("lp2dCanvas");return {q:D.qualityMode,active:t.active,info:t.info(),disp:c&&c.style.display,cls:document.body.classList.contains("lp2d-on"),viewBtn:getComputedStyle(document.getElementById("lpBtnView")).display,glW:D.renderer.domElement.width,trans:document.getElementById("lp2dTrans")&&document.getElementById("lp2dTrans").style.display,txt:document.getElementById("lpBtnQuality").textContent};})()`;

// ======================= 桌面端 =======================
const h = await launchLP({ html, query: "?quality=pixel", outDir, width: 1280, height: 720, dpr: 1, headless: true });
try {
  await h.waitFor("window.__gameReady === true && !!window.D && !!window.LP_2D", 90000);
  await sleep(700);
  await test("T01", "桌面 1280×720 以 2D 档启动：真 2D 渲染器接管、WebGL 缩到 0.5 缓冲、2D 画布可见且整数 3× 放大、视角按钮隐藏", async () => {
    const s = await h.evalJs(infoJs);
    const c = await h.evalJs(`(()=>{const c=document.getElementById("lp2dCanvas");return {w:c.width,h:c.height,cssW:c.getBoundingClientRect().width,cssH:c.getBoundingClientRect().height,pix:getComputedStyle(c).imageRendering};})()`);
    const pass = s.q === "pixel" && s.active && s.disp === "block" && s.cls && s.viewBtn === "none" && s.glW === 640 && c.w === 427 && c.h === 240 && c.cssW === 1281 && c.cssH === 720 && s.txt.includes("2D") && /pixelated|crisp/.test(c.pix);
    await h.screenshot("2d-desktop-title.png");
    return { pass, state: s, canvas: c };
  });
  await h.clickSelector('#startClassPicker [data-startcls="ranger"]');
  await h.clickSelector("#btnNew");
  await h.waitFor(`D.gameState==="play"`, 15000);
  await sleep(1200);
  await test("T02", "2D 出帧：地图按层烘焙（46×46 格 × 20px）、相机吸附玩家、玩家精灵已绘制在画面中心", async () => {
    const r = await h.evalJs(`(()=>{const t=D.twoD(),c=document.getElementById("lp2dCanvas"),g=t.g;let lit=0;for(let y=-8;y<=2;y++)for(let x=-6;x<=6;x++){const d=g.getImageData(t.cw/2+x,t.ch/2+y,1,1).data;if(d[0]+d[1]+d[2]>90)lit++;}return {mapW:t._map&&t._map.width,mapH:t._map&&t._map.height,camOk:Math.abs(t.camX-D.player.x*20)<1&&Math.abs(t.camY-D.player.y*20)<1,lit,pd:!!t._mapGrid};})()`);
    await h.screenshot("2d-desktop-play.png");
    return { pass: r.mapW === 920 && r.mapH === 920 && r.camOk && r.lit >= 12, probe: r };
  });
  await test("T03", "2D 点击拾取：点玩家右侧 3 格 → 玩家向右移动（pickWorld 按像素相机换算正确）", async () => {
    const r = await h.evalJs(`(()=>{const P=D.player,t=D.twoD();let dx=3;for(let k=1;k<=4;k++){if(t.state().grid[Math.floor(P.y)][Math.floor(P.x+k)]===1){dx=k;break;}}const s=t.worldToScreen(P.x+dx,P.y);return {x0:P.x,y0:P.y,sx:s.x,sy:s.y,dx};})()`);
    await h.click(r.sx, r.sy);
    await sleep(1600);
    const x1 = await h.evalJs("D.player.x");
    return { pass: x1 - r.x0 >= r.dx - 0.3, from: r, x1 };
  });
  await test("T04", "2D 方向映射：屏幕向上 = 世界 -y、向右 = 世界 +x（摇杆与 D 钩子两处 screenToWorldDir 都分发到 2D）", async () => {
    const r = await h.evalJs(`({up:D.screenToWorldDir(0,-1),right:D.screenToWorldDir(1,0),down:D.screenToWorldDir(0,1)})`);
    return { pass: r.up.x === 0 && r.up.y === -1 && r.right.x === 1 && r.right.y === 0 && r.down.y === 1, map: r };
  });
  await test("T05", "2D → 3D 实时切换：先出现像素溶解过渡层，中点切换渲染器，结束后过渡层消失、3D 出帧、视角按钮恢复", async () => {
    await h.evalJs(`D.LP_MOBILE.setQualityMode("low",{persist:false});true`);
    await sleep(140);
    const mid = await h.evalJs(infoJs);
    await h.screenshot("2d-transition-mid.png");
    await sleep(1100);
    const s = await h.evalJs(infoJs);
    const gl3d = await h.evalJs(`(()=>{const r=D.renderer;return {w:r.domElement.width,h:r.domElement.height,pr:r.getPixelRatio()};})()`);
    const pass = mid.trans === "block" && mid.active === true && s.active === false && s.disp === "none" && s.trans === "none" && !s.cls && s.viewBtn !== "none" && s.q === "low" && gl3d.w > 900 && gl3d.pr > 0.4;
    await h.screenshot("2d-to-3d.png");
    return { pass, mid, after: s, gl3d };
  });
  await test("T06", "3D → 2D 实时切回（经画质菜单点「2D」）：2D 渲染器重新接管，玩法状态（位置/血量）原样保留", async () => {
    const before = await h.evalJs(`({x:D.player.x,y:D.player.y,hp:D.player.hp})`);
    await h.clickSelector("#lpBtnQuality");
    await sleep(300);
    await h.clickSelector('#lpQMenu [data-q="pixel"]');
    await sleep(1200);
    const s = await h.evalJs(infoJs);
    const after = await h.evalJs(`({x:D.player.x,y:D.player.y,hp:D.player.hp})`);
    const pass = s.active && s.disp === "block" && s.cls && s.viewBtn === "none" && Math.abs(after.x - before.x) < 0.01 && after.hp === before.hp;
    await h.screenshot("2d-desktop-back.png");
    return { pass, state: s, before, after };
  });
  await test("T07", "2D 战斗：身边刷怪后自动攻击造成伤害，飘字按 2D 相机定位在该怪物头顶且落在视口内", async () => {
    await h.evalJs(`(()=>{const P=D.player,t=D.twoD();let dx=1;for(let k=1;k<=3;k++){if(t.state().grid[Math.floor(P.y)][Math.floor(P.x+k)]===1){dx=k;break;}}P.atkT=0;D.spawnMonster(P.x+dx,P.y,1,false);D.poe.basicAttack({x:P.x+dx,y:P.y});return true;})()`);
    await h.waitFor(`D.monsters.some(m=>!m.dead&&m.hp<m.maxhp)`, 10000);
    await sleep(120);
    const r = await h.evalJs(`(()=>{const els=[...document.querySelectorAll('.dmgNum:not(.mobName)')].filter(e=>e.style.display!=="none"&&+e.style.opacity>0.5);const e=els[els.length-1];const m=[...e.style.transform.matchAll(/-?[\\d.]+/g)].map(x=>+x[0]);const t=D.twoD(),P=D.player;const M=D.monsters.filter(x=>!x.dead&&x.hp<x.maxhp).sort((a,b)=>Math.hypot(a.x-P.x,a.y-P.y)-Math.hypot(b.x-P.x,b.y-P.y))[0];const s=M?t.worldToScreen(M.x,M.y,1.9):null;return {n:els.length,tx:m[0],ty:m[1],inView:m[0]>=0&&m[0]<=innerWidth&&m[1]>=0&&m[1]<=innerHeight,mx:s&&s.x,my:s&&s.y,hp:M&&M.hp,maxhp:M&&M.maxhp};})()`);
    await h.screenshot("2d-desktop-combat.png");
    const nearMonster = r.mx != null && Math.abs(r.tx - r.mx) < 160 && Math.abs(r.ty - r.my) < 120;
    return { pass: r.n > 0 && r.inView && nearMonster && r.hp < r.maxhp, probe: r };
  });
  await test("T99", "桌面端 2D/3D 来回切换全程零控制台报错、零页面异常", async () => {
    const errs = [...h.consoleErrors, ...h.pageErrors, ...h.logs.filter(l => l.type === "log-error").map(l => l.text)];
    return { pass: errs.length === 0, errors: errs.slice(0, 8) };
  });
} finally {
  await h.close();
}

// ======================= 移动端 =======================
const m = await launchLP({ html, query: "?touch=1", outDir, width: 390, height: 844, dpr: 3, mobile: true, headless: true });
try {
  await m.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await m.waitFor("window.__gameReady === true && !!window.D && !!window.LP_2D", 90000);
  await sleep(700);
  await test("M01", "手机 390×844 默认 2D 档：2× 原生放大、画质按钮显示「2D」、推荐档仍为流畅(低模 3D)", async () => {
    const s = await m.evalJs(infoJs);
    const c = await m.evalJs(`(()=>{const c=document.getElementById("lp2dCanvas");return {w:c.width,h:c.height};})()`);
    const rec = await m.evalJs("D.LP_MOBILE.recommendedTier");
    await m.screenshot("2d-mobile-title.png");
    return { pass: s.active && s.disp === "block" && s.info.zoom === 2 && c.w === 195 && s.txt.includes("2D") && rec === "low", state: s, canvas: c, rec };
  });
  await m.clickSelector('#startClassPicker [data-startcls="witch"]');
  await m.clickSelector("#btnNew");
  await m.waitFor(`D.gameState==="play"`, 15000);
  await sleep(1500);
  await test("M02", "手机 2D 游戏中：玩家精灵在画面中心、摇杆方向映射正确、HUD 正常显示", async () => {
    const r = await m.evalJs(`(()=>{const t=D.twoD();let lit=0;for(let y=-8;y<=2;y++)for(let x=-6;x<=6;x++){const d=t.g.getImageData(t.cw/2+x,t.ch/2+y,1,1).data;if(d[0]+d[1]+d[2]>90)lit++;}const up=D.screenToWorldDir(0,-1);const hud=getComputedStyle(document.getElementById("hud")).display;return {lit,up,hud};})()`);
    await m.screenshot("2d-mobile-play.png");
    return { pass: r.lit >= 12 && r.up.y === -1 && r.hud !== "none", probe: r };
  });
  await test("M99", "移动端 2D 全程零控制台报错、零页面异常", async () => {
    const errs = [...m.consoleErrors, ...m.pageErrors, ...m.logs.filter(l => l.type === "log-error").map(l => l.text)];
    return { pass: errs.length === 0, errors: errs.slice(0, 8) };
  });
} finally {
  await m.close();
}

fs.writeFileSync(path.join(outDir, "results.json"), JSON.stringify({ time: new Date().toISOString(), html, results }, null, 2));
const okN = results.filter(r => r.pass).length;
console.log(`\n[2D] ${okN}/${results.length} passed -> ${outDir}`);
process.exit(okN === results.length ? 0 : 1);
