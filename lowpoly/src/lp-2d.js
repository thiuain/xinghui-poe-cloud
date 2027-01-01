/* =========================================================================
   星辉秘境 · 2D 渲染档（真 Canvas 2D 像素俯视）
   与 3D 低模档共用同一套玩法 / UI / 存档：只切换“渲染器”，运行时可实时切换。
   - 地图按层一次性烘焙成像素地牢切片（地砖 / 墙面 / 墙沿阴影）
   - 实体按 Y 轴排序绘制（2.5D 遮挡感），受击白闪 / 冰冻蓝闪 / 精英与 Boss 光环
   - 伤害飘字 / 铭牌 / Boss 血条沿用同一套 DOM，由本渲染器负责定位
   ========================================================================= */
import { ART, buildAllArt, getMobSprite, pickSpriteFrame, makePix } from "./lp-2d-art.js";

const TILE_PX = 20;
const MOB_KIND = { skel: "skeleton", mage: "cultist", crawler: "spider", boss: "boss" };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hash2 = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = ((h ^ (h >>> 13)) * 1274126177) | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const cssColor = (c) => { if (typeof c === "number") return "#" + (c & 0xffffff).toString(16).padStart(6, "0"); return c || "#ffffff"; };
const GROUND_COLOR = { poison: "#8ae848", fire: "#ff8838", ignite: "#ff8838", cold: "#7ad8ff", chill: "#7ad8ff", bleed: "#d83a4a" };

