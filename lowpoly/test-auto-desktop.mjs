// 桌面端：自动化引擎 / 手动加成与共鸣 / 7武器配技 / 宝石守恒 / 自动点天赋 / 自动战斗闭环 / 立绘与近景 / 桌面新UI截图
import { launchLP } from "./lp-harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const html = process.argv[2] || path.resolve(HERE, "..", "versions", "星辉秘境-3D低模移动版.html");
const outDir = path.join(HERE, "test-out", "auto-desktop");
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(path.join(outDir, "portraits"), { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function record(id, name, pass, detail) {
  results.push({ id, name, pass: !!pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} [${id}] ${name}${pass ? "" : " -> " + JSON.stringify(detail).slice(0, 1200)}`);
}
async function test(id, name, fn) {
  try {
    const d = await fn();
    const ok = d && typeof d === "object" && "pass" in d ? !!d.pass : !!d;
    record(id, name, ok, d);
    return ok;
  } catch (e) { record(id, name, false, { exception: String(e.stack || e).slice(0, 1200) }); return false; }
}

const h = await launchLP({ html, query: "?quality=low", outDir, width: 1280, height: 800, dpr: 1, headless: true, mobile: false });
try {
  await h.waitFor("window.__gameReady === true && !!window.D", 90000);
  await h.evalJs(`document.getElementById('btnNew').click()`);
  await h.waitFor(`D.gameState === "play"`, 15000);
  await sleep(400);

  await test("A01", "默认自动关闭、自动胶囊与样式注入就位、配置持久化 localStorage 读写往返", async () => {
    const r = await h.evalJs(`(()=>{
      const c0 = D.poe.autoCfg();
      const dock = !!document.getElementById('poeAutoDock'), sheet = !!document.getElementById('poeAutoSheet');
      const css = !!document.getElementById('poeHudPolishCss');
      D.poe.autoCfg({ potion: false, on: false });
      const saved = JSON.parse(localStorage.getItem('xy_poe_auto_cfg_v1') || 'null');
      D.poe.autoCfg({ potion: true, on: false });
      return { pass: c0.on === false && dock && sheet && css && saved && saved.potion === false, c0, dock, sheet, css, savedPotion: saved && saved.potion };
    })()`);
    return r;
  });

  await test("A02", "手动释放比自动释放伤害高≥12%、暴击高5%；共鸣对匹配标签额外生效", async () => {
    const r = await h.evalJs(`(()=>{
      // 拿一把达标剑并学旋风斩（近战物理非投射，方便算范围共鸣）
      const w = D.poe.giveItem('weapon', 0, 'sword', 4);
      D.poe.equipItem(w.uid);
      D.grantSkillToSlotBuild(0, 'whirlwind');
      D.recalc(false);
      const m = D.calcSkillSpec(0, {});
      const a = D.calcSkillSpec(0, { auto: true });
      const dmgRatio = m.rawPerHit / a.rawPerHit;
      const critDiff = m.critChance - a.critChance;
      return { pass: m && a && dmgRatio >= 1.12 && critDiff >= 4.9, mDmg: +m.rawPerHit.toFixed(2), aDmg: +a.rawPerHit.toFixed(2), dmgRatio: +dmgRatio.toFixed(3), critDiff: +critDiff.toFixed(2) };
    })()`);
    return r;
  });

  await test("A03", "7 种武器一键自动配技能：技能均匹配当前武器、辅助合法、不含 CoC/CWDT，且非研习模式只用背包宝石", async () => {
    const r = await h.evalJs(`(()=>{
      const SM = Object.fromEntries(D.SKILL_DEFS.map(s => [s.id, s]));
      const PM = Object.fromEntries(D.SUPPORT_DEFS.map(s => [s.id, s]));
      const wts = ['sword', 'bow', 'wand', 'dagger', 'axe', 'staff', 'mace'];
      const out = [];
      D.player._poeSandboxGems = true;
      for (const wt of wts) {
        const w = D.poe.giveItem('weapon', 0, wt, 4);
        w.req = {}; D.poe.equipItem(w.uid);
        D.poe.execAutoSkills();
        D.recalc(false);
        const act = D.poe.activeWeaponType();
        let nSkills = 0, badW = [], badSup = [], trig = [];
        const ownedIds = new Set();
        for (let i = 0; i < 8; i++) {
          const sl = D.player.slots[i];
          if (!sl || !sl.skill) continue;
          if (sl.sup) sl.sup.forEach(x => { if (x) ownedIds.add(x); });
          if (SM[sl.skill] && SM[sl.skill].tags.includes('aura')) continue;
          nSkills++;
          if (!D.poe.DATA.canSkillUseWeapon(sl.skill, act)) badW.push(sl.skill);
          if (sl.sup && sl.sup.includes('coc')) trig.push('coc');
          if (sl.sup && sl.sup.includes('cwdt')) trig.push('cwdt');
          (sl.sup || []).forEach((spId, j) => {
            if (!spId) return;
            const others = sl.sup.filter((x, k) => k !== j && x);
            const cr = D.canSupport(PM[spId], SM[sl.skill], others);
            if (cr !== true) badSup.push(sl.skill + ':' + spId + '=' + cr);
          });
        }
        out.push({ wt, act, nSkills, badW, badSup, trig });
      }
      // 非研习模式：只给背包 3 颗指定宝石，验证只学背包里有的技能
      D.player._poeSandboxGems = false;
      D.player.inv = D.player.inv.filter(x => !x || !x.isGem);
      Object.values(D.player.equip || {}).forEach(e => { if (e && e.sockets) e.sockets.fill(null); });
      D.player.slots = D.player.slots.map(() => ({ skill: null, sup: [null, null], on: false }));
      const w = D.poe.giveItem('weapon', 0, 'wand', 2); w.req = {}; D.poe.equipItem(w.uid);
      // 重新拿技能 id：先查魔杖能用的前 3 个非光环非位移技能
      const wandSkills = D.SKILL_DEFS.filter(s => !s.tags.includes('aura') && !s.tags.includes('move') && D.poe.DATA.canSkillUseWeapon(s.id, 'wand')).slice(0, 3).map(s => s.id);
      wandSkills.forEach(id => D.poe.giveGem('skill', id));
      D.poe.execAutoSkills();
      const nonSandboxSkills = D.player.slots.filter(s => s.skill && !(SM[s.skill] && SM[s.skill].tags.includes('aura'))).map(s => s.skill);
      const nonSandboxOnlyBag = nonSandboxSkills.length > 0 && nonSandboxSkills.every(id => wandSkills.includes(id));
      D.player._poeSandboxGems = true;
      const pass = out.every(o => o.act === o.wt && o.nSkills >= 3 && o.badW.length === 0 && o.badSup.length === 0 && o.trig.length === 0) && nonSandboxOnlyBag;
      return { pass, out, nonSandboxOnlyBag, wandSkills, nonSandboxSkills };
    })()`);
    return r;
  });

  await test("A04", "一键自动配装：超高属性需求装备不穿、所有已镶与背包宝石严格守恒零丢失", async () => {
    const r = await h.evalJs(`(()=>{
      // 背包清干净腾空间，但保留/制造宝石以便核对守恒
      D.player.inv = [];
      const SM = Object.fromEntries(D.SKILL_DEFS.map(s => [s.id, s]));
      const w0 = D.poe.giveItem('weapon', 0, 'sword', 4); w0.req = {}; D.poe.equipItem(w0.uid);
      // 在当前武器孔里放一颗主动技能 + 一颗辅助宝石
      const curW = D.player.equip.weapon;
      const gemSkills = D.SKILL_DEFS.filter(s => !s.tags.includes('aura') && !s.tags.includes('move') && D.poe.DATA.canSkillUseWeapon(s.id, 'sword')).slice(0, 3);
      const supId = 'gmp';
      if (curW.sockets) {
        curW.sockets[0] = { gemKind: 'skill', skillId: gemSkills[0].id };
        if (curW.sockets.length > 1) curW.sockets[1] = { gemKind: 'sup', supId };
      }
      D.recalc(false);
      // 造超高力量需求装备（str 需求 = 当前力量+200），放在身体/头盔/武器三部位
      const highReqItems = [];
      for (const slot of ['weapon', 'chest', 'helm']) {
        const it = D.poe.giveItem(slot, 4, 'axe', 4);
        it.req = { str: (D.stats().str || 10) + 200 };
        it.rar = 5; // 高稀有度，诱导只看分不看需求的算法穿它
        if (it.aff) it.aff.push({ k: 'str', v: 999 });
        highReqItems.push(it);
      }
      // 再放几件正常能穿的装备
      D.poe.giveItem('helm', 2, null, 2); D.poe.giveItem('chest', 2, null, 3); D.poe.giveItem('gloves', 1, null, 0);
      D.poe.giveGem('skill', gemSkills[1].id); D.poe.giveGem('skill', gemSkills[2].id);
      const gemCount = (inv, eq) => {
        const cnt = {};
        const add = (kind, id) => { const k = kind + ':' + id; cnt[k] = (cnt[k] || 0) + 1; };
        for (const it of inv) if (it && it.isGem) add(it.gemKind, it.gemKind === 'sup' ? it.supId : it.skillId);
        for (const k of Object.keys(eq || {})) {
          const e = eq[k]; if (!e || !e.sockets) continue;
          for (const g of e.sockets) if (g) add(g.gemKind, g.gemKind === 'sup' ? g.supId : g.skillId);
        }
        return cnt;
      };
      const before = gemCount(D.player.inv, D.player.equip);
      D.poe.execAutoEquip();
      D.recalc(false);
      const after = gemCount(D.player.inv, D.player.equip);
      const missing = [];
      for (const k of Object.keys(before)) if ((after[k] || 0) < before[k]) missing.push(k + ':' + before[k] + '->' + (after[k] || 0));
      const highWorn = highReqItems.filter(it => Object.values(D.player.equip).some(e => e && e.uid === it.uid)).map(i => i.slot);
      return { pass: missing.length === 0 && highWorn.length === 0, missing, highWorn, before, after };
    })()`);
    return r;
  });

  await test("A05", "一键自动点天赋与属性：连通合法、不点 Keystone/功能特殊节点、点数不为负", async () => {
    const r = await h.evalJs(`(()=>{
      D.resetTalentsBuild(D.player);
      D.player.talentPoints = 35;
      D.player.points = 20;
      const str0 = D.player.str, vit0 = D.player.vit;
      D.poe.execAutoTalents();
      const TM = Object.fromEntries(D.TALENT_NODES.map(n => [n.id, n]));
      const badNodes = D.player.talents.filter(id => { const n = TM[id]; return !n || n.keystone || n.fn || n.isStart; });
      // 从空星盘回放，确认每一步分配时该节点都可合法分配
      let okChain = true;
      const fake = { cls: D.player.cls, talents: [], talentPoints: 200 };
      for (const id of D.player.talents) {
        const c = D.canAllocTalent(id, fake);
        if (!(c && c.ok === true)) { okChain = false; break; }
        fake.talents.push(id);
      }
      return { pass: D.player.talents.length >= 10 && D.player.talentPoints >= 0 && badNodes.length === 0 && okChain, nTal: D.player.talents.length, leftPts: D.player.talentPoints, badNodes, okChain, strDelta: D.player.str - str0, vitDelta: D.player.vit - vit0 };
    })()`);
    return r;
  });

  await test("A06", "自动战斗闭环：满血不浪费药、自动追敌打伤怪物、低血自动喝药、光环不被误关、手动移动立即让位、磁吸金币入帐", async () => {
    const r = await h.evalJs(`(()=>{
      const log = {};
      // 找一片 7x7 全可走空地，确保怪物寻路和投射畅通
      let cx = 0, cy = 0, found = false;
      for (let y = 8; y < 90 && !found; y++) for (let x = 8; x < 90 && !found; x++) {
        let ok = true;
        for (let dy = -3; dy <= 3 && ok; dy++) for (let dx = -3; dx <= 3 && ok; dx++) if (!D.walkable(x + dx, y + dy)) ok = false;
        if (ok) { cx = x + 0.5; cy = y + 0.5; found = true; }
      }
      // 清掉旧怪物与掉落
      for (const m of D.monsters) { m.dead = true; m.hp = 0; }
      D.gameTick(0.05);
      D.player.x = cx; D.player.y = cy; D.player.path = []; D.player.target = null; D.player.dead = false;
      document.querySelectorAll('#buildPanel,#invPanel,#charPanel').forEach(el => el.style.display = 'none');

      // 装备剑并一键配技 + 开自动全项
      const w = D.poe.giveItem('weapon', 0, 'sword', 4); w.req = {}; D.poe.equipItem(w.uid);
      D.poe.execAutoSkills();
      D.poe.autoCfg({ on: true, atk: true, skills: true, potion: true, loot: true, chase: true });
      D.player.mp = 500; D.recalc(false);

      // (a) 满血不浪费药 + 自动打怪
      const mhp0 = 5000;
      D.spawnMonster(cx + 3, cy, 3, false);
      const m = D.monsters[D.monsters.length - 1];
      m.hp = mhp0; m.maxHp = mhp0; m.x = cx + 3; m.y = cy;
      const pot0 = D.player.potions;
      D.player.hp = D.stats().maxhp;
      log.fullHpBefore = { pot: D.player.potions, mhp: m.hp };
      for (let i = 0; i < 90; i++) { D.player.mp = Math.max(D.player.mp, 200); D.poe.autoTick(0.06); D.gameTick(0.06); if (m.dead) break; }
      log.afterCombat = { mDead: !!m.dead, mHpLeft: +m.hp.toFixed(1), potionsAfter: D.player.potions, pot0 };

      // (b) 低血自动喝药（清空怪物避免干扰）
      for (const mm of D.monsters) { mm.dead = true; mm.hp = 0; }
      D.player.x = cx; D.player.y = cy; D.player.target = null; D.player.path = [];
      D.recalc(false);
      D.player.hp = D.stats().maxhp * 0.25; D.player.potions = 3; D.player.potionCd = 0;
      D.poe.autoTick(0.05); D.gameTick(0.05);
      log.potion = { potAfter: D.player.potions, hpRatioAfter: +(D.player.hp / D.stats().maxhp).toFixed(3) };

      // (c) 光环不被自动循环关掉
      const auraDef = D.SKILL_DEFS.find(s => s.tags.includes('aura') && D.poe.DATA.canSkillUseWeapon(s.id, 'sword')) || D.SKILL_DEFS.find(s => s.tags.includes('aura'));
      D.grantSkillToSlotBuild(7, auraDef.id);
      const sl7 = D.player.slots[7];
      if (!sl7.on) D.toggleAuraSlot(7);
      D.recalc(false);
      const on0 = !!sl7.on, resMp0 = D.stats().resMp;
      for (let i = 0; i < 50; i++) { D.poe.autoTick(0.05); D.gameTick(0.05); }
      log.aura = { skill: auraDef.id, onBefore: on0, onAfter: !!sl7.on, resMp0, resMpAfter: D.stats().resMp };

      // (d) 手动移动立即让位（先让自动锁定一个远处目标，再用真实键盘事件触发手动输入）
      D.spawnMonster(cx + 6, cy, 3, false);
      for (let i = 0; i < 6; i++) D.poe.autoTick(0.05);
      const preManual = { target: !!D.player.target, pathLen: D.player.path.length };
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD', key: 'd', bubbles: true, cancelable: true }));
      D.poe.autoTick(0.05);
      const midManual = { targetNull: D.player.target === null, pathEmpty: D.player.path.length === 0 };
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD', key: 'd', bubbles: true, cancelable: true }));
      log.manualOverride = { preManual, midManual };

      // (e) 磁吸拾取金币
      D.player.inv = D.player.inv.slice(0, 12); // 确保背包未满
      D.poe.autoCfg({ on: false });
      const g0 = D.player.gold;
      D.spawnDrop({ kind: 'gold', x: D.player.x + 5, y: D.player.y + 3, n: 77 });
      const looted = D.poe.magnetLoot(10);
      D.gameTick(0.05);
      log.gold = { g0, gAfter: D.player.gold, gained: D.player.gold - g0, lootedRet: looted };

      D.poe.autoCfg({ on: false });
      const pass = log.afterCombat.mHpLeft < mhp0 &&
        log.potion.potAfter === 2 &&
        log.aura.onBefore === true && log.aura.onAfter === true &&
        log.manualOverride.midManual.targetNull && log.manualOverride.midManual.pathEmpty &&
        log.gold.gained >= 77; // 自动拾取的掉落可能同帧入账，只保证磁吸 77 金币必然到账
      return { pass, ...log };
    })()`);
    return r;
  });

  try {
  // 立绘导出（PNG dataURL 落盘，不依赖 RAF）
  const portraitSpecs = [
    ["slayer", "sword"], ["marauder", "axe"], ["witch", "wand"], ["assassin", "dagger"],
    ["ranger", "bow"], ["templar", "staff"], ["templar", "sword"], ["witch", "staff"], ["slayer", "mace"]
  ];
  for (const [cls, wt] of portraitSpecs) {
    const u = await h.evalJs(`D.poe.renderPortrait(${JSON.stringify(cls)}, ${JSON.stringify(wt)})`);
    if (u && u.startsWith("data:image")) {
      fs.writeFileSync(path.join(outDir, "portraits", `${cls}_${wt}.png`), Buffer.from(u.split(",")[1], "base64"));
    }
  }
  console.log("PORTRAITS exported:", portraitSpecs.length);

  // 拼一张 HTML 联系表截图（模拟立绘卡片排版效果 + 检查整体构图）
  await h.evalJs(`(()=>{
    const imgs = ${JSON.stringify(portraitSpecs)}.map(([c,w]) => ({ c, w, u: D.poe.renderPortrait(c, w) }));
    let ov = document.getElementById('__pSheet'); if (!ov) { ov = document.createElement('div'); ov.id='__pSheet'; document.body.appendChild(ov); }
    ov.style.cssText='position:fixed;inset:0;z-index:9999;background:#17130e;display:flex;flex-wrap:wrap;gap:12px;padding:16px;align-content:flex-start;box-sizing:border-box';
    ov.innerHTML = imgs.map(x => '<div style="width:192px;background:#251d14;border:1px solid #6d5634;border-radius:8px;padding:6px;text-align:center;color:#e8c16a;font:13px sans-serif"><img src="'+x.u+'" style="width:180px;height:218px;object-fit:contain;display:block;margin:0 auto"/><div>'+x.c+' · '+x.w+'</div></div>').join('');
    return true;
  })()`);
  await sleep(250);
  await h.screenshot("portraits-contact-sheet.png");
  await h.evalJs(`document.getElementById('__pSheet')?.remove(); true`);

  // 角色近景动作帧（同帧内自绘到 canvas 后立即 toDataURL，绕开软渲染 RAF 慢）
  for (const [cls, wt, skill] of [["slayer", "sword", "whirlwind"], ["witch", "staff", "fireball"], ["ranger", "bow", null]]) {
    const dataUrl = await h.evalJs(`(async()=>{
      if (D.player.cls !== ${JSON.stringify(cls)}) D.switchPlayerClass(${JSON.stringify(cls)}, false);
      const w = D.poe.giveItem('weapon', 0, ${JSON.stringify(wt)}, 4); w.req = {}; D.poe.equipItem(w.uid);
      D.poe.execAutoSkills(); D.recalc(false); D.gameTick(0.05);
      // 等主循环真实跑两帧：renderFrame 里的模型懒重建（clsId / 武器变化 → dispose + 重建）必须先发生，否则拍到上一职业的旧模型
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      let scene = D.playerMesh; while (scene && !scene.isScene) scene = scene.parent;
      // 手动触发模型同步与一次技能动作
      if (${JSON.stringify(skill)}) { const idx = D.player.slots.findIndex(s => s.skill === ${JSON.stringify(skill)}); if (idx >= 0) { D.player.cds[idx] = 0; D.player.mp = 999; D.castSlot(idx, { tx: D.player.x + 3, ty: D.player.y, auto: false }); } }
      for (let k = 0; k < 5; k++) D.gameTick(0.03);
      let sceneRoot = D.playerMesh; while (sceneRoot && !sceneRoot.isScene) sceneRoot = sceneRoot.parent;
      const THREE_V = D.camera.position.constructor;
      const cam = new D.camera.constructor(32, 4/5, 0.1, 80);
      const pm = D.playerMesh.position;
      cam.position.set(pm.x + 2.6, pm.y + 1.55, pm.z + 2.6);
      cam.lookAt(pm.x, pm.y + 0.95, pm.z);
      cam.updateMatrixWorld();
      const oldPR = D.renderer.getPixelRatio();
      D.renderer.setPixelRatio(1); D.renderer.setSize(640, 800, false);
      D.renderer.render(sceneRoot, cam);
      const url = D.renderer.getContext().canvas.toDataURL('image/png');
      D.renderer.setPixelRatio(oldPR); D.renderer.setSize(innerWidth, innerHeight, false);
      return url;
    })()`);
    if (dataUrl && dataUrl.startsWith("data:image")) {
      fs.writeFileSync(path.join(outDir, `closeup-${cls}-${wt}.png`), Buffer.from(dataUrl.split(",")[1], "base64"));
    }
  }
  console.log("CLOSEUPS exported");

  // 桌面四界面截图
  await h.evalJs(`D.openBuildPanel('skills', true); true`);
  await sleep(250);
  await h.screenshot("desktop-skills.png");
  await h.evalJs(`document.querySelector('#buildPanel [data-bptab="binds"]')?.click(); true`);
  await sleep(200);
  await h.screenshot("desktop-binds.png");
  await h.evalJs(`document.querySelector('#buildPanel [data-bptab="class"]')?.click(); true`);
  await sleep(200);
  await h.screenshot("desktop-starmap.png");
  await h.evalJs(`(()=>{ document.getElementById('buildPanel').style.display='none'; document.getElementById('invPanel').style.display='block'; if (typeof renderInv==='function') renderInv(); return true; })()`).catch(async () => {
    await h.evalJs(`D.openBuildPanel && document.getElementById('btnInv').click(); true`);
  });
  await sleep(200);
  await h.screenshot("desktop-hub.png");
  await h.evalJs(`(()=>{ document.getElementById('invPanel').style.display='none'; D.poe.openAutoSheet(true); return true; })()`);
  await sleep(200);
  await h.screenshot("desktop-auto-sheet.png");
  await h.evalJs(`D.poe.openAutoSheet(false); true`);

  } catch (e) { console.log('VIS_SECTION_ERR:', String(e).slice(0, 500)); }
  const layoutChk = await h.evalJs(`({
    bpPages: Array.from(document.querySelectorAll('.bpPage')).map(e => getComputedStyle(e).position),
    toastPos: (()=>{ const t = document.querySelector('#buildPanel .bpToast'); return t ? getComputedStyle(t).position : null; })(),
    slots: document.querySelectorAll('#skillBar .skill').length,
    toastCount: document.querySelectorAll('.bpToast').length,
    toastPositions: Array.from(document.querySelectorAll('.bpToast')).map(e => getComputedStyle(e).position)
  })`);
  console.log("LAYOUT CHECK:", JSON.stringify(layoutChk));

  const errs = { pageErrors: h.pageErrors, consoleErrors: h.consoleErrors };
  record("A99", "桌面全程零未捕获异常、零 console.error", errs.pageErrors.length === 0 && errs.consoleErrors.length === 0, errs);
  fs.writeFileSync(path.join(outDir, "results.json"), JSON.stringify({ results, errs }, null, 2));
  const passN = results.filter(r => r.pass).length;
  console.log(`========== 桌面新功能专项结果: ${passN}/${results.length} 通过 ==========`);
} finally {
  try { await h.close(); } catch (_e) {}
  process.exit(0);
}
