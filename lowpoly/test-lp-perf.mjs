// 《星辉秘境》低模移动版 —— 系统性能压测 v2（真实 draw call 逐帧统计 + 自然CD实战 / 超频极限压力双口径）
import { launchLP } from "./lp-harness.mjs";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const html = process.argv[2] || path.resolve(HERE, "..", "versions", "星辉秘境-3D低模移动版.html");
const outDir = path.join(HERE, "test-out", "perf");
fs.mkdirSync(outDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const htmlSize = fs.statSync(html).size;
const gzipSize = zlib.gzipSync(fs.readFileSync(html), { level: 9 }).length;
const report = {
  html, htmlBytes: htmlSize, htmlMiB: +(htmlSize / 1048576).toFixed(3), gzipKiB: +(gzipSize / 1024).toFixed(1),
  note: "显示器 180Hz vsync（1 tick=5.556ms，帧间隔为 5.556ms 整数倍）；桌面高清开阴影、手机流畅关阴影；自然CD口径不清 CD，极限超频口径每 120ms 强清 CD 连发仅作压力参考；测试期给怪 5e7 血避免窗口内减员掉装干扰，给玩家补蓝保命隔离续航变量。",
  scenarios: [], gpuDesktop: "", gpuMobile: ""
};

// 自然冷却施法：按真实 CD 与蓝耗释放（不清 cds），覆盖非光环主动技能
const naturalLoopCode = `
  const nSlots = Math.min(8, D.player.slots.length);
  for (let k = 0; k < 2; k++) {
    window.__lpPerfCursor = ((window.__lpPerfCursor || 0) + 1) % Math.max(1, nSlots);
    const s = window.__lpPerfCursor % nSlots;
    const sl = D.player.slots[s];
    if (sl && sl.skill && !sl.on && !(D.SKILL_DEFS[sl.skill] && D.SKILL_DEFS[sl.skill].aura)) {
      const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 5;
      D.castSlot(s, { tx: D.player.x + Math.cos(a) * r, ty: D.player.y + Math.sin(a) * r });
    }
  }
`;

// 超频极限压力：强清 CD，高压测 VFX 池 / draw call 极限
const stressLoopCode = `
  const nSlots = Math.min(8, D.player.slots.length);
  for (let k = 0; k < 3; k++) {
    const s = Math.floor(Math.random() * nSlots);
    const sl = D.player.slots[s];
    if (sl && sl.skill && !sl.on && !(D.SKILL_DEFS[sl.skill] && D.SKILL_DEFS[sl.skill].aura)) {
      D.player.cds[s] = 0;
      D.castSlot(s, { tx: D.player.x + (Math.random() - 0.5) * 8, ty: D.player.y + (Math.random() - 0.5) * 8 });
    }
  }
`;

let h = null;

async function measureWindow(label, seconds, keepAliveFn) {
  await h.evalJs(`(()=>{
    if (window.__perfTimer) clearInterval(window.__perfTimer);
    if (window.__perfKeepTimer) clearInterval(window.__perfKeepTimer);
    window.__perfFrameTimes = [];
    window.__perfDrawCalls = [];
    window.__perfTris = [];
    let last = performance.now();
    window.__perfRecording = false;
    if (window.__perfRafId) cancelAnimationFrame(window.__perfRafId);
    function rec(now){
      const d = now - last; last = now;
      if (window.__perfRecording) {
        window.__perfFrameTimes.push(d);
        const ds = window.__frameDrawStats || { calls: 0, tris: 0 };
        window.__perfDrawCalls.push(ds.calls); window.__perfTris.push(ds.tris);
      }
      window.__perfRafId = requestAnimationFrame(rec);
    }
    window.__perfRafId = requestAnimationFrame(rec);
  })()`);
  if (keepAliveFn) {
    await h.evalJs(`window.__perfKeepAlive = () => { ${keepAliveFn} }; window.__perfKeepTimer = setInterval(window.__perfKeepAlive, 180);`);
  }
  await h.evalJs(`window.__perfFrameTimes = []; window.__perfDrawCalls = []; window.__perfTris = []; window.__perfRecording = true;`);
  const t0 = Date.now();
  while (Date.now() - t0 < seconds * 1000) {
    await sleep(300);
    await h.evalJs(`(()=>{ if (D.player.dead) D.player.dead = false; D.player.hp = D.stats().maxhp; D.player.mp = 9999; return true; })()`).catch(() => {});
  }
  return await h.evalJs(`(()=>{
    window.__perfRecording = false;
    if (window.__perfKeepTimer) clearInterval(window.__perfKeepTimer);
    if (window.__perfRafId) cancelAnimationFrame(window.__perfRafId);
    const raw = window.__perfFrameTimes.slice();
    const arr = raw.slice(2).sort((a,b)=>a-b);
    const n = arr.length || 1;
    const q = p => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))] || 16.7;
    const meanMs = arr.reduce((s,x)=>s+x,0) / n;
    const statsOf = a => { if (!a || !a.length) return {mean:0,med:0,max:0}; const s=a.slice().sort((x,y)=>x-y); return { mean:+(a.reduce((x,y)=>x+y,0)/a.length).toFixed(1), med:s[Math.floor(s.length/2)], p95:s[Math.min(s.length-1,Math.floor(s.length*0.95))], max:s[s.length-1] }; };
    const gl = D.renderer.getContext(), info = D.renderer.info;
    return {
      label: ${JSON.stringify(label)},
      samples: arr.length,
      fpsMean: +(1000 / (meanMs || 16.7)).toFixed(2),
      fpsMedian: +(1000 / (q(0.5) || 16.7)).toFixed(2),
      fps1LowApprox: +(1000 / (q(0.99) || 33.3)).toFixed(2),
      frameMsMean: +meanMs.toFixed(2), frameMsP50: +q(0.5).toFixed(2), frameMsP95: +q(0.95).toFixed(2), frameMsP99: +q(0.99).toFixed(2),
      drawCalls: statsOf(window.__perfDrawCalls), triangles: statsOf(window.__perfTris),
      geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs ? info.programs.length : 0,
      drawBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight], pixelRatio: D.renderer.getPixelRatio(),
      monstersAlive: D.monsters.filter(m => !m.dead).length,
      vfx: D.vfxStats(), quality: D.qualityMode, isMobile: D.isMobile, shadows: D.renderer.shadowMap.enabled
    };
  })()`);
}

async function setupScene(presetId, mobCount) {
  return await h.evalJs(`(()=>{
    D.closeAllPanels();
    if (D.clearBattlefieldQA) D.clearBattlefieldQA();
    D.applyPresetBuild(${JSON.stringify(presetId)});
    let open=null;
    for(let x=6;x<38&&!open;x++)for(let y=6;y<38;y++){let ok=true;for(let dx=-5;dx<=5;dx++)for(let dy=-5;dy<=5;dy++)if(!D.walkable(x+dx,y+dy))ok=false;if(ok){open={x:x+0.5,y:y+0.5};break;}}
    if(!open) open = {x:D.player.x,y:D.player.y};
    D.player.x = open.x; D.player.y = open.y; D.player.path = []; D.player.target = null; D.player.moving = false;
    if (D.playerMesh) D.playerMesh.position.set(D.wx(D.player.x), 0, D.wz(D.player.y));
    D.setCamYaw(Math.PI / 4);
    D.reveal();
    let spawned = 0;
    for (let i = 0; i < ${mobCount}; i++) {
      const a = i * 2.39996, r = 1.8 + (i % 6) * 0.65;
      const mx = open.x + Math.cos(a) * r, my = open.y + Math.sin(a) * r;
      if (!D.walkable(Math.floor(mx), Math.floor(my))) continue;
      const t = ["skel", "mage", "crawler"][i % 3];
      const m = D.spawnTypedMob(t, mx, my, i % 5 === 0, i === 0 && ${mobCount} > 20);
      if (m) { m.hp = m.maxhp = 5e7; m.spd = 0.5; m.dmg = 0; spawned++; }
    }
    D.player.dex = 120; D.recalc(true); D.player.mp = 9999; D.player.hp = D.stats().maxhp;
    return { open, spawned, preset: ${JSON.stringify(presetId)} };
  })()`);
}

async function gpuName() {
  return await h.evalJs(`(()=>{const gl=D.renderer.getContext(),ext=gl.getExtension("WEBGL_debug_renderer_info");return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);})()`);
}

try {
  // ================= 桌面组（非触控高清桌面口径） =================
  h = await launchLP({ html, outDir, width: 1920, height: 1080, dpr: 1, mobile: false, headless: false });
  await h.waitFor("window.__gameReady === true && !!window.D", 60000);
  await h.evalJs(`D.startPlay()`);
  await sleep(1000);
  report.gpuDesktop = await gpuName();

  await h.evalJs(`D.setQualityMode("high");`);
  await sleep(600);
  await setupScene("p_coc", 32);
  await sleep(600);
  const s1 = await measureWindow("desktop-1920x1080-high-32mobs-naturalCD", 5, naturalLoopCode);
  await h.screenshot("perf-01-desktop-1080p-high.png");
  report.scenarios.push({ id: "P01", loadMode: "自然CD实战", ...s1, modeLabel: "桌面 1080p · 高清开阴影 · 32 怪群 · 自然CD连发 · CPU 1×" });
  console.log("P01", JSON.stringify({ fpsMean: s1.fpsMean, fpsMed: s1.fpsMedian, p95: s1.frameMsP95, dcMean: s1.drawCalls.mean, dcP95: s1.drawCalls.p95, tex: s1.textures }));

  await h.send("Emulation.setDeviceMetricsOverride", { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false });
  await h.evalJs(`window.dispatchEvent(new Event("resize"));`);
  await sleep(600);
  await setupScene("p_coc", 50);
  await sleep(600);
  const s2 = await measureWindow("desktop-2560x1440-high-50mobs-naturalCD", 5, naturalLoopCode);
  await h.screenshot("perf-02-desktop-2k-high.png");
  report.scenarios.push({ id: "P02", loadMode: "自然CD实战", ...s2, modeLabel: "桌面原生 2K (2560×1440) · 高清开阴影 · 50 怪群 · 自然CD连发 · CPU 1×" });
  console.log("P02", JSON.stringify({ fpsMean: s2.fpsMean, fpsMed: s2.fpsMedian, p95: s2.frameMsP95, dcMean: s2.drawCalls.mean, dcP95: s2.drawCalls.p95, tex: s2.textures }));

  report.desktopPageErrors = h.pageErrors.slice(0, 10);
  report.desktopConsoleErrors = h.consoleErrors.slice(0, 10);
  await h.close();
  h = null;

  // ================= 手机组（?touch=1 首次加载即生效，不 reload） =================
  h = await launchLP({ html, query: "?touch=1", outDir, width: 390, height: 844, dpr: 2, mobile: true, headless: false });
  await h.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await h.waitFor("window.__gameReady === true && !!window.D", 60000);
  await h.evalJs(`D.startPlay()`);
  await sleep(1000);
  report.gpuMobile = await gpuName();
  report.mobileDetection = await h.evalJs(`({ isMobile: D.isMobile, quality: D.qualityMode, touchClass: document.body.classList.contains("lp-mobile") })`);

  // P03 竖屏 390×844 DPR2 流畅画质 CPU 1×
  await h.evalJs(`D.setQualityMode("low");`);
  await setupScene("p_barrage", 30);
  await sleep(700);
  const s3 = await measureWindow("mobile-390x844-dpr2-low-cpu1x-30mobs-naturalCD", 5, naturalLoopCode);
  await h.screenshot("perf-03-mobile-portrait-low.png");
  report.scenarios.push({ id: "P03", loadMode: "自然CD实战", ...s3, modeLabel: "手机竖屏 390×844 (DPR2，低画质 pixelRatio=1.1/缩放0.68) · 流畅画质 · 30 怪群 · 自然CD · CPU 1×" });
  console.log("P03", JSON.stringify({ fpsMean: s3.fpsMean, fpsMed: s3.fpsMedian, p95: s3.frameMsP95, dcMean: s3.drawCalls.mean, isMob: s3.isMobile, drawBuffer: s3.drawBuffer }));

  // P04 横屏 844×390 DPR2 流畅画质 CPU 1×
  await h.send("Emulation.setDeviceMetricsOverride", { width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
  await h.evalJs(`window.dispatchEvent(new Event("resize")); D.setQualityMode("low");`);
  await sleep(700);
  await setupScene("p_coc", 30);
  await sleep(600);
  const s4 = await measureWindow("mobile-844x390-dpr2-low-cpu1x-30mobs-naturalCD", 5, naturalLoopCode);
  await h.screenshot("perf-04-mobile-landscape-low-cpu1x.png");
  report.scenarios.push({ id: "P04", loadMode: "自然CD实战", ...s4, modeLabel: "手机横屏 844×390 · 流畅画质 · 30 怪群 · 自然CD · CPU 1×" });
  console.log("P04", JSON.stringify({ fpsMean: s4.fpsMean, fpsMed: s4.fpsMedian, p95: s4.frameMsP95, dcMean: s4.drawCalls.mean }));

  // P05 横屏 流畅画质 CPU 4× 节流（自然CD实战）
  await h.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await setupScene("p_coc", 30);
  await sleep(600);
  const s5 = await measureWindow("mobile-844x390-dpr2-low-cpu4x-30mobs-naturalCD", 5, naturalLoopCode);
  await h.screenshot("perf-05-mobile-landscape-low-cpu4x.png");
  report.scenarios.push({ id: "P05", loadMode: "自然CD实战", ...s5, modeLabel: "手机横屏 844×390 · 流畅画质 · 30 怪群 · 自然CD · CPU 4× 节流" });
  console.log("P05", JSON.stringify({ fpsMean: s5.fpsMean, fpsMed: s5.fpsMedian, p95: s5.frameMsP95, dcMean: s5.drawCalls.mean }));

  // P06 横屏 流畅画质 CPU 4× 节流 超频极限压力（强清 CD）
  await setupScene("p_coc", 30);
  await sleep(400);
  const s6 = await measureWindow("mobile-844x390-dpr2-low-cpu4x-30mobs-STRESS", 5, stressLoopCode);
  await h.screenshot("perf-06-mobile-landscape-low-cpu4x-stress.png");
  report.scenarios.push({ id: "P06", loadMode: "超频极限压力", ...s6, modeLabel: "手机横屏 844×390 · 流畅画质 · 30 怪群 · 强清CD超频压力 · CPU 4× 节流" });
  console.log("P06", JSON.stringify({ fpsMean: s6.fpsMean, fpsMed: s6.fpsMedian, p95: s6.frameMsP95, dcMean: s6.drawCalls.mean }));

  // P07 横屏 高清画质 CPU 4× 节流 自然CD对照
  await h.evalJs(`D.setQualityMode("high");`);
  await sleep(600);
  await setupScene("p_coc", 30);
  await sleep(500);
  const s7 = await measureWindow("mobile-844x390-dpr2-high-cpu4x-30mobs-naturalCD", 4, naturalLoopCode);
  await h.screenshot("perf-07-mobile-landscape-high-cpu4x.png");
  report.scenarios.push({ id: "P07", loadMode: "自然CD实战", ...s7, modeLabel: "手机横屏 844×390 · 高清画质对照 · 30 怪群 · 自然CD · CPU 4× 节流" });
  console.log("P07", JSON.stringify({ fpsMean: s7.fpsMean, fpsMed: s7.fpsMedian, p95: s7.frameMsP95, dcMean: s7.drawCalls.mean }));

  // P08 横屏 流畅画质 CPU 4× 节流 50 怪高密度潮 自然CD
  await h.evalJs(`D.setQualityMode("low");`);
  await sleep(600);
  await setupScene("p_coc", 50);
  await sleep(600);
  const s8 = await measureWindow("mobile-844x390-dpr2-low-cpu4x-50mobs-naturalCD", 5, naturalLoopCode);
  await h.screenshot("perf-08-mobile-landscape-low-cpu4x-50mobs.png");
  report.scenarios.push({ id: "P08", loadMode: "自然CD实战", ...s8, modeLabel: "手机横屏 844×390 · 流畅画质 · 50 怪群高密度潮 · 自然CD · CPU 4× 节流" });
  console.log("P08", JSON.stringify({ fpsMean: s8.fpsMean, fpsMed: s8.fpsMedian, p95: s8.frameMsP95, dcMean: s8.drawCalls.mean }));

  await h.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  report.pageErrors = h.pageErrors.slice(0, 10);
  report.consoleErrors = h.consoleErrors.slice(0, 10);
} catch (e) {
  report.error = String(e.stack || e);
  console.error("PERF ERROR:", report.error);
} finally {
  fs.writeFileSync(path.join(outDir, "perf-results.json"), JSON.stringify(report, null, 2), "utf8");
  if (h) await h.close();
}