export const LP_2D = {
  active: false, cv: null, g: null, cv3d: null, state: null,
  zoom: 3, cw: 0, ch: 0, camX: 0, camY: 0, _camInit: false, _vx0: 0, _vy0: 0,
  _map: null, _mapGrid: null, _ready: false, _trans: null,
  _glow: null, _vig: null, _torch: [], _deco: {},
  _tcv: null, _tlb: null,

  /* ---------------- 初始化：画布 / 美术 / 静态贴图 ---------------- */
  init({ cv3d, state }) {
    this.cv3d = cv3d; this.state = state;
    buildAllArt(); this._buildStatic();
    const cv = document.createElement("canvas");
    cv.id = "lp2dCanvas"; cv.className = "lp2d-canvas";
    cv.style.cssText = "position:absolute;left:0;top:0;z-index:1;pointer-events:none;display:none;image-rendering:pixelated;image-rendering:crisp-edges;";
    cv3d.parentNode.insertBefore(cv, cv3d.nextSibling);
    this.cv = cv; this.g = cv.getContext("2d", { alpha: false });
    const st = document.createElement("style");
    st.textContent = "body.lp2d-on #lpBtnView{display:none!important}";
    document.head.appendChild(st);
    window.addEventListener("resize", () => { if (this.active) this.resize(); });
  },
  _buildStatic() {
    const torchPal = { w: "#6b4a2a", W: "#8a6238", f: "#ff7a2a", F: "#ffb03c", y: "#ffe08a" };
    this._torch = [
      ["..y..", ".yFy.", ".yFf.", "..f..", "..f..", ".wWw.", ".wWw.", ".www."],
      ["..y..", ".yFy.", "..Ff.", ".yf..", "..f..", ".wWw.", ".wWw.", ".www."],
      [".y...", "..yF.", ".yFf.", "..f..", ".f...", ".wWw.", ".wWw.", ".www."]
    ].map(m => makePix(m, torchPal));
    const wood = { b: "#7a5a38", B: "#9a7448", d: "#4a3218", k: "#1a1018" };
    this._deco.barrel = makePix(["..kkkk..", ".kbbbbk.", "kddddddk", "kbbBbbbk", "kbbBbbbk", "kddddddk", ".kbbbbk.", "..kkkk.."], wood);
    this._deco.crate = makePix(["kkkkkkkkkk", "kBBBBBBBBk", "kBdBBBBdBk", "kBBdBBdBBk", "kBBBddBBBk", "kBBdBBdBBk", "kBdBBBBdBk", "kBBBBBBBBk", "kkkkkkkkkk"], wood);
    const stone = { m: "#8a8478", M: "#5e5a52", s: "#c8c0a8", k: "#1a1018" };
    this._deco.rubble = makePix(["..........", "...mm.....", "..mMMmm...", ".mMMMMMm..", "mMMMMMMMM."], stone);
    this._deco.coins = makePix(["..........", "...gG.....", "..gGGg..g.", ".gGGGGgGGg"], { g: "#c89628", G: "#fff0a0" });
    this._deco.bones = makePix(["..s..s....", "...ss.....", "....s..s..", ".....ss..."], stone);
    const glow = document.createElement("canvas"); glow.width = glow.height = 96;
    const gg = glow.getContext("2d");
    const gr = gg.createRadialGradient(48, 48, 2, 48, 48, 48);
    gr.addColorStop(0, "rgba(255,170,80,0.55)"); gr.addColorStop(0.45, "rgba(255,130,50,0.22)"); gr.addColorStop(1, "rgba(255,110,40,0)");
    gg.fillStyle = gr; gg.fillRect(0, 0, 96, 96);
    this._glow = glow;
  },

  /* ---------------- 档位切换（含像素溶解过渡） ---------------- */
  setActive(on, opts) {
    on = !!on;
    if (on === this.active) return;
    if (opts && opts.animate && this._ready && !this._trans) { this._transition(on); return; }
    this._apply(on); this._ready = true;
  },
  _apply(on) {
    this.active = on;
    document.body.classList.toggle("lp2d-on", on);
    this.cv.style.display = on ? "block" : "none";
    if (on) { this.resize(); this._camInit = false; }
  },
  _transition(on) {
    if (!this._tcv) {
      const cv = document.createElement("canvas"); cv.id = "lp2dTrans";
      cv.style.cssText = "position:fixed;inset:0;z-index:40;pointer-events:none;display:none;";
      const lb = document.createElement("div");
      lb.style.cssText = "position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:41;pointer-events:none;display:none;font:700 13px/1 'Microsoft YaHei',sans-serif;letter-spacing:4px;color:#ece6ff;text-shadow:0 0 10px rgba(120,90,255,.9);padding:9px 16px;background:rgba(10,8,16,.78);border:1px solid rgba(150,120,255,.45);border-radius:4px;";
      document.body.appendChild(cv); document.body.appendChild(lb);
      this._tcv = cv; this._tlb = lb;
    }
    const cv = this._tcv, lb = this._tlb, dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = window.innerWidth, H = window.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.display = "block";
    const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    lb.textContent = on ? "2D 像素渲染" : "3D 低模渲染"; lb.style.display = "block"; lb.style.opacity = 0;
    const cell = 28, cols = Math.ceil(W / cell), rows = Math.ceil(H / cell);
    const acc = on ? "#7a5cff" : "#ffb060";
    const t0 = performance.now(), dur = 560; let applied = false;
    this._trans = true;
    const step = () => {
      const p = Math.min(1, (performance.now() - t0) / dur);
      const cover = p < 0.5 ? Math.min(1.45, p * 3.6) : Math.min(1.45, (1 - p) * 3.6);
      g.clearRect(0, 0, W, H);
      for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
        const r = hash2(cx + 1, cy + 7);
        const s = cell * clamp((cover - r) * 3, 0, 1);
        if (s < 1) continue;
        g.fillStyle = r > 0.86 ? acc : (r > 0.5 ? "#14101e" : "#0b0912");
        g.fillRect(Math.round(cx * cell + (cell - s) / 2), Math.round(cy * cell + (cell - s) / 2), s, s);
      }
      if (p >= 0.5 && !applied) { applied = true; this._apply(on); }
      lb.style.opacity = p < 0.15 ? p / 0.15 : p > 0.7 ? Math.max(0, 1 - (p - 0.7) / 0.3) : 1;
      if (p < 1) requestAnimationFrame(step);
      else { cv.style.display = "none"; lb.style.display = "none"; this._trans = null; this._ready = true; }
    };
    requestAnimationFrame(step);
  },

  /* ---------------- 尺寸 / 坐标换算 ---------------- */
  resize() {
    const VW = window.innerWidth, VH = window.innerHeight;
    const natural = VW < 560 ? 200 : (VW < 900 ? 440 : 480);
    this.zoom = Math.max(2, Math.round(VW / natural));
    this.cw = Math.ceil(VW / this.zoom); this.ch = Math.ceil(VH / this.zoom);
    this.cv.width = this.cw; this.cv.height = this.ch;
    this.cv.style.width = this.cw * this.zoom + "px"; this.cv.style.height = this.ch * this.zoom + "px";
    this._vig = null;
  },
  worldToScreen(x, y, h) {
    return { x: (x * TILE_PX - this._vx0) * this.zoom, y: (y * TILE_PX - (h || 0) * TILE_PX - this._vy0) * this.zoom };
  },
  pickWorld(e) {
    const r = this.cv3d.getBoundingClientRect();
    const px = (e.clientX - r.left) / this.zoom, py = (e.clientY - r.top) / this.zoom;
    return { x: (px - this.cw / 2 + this.camX) / TILE_PX, y: (py - this.ch / 2 + this.camY) / TILE_PX, nx: 0, ny: 0 };
  },
  screenToWorldDir(dx, dy) { return { x: dx, y: dy }; },
  info() { return { active: this.active, zoom: this.zoom, cw: this.cw, ch: this.ch, trans: !!this._trans }; },

  /* ---------------- 地图烘焙：每层一次 ---------------- */
  _bake(grid) {
    const MH = grid.length, MW = grid[0].length;
    const c = document.createElement("canvas"); c.width = MW * TILE_PX; c.height = MH * TILE_PX;
    const g = c.getContext("2d");
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      const px = x * TILE_PX, py = y * TILE_PX;
      if (grid[y][x] === 1) {
        const h = hash2(x, y);
        g.fillStyle = h < 0.12 ? "#332d3a" : h < 0.5 ? "#3c3643" : "#393340";
        g.fillRect(px, py, TILE_PX, TILE_PX);
        // 每格切成 2×2 铺石：细缝 + 左上微高光，避免整格棋盘感
        g.fillStyle = "rgba(0,0,0,0.22)"; g.fillRect(px + 10, py + 1, 1, TILE_PX - 1); g.fillRect(px + 1, py + 10, TILE_PX - 1, 1);
        g.fillStyle = "rgba(0,0,0,0.28)"; g.fillRect(px, py, TILE_PX, 1); g.fillRect(px, py, 1, TILE_PX);
        g.fillStyle = "rgba(255,255,255,0.035)"; g.fillRect(px + 1, py + 1, TILE_PX - 1, 1); g.fillRect(px + 1, py + 1, 1, TILE_PX - 1);
        g.fillRect(px + 11, py + 11, 9, 1); g.fillRect(px + 11, py + 11, 1, 9);
        const r2 = hash2(x * 3 + 1, y * 7 + 2);
        if (r2 < 0.3) { g.fillStyle = "rgba(0,0,0,0.2)"; g.fillRect(px + 4 + ((x * 7) % 11), py + 5 + ((y * 5) % 9), 2, 1); }
        if (r2 > 0.82) { g.fillStyle = "rgba(255,255,255,0.06)"; g.fillRect(px + 3 + ((y * 11) % 12), py + 3 + ((x * 3) % 13), 1, 1); }
        if (r2 > 0.45 && r2 < 0.5) { g.fillStyle = "rgba(0,0,0,0.16)"; g.fillRect(px + 2 + ((x * 5) % 7), py + 12 + ((y * 3) % 5), 1, 3); }
        const wU = y > 0 && grid[y - 1][x] !== 1, wL = x > 0 && grid[y][x - 1] !== 1, wR = x < MW - 1 && grid[y][x + 1] !== 1;
        if (wU) { g.fillStyle = "rgba(0,0,0,0.42)"; g.fillRect(px, py, TILE_PX, 3); g.fillStyle = "rgba(0,0,0,0.2)"; g.fillRect(px, py + 3, TILE_PX, 2); }
        if (wL) { g.fillStyle = "rgba(0,0,0,0.26)"; g.fillRect(px, py, 2, TILE_PX); }
        if (wR) { g.fillStyle = "rgba(0,0,0,0.26)"; g.fillRect(px + TILE_PX - 2, py, 2, TILE_PX); }
      } else {
        g.fillStyle = "#241f2c"; g.fillRect(px, py, TILE_PX, TILE_PX);
        g.fillStyle = "rgba(255,255,255,0.05)"; g.fillRect(px, py, TILE_PX, 1);
        // 墙顶石纹：按格哈希撒少量暗斑，避免大片纯色
        const hw = hash2(x * 5 + 3, y * 11 + 1);
        g.fillStyle = "rgba(0,0,0,0.22)";
        g.fillRect(px + 2 + Math.floor(hw * 12), py + 3 + Math.floor(hash2(y, x) * 12), 3, 1);
        g.fillRect(px + 1 + Math.floor(hash2(x + 9, y + 4) * 14), py + 2 + Math.floor(hash2(x, y + 7) * 13), 1, 2);
        if (y < MH - 1 && grid[y + 1][x] === 1) {
          g.fillStyle = "#3a3142"; g.fillRect(px, py + 6, TILE_PX, TILE_PX - 6);
          g.fillStyle = "rgba(0,0,0,0.3)";
          g.fillRect(px, py + 10, TILE_PX, 1); g.fillRect(px, py + 15, TILE_PX, 1);
          g.fillRect(px + 5, py + 6, 1, 4); g.fillRect(px + 13, py + 6, 1, 4);
          g.fillRect(px + 2, py + 11, 1, 4); g.fillRect(px + 9, py + 11, 1, 4); g.fillRect(px + 16, py + 11, 1, 4);
          g.fillStyle = "rgba(255,255,255,0.09)"; g.fillRect(px, py + 6, TILE_PX, 1);
          g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(px, py + TILE_PX - 1, TILE_PX, 1);
        }
      }
    }
    this._map = c;
  },
  _circle(g, cx, cy, r, stroke, lw, alpha, fill) {
    if (r <= 0.5) return;
    g.save(); g.globalAlpha = alpha == null ? 1 : alpha;
    g.beginPath(); g.arc(Math.round(cx), Math.round(cy), r, 0, Math.PI * 2);
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw || 1; g.stroke(); }
    g.restore();
  },

  /* ---------------- 主渲染 ---------------- */
  render(dt, time, shake) {
    const S = this.state(); const P = S.player; if (!P || !S.grid) return;
    const g = this.g, VW = this.cw, VH = this.ch;
    // 相机：平滑跟随 + 受击震屏
    const tx = P.x * TILE_PX, ty = P.y * TILE_PX;
    if (!this._camInit) { this.camX = tx; this.camY = ty; this._camInit = true; }
    else { const k = 1 - Math.exp(-9 * dt); this.camX += (tx - this.camX) * k; this.camY += (ty - this.camY) * k; }
    if (this._mapGrid !== S.grid) { this._bake(S.grid); this._mapGrid = S.grid; }
    const shx = shake > 0.02 ? Math.round(Math.sin(time * 95) * shake * 6) : 0;
    const shy = shake > 0.02 ? Math.round(Math.cos(time * 83) * shake * 5) : 0;
    const vx0 = this._vx0 = Math.round(this.camX - VW / 2) - shx, vy0 = this._vy0 = Math.round(this.camY - VH / 2) - shy;
    g.imageSmoothingEnabled = false; g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    g.fillStyle = "#07060c"; g.fillRect(0, 0, VW, VH);

    // 1. 预烘焙像素地牢
    const MW = S.MW, MH = S.MH, mapW = MW * TILE_PX, mapH = MH * TILE_PX;
    const sx0 = clamp(vx0, 0, mapW), sy0 = clamp(vy0, 0, mapH), sx1 = clamp(vx0 + VW, 0, mapW), sy1 = clamp(vy0 + VH, 0, mapH);
    if (sx1 > sx0 && sy1 > sy0) g.drawImage(this._map, sx0, sy0, sx1 - sx0, sy1 - sy0, sx0 - vx0, sy0 - vy0, sx1 - sx0, sy1 - sy0);
    // 2. 未探索迷雾
    const tx0 = Math.max(0, Math.floor(vx0 / TILE_PX)), tx1 = Math.min(MW - 1, Math.ceil((vx0 + VW) / TILE_PX));
    const ty0 = Math.max(0, Math.floor(vy0 / TILE_PX)), ty1 = Math.min(MH - 1, Math.ceil((vy0 + VH) / TILE_PX));
    g.fillStyle = "#07060c";
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      if (S.explored[ty][tx]) continue;
      // 与已探索格相邻的迷雾半透，形成柔和的探索边缘
      const nearSeen = (ty > 0 && S.explored[ty - 1][tx]) || (ty < MH - 1 && S.explored[ty + 1][tx]) || (tx > 0 && S.explored[ty][tx - 1]) || (tx < MW - 1 && S.explored[ty][tx + 1]);
      g.globalAlpha = nearSeen ? 0.62 : 1;
      g.fillRect(tx * TILE_PX - vx0, ty * TILE_PX - vy0, TILE_PX, TILE_PX);
    }
    g.globalAlpha = 1;
    const seen = (x, y) => { const fx = Math.floor(x), fy = Math.floor(y); return fx >= 0 && fy >= 0 && fx < MW && fy < MH && S.explored[fy][fx] === 1; };
    const inView = (x, y, pad) => x * TILE_PX - vx0 > -(pad || 40) && x * TILE_PX - vx0 < VW + (pad || 40) && y * TILE_PX - vy0 > -(pad || 60) && y * TILE_PX - vy0 < VH + (pad || 40);

    // 3. 楼梯 / 传送门
    if (S.stairs && seen(S.stairs.x, S.stairs.y)) {
      const px = Math.round(S.stairs.x * TILE_PX - vx0), py = Math.round(S.stairs.y * TILE_PX - vy0);
      const col = S.bossAlive ? "#b04058" : "#5ef2ff";
      const r = 12 + Math.sin(time * 5) * 1.5;
      this._circle(g, px, py, r, col, 1.5, 0.9, S.bossAlive ? "rgba(176,64,88,0.12)" : "rgba(94,242,255,0.12)");
      this._circle(g, px, py, r * 0.62, S.bossAlive ? "#ff7a90" : "#b880ff", 1, 0.75);
      if (!S.bossAlive) for (let k = 0; k < 8; k++) {
        const a = time * 2.5 + k * Math.PI / 4;
        g.fillStyle = k % 2 ? "#b8f8ff" : "#c89aff";
        g.fillRect(Math.round(px + Math.cos(a) * r * 0.8) - 1, Math.round(py + Math.sin(a) * r * 0.8) - 1, 2, 2);
      }
    }
    // 4. 地面持续伤害区 + 陨石落点预警
    for (const gz of S.grounds || []) {
      if (!inView(gz.x, gz.y, 60)) continue;
      const gx = gz.x * TILE_PX - vx0, gy = gz.y * TILE_PX - vy0, gr = gz.r * TILE_PX;
      const col = GROUND_COLOR[gz.type] || "#c070ff";
      const fade = Math.min(1, (gz.life - gz.t) * 1.2);
      this._circle(g, gx, gy, gr, col, 1, 0.5 * fade);
      this._circle(g, gx, gy, gr, null, 0, 1, (gz.type === "poison" ? "rgba(110,220,50," : "rgba(255,110,28,") + (0.16 * fade).toFixed(3) + ")");
      for (let k = 0; k < 6; k++) {
        const ang = k * 1.047 + time * 0.6, rr = gr * (0.25 + ((k * 37) % 50) / 100);
        g.fillStyle = "rgba(255,255,255,0.45)";
        g.fillRect(Math.round(gx + Math.cos(ang) * rr), Math.round(gy + Math.sin(ang) * rr), 1, 1);
      }
    }
    for (const mt of S.delayedFalls || []) {
      if (!inView(mt.tx, mt.ty, 60)) continue;
      const mx = mt.tx * TILE_PX - vx0, my = mt.ty * TILE_PX - vy0, mr = (mt.spec && mt.spec.aoeR || 1.2) * TILE_PX;
      this._circle(g, mx, my, mr, "#ff7a30", 1.5, 0.85, "rgba(255,90,20,0.14)");
      this._circle(g, mx, my, mr * Math.min(1, mt.t / (mt.delay || 0.72)), "#ffb060", 1, 0.7);
    }
    // 5. 掉落物：金币 / 药水 / 装备（稀有度光柱）
    for (const d of S.drops) {
      if (!seen(d.x, d.y) || !inView(d.x, d.y)) continue;
      const dx = Math.round(d.x * TILE_PX - vx0), dy = Math.round(d.y * TILE_PX - vy0);
      const bob = Math.round(Math.sin(time * 4 + (d.x * 7)) * 1.5);
      if (d.kind === "gold") {
        g.fillStyle = "#ffd84c"; g.fillRect(dx - 3, dy - 3 + bob, 6, 4);
        g.fillStyle = "#fff8c8"; g.fillRect(dx - 2, dy - 3 + bob, 2, 1);
        g.fillStyle = "#c89628"; g.fillRect(dx - 3, dy - 1 + bob, 6, 2);
      } else if (d.kind === "potion") {
        g.fillStyle = "#e83848"; g.fillRect(dx - 3, dy - 5 + bob, 6, 6);
        g.fillStyle = "#ff7888"; g.fillRect(dx - 2, dy - 5 + bob, 2, 3);
        g.fillStyle = "#dce8f4"; g.fillRect(dx - 1, dy - 7 + bob, 2, 2);
      } else if (d.item) {
        const rar = S.RARITY[d.item.rar] || S.RARITY[0];
        const beamH = d.item.rar >= 3 ? 30 : 22;
        g.globalAlpha = 0.22 + Math.sin(time * 3 + d.x) * 0.05; g.fillStyle = rar.color; g.fillRect(dx - 3, dy - beamH, 6, beamH);
        g.globalAlpha = 0.85; g.fillRect(dx - 1, dy - beamH, 2, beamH);
        g.globalAlpha = 1;
        g.fillStyle = "#1a1420"; g.fillRect(dx - 5, dy - 7 + bob, 10, 7);
        g.fillStyle = rar.color; g.fillRect(dx - 4, dy - 6 + bob, 8, 5);
        g.fillStyle = "rgba(255,255,255,0.5)"; g.fillRect(dx - 3, dy - 5 + bob, 3, 1);
      }
    }
    // 6. 场景装饰（桶 / 木箱 / 宝箱 / 碎石 / 金币堆）与尸体
    const deco = window.__lpDecor || {};
    const drawDeco = (list, spr, h) => { for (const p of list || []) { if (!seen(p.x, p.y) || !inView(p.x, p.y)) continue; const px = Math.round(p.x * TILE_PX - vx0), py = Math.round(p.y * TILE_PX - vy0); g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(px - spr.width / 2 + 1, py - 1, spr.width - 2, 3); g.drawImage(spr, px - (spr.width >> 1), py + 2 - spr.height); } };
    drawDeco(deco.rubble, this._deco.rubble); drawDeco(deco.coins, this._deco.coins);
    drawDeco(deco.barrels, this._deco.barrel); drawDeco(deco.crates, this._deco.crate);
    for (const p of deco.chests || []) { if (!seen(p.x, p.y) || !inView(p.x, p.y)) continue; const px = Math.round(p.x * TILE_PX - vx0), py = Math.round(p.y * TILE_PX - vy0); g.drawImage(ART.props.chestClosed, px - 8, py - 9); }
    for (const b of (S.props && S.props.bones) || []) { if (!seen(b.x, b.y) || !inView(b.x, b.y)) continue; g.drawImage(this._deco.bones, Math.round(b.x * TILE_PX - vx0) - 5, Math.round(b.y * TILE_PX - vy0) - 3); }
    for (const c of S.corpses || []) {
      if (!seen(c.x, c.y) || !inView(c.x, c.y)) continue;
      const cx = Math.round(c.x * TILE_PX - vx0), cy = Math.round(c.y * TILE_PX - vy0);
      g.globalAlpha = clamp(1 - (c.t || 0) / 14, 0, 1) * 0.6;
      g.fillStyle = "#5e1622"; g.fillRect(cx - 7, cy - 2, 14, 5);
      g.fillStyle = "#8a7c6c"; g.fillRect(cx - 4, cy - 2, 8, 3);
      g.globalAlpha = 1;
    }
    // 7. 实体（含石柱）按 Y 排序绘制
    const ents = [];
    for (const p of (S.props && S.props.pillars) || []) if (seen(p.x, p.y) && inView(p.x, p.y, 80)) ents.push({ y: p.y, _pillar: true, x: p.x });
    for (const m of S.monsters) { if (m.dead || !seen(m.x, m.y) || !inView(m.x, m.y, 80)) continue; ents.push({ y: m.y, e: m, hero: false, min: false }); }
    for (const mn of S.minions || []) { if (mn.dead || !inView(mn.x, mn.y, 80)) continue; ents.push({ y: mn.y, e: mn, hero: false, min: true }); }
    if (!P.dead) ents.push({ y: P.y, e: P, hero: true, min: false });
    ents.sort((a, b) => a.y - b.y);
    for (const it of ents) {
      if (it._pillar) { const px = Math.round(it.x * TILE_PX - vx0), py = Math.round(it.y * TILE_PX - vy0); g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(px - 7, py - 1, 14, 4); g.drawImage(ART.props.pillar, px - 8, py - 24); continue; }
      this._drawEntity(g, it.e, it.hero, it.min, vx0, vy0, time);
    }
    // 8. 投射物 + 玩家攻击刀光 / 旋风
    for (const p of S.projectiles) {
      const px = p.x * TILE_PX - vx0, py = p.y * TILE_PX - vy0;
      if (px < -20 || py < -20 || px > VW + 20 || py > VH + 20) continue;
      const col = cssColor(p.color != null ? p.color : p.hex);
      const len = Math.hypot(p.dx || 0, p.dy || 0) || 1, ux = (p.dx || 0) / len, uy = (p.dy || 0) / len;
      g.globalAlpha = 0.3; g.fillStyle = col;
      g.fillRect(Math.round(px - ux * 5) - 1, Math.round(py - uy * 5) - 1, 2, 2);
      g.fillRect(Math.round(px - ux * 10) - 1, Math.round(py - uy * 10) - 1, 2, 2);
      g.globalAlpha = 1;
      const r = Math.max(2, (p.r || 0.15) * TILE_PX);
      this._circle(g, px, py, r + 2, col, 1.5, 0.5);
      g.fillStyle = col; g.fillRect(Math.round(px - r / 2), Math.round(py - r / 2), Math.ceil(r), Math.ceil(r));
      g.fillStyle = "#ffffff"; g.fillRect(Math.round(px - r / 4), Math.round(py - r / 4), Math.max(1, Math.ceil(r / 2)), Math.max(1, Math.ceil(r / 2)));
    }
    if (!P.dead && P.atkAnim > 0.25 && (P._castKind || "slash") === "slash") {
      const px = P.x * TILE_PX - vx0, py = P.y * TILE_PX - vy0 - 6;
      const k = 1 - P.atkAnim, a0 = P.face - 1.1 + k * 1.6;
      g.save(); g.globalAlpha = 0.85 * P.atkAnim; g.strokeStyle = "#fff2c8"; g.lineWidth = 2.5;
      g.beginPath(); g.arc(Math.round(px), Math.round(py), 13, a0, a0 + 1.5); g.stroke(); g.restore();
    }
    if (!P.dead && P.atkAnim > 0.4 && P._castKind === "cast") {
      const px = P.x * TILE_PX - vx0 + Math.cos(P.face) * 8, py = P.y * TILE_PX - vy0 - 8 + Math.sin(P.face) * 5;
      this._circle(g, px, py, 5 + (1 - P.atkAnim) * 4, "#c89aff", 1.5, 0.9);
      this._circle(g, px, py, 2.5, "#ffffff", 1, 0.9);
    }
    if (!P.dead && P.spinT > 0) {
      const px = P.x * TILE_PX - vx0, py = P.y * TILE_PX - vy0 - 2;
      for (let k = 0; k < 3; k++) {
        const a = time * 22 + k * 2.094;
        g.save(); g.globalAlpha = 0.8; g.strokeStyle = "#ffe9a8"; g.lineWidth = 2.5;
        g.beginPath(); g.arc(Math.round(px), Math.round(py), 14, a, a + 1.1); g.stroke(); g.restore();
      }
    }
    // 9. 火把（火焰动画 + 暖光）与玩家随身光
    g.globalCompositeOperation = "lighter";
    for (const t of S.torchLights || []) {
      const px = Math.round(t.x * TILE_PX - vx0), py = Math.round(t.y * TILE_PX - vy0);
      if (px < -60 || py < -60 || px > VW + 60 || py > VH + 60) continue;
      const spr = this._torch[Math.floor(time * 9 + (t.seed || 0)) % 3];
      g.drawImage(spr, px - 3, py - 11);
      const fl = 0.16 + Math.sin(time * 7 + (t.seed || 0) * 3) * 0.035;
      g.globalAlpha = fl; g.drawImage(this._glow, px - 48, py - 48); g.globalAlpha = 1;
    }
    if (!P.dead) { const px = Math.round(P.x * TILE_PX - vx0), py = Math.round(P.y * TILE_PX - vy0); g.globalAlpha = 0.22; g.drawImage(this._glow, px - 48, py - 48); g.globalAlpha = 1; }
    g.globalCompositeOperation = "source-over";
    // 10. 暗角
    if (!this._vig) {
      const v = document.createElement("canvas"); v.width = VW; v.height = VH;
      const vg = v.getContext("2d");
      const gr = vg.createRadialGradient(VW / 2, VH / 2, Math.min(VW, VH) * 0.3, VW / 2, VH / 2, Math.hypot(VW, VH) * 0.56);
      gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(1, "rgba(4,4,10,0.5)");
      vg.fillStyle = gr; vg.fillRect(0, 0, VW, VH);
      this._vig = v;
    }
    g.drawImage(this._vig, 0, 0);
    // 11. DOM：伤害飘字 / 精英与 Boss 铭牌 / Boss 血条 / 稀有掉落铭牌
    for (const f of S.floaters) {
      const s = this.worldToScreen(f.x, f.y, 1.9 + f.t * 1.2);
      const sc = f.size >= 20 && f.t < 0.18 ? 1 + (0.18 - f.t) * 3 : 1;
      f.el.style.transform = `translate(${s.x + f.ox}px,${s.y}px) translate(-50%,-50%) scale(${sc})`;
      f.el.style.opacity = 1 - f.t / 1.1; f.el.style.display = "block";
    }
    const off = (s) => s.x < -140 || s.x > window.innerWidth + 140 || s.y < -140 || s.y > window.innerHeight + 140;
    for (const m of S.monsters) {
      if (m.dead) continue;
      if (m.elite) {
        if (!m.nameEl) { const el = document.createElement("div"); el.className = "dmgNum mobName"; el.style.cssText += ";color:#f0d048;font-size:11px;letter-spacing:1px"; el.textContent = m.name; document.body.appendChild(el); m.nameEl = el; }
        const s = this.worldToScreen(m.x, m.y, m.boss ? 2.6 : 1.5);
        m.nameEl.style.transform = `translate(${s.x}px,${s.y}px) translate(-50%,-100%)`;
        m.nameEl.style.display = off(s) ? "none" : "block";
      }
      if (m.boss) {
        const bw = document.getElementById("bossBarWrap");
        if (m.aggro && !m.dead) { bw.style.display = "block"; document.getElementById("bossName").textContent = m.name; document.getElementById("bossBarFill").style.width = clamp(m.hp / m.maxhp * 100, 0, 100) + "%"; }
        else bw.style.display = "none";
      }
    }
    for (const d of S.drops) {
      if (d.kind !== "item" || !d.item || d.item.rar < 2 || !seen(d.x, d.y)) { if (d.nameEl) d.nameEl.style.display = "none"; continue; }
      if (!d.nameEl) { const el = document.createElement("div"); el.className = "dmgNum mobName"; el.style.cssText += `;color:${S.RARITY[d.item.rar].color};font-size:11px`; el.textContent = d.item.name; document.body.appendChild(el); d.nameEl = el; }
      const s = this.worldToScreen(d.x, d.y, 1.9);
      d.nameEl.style.transform = `translate(${s.x}px,${s.y}px) translate(-50%,-100%)`;
      d.nameEl.style.display = off(s) ? "none" : "block";
    }
  },

  _drawEntity(g, e, isHero, isMin, vx0, vy0, time) {
    const sprSet = isHero ? (ART.heroes[e.cls] || ART.heroes.slayer) : getMobSprite(MOB_KIND[e.type] || "skeleton", isMin);
    if (!sprSet) return;
    const sx = Math.round(e.x * TILE_PX - vx0), sy = Math.round(e.y * TILE_PX - vy0);
    const face = (typeof e.face === "number" && isFinite(e.face)) ? e.face : 0;
    const moving = !!e.moving || (isHero && e.moving);
    const pf = pickSpriteFrame(sprSet, face, moving, (e.animT || 0) + (moving ? time * 7 : time * 1.4), !!sprSet.quad);
    const variant = e.hitT > 0.01 ? pf.img.w : (e.freezeT > 0 ? pf.img.i : pf.img.n);
    const sc = (e.boss && !isMin && sprSet.w < 24) ? 2 : 1;
    const dw = pf.w * sc, dh = pf.h * sc;
    g.fillStyle = isMin ? "rgba(60,160,230,0.25)" : "rgba(0,0,0,0.42)";
    g.beginPath(); g.ellipse(sx, sy + 1, isHero ? 7 : (e.boss ? 14 : 6), isHero ? 3 : (e.boss ? 5 : 2.5), 0, 0, Math.PI * 2); g.fill();
    if (isMin) g.globalAlpha = 0.85;
    g.drawImage(variant, Math.round(sx - dw / 2), Math.round(sy - dh + 4), dw, dh);
    if (isMin) g.globalAlpha = 1;
    if (isHero) {
      if (e.buffT > 0) this._circle(g, sx, sy + 1, 11 + Math.sin(time * 10) * 1.5, "#ff9a30", 1, 0.6);
      if (e.hp < e.maxhp) {
        const bw = 16, ratio = clamp(e.hp / e.maxhp, 0, 1);
        g.fillStyle = "rgba(10,6,12,0.9)"; g.fillRect(sx - bw / 2 - 1, sy - dh - 1, bw + 2, 4);
        g.fillStyle = "#4ce06a"; g.fillRect(sx - bw / 2, sy - dh, Math.round(bw * ratio), 2);
      }
      return;
    }
    if (e.elite && !e.boss) this._circle(g, sx, sy + 1, 11, "#ffd44d", 1.2, 0.85);
    if (e.boss) {
      this._circle(g, sx, sy + 1, 16, "#c86aff", 1.5, 0.8);
      g.fillStyle = "#d98aff";
      g.fillRect(sx - 5, sy - dh + 1, 2, 2); g.fillRect(sx - 1, sy - dh - 1, 2, 3); g.fillRect(sx + 3, sy - dh + 1, 2, 2);
    }
    if (e.slowT > 0 && e.freezeT <= 0) this._circle(g, sx, sy + 1, 8, "#7ae8ff", 1, 0.7);
    if (e.hp < e.maxhp && !e.boss && !isMin) {
      const bw = e.elite ? 22 : 14, ratio = clamp(e.hp / e.maxhp, 0, 1);
      const bx = Math.round(sx - bw / 2), by = Math.round(sy - dh);
      g.fillStyle = "rgba(10,6,12,0.9)"; g.fillRect(bx - 1, by - 1, bw + 2, 4);
      g.fillStyle = "#e03244"; g.fillRect(bx, by, Math.round(bw * ratio), 2);
    }
    if (e.atkAnim > 0.4) {
      g.fillStyle = "rgba(255,120,70,0.9)";
      const fx = sx + Math.round(Math.cos(face) * 10), fy = sy - 6 + Math.round(Math.sin(face) * 8);
      g.fillRect(fx - 1, fy - 1, 3, 3);
    }
  }
};
