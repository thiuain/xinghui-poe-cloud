// 《星辉秘境》低模秘境版 —— 移动端触控与性能画质适配
// 双拇指布局：左摇杆（多点触控安全）+ 右下大普攻/药瓶/3×3技能区 + 按住连发 + 朝向最近敌人的触控辅助瞄准 + 面板触控滑动。
import { LP_VFX } from "./lp-vfx.js";

// 画质链路：同一游戏 / 同一套逻辑与 UI，五档实时切换（像素 → 性能 → 流畅 → 标准 → 高清）
// 像素档 = 低分辨率渲染 + 最近邻放大 + 色阶量化/抖动，UI 仍是 DOM 不受影响
const TIERS = {
  pixel:    { label: "2D", hint: "像素俯视渲染 · 手机默认", bloom: false, ao: false, shadow: false, vfx: 0.5,  pixel: true  },
  perf:     { label: "性能", hint: "低模 3D · 最低开销",   bloom: false, ao: false, shadow: false, vfx: 0.55, pixel: false },
  low:      { label: "流畅", hint: "低模 3D · 手机推荐",   bloom: false, ao: false, shadow: false, vfx: 0.68, pixel: false },
  standard: { label: "标准", hint: "3D 阴影 + 辉光",       bloom: true,  ao: false, shadow: true,  vfx: 0.85, pixel: false },
  high:     { label: "高清", hint: "全效果 + 接触阴影",   bloom: true,  ao: true,  shadow: true,  vfx: 1.0,  pixel: false },
};
const ORDER = ["pixel", "perf", "low", "standard", "high"];
const STORE_KEY = "lpQuality";

