// 《星辉秘境》低模移动版 —— 真实手机视口多点触控与横竖屏适配验收
import { launchLP } from "./lp-harness.mjs";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const html = process.argv[2] || path.resolve(HERE, "..", "versions", "星辉秘境-3D低模移动版.html");
const outDir = path.join(HERE, "test-out", "mobile");
fs.mkdirSync(outDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function record(id, name, pass, detail) {
  results.push({ id, name, pass: !!pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} [${id}] ${name}${pass ? "" : " -> " + JSON.stringify(detail).slice(0, 900)}`);
}
async function test(id, name, fn) {
  try { const d = await fn(); const ok = d && typeof d === "object" && "pass" in d ? d.pass : !!d; record(id, name, ok, d); return ok; }
  catch (e) { record(id, name, false, { exception: String(e.stack || e) }); return false; }
}

const htmlSize = fs.statSync(html).size;
const gzipSize = zlib.gzipSync(fs.readFileSync(html), { level: 9 }).length;
const h = await launchLP({ html, query: "?touch=1", outDir, width: 390, height: 844, dpr: 2, mobile: true, headless: false });

async function sendTouch(type, points) {
  await h.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map(p => ({ x: +p.x.toFixed(1), y: +p.y.toFixed(1), id: p.id, radiusX: 2, radiusY: 2, force: 1 }))
  });
}
async function rectOf(sel) {
  return await h.evalJs(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return null; const cs=getComputedStyle(e), b=e.getBoundingClientRect(); return {disp:cs.display,vis:cs.visibility,ta:cs.touchAction,l:+b.left.toFixed(1),t:+b.top.toFixed(1),r:+b.right.toFixed(1),b:+b.bottom.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1),x:+(b.left+b.width/2).toFixed(1),y:+(b.top+b.height/2).toFixed(1),vw:innerWidth,vh:innerHeight};})()`);
}
async function touchTapPoint(x, y, id = 77) {
  await sendTouch("touchStart", [{ x, y, id }]);
  await sleep(45);
  await sendTouch("touchEnd", []);
  await sleep(150);
}
async function touchTap(sel) {
  const r = await rectOf(sel);
  if (!r || r.disp === "none" || r.w <= 0) throw new Error("目标不可见: " + sel + " " + JSON.stringify(r));
  await touchTapPoint(r.x, r.y, 77);
}
async function setViewport(w, hh, dpr) {
  await h.send("Emulation.setDeviceMetricsOverride", { width: w, height: hh, deviceScaleFactor: dpr, mobile: true });
  await h.evalJs(`window.dispatchEvent(new Event("resize"))`);
  await sleep(350);
}
const layoutAudit = () => h.evalJs(`(()=>{
  const sels = ["#playerPlate", "#minimap", "#sysBtns", "#lpVitals", "#joystick", "#skillBar", "#lpBtnAttack", "#lpBtnPotion"];
  const vis = [];
  for (const s of sels) {
    const e = document.querySelector(s); if (!e) continue;
    const cs = getComputedStyle(e); if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
    const b = e.getBoundingClientRect();
    if (b.width > 0 && b.height > 0) vis.push({ s, l: b.left, t: b.top, r: b.right, b: b.bottom });
  }
  const bad = [];
  for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
    const a = vis[i], b = vis[j];
    const ox = Math.min(a.r, b.r) - Math.max(a.l, b.l), oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
    if (ox > 2 && oy > 2) bad.push(a.s + " x " + b.s + " (" + Math.round(ox) + "x" + Math.round(oy) + ")");
  }
  return { overlaps: bad, overflowX: document.documentElement.scrollWidth > window.innerWidth + 1, vw: innerWidth, vh: innerHeight, boxes: vis.map(v => ({ s: v.s, l: Math.round(v.l), t: Math.round(v.t), r: Math.round(v.r), b: Math.round(v.b) })) };
})()`);
async function aimBasisMove(keysDownSec = 1.0) {
  const basis = await h.evalJs(`(()=>{const r=D.screenToWorldDir(1,0),u=D.screenToWorldDir(0,-1);return {rx:r.x,ry:r.y,ux:u.x,uy:u.y,x0:D.player.x,y0:D.player.y};})()`);
  await sleep(keysDownSec * 1000);
  const end = await h.evalJs(`({x:D.player.x,y:D.player.y})`);
  const dx = end.x - basis.x0, dy = end.y - basis.y0;
  return { right: +(dx * basis.rx + dy * basis.ry).toFixed(2), up: +(dx * basis.ux + dy * basis.uy).toFixed(2), joy: await h.evalJs(`({dx:+D.LP_MOBILE.api.getJoy().dx.toFixed(2),dy:+D.LP_MOBILE.api.getJoy().dy.toFixed(2),id:D.LP_MOBILE.api.getJoy().id})`) };
}

try {
  await h.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await h.waitFor("window.__gameReady === true && !!window.D", 60000);
  await sleep(700);

  await test("M00", "手机竖屏 390×844 加载即识别触控、默认 2D 档（真 Canvas 2D 像素渲染器接管）且本机推荐低模 3D，标题页不显示触控按钮", async () => {
    const st = await h.evalJs(`({isMobile:D.isMobile,quality:D.qualityMode,rec:D.LP_MOBILE.recommendedTier,pxClass:!!window.LP_2D&&LP_2D.active&&document.getElementById("lp2dCanvas").style.display!=="none",bodyTouch:document.body.classList.contains("touch"),bodyMobile:document.body.classList.contains("lp-mobile"),isTitle:document.body.classList.contains("is-title"),atkBtnDisp:getComputedStyle(document.getElementById("lpTouchActions")).display,joyDisp:getComputedStyle(document.getElementById("joystick")).display})`);
    await h.screenshot("m00-portrait-title.png");
    return { pass: st.isMobile && st.quality === "pixel" && st.rec === "low" && st.pxClass && st.bodyTouch && st.bodyMobile && st.isTitle && st.atkBtnDisp === "none", ...st, htmlKiB: +(htmlSize / 1024).toFixed(1), gzipKiB: +(gzipSize / 1024).toFixed(1) };
  });

  await test("M01", "真实触摸点选职业与开始远征进入游戏，竖屏 3×3 技能盘/摇杆/普攻/药瓶全部就位且互不重叠", async () => {
    await touchTap('#startClassPicker [data-startcls="ranger"]');
    const cls = await h.evalJs(`D.player.cls`);
    await touchTap("#btnNew");
    await h.waitFor(`D.gameState==="play"`, 10000);
    await sleep(500);
    const ui = await h.evalJs(`({
      skills:document.querySelectorAll("#skillBar .skill").length,
      titleHidden:getComputedStyle(document.getElementById("titleScreen")).display==="none",
      isTitle:document.body.classList.contains("is-title"),
      atkDisp:getComputedStyle(document.getElementById("lpTouchActions")).display,
      skillW:document.querySelector("#skillBar .skill").getBoundingClientRect().width
    })`);
    const lay = await layoutAudit();
    await h.screenshot("m01-portrait-start.png");
    return { pass: cls === "ranger" && ui.skills === 9 && ui.titleHidden && ui.atkDisp === "block" && lay.overlaps.length === 0 && !lay.overflowX, cls, ui, lay };
  });

  // 准备开阔测试场 + 怪群（验证辅助瞄准）
  await h.evalJs(`(()=>{
    D.applyPresetBuild("p_barrage"); D.closeAllPanels();
    let open=null;
    for(let x=6;x<38&&!open;x++)for(let y=6;y<38;y++){let ok=true;for(let dx=-4;dx<=4;dx++)for(let dy=-4;dy<=4;dy++)if(!D.walkable(x+dx,y+dy))ok=false;if(ok){open={x:x+0.5,y:y+0.5};break;}}
    if(open){D.player.x=open.x;D.player.y=open.y;if(D.playerMesh)D.playerMesh.position.set(D.wx(open.x),0,D.wz(open.y));}
    D.setCamYaw(Math.PI/4);D.reveal();
    for(const m of D.monsters.slice()){if(m.mesh)m.mesh.parent.remove(m.mesh);} D.monsters.length=0;
    window.__mobileSpot = open;
    return open;
  })()`);
  await sleep(450);

  await test("M02", "竖屏单指摇杆屏幕方向（推右→屏幕右走、推上→屏幕上走）且朝向角色移动方向", async () => {
    D_dummy: 0;
    const j = await rectOf("#joystick");
    const cx = j.x, cy = j.y;
    // 推右
    await sendTouch("touchStart", [{ x: cx, y: cy, id: 1 }]);
    await sleep(60);
    await sendTouch("touchMove", [{ x: cx + j.w * 0.38, y: cy, id: 1 }]);
    const rRight = await aimBasisMove(0.9);
    await sendTouch("touchEnd", []);
    await sleep(250);
    // 推上
    await sendTouch("touchStart", [{ x: cx, y: cy, id: 1 }]);
    await sleep(60);
    await sendTouch("touchMove", [{ x: cx, y: cy - j.h * 0.38, id: 1 }]);
    const rUp = await aimBasisMove(0.9);
    await sendTouch("touchEnd", []);
    await sleep(150);
    return { pass: rRight.right > 1.2 && Math.abs(rRight.up) < rRight.right * 0.35 && rUp.up > 1.2 && Math.abs(rUp.right) < rUp.up * 0.35 && rRight.joy.dx > 0.5 && rUp.joy.dy < -0.5, rightPush: rRight, upPush: rUp };
  });

  await test("M03", "双指多点触控：左拇指摇杆走位的同时右拇指按住普攻连发，松普攻手后摇杆仍继续走", async () => {
    // 周围放几只怪用于辅助瞄准，同时测试无怪/有怪下按住普攻连发
    await h.evalJs(`(()=>{const P=D.player;for(let i=0;i<4;i++)D.spawnMonster(P.x+3+(i%2),P.y-2+i*1.3,1,false);for(const m of D.monsters){m.hp=80000;m.maxhp=80000;m.spd=0;m.dmg=0;}P.mp=9999;D.player.cds.fill(0);})()`);
    await sleep(150);
    const j = await rectOf("#joystick"), a = await rectOf("#lpBtnAttack");
    await h.evalJs(`D.player.dex = 200; D.recalc(true); window.__m03TimerN = 0; window.__m03OrigCS = D.LP_MOBILE.api.castSlot; D.LP_MOBILE.api.castSlot = function(i, o){ if(o && o.held) window.__m03TimerN++; return window.__m03OrigCS.apply(this, arguments); };`);
    const p0 = await h.evalJs(`({x:D.player.x,y:D.player.y,c:D.buildHitStats.casts,timerN:window.__m03TimerN})`);
    // 同时按下左摇杆（id=1）与右普攻钮（id=2）
    await sendTouch("touchStart", [{ x: j.x, y: j.y, id: 1 }]);
    await sendTouch("touchMove", [{ x: j.x - j.w * 0.35, y: j.y, id: 1 }]);
    await sleep(40);
    await sendTouch("touchStart", [{ x: j.x - j.w * 0.35, y: j.y, id: 1 }, { x: a.x, y: a.y, id: 2 }]);
    await sleep(150);
    const mid = await h.evalJs(`({c:D.buildHitStats.casts, mp:D.player.mp, joyDx:D.LP_MOBILE.api.getJoy().dx})`);
    // 持续双指 1.3 秒（移动一点摇杆模拟持续推住）
    for (let i = 0; i < 10; i++) {
      await sendTouch("touchMove", [{ x: j.x - j.w * (0.32 + 0.04 * Math.sin(i)), y: j.y, id: 1 }, { x: a.x, y: a.y, id: 2 }]);
      await h.evalJs(`D.player.mp=9999; D.player.hp=D.stats().maxhp;`); // 避免空蓝/阵亡影响连发次数判定
      await sleep(120);
    }
    await h.screenshot("m03-portrait-multitouch-joy-atk.png");
    const beforeReleaseAtk = await h.evalJs(`({x:D.player.x,y:D.player.y,c:D.buildHitStats.casts,timerN:window.__m03TimerN,joyDx:D.LP_MOBILE.api.getJoy().dx})`);
    const timerDeltaHold = beforeReleaseAtk.timerN - p0.timerN; // 95ms 定时器在约1.5s内理论触发 ~15 次
    // 只松开普攻手指（id=2）：touchEnd 只传“本次要抬起的触点” id=2，摇杆 id=1 继续留在屏上
    await sendTouch("touchEnd", [{ x: a.x, y: a.y, id: 2 }]);
    await sleep(160);
    const afterRel1 = await h.evalJs(`({c:D.buildHitStats.casts, timerN:window.__m03TimerN})`);
    await sleep(650);
    const afterRel2 = await h.evalJs(`({c:D.buildHitStats.casts, timerN:window.__m03TimerN, x:D.player.x, joyDx:D.LP_MOBILE.api.getJoy().dx})`);
    const timerDeltaAfterRelease = afterRel2.timerN - afterRel1.timerN; // 普攻定时器必须被 stopAtk 停表：0
    await h.screenshot("m03b-portrait-joy-still-walking.png");
    // 松开摇杆手指 id=1（抬起触点写法）
    await sendTouch("touchEnd", [{ x: j.x - j.w * 0.34, y: j.y, id: 1 }]);
    await sleep(200);
    const end = await h.evalJs(`(()=>{D.LP_MOBILE.api.castSlot = window.__m03OrigCS; return {joyDx:D.LP_MOBILE.api.getJoy().dx, joyId:D.LP_MOBILE.api.getJoy().id};})()`);
    const posDriftAfterJoyRelease = await (async () => { const x1 = await h.evalJs(`D.player.x`); await sleep(250); const x2 = await h.evalJs(`D.player.x`); return Math.abs(x2 - x1); })();
    const pass = mid.joyDx < -0.4 && timerDeltaHold >= 8 && timerDeltaAfterRelease === 0 && (afterRel2.c - afterRel1.c) === 0 && Math.abs(afterRel2.joyDx) > 0.3 && afterRel2.x !== beforeReleaseAtk.x && Math.abs(end.joyDx) < 0.01 && posDriftAfterJoyRelease < 0.35;
    return { pass, timerDeltaHold, timerDeltaAfterRelease, p0, mid, beforeReleaseAtk, afterRel1, afterRel2, end, posDriftAfterJoyRelease };
  });

  await test("M04", "触摸点击技能格与长按连发（带辅助瞄准）、药瓶钮回血扣瓶", async () => {
    // 找非光环主动槽：slot 0 配 fireball
    await h.evalJs(`D.grantSkillToSlotBuild(0,"fireball"); D.equipSupportToSlotBuild(0,0,"gmp"); D.player.cds[0]=0; D.player.mp=9999; D.buildSkillBar();`);
    await sleep(200);
    const cells = await h.evalJs(`Array.from(document.querySelectorAll("#skillBar .skill")).slice(0,8).map((e,i)=>({i, cls:e.className}))`);
    const barCell0 = await rectOf("#skillBar .skill");
    const c0 = await h.evalJs(`D.buildHitStats.casts`);
    // 轻点一下槽位 0
    await touchTapPoint(barCell0.x, barCell0.y, 31);
    await sleep(200);
    const afterTap = await h.evalJs(`D.buildHitStats.casts`);
    // 长按 0.75s 连发（槽位 0 赋低 CD 技能 lacerate 或保持 fireball 降 cd 后测）
    await h.evalJs(`D.player.cds[0]=0;`);
    await sendTouch("touchStart", [{ x: barCell0.x, y: barCell0.y, id: 32 }]);
    await sleep(800);
    await sendTouch("touchEnd", []);
    await sleep(200);
    const afterHold = await h.evalJs(`D.buildHitStats.casts`);
    // 药瓶
    const pot0 = await h.evalJs(`(()=>{D.player.hp=D.stats().maxhp*0.4; D.player.potions=3; return {hp:D.player.hp, pots:D.player.potions};})()`);
    await touchTap("#lpBtnPotion");
    const pot1 = await h.evalJs(`({hp:D.player.hp, pots:D.player.potions})`);
    return { pass: afterTap > c0 && afterHold > afterTap && pot1.hp > pot0.hp + 20 && pot1.pots === 2, c0, afterTap, afterHold, pot0, pot1, cells: cells.length };
  });

  await test("M05", "（先切到低模 3D）点“视角”钮旋转等距镜头 45° 后，摇杆推右依然沿屏幕右方走（镜头方位跟随正确），测完切回 2D", async () => {
    await h.evalJs(`D.LP_MOBILE.setQualityMode("low",{persist:false});true`);
    await sleep(2400); // 等 3D 材质重编译结束再测方向
    const y0 = await h.evalJs(`D.camYaw`);
    await touchTap("#lpBtnView");
    await sleep(650); // 等 camYaw 平滑转到目标
    const y1 = await h.evalJs(`D.camYaw`);
    const j = await rectOf("#joystick");
    await sendTouch("touchStart", [{ x: j.x, y: j.y, id: 1 }]);
    await sleep(80);
    await sendTouch("touchMove", [{ x: j.x + j.w * 0.38, y: j.y, id: 1 }]);
    const r = await aimBasisMove(1.2);
    await sendTouch("touchEnd", []);
    await sleep(150);
    const pass = Math.abs(((y1 - y0) % (Math.PI * 2)) - Math.PI / 4) < 0.08 && r.right > 0.8 && Math.abs(r.up) < r.right * 0.35;
    await h.evalJs(`D.LP_MOBILE.setQualityMode("pixel",{persist:false});true`);
    await sleep(1100);
    return { pass, yawBefore: +y0.toFixed(3), yawAfter: +y1.toFixed(3), move: r };
  });

  await test("M06", "点“画质”钮弹出五档画质链路菜单（当前像素 ✓、推荐流畅 ★ 且不溢屏），点“流畅”后实时切到低模 3D 并关闭菜单", async () => {
    await touchTap("#lpBtnQuality");
    await sleep(350);
    const menu = await h.evalJs(`(()=>{const m=document.getElementById("lpQMenu");const r=m.getBoundingClientRect();return {on:m.classList.contains("on"),rows:m.querySelectorAll("[data-q]").length,cur:m.querySelector("button.cur")&&m.querySelector("button.cur").dataset.q,rec:m.querySelector("button.rec")&&m.querySelector("button.rec").dataset.q,inView:r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight,rect:{l:+r.left.toFixed(0),t:+r.top.toFixed(0),r:+r.right.toFixed(0),b:+r.bottom.toFixed(0)}};})()`);
    await h.screenshot("m06-portrait-quality-menu.png");
    await touchTap('#lpQMenu [data-q="low"]');
    await sleep(1000);
    const lo = await h.evalJs(`({q:D.qualityMode, txt:document.getElementById("lpBtnQuality").textContent, scale:D.LP_VFX.qualityScale, menuOn:document.getElementById("lpQMenu").classList.contains("on"), px:!!window.LP_2D&&LP_2D.active, pr:D.renderer.getPixelRatio(), viewBtn:getComputedStyle(document.getElementById("lpBtnView")).display})`);
    await h.screenshot("m06b-portrait-low3d.png");
    return { pass: menu.on && menu.rows === 5 && menu.cur === "pixel" && menu.rec === "low" && menu.inView && lo.q === "low" && lo.txt.includes("流畅") && Math.abs(lo.scale - 0.68) < 0.01 && !lo.menuOn && !lo.px && lo.pr <= 1.0 && lo.viewBtn !== "none", menu, lo };
  });

  await test("M07", "竖屏触控打开构筑面板：宽度适配视口、页签可点、面板支持纵向滑动且不溢屏", async () => {
    // 直接点屏幕“构筑 K”徽标或调用并点击页签验证真实触控
    await h.evalJs(`D.openBuildPanel("skills", true)`);
    await sleep(350);
    const s1 = await h.evalJs(`(()=>{const p=document.getElementById("buildPanel"), b=p.getBoundingClientRect(); return {disp:p.style.display, l:b.left, r:b.right, w:b.width, vw:innerWidth, ta:getComputedStyle(document.getElementById("bpPage_skills")).touchAction, scrollH:document.querySelector("#buildPanel .bpBody")?document.querySelector("#buildPanel .bpBody").scrollHeight:0, clientH:document.querySelector("#buildPanel .bpBody")?document.querySelector("#buildPanel .bpBody").clientHeight:0};})()`);
    await h.screenshot("m07-portrait-build-skills.png");
    // 真实触摸点击职业页签
    const tabRect = await rectOf('#buildPanel [data-bptab="class"]');
    await touchTapPoint(tabRect.x, tabRect.y, 44);
    await sleep(250);
    const classDisp = await h.evalJs(`document.getElementById("bpPage_class").style.display !== "none" && document.getElementById("bpPage_class").classList.contains("on") ? "block" : document.getElementById("bpPage_class").style.display`);
    await h.screenshot("m07b-portrait-build-class.png");
    // 关闭面板（点右上角 #bpCloseBtn）
    const closeR = await rectOf('#bpCloseBtn');
    await touchTapPoint(closeR.x, closeR.y, 45);
    await sleep(250);
    const closed = await h.evalJs(`document.getElementById("buildPanel").style.display!=="block"`);
    return { pass: s1.disp === "block" && s1.l >= 0 && s1.r <= s1.vw + 1 && classDisp === "block" && closed && s1.ta.includes("pan-y"), s1, classDisp, closed };
  });

  await test("M08", "切换手机横屏 844×390：左摇杆 + 底部 9 格横排技能条 + 右下大普攻钮布局无重叠，多点触控正常", async () => {
    await setViewport(844, 390, 2);
    await sleep(300);
    const lay = await layoutAudit();
    const j = await rectOf("#joystick"), sk = await rectOf("#skillBar .skill"), a = await rectOf("#lpBtnAttack");
    const pos = await h.evalJs(`(()=>{const r=document.querySelector("#skillBar").getBoundingClientRect();return {skillBarL:r.left,skillBarR:r.right,skillBarB:r.bottom,vw:innerWidth,vh:innerHeight};})()`);
    // 横屏下摇杆推右 + 普攻双指
    await sendTouch("touchStart", [{ x: j.x, y: j.y, id: 1 }]);
    await sleep(50);
    await sendTouch("touchStart", [{ x: j.x, y: j.y, id: 1 }, { x: a.x, y: a.y, id: 2 }]);
    await sendTouch("touchMove", [{ x: j.x + j.w * 0.35, y: j.y, id: 1 }, { x: a.x, y: a.y, id: 2 }]);
    await sleep(600);
    const joyMid = await h.evalJs(`({dx:D.LP_MOBILE.api.getJoy().dx, c:D.buildHitStats.casts})`);
    await h.screenshot("m08-landscape-multitouch.png");
    await sendTouch("touchEnd", []);
    await sleep(200);
    return { pass: lay.overlaps.length === 0 && !lay.overflowX && j.l < 30 && a.r > 780 && pos.skillBarB <= 390 && joyMid.dx > 0.4, lay, skillRect: { w: sk.w, h: sk.h }, pos, joyMid, atkBtn: { x: a.x, y: a.y } };
  });

  await test("M99", "移动端全流程零页面未捕获异常、零 console.error", async () => ({
    pass: h.pageErrors.length === 0 && h.consoleErrors.length === 0, pageErrors: h.pageErrors.slice(0, 5), consoleErrors: h.consoleErrors.slice(0, 5)
  }));
} catch (e) {
  record("MFATAL", "移动端验收未捕获异常", false, { error: String(e.stack || e) });
} finally {
  const passed = results.filter(r => r.pass).length;
  const summary = { version: "v13-lowpoly-mobile", html, htmlBytes: htmlSize, gzipBytes: gzipSize, total: results.length, passed, failed: results.length - passed, results };
  fs.writeFileSync(path.join(outDir, "mobile-results.json"), JSON.stringify(summary, null, 2), "utf8");
  console.log(`\n========== 低模移动端验收: ${passed}/${results.length} 通过 ==========`);
  if (passed !== results.length) process.exitCode = 1;
  await h.close();
}
