// 《星辉秘境》画质链路专项：同一游戏五档（2D/性能/流畅/标准/高清）实时切换 + 硬件推荐 + 移动端默认 2D
// 在真显卡上跑：校验每档像素比/阴影/辉光/AO/2D 渲染器/绘制路径一致，并输出同镜头五档截图供验收
import { launchLP } from "./lp-harness.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const html = process.argv[2] || path.resolve(HERE, "..", "versions", "星辉秘境-3D低模移动版.html");
const outDir = path.join(HERE, "test-out", "quality");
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
const near = (a, b, eps = 0.011) => Math.abs(a - b) <= eps;
const LBL = { pixel: "2D", perf: "性能", low: "流畅", standard: "标准", high: "高清" };

const TIER_EXPECT = {
  pixel:    { shadow: false, bloom: false, ao: false, pixel: true,  direct: true,  vfx: 0.5  },
  perf:     { shadow: false, bloom: false, ao: false, pixel: false, direct: true,  vfx: 0.55 },
  low:      { shadow: false, bloom: false, ao: false, pixel: false, direct: true,  vfx: 0.68 },
  standard: { shadow: true,  bloom: true,  ao: false, pixel: false, direct: false, vfx: 0.85 },
  high:     { shadow: true,  bloom: true,  ao: true,  pixel: false, direct: false, vfx: 1.0  },
};
// pixel/2D 档：真 Canvas 2D 渲染器接管（LP_2D.active、#lp2dCanvas 可见、WebGL 像素比 0.5 小缓冲）
const stateJs = `(()=>{const r=D.renderer,c=D.composer,FX=__fx.FX,t=D.twoD(),c2=document.getElementById("lp2dCanvas");return {q:D.qualityMode,pr:r.getPixelRatio(),cpr:c._pixelRatio,shadow:r.shadowMap.enabled,bloom:FX.bloom,ao:FX.ao,pixel:!!t.active,pxClass:!!c2&&c2.style.display!=="none",twoD:t.info(),direct:!!r.__directDraw,vfx:D.LP_VFX.qualityScale,txt:document.getElementById("lpBtnQuality").textContent,drawW:r.domElement.width,drawH:r.domElement.height,cssW:r.domElement.clientWidth,viewBtn:getComputedStyle(document.getElementById("lpBtnView")).display};})()`;