export const LP_MOBILE = {
  isMobile: false,
  isTouchUI: false,
  qualityMode: "low", // TIERS 五档之一；移动端默认 pixel，桌面按硬件推荐
  TIERS,
  ORDER,
  gpuClass: "unknown",       // discrete / igp / soft / unknown（渲染器创建后由 lpResolveQuality 填入）
  recommendedTier: null,      // 本机推荐档
  qualityResolved: false,
  api: null,
  holdPointerId: null,
  holdSlot: -1,
  holdTimer: null,
  atkTimer: null,
  fpsSmooth: 60,

  tier(mode) { return TIERS[mode] || TIERS.low; },
  tierLabel(mode) { return this.tier(mode).label; },

  detect() {
    const qs = new URLSearchParams(location.search);
    const coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    const touchPts = (navigator.maxTouchPoints || 0) > 0 || "ontouchstart" in window;
    this.isMobile = !!(coarse || qs.get("touch") === "1" || (touchPts && Math.min(window.innerWidth, window.innerHeight) < 820));
    this.isTouchUI = this.isMobile || touchPts || qs.get("touch") === "1";
    // 优先级：?quality= > 上次手动选择 > 平台默认（移动端像素 / 桌面待硬件检测后定）
    const q = qs.get("quality");
    let saved = null; try { saved = localStorage.getItem(STORE_KEY); } catch (e) {}
    if (TIERS[q]) { this.qualityMode = q; this._qualitySource = "query"; }
    else if (TIERS[saved]) { this.qualityMode = saved; this._qualitySource = "saved"; }
    else { this.qualityMode = this.isMobile ? "pixel" : "standard"; this._qualitySource = "auto"; }
    if (this.isTouchUI) document.body.classList.add("touch");
    if (this.isMobile) document.body.classList.add("lp-mobile");
    return { isMobile: this.isMobile, isTouchUI: this.isTouchUI, qualityMode: this.qualityMode };
  },

  // 本机推荐：移动端推荐低模 3D（流畅）；桌面软渲染 → 性能、独显 → 高清、其余 → 标准
  recommendTier() {
    if (this.isMobile) return "low";
    const g = this.gpuClass || window.__gpuClass || "unknown";
    if (window.__softGL || g === "soft") return "perf";
    if (g === "discrete") return "high";
    return "standard";
  },

  // 渲染器创建后调用一次：记录 GPU 类别；桌面自动模式落到推荐档
  resolveQuality() {
    this.gpuClass = window.__gpuClass || "unknown";
    this.recommendedTier = this.recommendTier();
    if (this._qualitySource === "auto" && !this.isMobile) this.qualityMode = this.recommendedTier;
    this.qualityResolved = true;
    return this.qualityMode;
  },

  bindAPI(api) {
    this.api = api;
    this._injectCss();
    this._setupHoldCast();
    this._setupButtons();
    this._buildQualityMenu();
    this.maybeRecommendToast();
    // 首触解锁 WebAudio（iOS/Android 必须用户手势内 resume）
    const unlock = () => { try { api.ensureAudio && api.ensureAudio(); } catch (e) {} };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("touchstart", unlock, { passive: true });
    window.addEventListener("keydown", unlock);
  },

  _cssCommon() {
    return `
/* === 低模秘境版 · 移动触控与布局适配 === */
body.lp-mobile { overflow: hidden !important; position: fixed; inset: 0; width: 100vw; height: 100dvh; }
body.lp-mobile, body.lp-mobile button, body.lp-mobile .skill, body.lp-mobile #joystick { -webkit-tap-highlight-color: transparent; -webkit-user-select: none; user-select: none; }
body.lp-mobile #game { touch-action: none; }
body.lp-mobile .panel, body.lp-mobile .panel * { touch-action: pan-y; -webkit-overflow-scrolling: touch; }
body.lp-mobile .panel button, body.lp-mobile .panel .closeX, body.lp-mobile .panel [data-act] { touch-action: manipulation; }
body.lp-mobile #buildPanel, body.lp-mobile #buildPanel * { touch-action: pan-y; }
body.lp-mobile #buildPanel button, body.lp-mobile #buildPanel .bpTab, body.lp-mobile #buildPanel [data-skill], body.lp-mobile #buildPanel [data-sup], body.lp-mobile #buildPanel [data-tal] { touch-action: manipulation; }
body.touch #joystick { touch-action: none; }
/* 镜头旋转/画质小按钮放在小地图下按钮栏 */
#sysBtns .lpExtraBtn { margin-left: 3px; }
#sysBtns { flex-wrap: wrap; justify-content: flex-end; }
/* 画质链路：像素档 canvas 最近邻放大（UI 是 DOM，不受影响） */
canvas.lp-pixelated { image-rendering: pixelated; image-rendering: crisp-edges; }
.lpQMenu { position: fixed; z-index: 90; width: 216px; display: none; flex-direction: column; gap: 2px; padding: 6px; border-radius: 10px; background: rgba(22,17,12,.96); border: 1px solid rgba(200,164,92,.55); box-shadow: 0 10px 30px rgba(0,0,0,.6); font: 12px/1.3 "Microsoft YaHei", sans-serif; color: #eed08c; touch-action: manipulation; }
.lpQMenu.on { display: flex; }
.lpQMenu .lpqHead { display: flex; justify-content: space-between; align-items: center; padding: 2px 6px 6px; font-size: 11px; letter-spacing: 1px; color: #a89c84; }
.lpQMenu .lpqRec { color: #e6c98a; font-weight: 700; letter-spacing: 0; white-space: nowrap; }
.lpQMenu button { display: grid; grid-template-columns: 34px 1fr 16px; align-items: center; gap: 6px; min-height: 34px; padding: 4px 8px; margin: 0; border-radius: 7px; border: 1px solid transparent; background: transparent; color: #e9d7ad; text-align: left; font: 12px "Microsoft YaHei", sans-serif; cursor: pointer; touch-action: manipulation; }
.lpQMenu button small { font-size: 10px; color: #a89c84; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lpQMenu button i { font-style: normal; text-align: right; color: #e6c98a; }
.lpQMenu button:hover { background: rgba(200,164,92,.12); }
.lpQMenu button.cur { border-color: rgba(200,164,92,.55); background: linear-gradient(180deg,#2c2115,#18120b); }
.lpQMenu button.rec b { color: #ffe08a; }
#lpQToast { position: fixed; left: 50%; transform: translateX(-50%); top: 20%; z-index: 88; display: none; align-items: center; gap: 10px; width: min(420px, calc(100vw - 24px)); box-sizing: border-box; padding: 8px 12px; border-radius: 10px; background: rgba(22,17,12,.96); border: 1px solid rgba(200,164,92,.55); color: #f1dfb6; font: 12px/1.35 "Microsoft YaHei", sans-serif; box-shadow: 0 10px 30px rgba(0,0,0,.6); }
#lpQToast.on { display: flex; }
#lpQToast span { flex: 1 1 auto; min-width: 0; }
#lpQToast b { color: #ffe08a; }
#lpQToast button { flex: 0 0 auto; border-radius: 7px; border: 1px solid rgba(200,164,92,.6); background: linear-gradient(180deg,#2c2115,#18120b); color: #eed08c; padding: 5px 10px; margin: 0; font: 12px "Microsoft YaHei", sans-serif; cursor: pointer; touch-action: manipulation; white-space: nowrap; }

/* 触屏时的顶部信息精简与数值血蓝条 */
#lpVitals { position: fixed; left: 12px; top: 68px; z-index: 12; display: none; width: 196px; pointer-events: none; font: 11px/1.3 "Microsoft YaHei", sans-serif; }
body.lp-mobile #lpVitals { display: block; }
#lpVitals .bar { height: 10px; border-radius: 5px; background: rgba(12,10,14,.72); border: 1px solid rgba(210,180,120,.28); overflow: hidden; margin-bottom: 4px; position: relative; }
#lpVitals .bar i { display: block; height: 100%; width: 100%; transition: width .08s linear; }
#lpVitals .hp i { background: linear-gradient(90deg,#a81f26,#ef4444); }
#lpVitals .mp i { background: linear-gradient(90deg,#1d4ed8,#38bdf8); }
#lpVitals span { position: absolute; left: 6px; top: -2px; font-size: 9px; color: #fff; text-shadow: 0 1px 2px #000; }

/* 普攻与药瓶圆钮 */
#lpTouchActions { position: fixed; inset: 0; pointer-events: none; z-index: 16; display: none; }
body.touch:not(.is-title) #lpTouchActions { display: block; }
body.lp-mobile #lpTouchActions { display: block; }
body.is-title #lpTouchActions { display: none !important; }
#lpTouchActions button { position: fixed; pointer-events: auto; border-radius: 50%; border: 2px solid rgba(230,190,105,.62); color: #f6e7c6; background: radial-gradient(circle at 38% 32%, rgba(86,56,28,.94), rgba(26,18,12,.95)); box-shadow: 0 4px 14px rgba(0,0,0,.55), inset 0 0 12px rgba(0,0,0,.5); font-family: "Microsoft YaHei", sans-serif; font-weight: 700; touch-action: none; display: flex; flex-direction: column; align-items: center; justify-content: center; cursor: pointer; }
#lpTouchActions button:active { transform: scale(.93); border-color: #ffe08a; filter: brightness(1.2); }
#lpBtnAttack { width: 74px; height: 74px; font-size: 15px; }
#lpBtnAttack small { font-size: 10px; font-weight: 400; color: #e6c98a; margin-top: 1px; max-width: 66px; overflow: hidden; white-space: nowrap; }
#lpBtnPotion { width: 50px; height: 50px; font-size: 12px; border-color: rgba(255,110,110,.6); background: radial-gradient(circle at 38% 32%, rgba(120,24,30,.94), rgba(38,10,14,.95)); }
#lpBtnPotion small { font-size: 10px; color: #ffbbbb; }

/* 面板窄屏适配 */
body.lp-mobile .panel { max-width: calc(100vw - 16px) !important; max-height: 84dvh !important; padding: 14px 12px !important; }
body.lp-mobile .panel .closeX, body.lp-mobile #buildPanel .closeX { min-width: 38px; min-height: 38px; font-size: 22px; line-height: 1; right: 6px; top: 6px; }
body.lp-mobile #invGrid { grid-template-columns: repeat(5, 48px) !important; }
body.lp-mobile #buildPanel { width: calc(100vw - 12px) !important; height: 88dvh !important; max-height: 88dvh !important; }
body.lp-mobile #playerPlate { transform: scale(.82); transform-origin: top left; left: 8px !important; top: 6px !important; }
body.lp-mobile #mapWrap { transform: scale(.8); transform-origin: top right; right: 6px !important; top: 6px !important; }
body.lp-mobile #minimap { width: 104px !important; height: 104px !important; }
body.lp-mobile #sysBtns { display: grid !important; grid-template-columns: repeat(3, auto) !important; gap: 4px !important; margin-top: 4px !important; width: 100% !important; justify-content: end !important; }
body.lp-mobile #sysBtns button { min-height: 26px !important; font-size: 10.5px !important; padding: 2px 6px !important; margin-left: 0 !important; white-space: nowrap; touch-action: manipulation; }
body.lp-mobile #objLabel { display: none; }
body.lp-mobile #verBadge { display: none !important; }
body.lp-mobile #log { max-width: 136px; font-size: 9.5px; line-height: 1.3; max-height: 44px; overflow: hidden; opacity: .82; bottom: 158px !important; left: 10px !important; }
body.lp-mobile #buildTip, body.lp-mobile #tooltip { max-width: 88vw !important; }

/* 竖屏：左下摇杆 + 右下 3×3 技能轮盘 + 中间普攻/药瓶 */
@media (orientation: portrait) {
  body.lp-mobile #joystick, body.touch.lp-mobile #joystick { left: max(12px, env(safe-area-inset-left)) !important; bottom: calc(24px + env(safe-area-inset-bottom)) !important; width: 122px !important; height: 122px !important; }
  body.lp-mobile #skillBar { position: fixed !important; display: grid !important; grid-template-columns: repeat(3, 45px) !important; gap: 8px !important; right: max(10px, env(safe-area-inset-right)) !important; left: auto !important; bottom: calc(24px + env(safe-area-inset-bottom)) !important; transform: none !important; padding: 0 !important; z-index: 15; }
  body.lp-mobile #skillBar .skill { width: 45px !important; height: 45px !important; touch-action: none; }
  body.lp-mobile #skillBar .skill .key { display: none; }
  body.lp-mobile #skillBar .skill .cost { display: none; }
  body.lp-mobile #skillBar .skill .ico { font-size: 23px !important; }
  body.lp-mobile #hud { pointer-events: none; padding: 0 !important; }
  body.lp-mobile #hud .orb-wrap, body.lp-mobile #hud #expBar { display: none !important; }
  body.lp-mobile #lpBtnAttack { left: 150px; bottom: calc(28px + env(safe-area-inset-bottom)); width: 64px; height: 64px; font-size: 13px; }
  body.lp-mobile #lpBtnPotion { left: 157px; bottom: calc(102px + env(safe-area-inset-bottom)); width: 48px; height: 48px; }
}
/* 超窄竖屏（≤370px）自适应收缩 */
@media (orientation: portrait) and (max-width: 370px) {
  body.lp-mobile #joystick, body.touch.lp-mobile #joystick { width: 106px !important; height: 106px !important; }
  body.lp-mobile #skillBar { grid-template-columns: repeat(3, 41px) !important; gap: 6px !important; }
  body.lp-mobile #skillBar .skill { width: 41px !important; height: 41px !important; }
  body.lp-mobile #lpBtnAttack { left: 122px; width: 56px; height: 56px; }
  body.lp-mobile #lpBtnPotion { left: 127px; }
}

/* 横屏：左下摇杆 + 底部居中技能条 + 右下普攻大钮与上方药瓶 */
@media (orientation: landscape) {
  body.lp-mobile #joystick, body.touch.lp-mobile #joystick { left: max(14px, env(safe-area-inset-left)) !important; bottom: calc(12px + env(safe-area-inset-bottom)) !important; width: 124px !important; height: 124px !important; }
  body.lp-mobile #skillBar { position: fixed !important; display: flex !important; left: 50% !important; bottom: calc(10px + env(safe-area-inset-bottom)) !important; transform: translateX(-50%) !important; gap: 5px !important; padding: 0 !important; z-index: 15; }
  body.lp-mobile #skillBar .skill { width: 45px !important; height: 45px !important; touch-action: none; flex: 0 0 auto; }
  body.lp-mobile #skillBar .skill .ico { font-size: 22px !important; }
  body.lp-mobile #skillBar .skill .key { font-size: 8px !important; }
  body.lp-mobile #skillBar .skill .cost, body.lp-mobile #skillBar .skill .supdots { display: none !important; }
  body.lp-mobile #hud { pointer-events: none; padding: 0 !important; }
  body.lp-mobile #hud .orb-wrap, body.lp-mobile #hud #expBar { display: none !important; }
  body.lp-mobile #lpBtnAttack { right: max(14px, env(safe-area-inset-right)); bottom: calc(12px + env(safe-area-inset-bottom)); width: 76px; height: 76px; }
  body.lp-mobile #lpBtnPotion { right: calc(28px + env(safe-area-inset-right)); bottom: calc(100px + env(safe-area-inset-bottom)); width: 50px; height: 50px; }
  body.lp-mobile #log { bottom: 64px !important; left: 150px !important; max-width: 42vw; }
  body.lp-mobile #lpVitals { top: 74px !important; width: 172px !important; }
}
`;
  },

  _injectCss() {
    if (document.getElementById("lpMobileCss")) return;
    const st = document.createElement("style");
    st.id = "lpMobileCss";
    st.textContent = this._cssCommon();
    document.head.appendChild(st);
  },

  _setupHoldCast() {
    const bar = document.getElementById("skillBar");
    if (!bar) return;
    bar.addEventListener("pointerdown", e => {
      if (!this.api || this.api.getGameState() !== "play") return;
      const el = e.target && e.target.closest ? e.target.closest(".skill") : null;
      if (!el || el.parentElement !== bar) return;
      // 右键仍是打开构筑面板，不动原逻辑；触屏/左键按住进入连发
      if (e.button === 2 || e.button === 1) return;
      const idx = Array.prototype.indexOf.call(bar.children, el);
      if (idx < 0 || idx >= 8) return;
      this.holdPointerId = e.pointerId; this.holdSlot = idx;
      this._clearHoldTimer();
      this.holdTimer = setInterval(() => {
        if (this.holdSlot >= 0 && this.api.getGameState() === "play" && !document.hidden) {
          const pt = this._aimPoint();
          this.api.castSlot(this.holdSlot, { held: true, tx: pt.x, ty: pt.y });
        }
      }, 95);
    }, true);
    const endHold = e => {
      if (this.holdPointerId !== null && (e.pointerId === undefined || e.pointerId === this.holdPointerId)) {
        this.holdPointerId = null; this.holdSlot = -1;
        this._clearHoldTimer();
      }
    };
    window.addEventListener("pointerup", endHold);
    window.addEventListener("pointercancel", endHold);
    window.addEventListener("blur", () => { this.holdPointerId = null; this.holdSlot = -1; this._clearHoldTimer(); });
  },

  _clearHoldTimer() { if (this.holdTimer) { clearInterval(this.holdTimer); this.holdTimer = null; } },

  _aimPoint() {
    const P = this.api.getPlayer(), mons = this.api.getMonsters();
    let best = null, bd = 14;
    if (mons) for (const m of mons) {
      if (m.dead) continue;
      const d = Math.hypot(m.x - P.x, m.y - P.y);
      if (d < bd) { bd = d; best = m; }
    }
    if (best) return { x: best.x, y: best.y };
    // 无怪时朝当前摇杆/面向方向前 5 格（有摇杆位移优先顺摇杆方向）
    const j = this.api.getJoy ? this.api.getJoy() : null;
    if (j && Math.hypot(j.dx, j.dy) > 0.2) {
      const f = this.api.screenToWorldDir ? this.api.screenToWorldDir(j.dx, j.dy) : { x: j.dx, y: j.dy };
      const l = Math.hypot(f.x, f.y) || 1;
      return { x: P.x + f.x / l * 5, y: P.y + f.y / l * 5 };
    }
    return { x: P.x + Math.cos(P.face) * 5, y: P.y + Math.sin(P.face) * 5 };
  },

  _mainSlotIndex() {
    const P = this.api.getPlayer();
    if (!P) return -1;
    const canUse = (sl) => !!(sl && sl.skill && (!this.api.canUseSkill || this.api.canUseSkill(sl.skill)));
    const binds = P.binds || {};
    for (const k of Object.keys(binds)) {
      if (k === "MouseLeft") {
        const v = binds[k];
        if (typeof v === "number" && v >= 0 && v < 8 && canUse(P.slots[v])) return v;
      }
    }
    // 找武器匹配的非光环主动技能槽
    for (let i = 0; i < 8; i++) {
      const sl = P.slots && P.slots[i];
      if (canUse(sl) && !(sl.on)) return i;
    }
    for (let i = 0; i < 8; i++) {
      const sl = P.slots && P.slots[i];
      if (canUse(sl)) return i;
    }
    return -1;
  },

  _setupButtons() {
    if (document.getElementById("lpTouchActions")) return;
    if (this.isMobile) {
      const bc = document.getElementById("btnChar"), bi = document.getElementById("btnInv"), bb = document.getElementById("btnBuild");
      if (bc) bc.textContent = "装备";
      if (bi) bi.textContent = "装备";
      if (bb) bb.textContent = "技能";
    }
    const wrap = document.createElement("div");
    wrap.id = "lpTouchActions";
    wrap.innerHTML = `<button id="lpBtnAttack" type="button">普攻<small id="lpAtkSub">主技能</small></button><button id="lpBtnPotion" type="button">药瓶<small id="lpPotSub"></small></button>`;
    document.body.appendChild(wrap);

    const atk = document.getElementById("lpBtnAttack");
    atk.addEventListener("pointerdown", e => {
      e.preventDefault(); e.stopPropagation();
      this.api.ensureAudio && this.api.ensureAudio();
      if (this.api.getGameState() !== "play") return;
      try { atk.setPointerCapture(e.pointerId); } catch (err) {}
      const castMain = () => {
        if (this.api.getGameState() !== "play") return;
        const idx = this._mainSlotIndex(), pt = this._aimPoint();
        const P = this.api.getPlayer ? this.api.getPlayer() : null;
        const sl = (idx >= 0 && P && P.slots) ? P.slots[idx] : null;
        if (sl && sl.skill) this.api.castSlot(idx, { held: true, tx: pt.x, ty: pt.y });
        else if (this.api.basicAttack) this.api.basicAttack(pt);
      };
      castMain();
      if (this.atkTimer) clearInterval(this.atkTimer);
      this.atkTimer = setInterval(castMain, 95);
    });
    const stopAtk = () => { if (this.atkTimer) { clearInterval(this.atkTimer); this.atkTimer = null; } };
    atk.addEventListener("pointerup", stopAtk);
    atk.addEventListener("pointercancel", stopAtk);
    atk.addEventListener("lostpointercapture", stopAtk);

    const pot = document.getElementById("lpBtnPotion");
    pot.addEventListener("pointerdown", e => {
      e.preventDefault(); e.stopPropagation();
      this.api.ensureAudio && this.api.ensureAudio();
      this.api.usePotion();
    });

    // 小地图按钮栏加：视角旋转 + 流畅/高清切换
    const sys = document.getElementById("sysBtns");
    if (sys) {
      const bv = document.createElement("button");
      bv.type = "button"; bv.id = "lpBtnView"; bv.className = "sysBtn lpExtraBtn"; bv.textContent = "视角";
      bv.title = "旋转等距镜头方位角（0° / 45° / 135° / 225°）";
      bv.addEventListener("click", e => { e.stopPropagation(); this.api.cycleCamYaw && this.api.cycleCamYaw(); });
      sys.appendChild(bv);

      const bq = document.createElement("button");
      bq.type = "button"; bq.id = "lpBtnQuality"; bq.className = "sysBtn lpExtraBtn";
      bq.textContent = "画质:" + this.tierLabel(this.qualityMode);
      bq.title = "画质链路：像素 / 性能 / 流畅 / 标准 / 高清，同一游戏实时切换";
      bq.addEventListener("click", e => { e.stopPropagation(); this._toggleQualityMenu(); });
      sys.appendChild(bq);
    }

    // 顶部精简血蓝条
    const vit = document.createElement("div");
    vit.id = "lpVitals";
    vit.innerHTML = `<div class="bar hp"><i id="lpHpFill"></i><span id="lpHpTxt"></span></div><div class="bar mp"><i id="lpMpFill"></i><span id="lpMpTxt"></span></div>`;
    document.body.appendChild(vit);

    // 定时同步药瓶数与血蓝条（100ms 一次，零负担）
    setInterval(() => {
      try {
        if (!this.api || !this.api.getPlayer()) return;
        const P = this.api.getPlayer(), st = this.api.getStats();
        const hpf = document.getElementById("lpHpFill"), mpf = document.getElementById("lpMpFill");
        if (hpf && st) {
          hpf.style.width = Math.max(0, Math.min(100, P.hp / st.maxhp * 100)) + "%";
          document.getElementById("lpHpTxt").textContent = `${Math.ceil(P.hp)}/${Math.round(st.maxhp)}`;
          mpf.style.width = Math.max(0, Math.min(100, P.mp / Math.max(1, st.maxmp) * 100)) + "%";
          document.getElementById("lpMpTxt").textContent = `${Math.floor(P.mp)}/${Math.round(st.maxmp)}`;
        }
        const ps = document.getElementById("lpPotSub"), sub = document.getElementById("lpAtkSub");
        if (ps) ps.textContent = `×${P.potions ?? 0}`;
        if (sub) {
          const idx = this._mainSlotIndex(), sl = P.slots && P.slots[idx];
          sub.textContent = sl && sl.skill ? (this.api.skillIcon ? this.api.skillIcon(sl.skill) : "技能") : "普攻";
        }
      } catch (e) {}
    }, 120);
  },

  setQualityMode(mode, opts) {
    const m = TIERS[mode] ? mode : "low";
    this.qualityMode = m; this._qualitySource = "user";
    if (!opts || opts.persist !== false) { try { localStorage.setItem(STORE_KEY, m); } catch (e) {} }
    const bq = document.getElementById("lpBtnQuality");
    if (bq) bq.textContent = "画质:" + TIERS[m].label;
    if (this.api && this.api.applyQuality) this.api.applyQuality(m);
    this._toggleQualityMenu(false);
    const rec = this.recommendedTier;
    if (rec && rec === m) this._hideQToast();
  },

  vitalsText() { return this.qualityMode; },

  // 画质菜单：五档单选，标注当前 ✓ 与本机推荐 ★
  _buildQualityMenu() {
    if (document.getElementById("lpQMenu")) return;
    const m = document.createElement("div");
    m.id = "lpQMenu"; m.className = "lpQMenu";
    document.body.appendChild(m);
    m.addEventListener("click", e => {
      e.stopPropagation();
      const b = e.target && e.target.closest ? e.target.closest("[data-q]") : null;
      if (!b) return;
      this.setQualityMode(b.dataset.q);
    });
    document.addEventListener("pointerdown", e => {
      if (!m.classList.contains("on")) return;
      if (m.contains(e.target)) return;
      if (e.target && e.target.closest && e.target.closest("#lpBtnQuality")) return;
      this._toggleQualityMenu(false);
    }, true);
  },

  _toggleQualityMenu(show) {
    const m = document.getElementById("lpQMenu"), bq = document.getElementById("lpBtnQuality");
    if (!m || !bq) return;
    const want = show === undefined ? !m.classList.contains("on") : !!show;
    if (!want) { m.classList.remove("on"); return; }
    const rec = this.recommendedTier || this.recommendTier();
    m.innerHTML = `<div class="lpqHead"><span>画质链路</span><span class="lpqRec">推荐 · ${TIERS[rec].label}</span></div>` +
      ORDER.map(k => {
        const t = TIERS[k], cur = k === this.qualityMode, isRec = k === rec;
        return `<button type="button" data-q="${k}" class="${cur ? "cur" : ""}${isRec ? " rec" : ""}"><b>${t.label}</b><small>${t.hint}</small><i>${cur ? "✓" : isRec ? "★" : ""}</i></button>`;
      }).join("");
    m.classList.add("on");
    const r = bq.getBoundingClientRect(), mw = 216, mh = 6 + 26 + ORDER.length * 36;
    const left = Math.min(Math.max(6, r.right - mw), Math.max(6, window.innerWidth - mw - 6));
    let top = r.bottom + 6;
    if (top + mh > window.innerHeight) top = Math.max(6, r.top - mh - 6);
    m.style.left = left + "px"; m.style.top = top + "px";
  },

  // 进入游戏后提示一次：当前档 ≠ 本机推荐（如手机默认像素 → 推荐低模 3D）
  maybeRecommendToast() {
    if (this._qToastTimer) return;
    const t0 = Date.now();
    const tick = () => {
      if (!this.api || this.api.getGameState() !== "play") { if (Date.now() - t0 > 120000) { clearInterval(this._qToastTimer); this._qToastTimer = null; } return; }
      clearInterval(this._qToastTimer); this._qToastTimer = null;
      const rec = this.recommendedTier || this.recommendTier();
      if (rec === this.qualityMode) return;
      let shown = false; try { shown = localStorage.getItem("lpQToastShown") === "1"; } catch (e) {}
      if (shown) return;
      try { localStorage.setItem("lpQToastShown", "1"); } catch (e) {}
      this._showQToast(`当前画质 <b>${TIERS[this.qualityMode].label}</b> · 本机推荐 <b>${TIERS[rec].label}</b>（${TIERS[rec].hint}）`, () => this.setQualityMode(rec));
    };
    this._qToastTimer = setInterval(tick, 700);
  },

  _showQToast(html, onAction) {
    this._hideQToast();
    const t = document.createElement("div");
    t.id = "lpQToast";
    t.innerHTML = `<span>${html}</span><button type="button" data-qact="go">切换</button><button type="button" data-qact="close">×</button>`;
    document.body.appendChild(t);
    t.querySelector('[data-qact="go"]').addEventListener("click", e => { e.stopPropagation(); try { onAction && onAction(); } catch (err) {} this._hideQToast(); });
    t.querySelector('[data-qact="close"]').addEventListener("click", e => { e.stopPropagation(); this._hideQToast(); });
    requestAnimationFrame(() => t.classList.add("on"));
    this._qToastHide = setTimeout(() => this._hideQToast(), 10000);
  },

  _hideQToast() {
    const t = document.getElementById("lpQToast"); if (t) t.remove();
    if (this._qToastHide) { clearTimeout(this._qToastHide); this._qToastHide = null; }
  }
};
