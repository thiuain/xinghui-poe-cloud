// 《星辉秘境》低模 3D 版完整验收（移植自 v12 25 项 Build 回归）：PoE 构筑、自由键位、辅助连携、CoC/CWDT、光环、召唤、星盘、传奇、存档兼容。
import { launchLP } from "./lp-harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const html = process.argv[2] || path.join(HERE, "..", "versions", "星辉秘境-3D低模移动版.html");
const outDir = process.env.LP_OUT ? path.resolve(process.env.LP_OUT) : path.join(HERE, "test-out", "build");
if (outDir.replace(/\\/g, "/").includes("render-qa/v12-test")) throw new Error("禁止写入 render-qa/v12-test");
fs.mkdirSync(outDir, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function record(id, name, pass, detail) {
  results.push({ id, name, pass: !!pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} [${id}] ${name}${pass ? "" : " -> " + JSON.stringify(detail)}`);
}
async function test(id, name, fn) {
  try {
    const detail = await fn();
    const ok = detail && typeof detail === "object" && "pass" in detail ? detail.pass : !!detail;
    record(id, name, ok, detail);
    return ok;
  } catch (e) {
    record(id, name, false, { exception: String(e.stack || e) });
    return false;
  }
}

const CLOUD_FUNC = process.platform !== "win32" || process.env.LP_FUNC_MODE === "1";
const h = await launchLP({ html, query: CLOUD_FUNC ? "?quality=low" : "", outDir, width: 1920, height: 1080, dpr: CLOUD_FUNC ? 0.5 : 1, headless: !CLOUD_FUNC, mobile: false });
let gpuRenderer = "";
try {
  await h.waitFor("window.__gameReady===true && !!window.D", 60000, "__gameReady");
  gpuRenderer = await h.evalJs(`(()=>{const gl=D.renderer.getContext();const ext=gl.getExtension("WEBGL_debug_renderer_info");return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);})()`);
  await test("T00", "首屏加载完成且 rAF 心跳健康（防遮挡节流熔断）", async () => {
    const raf = await h.rafCount(500);
    if (!CLOUD_FUNC && raf < 12) throw new Error(`rAF 心跳过低（0.5s 仅 ${raf} 帧）`);
    return { pass: CLOUD_FUNC ? (raf >= 1 && !!gpuRenderer) : (raf >= 15), rafIn500ms: raf, cloudFuncMode: CLOUD_FUNC, gpu: gpuRenderer };
  });

  await h.screenshot("00-title-class-picker.png");

  // 注入通用竞技场辅助函数
  await h.evalJs(`window.__ta = {
    clearMonsters() {
      for (const m of D.monsters.slice()) { if (m.mesh && m.mesh.parent) m.mesh.parent.remove(m.mesh); }
      D.monsters.length = 0;
      if (D.player) { D.player.path = []; D.player.target = null; D.player.moving = false; }
      D.resetArenaBuild();
    },
    spawnDummy(ox, oy, hp = 300000) {
      const P = D.player;
      let bestX = null, bestY = null;
      const cx = P.x + ox, cy = P.y + oy;
      outer:
      for (let r = 0; r <= 5; r += 0.5) {
        for (let a = 0; a < 32; a++) {
          const x = cx + Math.cos(a * Math.PI / 16) * r, y = cy + Math.sin(a * Math.PI / 16) * r;
          if (D.walkable(Math.floor(x), Math.floor(y))) { bestX = x; bestY = y; break outer; }
        }
      }
      if (bestX === null) return null;
      const n0 = D.monsters.length;
      D.spawnMonster(bestX, bestY, 1, false);
      if (D.monsters.length === n0) return null;
      const m = D.monsters[D.monsters.length - 1];
      m.x = bestX; m.y = bestY; m.hp = hp; m.maxhp = hp; m.spd = 0; m.dmg = 0; m.atkCd = 9999; m.dotList = [];
      return m;
    },
    canvasPoint(dx, dy) {
      const P = D.player;
      for (let rr = 0; rr <= 3.2; rr += 0.5) {
        for (let a = 0; a < 16; a++) {
          const ang = Math.atan2(dy, dx) + (rr > 0 ? (a % 2 ? -1 : 1) * Math.ceil(a / 2) * 0.22 : 0);
          const wx = P.x + Math.cos(ang) * Math.max(0.8, Math.hypot(dx, dy) + (rr - 1) * 0.4), wy = P.y + Math.sin(ang) * Math.max(0.8, Math.hypot(dx, dy) + (rr - 1) * 0.4);
          if (!D.walkable(Math.floor(wx), Math.floor(wy))) continue;
          const p = D.worldToScreen(wx, wy, 0);
          const el = document.elementFromPoint(Math.round(p.x), Math.round(p.y));
          if (el && (el.tagName === "CANVAS")) return { sx: Math.round(p.x), sy: Math.round(p.y), wx, wy };
        }
      }
      // 退化兜底：返回距离较近的可走点（不检查遮挡）
      const p = D.worldToScreen(P.x + dx, P.y + dy, 0);
      return { sx: Math.round(p.x), sy: Math.round(p.y), wx: P.x + dx, wy: P.y + dy, fallback: true };
    },
    closeAllPanels() {
      for (const id of ["buildPanel","invPanel","charPanel","tooltip","buildTip"]) {
        const e = document.getElementById(id); if (e) e.style.display = "none";
      }
      if (D.rebindCapture) D.stopRebindCapture();
    },
    healFull() {
      D.player.dead = false; D.recalc(true); D.player.shield = D.stats().es; D.player.esDelay = 0;
      const ds = document.getElementById("deathScreen"); if (ds) ds.style.display = "none";
    },
    gotoOpenSpot() {
      let best = null;
      for (let x = 4; x < 42 && !best; x++) for (let y = 4; y < 42; y++) {
        let ok = D.walkable(x, y);
        for (let dx = -3; dx <= 3 && ok; dx++) for (let dy = -3; dy <= 3; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) <= 2 || (Math.abs(dx) <= 3 && dy === 0) || (Math.abs(dy) <= 3 && dx === 0)) {
            if (!D.walkable(x + dx, y + dy)) { ok = false; break; }
          }
        }
        if (ok) { best = { cx: x + 0.5, cy: y + 0.5 }; break; }
      }
      if (!best) return null;
      const P = D.player;
      P.x = best.cx; P.y = best.cy; P.path = []; P.target = null; P.moving = false; P.kx = 0; P.ky = 0;
      if (D.playerMesh) D.playerMesh.position.set(D.wx(P.x), 0, D.wz(P.y));
      D.setCamYaw(Math.PI / 4);
      D.reveal();
      return best;
    }
  }; true`);

  // ---------------- A. 标题职业选择、进入游戏、面板 UI ----------------
  await test("T01", "标题页含 6 职业选择卡且真实鼠标点选刺客生效", async () => {
    const n = await h.evalJs(`document.querySelectorAll('#startClassPicker [data-startcls]').length`);
    await h.clickSelector('#startClassPicker [data-startcls="assassin"]');
    await sleep(120);
    const cls = await h.evalJs(`D.player.cls`);
    return { pass: n === 6 && cls === "assassin", cards: n, selectedAfterClick: cls };
  });

  await test("T02", "真实点击“开始远征”进入游戏，HUD 9 格技能栏与构筑入口就位", async () => {
    await h.clickSelector("#btnNew");
    await h.waitFor('D.gameState==="play"', 15000);
    await sleep(300);
    const st = await h.evalJs(`({
      skills:document.querySelectorAll('#skillBar .skill').length,
      btnBuild:!!document.getElementById('btnBuild'),
      clsName:document.getElementById('pClassNm').textContent,
      titleHidden:document.getElementById('titleScreen').style.display==='none',
      ver:document.getElementById('verBadge').textContent
    })`);
    return { pass: st.skills === 9 && st.btnBuild && st.titleHidden && (st.ver.includes("v13") || st.ver.includes("v12")), ...st };
  });

  await test("T03", "真实按 K 打开构筑面板，三页正文非空并切换正常（截图）", async () => {
    await h.key("k", "KeyK");
    await sleep(200);
    const s1 = await h.evalJs(`({
      open:document.getElementById('buildPanel').style.display==='block',
      lenSkills:document.getElementById('bpPage_skills').innerHTML.length,
      lenText:document.getElementById('bpPage_skills').innerText.length,
      slotCards:document.querySelectorAll('#bpPage_skills [data-slotcard]').length
    })`);
    await h.screenshot("01-skills-panel.png");
    await h.clickSelector('#buildPanel [data-bptab="binds"]');
    await sleep(150);
    const s2 = await h.evalJs(`({
      disp:document.getElementById('bpPage_binds').style.display,
      len:document.getElementById('bpPage_binds').innerText.length,
      quickBtns:document.querySelectorAll('#bpPage_binds [data-act="quickmouse"]').length
    })`);
    await h.screenshot("02-binds-panel.png");
    await h.clickSelector('#buildPanel [data-bptab="class"]');
    await sleep(150);
    const s3 = await h.evalJs(`({
      len:document.getElementById('bpPage_class').innerText.length,
      presets:document.querySelectorAll('#bpPage_class [data-preset]').length,
      tnodes:document.querySelectorAll('#talentSvg [data-tal]').length
    })`);
    await h.screenshot("03-class-panel-top.png");
    // 滚动星图区域到视野中截图
    await h.evalJs(`(()=>{const pg=document.getElementById('bpPage_class');const svg=document.getElementById('talentSvg');if(svg)pg.scrollTop=Math.max(0,svg.getBoundingClientRect().top - pg.getBoundingClientRect().top + pg.scrollTop - 40);return true;})()`);
    await sleep(150);
    await h.screenshot("03b-talent-starmap.png");
    // 同时检查标题页星图无遮挡横向溢出
    const fit = await h.evalJs(`(()=>{const bp=document.getElementById('buildPanel').getBoundingClientRect();const body=document.querySelector('#buildPanel .bpBody').getBoundingClientRect();return {bpH:Math.round(bp.height), bodyH:Math.round(body.height)};})()`);
    await h.key("Escape", "Escape");
    await sleep(150);
    const closed = await h.evalJs(`document.getElementById('buildPanel').style.display!=='block'`);
    return { pass: s1.open && s1.lenText > 300 && s1.slotCards === 8 && s2.disp === "block" && s2.len > 200 && s2.quickBtns >= 20 && s3.presets === 6 && s3.tnodes === 64 && closed && fit.bodyH > 500, s1, s2, s3, fit, closedAfterEsc: closed };
  });

  // ---------------- B. 自由键位与真实鼠标左/中/右键绑定 ----------------
  await test("T04", "系统保留键不可占用（WASD/I/C/K/Esc）且改键接口拒绝", async () => {
    const r = await h.evalJs(`(()=>{
      const codes=["KeyW","KeyA","KeyS","KeyD","KeyI","KeyC","KeyK","Escape","F2"];
      const out=[];
      for(const c of codes){const res=D.rebindInput(c,0);out.push({c,ok:res.ok,msg:res.msg});}
      return {allRejected:out.every(x=>!x.ok), out:out.slice(0,3), binds:D.binds};
    })()`);
    return { pass: r.allRejected && !Object.values(r.binds).includes("undefined"), ...r };
  });

  await test("T05", "改键捕获 UI 全流程：点改绑→按 W 被拒并提示→按 Esc 取消→再改绑 KeyV 成功", async () => {
    await h.key("k", "KeyK"); await sleep(150);
    // PoE 装备孔驱动：空槽不可改绑，先给 3 号槽装一颗技能石
    await h.evalJs(`D.grantSkillToSlotBuild(3,"cleave");`);
    await h.clickSelector('#buildPanel [data-bptab="binds"]'); await sleep(150);
    await h.clickSelector('#bpPage_binds [data-act="rebind"][data-target="3"]'); await sleep(150);
    const cap1 = await h.evalJs(`({active:!!D.rebindCapture, overlay:getComputedStyle(document.getElementById('rebindOverlay')).display!=='none'})`);
    await h.key("w", "KeyW"); await sleep(120);
    const afterW = await h.evalJs(`({stillActive:!!D.rebindCapture, err:document.getElementById('rebindErr').textContent.trim(), wUnbound:!('KeyW' in D.binds)})`);
    await h.key("Escape", "Escape"); await sleep(150);
    const afterEsc = await h.evalJs(`({active:!!D.rebindCapture, overlay:getComputedStyle(document.getElementById('rebindOverlay')).display!=='none'})`);
    // 再改绑 KeyV（先确保 KeyV 未占 3 号槽）
    await h.clickSelector('#bpPage_binds [data-act="rebind"][data-target="3"]'); await sleep(100);
    await h.key("v", "KeyV"); await sleep(180);
    const afterV = await h.evalJs(`({vToSlot3:D.binds.KeyV===3, stillActive:!!D.rebindCapture, overlay:getComputedStyle(document.getElementById('rebindOverlay')).display!=='none'})`);
    // 清理测试绑定：还原
    await h.evalJs(`D.rebindInput("Digit4", 3); const b={...D.binds}; delete b.KeyV; D.player.binds=b;`);
    await h.key("Escape", "Escape"); await sleep(120);
    return { pass: cap1.active && cap1.overlay && afterW.stillActive && afterW.err.length > 0 && afterW.wUnbound && !afterEsc.active && !afterEsc.overlay && afterV.vToSlot3 && !afterV.stillActive, cap1, afterW, afterEsc, afterV };
  });

  await test("T06", "真实中键绑定技能并点击中键释放（不触发滚屏、不误移动）", async () => {
    await h.evalJs(`window.__ta.closeAllPanels(); D.applyPresetBuild("p_barrage"); window.__ta.clearMonsters(); window.__ta.healFull(); window.__ta.gotoOpenSpot();`);
    await sleep(280);
    // 打开面板点“中键”快捷直绑按钮给槽位 2（icespear 冰矛）
    await h.key("k", "KeyK"); await sleep(120);
    await h.clickSelector('#buildPanel [data-bptab="binds"]'); await sleep(120);
    await h.clickSelector('#bpPage_binds [data-act="quickmouse"][data-target="2"][data-mouse="MouseMiddle"]'); await sleep(120);
    const bCheck = await h.evalJs(`({mid:D.binds.MouseMiddle, hasMove:Object.values(D.binds).includes("move"), binds:{...D.binds}})`);
    await h.key("Escape", "Escape"); await sleep(150);
    await h.evalJs(`D.player.cds[2]=0;`);
    const pt = await h.evalJs(`window.__ta.canvasPoint(2.8, 0)`);
    await h.mouse("mouseMoved", pt.sx, pt.sy);
    await sleep(80);
    const before = await h.evalJs(`({casts:D.buildHitStats.casts, px:D.player.x, py:D.player.y, mp:D.player.mp})`);
    await h.click(pt.sx, pt.sy, "middle");
    await sleep(200);
    const after = await h.evalJs(`({casts:D.buildHitStats.casts, px:D.player.x, py:D.player.y, mp:D.player.mp, projs:D.projectiles.filter(p=>p.friendly!==false).length})`);
    await h.evalJs(`window.__ta.closeAllPanels();`);
    return { pass: bCheck.mid === 2 && bCheck.hasMove && after.casts === before.casts + 1 && Math.hypot(after.px - before.px, after.py - before.py) < 0.6, bCheck, before, after };
  });

  await test("T07", "真实右键释放技能（默认右键槽位）", async () => {
    await h.evalJs(`window.__ta.closeAllPanels(); D.applyPresetBuild("p_barrage"); window.__ta.clearMonsters(); window.__ta.healFull(); window.__ta.gotoOpenSpot();`);
    await sleep(280);
    const pt = await h.evalJs(`window.__ta.canvasPoint(4, 1)`);
    await h.mouse("mouseMoved", pt.sx, pt.sy);
    const c0 = await h.evalJs(`D.buildHitStats.casts`);
    await h.click(pt.sx, pt.sy, "right");
    await sleep(180);
    const c1 = await h.evalJs(`D.buildHitStats.casts`);
    return { pass: c1 > c0, castsBefore: c0, castsAfter: c1, bindRight: await h.evalJs(`D.binds.MouseRight`) };
  });

  await test("T08", "左键改绑主技能（旋风斩）后按住连发且不走位、松手立即停止（自动交换不丢移动）", async () => {
    await h.evalJs(`D.applyPresetBuild("p_coc"); window.__ta.closeAllPanels(); window.__ta.clearMonsters(); window.__ta.healFull(); window.__ta.gotoOpenSpot();
      // 周围放 4 只高血木桩
      for(const [ox,oy] of [[1.5,0],[-1.5,0],[0,1.5],[0,-1.5]]) window.__ta.spawnDummy(ox,oy,500000);
      D.player.dex=60; D.recalc(true);
      // 确保鼠标指向附近敌人区域
      for(let i=0;i<8;i++)D.player.cds[i]=0;
    `);
    await sleep(280);
    await h.waitFor("D.buildHitStats.casts===0");
    const bindState = await h.evalJs(`({leftBind:D.binds.MouseLeft, moveKeys:Object.keys(D.binds).filter(k=>D.binds[k]==="move")})`);
    const pt = await h.evalJs(`window.__ta.canvasPoint(2, 0.5)`);
    await h.mouse("mouseMoved", pt.sx, pt.sy);
    await sleep(50);
    const before = await h.evalJs(`({casts:D.buildHitStats.casts, px:D.player.x, py:D.player.y})`);
    await h.mouse("mousePressed", pt.sx, pt.sy, "left", { clickCount: 1 });
    for (let i = 0; i < 14; i++) {
      await h.mouse("mouseMoved", pt.sx + Math.sin(i) * 8, pt.sy + Math.cos(i) * 6);
      await sleep(140);
    }
    await h.screenshot("04-leftclick-whirlwind-hold.png");
    await h.mouse("mouseReleased", pt.sx, pt.sy, "left", { clickCount: 1 });
    const atRelease = await h.evalJs(`({casts:D.buildHitStats.casts, px:D.player.x, py:D.player.y})`);
    await sleep(500);
    const after = await h.evalJs(`({casts:D.buildHitStats.casts, px:D.player.x, py:D.player.y})`);
    const movedDuring = Math.hypot(atRelease.px - before.px, atRelease.py - before.py);
    return { pass: bindState.leftBind === 0 && bindState.moveKeys.length >= 1 && (atRelease.casts - before.casts) >= 3 && movedDuring < 1.0 && (after.casts - atRelease.casts) === 0,
      bindState, castsDuringHold: atRelease.casts - before.casts, castsAfterRelease: after.casts - atRelease.casts, movedDuringHold: +movedDuring.toFixed(3) };
  });

  await test("T09", "恢复经典键位后左键点地寻路移动 + WASD 方向正常", async () => {
    await h.evalJs(`D.applyPresetBuild("p_classic"); window.__ta.closeAllPanels(); window.__ta.clearMonsters(); window.__ta.healFull(); window.__ta.gotoOpenSpot();`);
    await sleep(280);
    const pt = await h.evalJs(`window.__ta.canvasPoint(3.5, 0.5)`);
    const p0 = await h.evalJs(`({x:D.player.x, y:D.player.y})`);
    await h.click(pt.sx, pt.sy, "left");
    await sleep(1600);
    const p1 = await h.evalJs(`({x:D.player.x, y:D.player.y})`);
    const clickDist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const open = await h.evalJs(`window.__ta.gotoOpenSpot()`);
    await sleep(200);
    const deltas = {};
    const scrDeltas = {};
    let basis = null;
    if (open) {
      basis = await h.evalJs(`(()=>{const r=D.screenToWorldDir(1,0),u=D.screenToWorldDir(0,-1);return {rx:r.x,ry:r.y,ux:u.x,uy:u.y};})()`);
      for (const [k, code] of [["d", "KeyD"], ["a", "KeyA"], ["w", "KeyW"], ["s", "KeyS"]]) {
        await h.evalJs(`(()=>{if(D.clearBattlefieldQA)D.clearBattlefieldQA();window.__ta.healFull();const P=D.player;P.x=${open.cx};P.y=${open.cy};P.path=[];P.target=null;P.moving=false;P.kx=0;P.ky=0;P.dead=false;if(D.playerMesh)D.playerMesh.position.set(D.wx(P.x),0,D.wz(P.y));})()`);
        await sleep(40);
        await sleep(60);
        await h.keyDown(k, code); await sleep(650); await h.keyUp(k, code);
        await sleep(60);
        const after = await h.evalJs(`({x:D.player.x,y:D.player.y})`);
        const dx = after.x - open.cx, dy = after.y - open.cy;
        deltas[code] = { dx: +dx.toFixed(2), dy: +dy.toFixed(2) };
        // 相机跟随主角，屏幕位移恒近 0；必须用位移向量在相机屏幕右/上基向量上的投影衡量屏幕方向
        scrDeltas[code] = { alongScreenRight: +(dx * basis.rx + dy * basis.ry).toFixed(2), alongScreenUp: +(dx * basis.ux + dy * basis.uy).toFixed(2) };
      }
    }
    const dirOk = code => {
      const d = scrDeltas[code]; if (!d) return false;
      const r = d.alongScreenRight, u = d.alongScreenUp;
      if (code === "KeyD") return r > 1.2 && Math.abs(u) < r * 0.35;
      if (code === "KeyA") return r < -1.2 && Math.abs(u) < -r * 0.35;
      if (code === "KeyW") return u > 1.2 && Math.abs(r) < u * 0.35;
      return u < -1.2 && Math.abs(r) < -u * 0.35;
    };
    const okDirs = !!open && ["KeyD", "KeyA", "KeyW", "KeyS"].every(dirOk);
    return { pass: clickDist > 0.8 && okDirs, clickDist: +clickDist.toFixed(2), openFound: !!open, deltas: JSON.parse(JSON.stringify(deltas)), screenProjected: scrDeltas, moveBind: await h.evalJs(`D.binds.MouseLeft`) };
  });

  // ---------------- C. 辅助宝石连携机制 ----------------
  await test("T10", "六套一键预设：辅助兼容性、天赋前置链逐点合法、绑定目标槽位非空全部 100% 通过", async () => {
    const r = await h.evalJs(`(()=>{
      const out=[];
      for(const pr of D.PRESET_BUILDS){
        const res=D.applyPresetBuild(pr.id);
        const badSup=[];
        for(let i=0;i<8;i++){
          const sl=D.player.slots[i];
          if(!sl||!sl.skill) continue;
          sl.sup.forEach((sid,j)=>{
            if(!sid) return;
            const others=sl.sup.filter((x,k)=>k!==j&&x);
            const c=D.canSupport(D.SUPPORT_DEFS.find(s=>s.id===sid), D.SKILL_DEFS.find(s=>s.id===sl.skill), others);
            if(c!==true) badSup.push({slot:i, skill:sl.skill, sup:sid, why:c});
          });
        }
        // 按数组顺序重新从空星盘点一遍，每个节点都必须满足 canAllocTalent
        const check={talentPoints:99, talents:[], binds:{}};
        const badTal=[];
        for(const tid of D.player.talents){
          const c=D.canAllocTalent(tid, check);
          if(!c.ok) badTal.push({id:tid, why:c.why}); else {check.talents.push(tid); check.talentPoints--;}
        }
        const badBindTargets=Object.entries(D.binds).filter(([k,a])=>typeof a==="number"&&(!D.player.slots[a]||!D.player.slots[a].skill)).map(([k,a])=>k+"->"+a);
        out.push({id:pr.id, ok:res.ok, badSup, badTal, badBindTargets, talCount:D.player.talents.length, freeTalPoints:D.player.talentPoints, moveKeys:Object.keys(D.binds).filter(k=>D.binds[k]==="move")});
      }
      return out;
    })()`);
    return { pass: r.every(x => x.ok && !x.badSup.length && !x.badTal.length && !x.badBindTargets.length && x.moveKeys.length >= 1), presets: r };
  });

  await test("T11", "多重投射 GMP：弹体数 +4、蓝耗增加、单发伤害折损的真实取舍", async () => {
    const r = await h.evalJs(`(()=>{
      window.__ta.closeAllPanels(); D.applyPresetBuild("p_classic");
      D.grantSkillToSlotBuild(0,"fireball"); D.equipSupportToSlotBuild(0,0,null); D.equipSupportToSlotBuild(0,1,null);
      const base = D.calcSkillSpec(0);
      D.equipSupportToSlotBuild(0,0,"gmp");
      const gmp = D.calcSkillSpec(0);
      // 实测一次发射弹体数
      window.__ta.clearMonsters(); D.player.mp=9999; D.player.cds[0]=0;
      const p0=D.projectiles.filter(p=>p.friendly!==false).length;
      D.castSlot(0,{tx:D.player.x+5,ty:D.player.y});
      const spawned=(D.projectiles.filter(p=>p.friendly!==false).length)-p0;
      // 清理测试投射物
      for(const p of D.projectiles.slice()){if(p.mesh&&p.mesh.parent)p.mesh.parent.remove(p.mesh);} D.projectiles.length=0;
      return {baseProj:base.projCount, gmpProj:gmp.projCount, baseMp:base.mpCost, gmpMp:gmp.mpCost, baseRaw:+base.rawPerHit.toFixed(1), gmpRaw:+gmp.rawPerHit.toFixed(1), spawned};
    })()`);
    return { pass: r.gmpProj - r.baseProj === 4 && r.spawned - r.baseProj === 4 && r.gmpMp > r.baseMp && r.gmpRaw < r.baseRaw, ...r };
  });

  await test("T12", "穿透辅助（先穿透）：共线三目标间隔 2.8m 超越爆炸半径时穿透弹伤害显著高于无穿透", async () => {
    const r = await h.evalJs(`(()=>{
      // 全图寻找一条 ≥9.5 格、横向 0.65 格余量也可走的直走廊（网格坐标）
      function findCorridor(){
        // 投射物沿中心线飞行、爆炸撞墙不挡伤害：只需中心线（含±0.2 弹体半径余量）0.2..7.4 格连续可走
        const dirs=[]; for(let a=0;a<32;a++){const ang=a*Math.PI/16;dirs.push([+Math.cos(ang).toFixed(6),+Math.sin(ang).toFixed(6)]);}
        for(let x=2;x<43;x++)for(let y=2;y<43;y++){
          if(!D.walkable(x,y))continue;
          for(const [ux,uy] of dirs){
            const nx=-uy, ny=ux;
            let ok=true;
            for(let s=0.2;s<=7.4;s+=0.15){
              for(const lat of [-0.2,0,0.2]){
                if(!D.walkable(Math.floor(x+0.5+ux*s+nx*lat),Math.floor(y+0.5+uy*s+ny*lat))){ok=false;break;}
              }
              if(!ok)break;
            }
            if(ok)return {px:x+0.5,py:y+0.5,dx:ux,dy:uy};
          }
        }
        return null;
      }
      const corr=findCorridor();
      if(!corr) return {pass:false, why:"no-corridor"};
      function trial(supId){
        let tot=0, hitTargetsHist=0, specCheck=null;
        for(let rep=0;rep<5;rep++){
          window.__ta.closeAllPanels(); if(D.clearBattlefieldQA)D.clearBattlefieldQA(); else window.__ta.clearMonsters();
          D.applyPresetBuild("p_classic");
          D.grantSkillToSlotBuild(0,"fireball"); D.equipSupportToSlotBuild(0,0,null); D.equipSupportToSlotBuild(0,1,null);
          if(supId) D.equipSupportToSlotBuild(0,0,supId);
          specCheck=D.calcSkillSpec(0);
          D.player.x=corr.px; D.player.y=corr.py; D.player.path=[]; D.player.target=null; D.player.moving=false;
          if(D.playerMesh)D.playerMesh.position.set(D.wx(D.player.x),0,D.wz(D.player.y));
          const dists=[2.2, 4.6, 7.0], pins=[];
          const ms=[];
          for(const d of dists){
            const wx0=corr.px+corr.dx*d, wy0=corr.py+corr.dy*d;
            const n0=D.monsters.length;
            D.spawnMonster(wx0,wy0,1,false);
            if(D.monsters.length>n0){
              const m=D.monsters[D.monsters.length-1];
              m.hp=m.maxhp=500000; m.spd=0; m.dmg=0; m.aggro=false; m.dotList=[];
              m.x=wx0; m.y=wy0; m.kx=0; m.ky=0;
              ms.push(m); pins.push({x:wx0,y:wy0});
            }
          }
          D.player.dex=10; D.recalc(true);
          D.player.cds[0]=0; D.player.mp=99999;
          D.castSlot(0,{tx:corr.px+corr.dx*10, ty:corr.py+corr.dy*10});
          for(let t=0;t<24;t++){
            for(let i=0;i<ms.length;i++){ms[i].x=pins[i].x;ms[i].y=pins[i].y;ms[i].kx=0;ms[i].ky=0;ms[i].spd=0;}
            D.gameTick(0.05);
          }
          const damaged=ms.filter(m=>m.hp<m.maxhp-10).length;
          hitTargetsHist+=damaged;
          tot += ms.reduce((s,m)=>s+(m.maxhp-m.hp),0);
        }
        return {avgDmg:tot/5, avgTargetsHit:hitTargetsHist/5, specPierce:specCheck.pierce, specChains:specCheck.chains};
      }
      const a = trial(null), b = trial("pierce");
      return {corridor:corr, noPierce:a, withPierce:b, ratio:+(b.avgDmg/Math.max(1,a.avgDmg)).toFixed(2), pass:b.specPierce-a.specPierce===2 && b.avgTargetsHit>a.avgTargetsHit && b.avgDmg>a.avgDmg*1.35};
    })()`);
    return r;
  });

  await test("T13", "连锁弹射辅助：密集怪群下弹射次数 +2 且总伤显著提升", async () => {
    const r = await h.evalJs(`(()=>{
      function trial(useChain){
        let tot=0;
        for(let rep=0;rep<5;rep++){
          window.__ta.closeAllPanels(); window.__ta.clearMonsters();
          D.applyPresetBuild("p_classic");
          // 用 icespear（5 弹穿透、0 原生连锁）对比 chain：单链弹射开启后命中后跳转新目标
          // 为单弹道清晰起见使用 lacerate? 直接用 spark 设 chains 差异 +2：先把基础 chains 测准
          D.grantSkillToSlotBuild(0,"fireball"); D.equipSupportToSlotBuild(0,0,null); D.equipSupportToSlotBuild(0,1,null);
          if(useChain){ D.equipSupportToSlotBuild(0,0,"chain"); }
          // 找一个能直达 3.5m 处首目标的直线方向
          let dir=null;
          for(let a=0;a<64;a++){
            const ang=a*Math.PI/32, dx=Math.cos(ang), dy=Math.sin(ang);
            let ok=true;
            for(let s=0.4;s<=4.0;s+=0.3){if(!D.walkable(Math.floor(D.player.x+dx*s),Math.floor(D.player.y+dy*s))){ok=false;break;}}
            if(ok){dir={dx,dy};break;}
          }
          if(!dir) dir={dx:1,dy:0};
          const cx=D.player.x+dir.dx*3.0, cy=D.player.y+dir.dy*3.0;
          const m0=window.__ta.spawnDummy(cx-D.player.x,cy-D.player.y,500000);
          const ms=[]; if(m0){m0.x=cx;m0.y=cy;ms.push(m0);}
          // 卫星靶放在离爆心 3.0m（超出 1.7m 爆炸半径），彼此间隔约 3m，供连锁 6m 跳转命中
          for(let k=0;k<8 && ms.length<5;k++){
            const ang=k*Math.PI/4;
            const sx=cx+Math.cos(ang)*3.1, sy=cy+Math.sin(ang)*3.1;
            if(D.walkable(Math.floor(sx),Math.floor(sy))){
              const m=window.__ta.spawnDummy(sx-D.player.x, sy-D.player.y, 500000);
              if(m){m.x=sx;m.y=sy;ms.push(m);}
            }
          }
          D.player.dex=10; D.recalc(true);
          D.player.cds[0]=0; D.player.mp=99999;
          D.castSlot(0,{tx:cx, ty:cy});
          for(let t=0;t<24;t++) D.gameTick(0.05);
          tot += ms.reduce((s,m)=>s+(m.maxhp-m.hp),0);
        }
        return tot/5;
      }
      D.grantSkillToSlotBuild(0,"fireball"); D.equipSupportToSlotBuild(0,0,null);
      const b=D.calcSkillSpec(0).chains; D.equipSupportToSlotBuild(0,0,"chain"); const a=D.calcSkillSpec(0).chains;
      const noC=trial(false), withC=trial(true);
      return {chainBonusStat:[b,a], avgDmgNoChain:Math.round(noC), avgDmgWithChain:Math.round(withC), pass:a-b===2 && withC>noC*1.15};
    })()`);
    return r;
  });

  await test("T14", "法术回响：施放一次后延迟免费追加一次技能（echoCasts 计数与额外伤害验证）", async () => {
    const r = await h.evalJs(`(()=>{
      window.__ta.closeAllPanels(); D.applyPresetBuild("p_classic"); window.__ta.clearMonsters(); window.__ta.healFull();
      D.grantSkillToSlotBuild(0,"fireball"); D.equipSupportToSlotBuild(0,0,"echo"); D.equipSupportToSlotBuild(0,1,null);
      const spec=D.calcSkillSpec(0);
      const m=window.__ta.spawnDummy(3,0,500000);
      D.player.mp=9999; D.player.cds[0]=0; D.player.dex=10; D.recalc(true);
      const e0=D.buildHitStats.echoCasts, c0=D.buildHitStats.casts;
      D.castSlot(0,{tx:m.x,ty:m.y});
      const cImm=D.buildHitStats.casts-c0;
      for(let t=0;t<12;t++) D.gameTick(0.04);
      return {echoCountSpec:spec.echoCount, immediateCasts:cImm, delayedEchoCasts:D.buildHitStats.echoCasts-e0, mpCost:spec.mpCost, pass:spec.echoCount===1 && cImm===1 && (D.buildHitStats.echoCasts-e0)>=1};
    })()`);
    return r;
  });

  await test("T15", "集中效应 vs 增幅范围：范围半径与单发伤害一增一减", async () => {
    const r = await h.evalJs(`(()=>{
      D.grantSkillToSlotBuild(0,"frostnova"); D.equipSupportToSlotBuild(0,0,null); D.equipSupportToSlotBuild(0,1,null);
      const b=D.calcSkillSpec(0);
      D.equipSupportToSlotBuild(0,0,"conc"); const c=D.calcSkillSpec(0);
      D.equipSupportToSlotBuild(0,0,"incao"); const i=D.calcSkillSpec(0);
      return {baseR:+b.aoeR.toFixed(2), concR:+c.aoeR.toFixed(2), incaoR:+i.aoeR.toFixed(2), baseDmg:Math.round(b.rawPerHit), concDmg:Math.round(c.rawPerHit), pass:c.aoeR<b.aoeR && c.rawPerHit>b.rawPerHit && i.aoeR>b.aoeR};
    })()`);
    return r;
  });

  // ---------------- D. CoC / CWDT / 光环 / 能量护盾 / 召唤 / 天赋 / 传奇 ----------------
  await test("T16", "暴击时释放 CoC：预设真实暴击自动触发陨石/冰环、免蓝且派生不无限递归", async () => {
    await h.evalJs(`window.__ta.closeAllPanels(); D.applyPresetBuild("p_coc"); window.__ta.clearMonsters(); window.__ta.healFull();`);
    const r = await h.evalJs(`(async()=>{
      // 提升敏捷使暴击率接近上限，确保在测试窗口内稳定触发
      D.player.dex=380; D.recalc(true);
      for(let i=0;i<3;i++)window.__ta.spawnDummy(1.5+i*0.6, (i-1)*0.8, 800000);
      // 将鼠标移到身前空地
      const pt=D.worldToScreen(D.player.x+2, D.player.y, 0);
      await new Promise(res=>{const e=new PointerEvent("pointermove",{clientX:pt.x,clientY:pt.y,bubbles:true});document.querySelector('canvas').dispatchEvent(e);res();});
      const coc0=D.buildHitStats.cocTriggers, crit0=D.buildHitStats.crits;
      // 用槽位 0 旋风斩反复砍（手动扣蓝，CoC 触发部分检查不额外扣蓝：每次触发前后对比 mp 变化只来自手动旋风）
      let maxSingleDrop=0;
      for(let step=0;step<140;step++){
        D.player.mp=D.stats().usableMp;
        const mpBefore=D.player.mp;
        if(D.player.cds[0]<=0){D.castSlot(0,{tx:D.player.x+1.5,ty:D.player.y});}
        const mpAfterManual=D.player.mp;
        D.gameTick(0.05);
        // 触发步进后 mp 应 >= mpAfterManual（不被 CoC 扣蓝，只允许自然微量回复，而测试用 gameTick 不跑回蓝）
        if(D.player.mp < mpAfterManual - 0.01) maxSingleDrop=Math.max(maxSingleDrop, mpAfterManual-D.player.mp);
      }
      const cocGain=D.buildHitStats.cocTriggers-coc0;
      // 停止攻击纯空转 2 秒：ICD 冷却后 CoC 不应凭空继续触发
      const cocIdle0=D.buildHitStats.cocTriggers;
      for(let step=0;step<40;step++) D.gameTick(0.05);
      const idleGain=D.buildHitStats.cocTriggers-cocIdle0;
      const critsN = D.buildHitStats.crits - crit0;
      return {pass:critsN>=4 && cocGain>=1 && cocGain<critsN && maxSingleDrop<0.01 && idleGain===0, crits:critsN, cocGain, idleGain, icdThrottled:cocGain<critsN, mpDeductedDuringTriggeredTicks:maxSingleDrop, cocIcdMul:D.stats().cocIcdMul, procDmgMul:D.stats().procDmgMul};
    })()`);
    await h.screenshot("05-coc-meteor-chain-combat.png");
    return r;
  });

  await test("T17", "受伤时释放 CWDT + 能量护盾：护盾先吸收不掉血、累计承伤自动炸冰环、脱战护盾自动充能", async () => {
    const r = await h.evalJs(`(()=>{
      window.__ta.closeAllPanels(); D.applyPresetBuild("p_eb"); window.__ta.clearMonsters(); D.resetArenaBuild();
      const s=D.stats();
      D.recalc(true); D.player.shield=s.es; D.player.esDelay=0;
      // 1. 护盾吸收测试（templar dodge=0，不受随机闪避影响）
      const sh0=D.player.shield, hp0=D.player.hp;
      D.hurtPlayer(30,"测试木桩");
      const shAfter=D.player.shield, hpAfter=D.player.hp;
      // 2. CWDT 触发测试：每次补足生命避免死亡，累计承伤超过阈值触发 CWDT（cwdt 内置 0.7s 冷却，用 gameTick 推进冷却）
      const cw0=D.buildHitStats.cwdtTriggers;
      D.player.shield=0;
      for(let i=0;i<40;i++){
        D.player.hp=D.stats().maxhp; D.player.dead=false; D.player.shield=0;
        D.hurtPlayer(D.stats().maxhp*0.09, "CWDT测试源");
        for(let t=0;t<8;t++) D.gameTick(0.1);
      }
      const cwGain=D.buildHitStats.cwdtTriggers-cw0;
      // 3. 护盾充能测试：扣掉一半盾并推进 3.5s 模拟时间（2.5s 延迟 + 1s 充能）
      D.player.hp=D.stats().maxhp; D.player.dead=false;
      D.player.shield=s.es*0.3; D.player.esDelay=0.5;
      const shRecharge0=D.player.shield;
      for(let t=0;t<35;t++) D.gameTick(0.1);
      return {es:s.es, ksEb:s.T.ks_eb, maxhp:s.maxhp, shieldBefore:sh0, shieldAfter30Hit:+shAfter.toFixed(1), hpBefore:+hp0.toFixed(1), hpAfter30Hit:+hpAfter.toFixed(1), cwdtGain:cwGain, rechargeBefore:+shRecharge0.toFixed(1), rechargeAfter:+D.player.shield.toFixed(1), pass:s.es>100 && shAfter<sh0 && hpAfter===hp0 && cwGain>=2 && D.player.shield>shRecharge0+10};
    })()`);
    return r;
  });

  await test("T18", "光环蓝量保留：开启怒火/坚定保留法力、可用法力上限缩减、关闭后全额恢复", async () => {
    const r = await h.evalJs(`(()=>{
      window.__ta.closeAllPanels(); D.applyPresetBuild("p_classic");
      // 清掉所有开启的光环
      D.player.slots.forEach((sl,i)=>{if(sl&&sl.on)D.toggleAuraSlot(i);});
      D.recalc(true); D.player.mp=D.stats().maxmp;
      const s0=D.stats();
      D.grantSkillToSlotBuild(4,"aura_anger"); D.grantSkillToSlotBuild(5,"aura_purity");
      // 从键位/绑定安全清掉槽 4/5 原非光环绑定无关紧要，直接 toggle
      D.toggleAuraSlot(4); D.toggleAuraSlot(5);
      D.player.mp=99999; D.gameTick(0.2); // 触发可用蓝上限收敛
      const s1=D.stats(), mpClamped=D.player.mp;
      D.toggleAuraSlot(5); // 关一个保留一个
      const s2=D.stats();
      D.toggleAuraSlot(4); // 全关
      const s3=D.stats();
      return {baseMaxMp:s0.maxmp, baseUsable:s0.usableMp, baseRes:s0.resMp, twoAurasRes:s1.resMp, twoAurasUsable:s1.usableMp, mpAfterClamp:mpClamped, oneAuraRes:s2.resMp, afterAllOffRes:s3.resMp, afterAllOffUsable:s3.usableMp, pass:s1.resMp>s0.resMp && s1.usableMp<s0.usableMp && mpClamped<=s1.usableMp+0.01 && s3.resMp===0 && s3.usableMp===s3.maxmp};
    })()`);
    return r;
  });

  await test("T19", "幽魂召唤物：骨骼模型生成、主动追击攻击造成击杀/伤害、换层自动跟随玩家", async () => {
    const r = await h.evalJs(`(()=>{
      window.__ta.closeAllPanels(); D.applyPresetBuild("p_minion"); window.__ta.clearMonsters(); window.__ta.healFull(); D.resetArenaBuild();
      // 槽位 0 是 summon + minion
      D.player.cds[0]=0; D.player.mp=9999;
      D.castSlot(0,{tx:D.player.x+2,ty:D.player.y});
      const n1=D.minions.filter(m=>!m.dead).length;
      D.player.cds[0]=0; D.player.mp=9999;
      D.castSlot(0,{tx:D.player.x-2,ty:D.player.y});
      const n2=D.minions.filter(m=>!m.dead).length;
      const mh0=D.buildHitStats.minionHits;
      for(const [ox,oy] of [[2.5,0.5],[-2.5,0.5],[0,2.5]]) window.__ta.spawnDummy(ox,oy,500000);
      for(let t=0;t<40;t++) D.gameTick(0.1);
      const mhGain=D.buildHitStats.minionHits-mh0;
      // 换层跟随测试
      D.genLevel(2);
      const aliveAfter=D.minions.filter(m=>!m.dead);
      const maxDist=aliveAfter.length?Math.max(...aliveAfter.map(mn=>Math.hypot(mn.x-D.player.x,mn.y-D.player.y))):999;
      const hasRig=aliveAfter.every(mn=>mn.mesh&&mn.mesh.isObject3D);
      return {nAfter1Cast:n1, nAfter2Casts:n2, minionHitGain:mhGain, aliveAfterFloorChange:aliveAfter.length, maxDistToPlayerAfterFloor:+maxDist.toFixed(2), hasMeshRig:hasRig, pass:n1===2 && n2>=3 && mhGain>0 && aliveAfter.length>=2 && maxDist<8 && hasRig};
    })()`);
    await h.screenshot("06-minion-poison-summoner.png");
    return r;
  });

  await test("T20", "星盘天赋 UI 真实点击：根节点点亮加属性、跳级点未连节点被拒、相邻节点可连、重置全额返还", async () => {
    // 共享星盘：b1 位于赤刃星区入口，只有决斗者/野蛮人出发点与其直连；统一切到野蛮人再测
    await h.evalJs(`D.switchPlayerClass("marauder", false);`);
    await sleep(100);
    await h.key("k", "KeyK"); await sleep(150);
    await h.clickSelector('#buildPanel [data-bptab="class"]'); await sleep(150);
    // 先重置（按钮在星图下方，先滚进可视区再真实点击）
    await h.evalJs(`(()=>{const pg=document.getElementById('bpPage_class');const btn=document.querySelector('#bpPage_class [data-act="resettal"]');if(btn){const r=btn.getBoundingClientRect(), pr=pg.getBoundingClientRect();pg.scrollTop+=r.top-pr.top-90;}})()`);
    await sleep(120);
    await h.clickSelector('#bpPage_class [data-act="resettal"]'); await sleep(150);
    const p0 = await h.evalJs(`({tal:D.player.talents.length, pts:D.player.talentPoints, str:D.stats().str})`);
    // 根节点 b1 在星图里的位置可能超出可视区域，先滚动到星图再点击
    await h.evalJs(`(()=>{const pg=document.getElementById('bpPage_class');const el=document.querySelector('[data-tal="b1"]');if(el){const r=el.getBoundingClientRect(), pr=pg.getBoundingClientRect();pg.scrollTop+=r.top-pr.top-120;}return true;})()`);
    await sleep(100);
    await h.clickSelector('#talentSvg [data-tal="b1"]'); await sleep(120);
    const p1 = await h.evalJs(`({hasB1:D.player.talents.includes('b1'), pts:D.player.talentPoints, str:D.stats().str})`);
    // 跳级点 b5（req b2，b2 未点）必须失败
    await h.clickSelector('#talentSvg [data-tal="b5"]'); await sleep(120);
    const afterIllegal = await h.evalJs(`D.player.talents.includes('b5')`);
    // 先点 b2（req b1）再点 b5 必须成功
    await h.clickSelector('#talentSvg [data-tal="b2"]'); await sleep(100);
    await h.clickSelector('#talentSvg [data-tal="b5"]'); await sleep(120);
    const afterChain = await h.evalJs(`({b2:D.player.talents.includes('b2'), b5:D.player.talents.includes('b5')})`);
    // 重置返还
    await h.evalJs(`(()=>{const pg=document.getElementById('bpPage_class');const btn=document.querySelector('#bpPage_class [data-act="resettal"]');if(btn){const r=btn.getBoundingClientRect(), pr=pg.getBoundingClientRect();pg.scrollTop+=r.top-pr.top-90;}})()`);
    await sleep(80);
    await h.clickSelector('#bpPage_class [data-act="resettal"]'); await sleep(120);
    const pEnd = await h.evalJs(`({tal:D.player.talents.length, pts:D.player.talentPoints})`);
    await h.key("Escape", "Escape"); await sleep(100);
    return { pass: p0.tal === 0 && p1.hasB1 && p1.str === p0.str + 10 && p1.pts === p0.pts - 1 && !afterIllegal && afterChain.b2 && afterChain.b5 && pEnd.tal === 0 && pEnd.pts === p0.pts,
      p0, p1, b5BeforeReq: afterIllegal, afterChain, afterReset: pEnd };
  });

  await test("T21", "4 个关键天赋 Keystone 机制数值真实生效（嗜血狂徒低血增伤 / 弹幕+3投射 / 异能魔力护盾转化 / 连携之心减 ICD）", async () => {
    const r = await h.evalJs(`(()=>{
      const res={};
      // 弹幕风暴 kw
      D.switchPlayerClass("witch",false); D.player.talents=[]; D.player.talentPoints=50;
      const proj0=D.stats().projCount;
      for(const id of ["w1","w2","w5","w7","kw"]){D.player.talents.push(id);}
      const projKw=D.stats().projCount;
      res.barrage={proj0, projKw, diff:projKw-proj0, ok:(projKw-proj0)>=3};
      // 异能魔力 ks
      D.player.talents=[]; const sBase=D.stats();
      for(const id of ["s1","s3","s4","s6","ks"]) D.player.talents.push(id);
      const sEb=D.stats();
      res.eb={esBase:sBase.es, esEb:sEb.es, hpBase:sBase.maxhp, hpEb:sEb.maxhp, flag:sEb.T.ks_eb, ok:sEb.es>sBase.es*1.8 && sEb.maxhp<sBase.maxhp};
      // 连携之心 kr
      D.switchPlayerClass("templar",false); D.player.talents=[]; const sBeforeKr=D.stats();
      for(const id of ["r1","r2","r5","r7","kr"]) D.player.talents.push(id);
      const sKr=D.stats();
      res.kr={icdBefore:sBeforeKr.cocIcdMul, icdAfter:sKr.cocIcdMul, procMul:sKr.procDmgMul, ok:sKr.cocIcdMul<sBeforeKr.cocIcdMul*0.65 && sKr.procDmgMul>=1.25};
      // 嗜血狂徒 kb（低血伤害提升在 conditionalDamageMul 内，直接验证低血技能面板提升）
      D.switchPlayerClass("marauder",false); D.player.talents=[]; D.grantSkillToSlotBuild(0,"cleave");
      D.recalc(true); D.player.hp=D.stats().maxhp*0.9; D.player.talents=["b1","b3","b4","b5","b6","b7","kb"]; D.recalc(true);
      D.player.hp=D.stats().maxhp*0.9; const specHi=D.calcSkillSpec(0).rawPerHit;
      D.player.hp=D.stats().maxhp*0.3; const specLow=D.calcSkillSpec(0).rawPerHit;
      res.bloodthirst={dmgAt90Hp:Math.round(specHi), dmgAt30Hp:Math.round(specLow), ok:specLow>specHi*1.35};
      return {items:res, pass:Object.values(res).every(x=>x.ok)};
    })()`);
    return r;
  });

  await test("T22", "传奇特效真实生效：多重棱镜 +2 弹、霜火之握火转冰减速、不死鸟免死涅槃与冷却", async () => {
    const r = await h.evalJs(`(()=>{
      window.__ta.closeAllPanels(); D.applyPresetBuild("p_classic"); window.__ta.clearMonsters(); window.__ta.healFull();
      // 1. multiring
      D.player.equip.ring=null; D.grantSkillToSlotBuild(0,"fireball"); D.equipSupportToSlotBuild(0,0,null);
      const pBefore=D.calcSkillSpec(0).projCount;
      D.grantLegendForBuild("multiring");
      const pAfter=D.calcSkillSpec(0).projCount;
      D.player.equip.ring=null;
      // 2. frostfire（火球命中带冰霜减速 slowT）—— 沿无障碍直线放置目标保证命中
      function placeClear(dist){
        const P=D.player;
        for(let k=0;k<64;k++){
          const a=k*Math.PI/32, dx=Math.cos(a), dy=Math.sin(a);
          let ok=true;
          for(let s=0.4;s<=dist+0.6;s+=0.3){if(!D.walkable(Math.floor(P.x+dx*s),Math.floor(P.y+dy*s))){ok=false;break;}}
          if(ok){
            const m=window.__ta.spawnDummy(dx*dist, dy*dist, 500000);
            if(m){ m.x=P.x+dx*dist; m.y=P.y+dy*dist; return m; }
          }
        }
        return window.__ta.spawnDummy(2,0,500000);
      }
      D.player.equip.gloves=null;
      const m1=placeClear(2.6);
      D.player.cds[0]=0; D.player.mp=9999; D.player.dex=10; D.recalc(true);
      D.castSlot(0,{tx:m1.x,ty:m1.y});
      for(let t=0;t<15;t++)D.gameTick(0.05);
      const slowNoFF=m1?m1.slowT:0;
      // 装备霜火之握再测
      D.player.equip.gloves={slot:"gloves",rar:3,name:"霜火之握",base:"霜火之握",legend:"霜火之握",legKey:"frostfire",legTxt:"",aff:[]};
      const m2=placeClear(2.6);
      D.player.cds[0]=0; D.player.mp=9999;
      D.castSlot(0,{tx:m2.x,ty:m2.y});
      for(let t=0;t<15;t++)D.gameTick(0.05);
      const slowWithFF=m2.slowT;
      D.player.equip.gloves=null;
      // 3. phoenix 免死
      D.grantLegendForBuild("phoenix");
      const s=D.stats();
      D.player.cheatDeathT=0; D.player.shield=0; D.player.hp=Math.max(5, s.maxhp*0.1); D.player.dead=false;
      const hpPre=D.player.hp;
      D.hurtPlayer(999999, "致命测试");
      const revived=!D.player.dead && D.player.hp>s.maxhp*0.3 && D.player.cheatDeathT>50;
      const cdAfter=D.player.cheatDeathT;
      // 冷却期内再受致命伤不再触发免死
      D.player.shield=0; D.player.hp=Math.max(5,s.maxhp*0.05);
      D.hurtPlayer(999999, "冷却期致命测试");
      const diedInCd=!!D.player.dead;
      // 清理死亡与装备状态
      D.player.dead=false; D.player.cheatDeathT=0; delete D.player.equip.helm; document.getElementById("deathScreen").style.display="none"; D.recalc(true);
      return {projBefore:pBefore, projAfter:pAfter, slowNoFF, slowWithFF:+slowWithFF.toFixed(2), revived, cdAfter:+cdAfter.toFixed(1), diedInCd, pass:pAfter-pBefore===2 && slowWithFF>0 && revived && diedInCd};
    })()`);
    return r;
  });

  // ---------------- E. 存档持久化与旧版兼容 ----------------
  await test("T23", "存档保存/读取完整往返（职业、技能、双辅助、鼠标键位、天赋）与 v11 旧存档自动迁移", async () => {
    const r = await h.evalJs(`(()=>{
      window.__ta.closeAllPanels();
      D.applyPresetBuild("p_barrage");
      D.grantSkillToSlotBuild(4,"fireball");
      D.equipSupportToSlotBuild(4,0,null); D.equipSupportToSlotBuild(4,1,null);
      const rSup0 = D.equipSupportToSlotBuild(4,0,"gmp"), rSup1 = D.equipSupportToSlotBuild(4,1,"echo");
      D.rebindInput("MouseMiddle",4); D.rebindInput("KeyG",2);
      D.player.talents=[]; D.player.talentPoints=10; D.allocTalentBuild("w1"); D.allocTalentBuild("w3");
      const before={cls:D.player.cls, s4:D.player.slots[4].skill, sup:[...D.player.slots[4].sup], mid:D.binds.MouseMiddle, g:D.binds.KeyG, tal:[...D.player.talents], lv:D.player.level};
      D.saveGame();
      // 打乱当前内存状态
      D.switchPlayerClass("marauder", false);
      D.rebindInput("KeyP",4);
      D.loadGame();
      const after={cls:D.player.cls, s4:D.player.slots[4].skill, sup:[...D.player.slots[4].sup], mid:D.binds.MouseMiddle, g:D.binds.KeyG, tal:[...D.player.talents], cdsLen:D.player.cds.length};
      const roundOk = rSup0.ok && rSup1.ok && after.cls===before.cls && after.s4===before.s4 && after.sup[0]==="gmp" && after.sup[1]==="echo" && after.mid===4 && after.g===2 && after.tal.includes("w1") && after.tal.includes("w3") && after.cdsLen===8;

      // 模拟 v11 旧存档（无 cls/slots/binds/talents/int，cds 长度 4）
      const legacyP=JSON.parse(JSON.stringify(D.player));
      delete legacyP.cls; delete legacyP.slots; delete legacyP.binds; delete legacyP.talents; delete legacyP.talentPoints;
      delete legacyP.int; delete legacyP.shield; delete legacyP.esDelay;
      legacyP.cds=[0,0,0,0];
      const raw=localStorage.getItem("astral_realms_online_test_save_v1");
      const obj=raw?JSON.parse(raw):{depth:1}; obj.p=legacyP;
      localStorage.setItem("astral_realms_online_test_save_v1", JSON.stringify(obj));
      D.loadGame();
      const mOk = Array.isArray(D.player.slots) && D.player.slots.length===8 && D.player.binds && Object.values(D.binds).includes("move") && D.player.cds.length===8 && typeof D.player.int==="number" && Array.isArray(D.player.talents) && Number.isFinite(D.stats().maxhp);
      window.__ta.closeAllPanels();
      return {roundOk, before, after, legacyMigratedOk:mOk, pass:roundOk && mOk};
    })()`);
    return r;
  });

  // 截图：再来一张干净华丽的实战截图（电光游侠多重投射+连锁）
  await h.evalJs(`window.__ta.closeAllPanels(); D.applyPresetBuild("p_barrage"); window.__ta.clearMonsters(); window.__ta.healFull(); window.__ta.gotoOpenSpot();
    for(let i=0;i<6;i++)window.__ta.spawnDummy(2+(i%3)*1.4, -1.5+Math.floor(i/3)*1.8, 500000);
    for(let i=0;i<8;i++)D.player.cds[i]=0; D.player.mp=9999; D.player.talentPoints=44;
  `);
  await sleep(280);
  const aimPt = await h.evalJs(`D.worldToScreen(D.player.x+2.2, D.player.y-1.5, 0.8)`);
  await h.mouse("mouseMoved", aimPt.x, aimPt.y);
  await h.key("1", "Digit1");
  await sleep(180);
  await h.screenshot("07-ranger-barrage-spark-combat.png");

  const errReport = await h.evalJs(`({lsKeys:Object.keys(localStorage)})`);
  const pageErrors = h.pageErrors.slice(), consoleErrors = h.consoleErrors.slice();
  await test("T99", "全流程页面零未捕获异常、零 console.error", async () => ({
    pass: pageErrors.length === 0 && consoleErrors.length === 0, pageErrors: pageErrors.slice(0, 10), consoleErrors: consoleErrors.slice(0, 10)
  }));

  const passed = results.filter(r => r.pass).length;
  const summary = {
    version: "v13-lowpoly",
    html, gpu: gpuRenderer, total: results.length, passed, failed: results.length - passed,
    pageErrors: pageErrors.length, consoleErrors: consoleErrors.length, results
  };
  fs.writeFileSync(path.join(outDir, "results.json"), JSON.stringify(summary, null, 2), "utf8");
  console.log(`\n========== v12 验收结果: ${passed}/${results.length} 通过 ==========`);
  if (passed !== results.length) process.exitCode = 1;
} finally {
  await h.close();
}