// ======================= 桌面端：硬件推荐 + 五档实时切换 =======================
const h = await launchLP({ html, query: "", outDir, width: 1280, height: 720, dpr: 1, headless: true });
try {
  await h.waitFor("window.__gameReady === true && !!window.D && !!D.composer", 90000);
  await h.clickSelector('#startClassPicker [data-startcls="ranger"]');
  await h.clickSelector("#btnNew");
  await h.waitFor(`D.gameState==="play"`, 15000);
  await sleep(900);

  await test("Q01", "桌面端自动按硬件推荐档启动：GPU 识别 → 推荐档 = 当前档，配置表各项与档位一致", async () => {
    const g = await h.evalJs(`({gpu:window.__glRendererName,cls:window.__gpuClass,soft:!!window.__softGL,rec:D.LP_MOBILE.recommendedTier,src:D.LP_MOBILE._qualitySource})`);
    const s = await h.evalJs(stateJs);
    const want = TIER_EXPECT[s.q] || null;
    const exp = { soft: "perf", discrete: "high", igp: "standard", unknown: "standard" }[g.cls];
    const ok = !!want && g.rec === exp && s.q === g.rec && g.src === "auto" && s.shadow === want.shadow && s.bloom === want.bloom && s.ao === want.ao && s.pixel === want.pixel && s.direct === want.direct && near(s.vfx, want.vfx) && near(s.pr, s.cpr) && s.txt.includes(LBL[s.q]);
    return { pass: ok, gpu: g, state: s, expectTier: exp, want };
  });

  for (const q of ["pixel", "perf", "low", "standard", "high"]) {
    await test(`Q02-${q}`, `切到「${LBL[q]}」档：像素比/阴影/辉光/AO/2D 渲染器/绘制路径/粒子缩放全部按配置表生效，composer 与画布像素比一致`, async () => {
      await h.evalJs(`D.LP_MOBILE.setQualityMode(${JSON.stringify(q)},{persist:false});true`);
      await sleep(1400);
      const s = await h.evalJs(stateJs);
      const w = TIER_EXPECT[q];
      const prOk = q === "pixel" ? near(s.pr, 0.5) && s.twoD.cw >= 380 && s.twoD.cw <= 520 && s.twoD.zoom >= 2 : q === "high" ? near(s.pr, 1.5) : q === "standard" ? near(s.pr, 1) : q === "perf" ? near(s.pr, 0.5) : near(s.pr, 1);
      const pass = s.q === q && s.shadow === w.shadow && s.bloom === w.bloom && s.ao === w.ao && s.pixel === w.pixel && s.pxClass === w.pixel && s.direct === w.direct && near(s.vfx, w.vfx) && near(s.pr, s.cpr) && prOk && s.drawW === Math.floor(1280 * s.pr) && s.cssW === 1280 && s.txt.includes(LBL[q]) && (q === "pixel" ? s.viewBtn === "none" : s.viewBtn !== "none") && !s.twoD.trans;
      await h.screenshot(`q-${q === "pixel" ? "2d" : q}.png`);
      return { pass, state: s, expect: w };
    });
  }

  await test("Q03", "桌面端画质菜单：点「画质」弹出五档，当前 ✓ 与推荐 ★ 标注正确且不溢屏；点「标准」后实时生效并关闭菜单", async () => {
    await h.evalJs(`D.LP_MOBILE.setQualityMode("pixel",{persist:false});true`);
    await sleep(300);
    await h.clickSelector("#lpBtnQuality");
    await sleep(350);
    const m = await h.evalJs(`(()=>{const m=document.getElementById("lpQMenu"),r=m.getBoundingClientRect();return {on:m.classList.contains("on"),rows:m.querySelectorAll("[data-q]").length,cur:m.querySelector("button.cur")&&m.querySelector("button.cur").dataset.q,rec:m.querySelector("button.rec")&&m.querySelector("button.rec").dataset.q,inView:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,head:m.querySelector(".lpqRec").textContent};})()`);
    await h.screenshot("q-menu-desktop.png");
    await h.clickSelector('#lpQMenu [data-q="standard"]');
    await sleep(1200);
    const after = await h.evalJs(`({q:D.qualityMode,menuOn:document.getElementById("lpQMenu").classList.contains("on")})`);
    return { pass: m.on && m.rows === 5 && m.cur === "pixel" && m.rec === await h.evalJs("D.LP_MOBILE.recommendedTier") && m.inView && /推荐/.test(m.head) && after.q === "standard" && !after.menuOn, menu: m, after };
  });

  await test("Q04", "FX 面板手动关掉全部后处理后走直连渲染，再开回辉光则回到 composer（绘制路径同步）", async () => {
    await h.evalJs(`__fx.setFX("bloom",false);__fx.setFX("ao",false);true`);
    const off = await h.evalJs(stateJs);
    await h.evalJs(`__fx.setFX("bloom",true);true`);
    const on = await h.evalJs(stateJs);
    await h.evalJs(`D.LP_MOBILE.setQualityMode("high",{persist:false});true`);
    return { pass: off.direct === true && on.direct === false, off, on };
  });

  await test("Q99", "桌面端全程零控制台报错、零页面异常", async () => {
    const errs = [...h.consoleErrors, ...h.pageErrors, ...h.logs.filter(l => l.type === "log-error").map(l => l.text)];
    return { pass: errs.length === 0, errors: errs.slice(0, 8) };
  });
} finally {
  await h.close();
}

