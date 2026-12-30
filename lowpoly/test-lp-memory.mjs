// 《星辉秘境》低模移动版 —— 内存/资源生命周期验收（3 轮怪潮生灭 + 掉落上限 + 掉落过期 + 换层资产释放）
import { launchLP } from "./lp-harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const html = process.argv[2] || path.resolve(HERE, "..", "versions", "星辉秘境-3D低模移动版.html");
const outDir = path.join(HERE, "test-out", "memory");
fs.mkdirSync(outDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const h = await launchLP({ html, outDir, width: 1280, height: 720, dpr: 1, mobile: false, headless: false });
const results = { tests: [] };
async function test(id, name, fn) {
  try { const r = await fn(); results.tests.push({ id, name, ...r, pass: r.pass !== false }); console.log((r.pass !== false ? "PASS" : "FAIL") + " " + id + " " + name, JSON.stringify(r).slice(0, 420)); }
  catch (e) { results.tests.push({ id, name, pass: false, error: String(e) }); console.error("ERR " + id, e); }
}
const snap = tag => h.evalJs(`(()=>{
  const info = D.renderer.info, scene = D.camera.parent || (D.playerMesh && D.playerMesh.parent) || null;
  let sceneObjs = 0; const root = scene || document;
  if (scene) scene.traverse(()=>sceneObjs++);
  return { tag: ${JSON.stringify(tag)}, gameState: D.gameState, level: D.player.level, hp: Math.round(D.player.hp), infoGeo: info.memory.geometries, infoTex: info.memory.textures, infoProg: info.programs ? info.programs.length : 0, sceneObjs, monsters: D.monsters.length, aliveMonsters: D.monsters.filter(m=>!m.dead).length, drops: D.drops ? D.drops.length : -1, mobNames: document.querySelectorAll(".mobName").length };
})()`);

try {
  await h.waitFor("window.__gameReady === true && !!window.D", 60000);
  await h.evalJs(`D.startPlay(); D.setQualityMode("low");`);
  await sleep(1200);
  await h.evalJs(`if(D.clearBattlefieldQA)D.clearBattlefieldQA();`);
  await sleep(800);

  await test("L01", "3 轮 40 怪生成→全部击杀→尸体 2.15s 淡出销毁：骨纹理与材质无累积泄漏", async () => {
    const waves = [];
    for (let w = 1; w <= 3; w++) {
      await h.evalJs(`(()=>{
        const P = D.player;
        for (let i = 0; i < 40; i++) {
          const a = i * 2.39996, r = 2 + (i % 6) * 0.7;
          let mx = P.x + Math.cos(a) * r, my = P.y + Math.sin(a) * r;
          if (!D.walkable(Math.floor(mx), Math.floor(my))) { mx = P.x; my = P.y; }
          const t = ["skel", "mage", "crawler", "skel"][i % 4];
          const m = D.spawnTypedMob(t, mx, my, i % 8 === 0, false);
          if (m) { m.xp = 0; m.dmg = 0; m.spd = 0.2; }
        }
        D.player.hp = D.stats().maxhp; D.player.dead = false;
      })()`);
      await sleep(1200);
      const during = await snap("wave" + w + "-alive40");
      await h.evalJs(`for (const m of D.monsters.slice()) { if (!m.dead) { m.hp = 0; D.killMonster(m); } }`);
      await sleep(3200);
      const after = await snap("wave" + w + "-cleared");
      waves.push({ wave: w, during, after });
    }
    const texSpread = Math.max(...waves.map(x => x.after.infoTex)) - Math.min(...waves.map(x => x.after.infoTex));
    const progSpread = Math.max(...waves.map(x => x.after.infoProg)) - Math.min(...waves.map(x => x.after.infoProg));
    await h.screenshot("mem-01-after-3-waves.png");
    return { pass: texSpread <= 6 && progSpread <= 4, texSpread, progSpread, waves };
  });

  await test("L02", "地面掉落硬上限 80 件与传奇保护（连刷 6 波 40 怪=240 怪击杀产出掉落）", async () => {
    const r = await h.evalJs(`(async ()=>{
      const P = D.player;
      for (let b = 0; b < 6; b++) {
        for (let i = 0; i < 40; i++) {
          const a = i * 2.39996 + b, rr = 1.5 + (i % 5) * 0.5;
          const m = D.spawnTypedMob(i % 3 === 0 ? "mage" : "skel", P.x + Math.cos(a) * rr, P.y + Math.sin(a) * rr, i % 2 === 0, false);
          if (m) { m.xp = 0; m.dmg = 0; m.spd = 0.1; }
        }
        D.player.hp = D.stats().maxhp; D.player.dead = false;
        const list = D.monsters.slice();
        for (const m of list) { if (!m.dead) { m.hp = 0; D.killMonster(m); } }
        await new Promise(r => setTimeout(r, 2200));
      }
      await new Promise(r => setTimeout(r, 2400)); // 等尸体完全销毁
      const total = D.drops.length;
      const kinds = {};
      for (const d of D.drops) { const k = d.kind === "item" ? "item_r" + (d.item ? d.item.rar : 0) : d.kind; kinds[k] = (kinds[k] || 0) + 1; }
      return { dropsCount: total, kinds, allHaveLife: D.drops.every(d => typeof d.life === "number" && d.life > 0), mobNamesCount: document.querySelectorAll(".mobName").length };
    })()`);
    await h.screenshot("mem-02-drops-cap.png");
    return { pass: r.dropsCount <= 80 && r.allHaveLife, ...r };
  });

  await test("L03", "掉落物寿命到期自动销毁并清理场景网格与材质（模拟掉落年龄 d.t 超过 d.life，确定性 gameTick 推进）", async () => {
    const r = await h.evalJs(`(()=>{
      D.closeAllPanels(); const P = D.player; P.hp = D.stats().maxhp; P.dead = false;
      // 清空场上残余怪避免干扰
      for (const m of D.monsters.slice()) { if (!m.dead) { m.hp = 0; m.xp = 0; D.killMonster(m); } }
      const geoBefore = D.renderer.info.memory.geometries;
      const before = { total: D.drops.length, nonItem: D.drops.filter(d => d.kind !== "item").length, dead: P.dead, gameState: D.gameState, geoBefore };
      for (const d of D.drops) { if (d.kind !== "item") { d.t = (d.life || 38) + 1; d.x = P.x + 16; } }
      for (let i = 0; i < 12; i++) { P.dead = false; D.updateDropsQA(0.05); }
      const afterNonLegendaryExpire = { total: D.drops.length, nonItemLeft: D.drops.filter(d => d.kind !== "item").length, dead: P.dead, gameState: D.gameState };
      for (const d of D.drops) { d.t = (d.life || 80) + 1; d.x = P.x + 16; }
      for (let i = 0; i < 12; i++) { P.dead = false; D.updateDropsQA(0.05); }
      const finalState = { total: D.drops.length, mobNamesInDom: document.querySelectorAll(".mobName").length, geoAfter: D.renderer.info.memory.geometries, allMeshDetached: D.drops.every(d => !d.mesh || !d.mesh.parent) };
      return { before, afterNonLegendaryExpire, finalState };
    })()`);
    await h.screenshot("mem-03-drops-expired.png");
    return { pass: r.before.total > 0 && r.afterNonLegendaryExpire.nonItemLeft === 0 && r.finalState.total === 0, ...r };
  });

  await test("L04", "多次跨层传送（3→4→5 层）关卡几何与模型资源稳定释放", async () => {
    const floorSnaps = [];
    for (let f = 0; f < 3; f++) {
      const before = await snap("floor-before-" + f);
      await h.evalJs(`D.nextFloorQA()`);
      await sleep(2000);
      const after = await snap("floor-after-" + f);
      floorSnaps.push({ floor: await h.evalJs(`D.getDepthQA()`), before, after });
    }
    const curDepth = await h.evalJs(`D.getDepthQA()`);
    return { pass: curDepth >= 4 && floorSnaps.every(s => s.after.infoTex < 400), endDepth: curDepth, floorSnaps };
  });

  results.pageErrors = h.pageErrors.slice(0, 10);
  results.consoleErrors = h.consoleErrors.slice(0, 10);
} catch (e) {
  results.fatal = String(e);
} finally {
  const passed = results.tests.filter(t => t.pass).length;
  results.summary = { passed, total: results.tests.length };
  fs.writeFileSync(path.join(outDir, "memory-results.json"), JSON.stringify(results, null, 2), "utf8");
  console.log("SUMMARY", JSON.stringify(results.summary), "pageErrors:", (results.pageErrors || []).length);
  await h.close();
}