// ======================= 移动端：默认 2D 档 + 推荐低模 3D =======================
const m = await launchLP({ html, query: "?touch=1", outDir, width: 390, height: 844, dpr: 3, mobile: true, headless: true });
try {
  await m.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await m.waitFor("window.__gameReady === true && !!window.D && !!D.composer", 90000);
  await sleep(600);
  await test("Q05", "手机 390×844@3x 默认 2D 档：真 2D 渲染器接管（原生宽≈195px 整数 2× 放大）、推荐档为流畅(低模 3D)", async () => {
    const s = await m.evalJs(stateJs);
    const g = await m.evalJs(`({isMobile:D.isMobile,rec:D.LP_MOBILE.recommendedTier,cls:window.__gpuClass,gpu:window.__glRendererName})`);
    const pass = g.isMobile && s.q === "pixel" && g.rec === "low" && s.pxClass && s.pixel && s.twoD.cw >= 185 && s.twoD.cw <= 215 && s.twoD.zoom === 2 && !s.shadow && !s.bloom && !s.ao;
    await m.screenshot("q-mobile-2d-title.png");
    return { pass, gpu: g, state: s };
  });
  await m.clickSelector('#startClassPicker [data-startcls="witch"]');
  await m.clickSelector("#btnNew");
  await m.waitFor(`D.gameState==="play"`, 15000);
  await sleep(1200);
  await test("Q06", "手机进入游戏后弹出一次推荐提示（当前 2D → 推荐流畅），点「切换」实时切到低模 3D 并关闭提示", async () => {
    await m.waitFor(`!!document.getElementById("lpQToast")`, 8000);
    const t = await m.evalJs(`({txt:document.getElementById("lpQToast").textContent,on:document.getElementById("lpQToast").classList.contains("on")})`);
    await m.screenshot("q-mobile-2d-recommend.png");
    await m.clickSelector('#lpQToast [data-qact="go"]');
    await sleep(1500);
    const s = await m.evalJs(stateJs);
    const gone = await m.evalJs(`!document.getElementById("lpQToast")`);
    const pass = /2D/.test(t.txt) && /流畅/.test(t.txt) && t.on && s.q === "low" && !s.pxClass && !s.pixel && gone && near(s.vfx, 0.68) && s.pr <= 1;
    await m.screenshot("q-mobile-low3d.png");
    return { pass, toast: t, state: s };
  });
  await test("Q07", "手机横屏 844×390 切到 2D 档：resize 后 2D 相机按新视口重算（原生宽≈422px、2× 放大）且 2D 渲染器仍接管", async () => {
    await m.send("Emulation.setDeviceMetricsOverride", { width: 844, height: 390, deviceScaleFactor: 3, mobile: true });
    await m.evalJs(`window.dispatchEvent(new Event("resize"))`);
    await m.evalJs(`D.LP_MOBILE.setQualityMode("pixel",{persist:false});true`);
    await sleep(1200);
    const s = await m.evalJs(stateJs);
    const pass = s.q === "pixel" && s.pxClass && s.pixel && s.twoD.cw >= 400 && s.twoD.cw <= 450 && s.twoD.zoom === 2 && near(s.pr, s.cpr);
    await m.screenshot("q-mobile-landscape-2d.png");
    return { pass, state: s };
  });
  await test("Q98", "移动端全程零控制台报错、零页面异常", async () => {
    const errs = [...m.consoleErrors, ...m.pageErrors, ...m.logs.filter(l => l.type === "log-error").map(l => l.text)];
    return { pass: errs.length === 0, errors: errs.slice(0, 8) };
  });
} finally {
  await m.close();
}

fs.writeFileSync(path.join(outDir, "results.json"), JSON.stringify({ time: new Date().toISOString(), html, results }, null, 2));
const okN = results.filter(r => r.pass).length;
console.log(`\n[QUALITY] ${okN}/${results.length} passed -> ${outDir}`);
process.exit(okN === results.length ? 0 : 1);
