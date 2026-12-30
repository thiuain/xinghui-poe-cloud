// 《星辉秘境》低模秘境版 —— 分层粒子与面片特效系统（Kenney CC0 图集 GPU 实例化池）
// 特点：单次 draw call 画一类混合粒子；四种几何朝向模式；无 GC 对象池 + swap-remove；火花落地弹跳；火舌/浓烟/星芒/符文多层叠加。
import * as THREE from "three";
import { LP_ASSETS } from "./lp-assets.js";

// 图集 5 列 × 4 行，按烘焙顺序的格子索引
export const TILE_IDX = {
  glow: 0, flare: 1, spark: 2, trace: 3, flame: 4,
  flame2: 5, fire: 6, smoke: 7, smoke2: 8, muzzle: 9,
  slash: 10, slash2: 11, magic: 12, magic2: 13, twirl: 14,
  twirl2: 15, star: 16, star2: 17, circle: 18, symbol: 19
};

const VERT = `
precision highp float;
attribute vec3 aPos;
attribute vec2 aScale;
attribute vec4 aMeta;   // x:tile, y:mode, z:rot, w:extra
attribute vec4 aCol;
attribute vec3 aDir;
uniform vec2 uGrid;
varying vec2 vUv;
varying vec4 vCol;
void main() {
  float tile = aMeta.x;
  float mode = aMeta.y;
  float rot  = aMeta.z;
  float col = mod(tile, uGrid.x);
  float row = floor(tile / uGrid.x);
  vUv = vec2((col + uv.x) / uGrid.x, (uGrid.y - row - 1.0 + uv.y) / uGrid.y);
  vCol = aCol;
  vec4 mv = modelViewMatrix * vec4(aPos, 1.0);
  float c = cos(rot), s = sin(rot);
  if (mode < 0.5) {
    // 0: 屏幕公告板（可旋转）
    vec2 p = position.xy * aScale;
    mv.xy += vec2(p.x * c - p.y * s, p.x * s + p.y * c);
    gl_Position = projectionMatrix * mv;
  } else if (mode < 1.5) {
    // 1: 地面贴花（XZ 平面，rot 为绕 Y 角）
    float px = position.x * aScale.x, pz = position.y * aScale.y;
    vec3 wp = aPos + vec3(cos(rot) * px + sin(rot) * pz, 0.0, -sin(rot) * px + cos(rot) * pz);
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  } else if (mode < 2.5) {
    // 2: 速度方向拉伸条带（火花、闪电段、弹道尾迹）
    vec3 dv = (modelViewMatrix * vec4(aDir, 0.0)).xyz;
    float l = length(dv.xy);
    vec2 up2 = l > 1e-4 ? dv.xy / l : vec2(0.0, 1.0);
    vec2 rt2 = vec2(up2.y, -up2.x);
    mv.xy += rt2 * (position.x * aScale.x) + up2 * (position.y * aScale.y);
    gl_Position = projectionMatrix * mv;
  } else {
    // 3: 斜置展开刀光面片（横在挥砍身前、略朝上倾斜，保证 45° 等距相机永远完整看到弯月，不侧棱）
    vec3 f3 = vec3(aDir.x, 0.0, aDir.z);
    float fl = length(f3);
    f3 = fl > 1e-4 ? f3 / fl : vec3(1.0, 0.0, 0.0);
    vec3 right3 = normalize(vec3(-f3.z, 0.0, f3.x));
    vec3 vAxis = normalize(f3 * 0.76 + vec3(0.0, 0.65, 0.0));
    vec2 p = position.xy * aScale;
    vec2 rp = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
    vec3 wp = aPos + right3 * rp.x + vAxis * rp.y;
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }
}
`;

const FRAG = `
precision mediump float;
uniform sampler2D uMap;
varying vec2 vUv;
varying vec4 vCol;
void main() {
  float a = texture2D(uMap, vUv).a;
  if (a * vCol.a < 0.003) discard;
  gl_FragColor = vec4(vCol.rgb, a * vCol.a);
}
`;

function makeBucket(scene, atlasTex, maxN, additive) {
  const base = new THREE.PlaneGeometry(1, 1); // 标准 4 顶点带 uv（uv.y=1 在顶边）
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute("position", base.attributes.position);
  geo.setAttribute("uv", base.attributes.uv);

  const aPos = new Float32Array(maxN * 3);
  const aScale = new Float32Array(maxN * 2);
  const aMeta = new Float32Array(maxN * 4);
  const aCol = new Float32Array(maxN * 4);
  const aDir = new Float32Array(maxN * 3);
  const attrs = {
    aPos: new THREE.InstancedBufferAttribute(aPos, 3),
    aScale: new THREE.InstancedBufferAttribute(aScale, 2),
    aMeta: new THREE.InstancedBufferAttribute(aMeta, 4),
    aCol: new THREE.InstancedBufferAttribute(aCol, 4),
    aDir: new THREE.InstancedBufferAttribute(aDir, 3)
  };
  for (const k in attrs) { attrs[k].setUsage(THREE.DynamicDrawUsage); geo.setAttribute(k, attrs[k]); }
  geo.instanceCount = 0;

  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: atlasTex }, uGrid: { value: new THREE.Vector2(5, 4) } },
    vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false, depthTest: true,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = additive ? 6 : 5;
  scene.add(mesh);

  const pool = new Array(maxN);
  for (let i = 0; i < maxN; i++) {
    pool[i] = { tile: 0, mode: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, gx: 0, gy: 0, gz: 0, drag: 0,
      age: 0, life: 1, sx0: 1, sy0: 1, sx1: 1, sy1: 1, r: 1, g: 1, b: 1, a0: 1, a1: 0,
      rot: 0, vrot: 0, dx: 0, dy: 1, dz: 0, followDir: 0, groundY: -999, bounce: 0.35, stretchBySpeed: 0 };
  }
  return { geo, attrs, arr: { aPos, aScale, aMeta, aCol, aDir }, mat, mesh, pool, n: 0, max: maxN, overwrite: 0 };
}

function alloc(b, ambient) {
  if (b.n < b.max) return b.pool[b.n++];
  // 池满时：环境装饰粒子（火把/掉落星光）直接丢弃，绝不抢占战斗粒子槽位
  if (ambient) { b.droppedAmbient = (b.droppedAmbient || 0) + 1; return null; }
  // 战斗爆发/弹体/闪电仍要可见：在池内取样 24 个槽位，挑“剩余寿命最短或环境粒子”的槽位“就地重置字段”（数组下标不变，无别名风险）
  const n = b.n;
  let bestIdx = b.overwrite % n, bestScore = Infinity;
  b.overwrite = (b.overwrite + 24) % Math.max(1, n);
  for (let k = 0; k < 24; k++) {
    const idx = (b.overwrite + k * 7) % n;
    const p = b.pool[idx];
    const rem = (p.life - p.age) - (p.ambient ? 0.35 : 0);
    if (rem < bestScore) { bestScore = rem; bestIdx = idx; }
  }
  b.reclaimed = (b.reclaimed || 0) + 1;
  return b.pool[bestIdx];
}

export const LP_VFX = {
  ready: false,
  scene: null,
  qualityScale: 1.0,
  wx: x => (x - 23) * 2,
  wz: y => (y - 23) * 2,
  buckets: null,
  emitters: [],
  stats: { spawnedTotal: 0, drawCalls: 2, peakAdd: 0, peakAlpha: 0 },
  _tmpColor: new THREE.Color(),

  init(scene, wxFn, wzFn, qualityScale) {
    this.scene = scene;
    if (wxFn) this.wx = wxFn;
    if (wzFn) this.wz = wzFn;
    this.qualityScale = qualityScale || 1.0;
    const tex = LP_ASSETS.atlasTex;
    this.buckets = {
      add: makeBucket(scene, tex, 2600, true),
      alpha: makeBucket(scene, tex, 850, false)
    };
    this.emitters.length = 0;
    this.ready = true;
  },

  setQualityScale(q) { this.qualityScale = Math.max(0.2, Math.min(1.5, q)); },

  setAtlas(tex) {
    if (!tex || !this.buckets) return;
    for (const k of ["add", "alpha"]) {
      const b = this.buckets[k];
      if (b && b.mat && b.mat.uniforms.uMap.value !== tex) {
        b.mat.uniforms.uMap.value = tex;
        b.mat.needsUpdate = true;
      }
    }
  },

  _emit(additive, o) {
    if (!this.ready) return null;
    const b = additive ? this.buckets.add : this.buckets.alpha;
    const p = alloc(b, !!o.ambient);
    if (!p) return null;
    p.ambient = o.ambient ? 1 : 0;
    p.tile = o.tile ?? TILE_IDX.glow; p.mode = o.mode ?? 0;
    p.x = o.x || 0; p.y = o.y || 0; p.z = o.z || 0;
    p.vx = o.vx || 0; p.vy = o.vy || 0; p.vz = o.vz || 0;
    p.gx = o.gx || 0; p.gy = o.gy || 0; p.gz = o.gz || 0;
    p.drag = o.drag || 0;
    p.age = 0; p.life = Math.max(0.04, o.life || 0.5);
    p.sx0 = o.sx0 ?? o.size ?? 1; p.sy0 = o.sy0 ?? o.size ?? 1;
    p.sx1 = o.sx1 ?? p.sx0; p.sy1 = o.sy1 ?? p.sy0;
    const col = this._tmpColor.set(o.color ?? 0xffffff);
    // 亮度倍率直接乘到线性 RGB（bloom 阈值 0.92 只抓真正亮的核）
    const k = o.intensity ?? 1;
    p.r = col.r * k; p.g = col.g * k; p.b = col.b * k;
    p.a0 = o.a0 ?? o.alpha ?? 0.8; p.a1 = o.a1 ?? 0;
    p.rot = o.rot || 0; p.vrot = o.vrot || 0;
    p.dx = o.dx ?? 0; p.dy = o.dy ?? 1; p.dz = o.dz ?? 0;
    p.followDir = o.followDir ? 1 : 0;
    p.groundY = o.groundY ?? -999; p.bounce = o.bounce ?? 0.35;
    p.stretchBySpeed = o.stretchBySpeed || 0;
    this.stats.spawnedTotal++;
    return p;
  },

  _scaled(n, min = 1) { return Math.max(min, Math.round(n * this.qualityScale)); },

  // 通用元素感知爆发：拉伸火星 + 柔光核心 + 火舌/冰星/电芒/毒烟/尘土 分层
  burst(tx, ty, hex, n = 12, spd = 2, opts = {}) {
    if (!this.ready) return;
    const X = this.wx(tx), Z = this.wz(ty), baseY = opts.y ?? 0.95;
    const c = this._tmpColor.set(hex);
    const isFire = (hex & 0xff0000) > 0x900000 && (hex & 0xff) < 0x80;
    const isCold = (hex & 0xff) > 0x90 && (hex & 0xff0000) < 0x90;
    const isGreen = (hex & 0xff00) > 0xa000 && (hex & 0xff) < 0x90;
    const isLight = (hex & 0xff) > 0xd0 && (hex & 0x00ff00) > 0xa0;

    const nn = this._scaled(n, 3);
    const isElectric = (hex & 0xff) > 0xb8 && (hex & 0xff00) > 0x9000 && (hex & 0xff0000) < 0xc0;
    for (let i = 0; i < nn; i++) {
      const a = Math.random() * Math.PI * 2, v = (0.35 + Math.random() * 0.85) * spd * 2.1;
      const vx = Math.cos(a) * v, vz = Math.sin(a) * v, vy = 1.6 + Math.random() * 4.2;
      if (isElectric || isLight) {
        // 雷电：星芒闪点 + 电芒条带（spark 是闪电云贴图，少量点缀即可）
        this._emit(true, {
          tile: Math.random() < 0.45 ? TILE_IDX.spark : TILE_IDX.star, mode: Math.random() < 0.45 ? 0 : 0,
          x: X + (Math.random() - .5) * .5, y: baseY + (Math.random() - .3) * 1.1, z: Z + (Math.random() - .5) * .5,
          vx: vx * 0.55, vy, vz: vz * 0.55, gy: -9, drag: 2.4, life: 0.22 + Math.random() * 0.24,
          sx0: 0.55, sy0: 0.55, sx1: 0.08, sy1: 0.08, color: 0xaef6ff, intensity: 1.85, a0: 0.95, vrot: 6
        });
      } else {
        // 火星/冰晶/毒星：泪滴火舌拉伸火星（不用闪电贴图）
        const tile = isCold ? TILE_IDX.star : TILE_IDX.flame2;
        this._emit(true, {
          tile, mode: isCold ? 0 : 2, x: X + (Math.random() - .5) * .3, y: baseY + Math.random() * .5, z: Z + (Math.random() - .5) * .3,
          vx, vy, vz, gy: isCold ? -5 : -11, drag: 1.8, life: 0.28 + Math.random() * 0.36,
          sx0: isCold ? 0.36 : 0.13, sy0: isCold ? 0.36 : 0.42, sx1: 0.04, sy1: 0.12, color: hex, intensity: 1.8, a0: 0.95,
          followDir: true, groundY: 0.05, bounce: 0.35, vrot: isCold ? 5 : 0
        });
      }
    }
    // 柔光内核（抬离地面防裁剪；贴地光晕改平躺 quad）
    this._emit(true, { tile: TILE_IDX.star2, x: X, y: Math.max(baseY, 1.45), z: Z, life: 0.2, size: 1.1 * Math.min(2.4, spd / 2), sx1: 1.8 * Math.min(2.4, spd / 2), sy1: 1.8 * Math.min(2.4, spd / 2), color: hex, intensity: 1.25, a0: 0.48 });
    this._emit(true, { tile: TILE_IDX.glow, x: X, y: 0.11, z: Z, mode: 1, life: 0.32, size: 2.2 * Math.min(2.5, spd / 2), sx1: 0.8, sy1: 0.8, color: hex, intensity: 0.6, a0: 0.26 });

    if (isFire) {
      const nf = this._scaled(Math.ceil(n * 0.45), 3);
      for (let i = 0; i < nf; i++) {
        const a = Math.random() * 6.28, r = Math.random() * Math.min(2, spd * 0.35);
        this._emit(true, {
          tile: Math.random() < 0.5 ? TILE_IDX.flame : TILE_IDX.flame2, mode: 0, x: X + Math.cos(a) * r, y: 0.25 + Math.random() * 0.6, z: Z + Math.sin(a) * r,
          vx: Math.cos(a) * spd * 0.45, vy: 2.2 + Math.random() * 3.5, vz: Math.sin(a) * spd * 0.45, drag: 2.2, gy: 2.5,
          life: 0.38 + Math.random() * 0.35, sx0: 0.65 + Math.random() * 0.5, sy0: 0.9, sx1: 0.25, sy1: 0.3,
          color: 0xff8a30, intensity: 1.35, a0: 0.75, rot: Math.random() * 6.28, vrot: (Math.random() - .5) * 3
        });
      }
      const ns = this._scaled(Math.ceil(n * 0.2), 2);
      for (let i = 0; i < ns; i++) {
        this._emit(false, {
          tile: TILE_IDX.smoke, x: X + (Math.random() - .5) * 1.6, y: 0.8, z: Z + (Math.random() - .5) * 1.6,
          vx: (Math.random() - .5) * 1.5, vy: 1.4 + Math.random() * 1.6, vz: (Math.random() - .5) * 1.5, drag: 1.2,
          life: 1.1 + Math.random() * 0.8, size: 0.9 + Math.random() * 0.6, sx1: 2.6, sy1: 2.6,
          color: 0x3b3430, alpha: 0.34, a1: 0, rot: Math.random() * 6.28, vrot: (Math.random() - .5) * 0.8
        });
      }
    } else if (isCold) {
      const ni = this._scaled(Math.ceil(n * 0.35), 3);
      for (let i = 0; i < ni; i++) {
        const a = Math.random() * 6.28, v = spd * (1.2 + Math.random());
        this._emit(true, {
          tile: TILE_IDX.star, mode: 2, x: X, y: baseY, z: Z, vx: Math.cos(a) * v, vy: Math.random() * 2.5, vz: Math.sin(a) * v, gy: -6, drag: 2,
          life: 0.4 + Math.random() * 0.3, sx0: 0.16, sy0: 0.55, sx1: 0.06, sy1: 0.2, color: 0xbaf4ff, intensity: 1.5, a0: 0.85, followDir: 1
        });
      }
    } else if (isGreen) {
      const ng = this._scaled(Math.ceil(n * 0.25), 2);
      for (let i = 0; i < ng; i++) {
        this._emit(false, {
          tile: TILE_IDX.smoke2, x: X + (Math.random() - .5) * 1.8, y: 0.3, z: Z + (Math.random() - .5) * 1.8,
          vx: (Math.random() - .5) * 0.8, vy: 0.8 + Math.random(), vz: (Math.random() - .5) * 0.8,
          life: 1.2 + Math.random() * 0.6, size: 1.1, sx1: 2.4, sy1: 2.4, color: 0x4f8a2e, alpha: 0.26, a1: 0
        });
      }
    } else if (isLight) {
      this._emit(true, { tile: TILE_IDX.muzzle, x: X, y: baseY, z: Z, life: 0.14, size: 1.6, sx1: 0.6, sy1: 0.6, color: 0xcafaff, intensity: 1.8, a0: 0.8, rot: Math.random() * 3 });
    }
  },

  trail(tx, ty, hex) {
    if (!this.ready) return;
    const X = this.wx(tx) + (Math.random() - .5) * 0.08, Z = this.wz(ty) + (Math.random() - .5) * 0.08;
    // 宽幅柔雾珠（低单颗透明度，密集发射重叠成连续光带而非串珠）
    this._emit(true, { tile: TILE_IDX.star2, mode: 0, x: X, y: 0.92, z: Z, vy: 0.1, life: 0.15, sx0: 0.56, sy0: 0.56, sx1: 0.2, sy1: 0.2, color: hex, intensity: 1.3, a0: 0.19 });
    if (Math.random() < 0.14 * this.qualityScale) {
      this._emit(true, { tile: TILE_IDX.star, mode: 0, x: X, y: 0.92, z: Z, life: 0.16, sx0: 0.22, sy0: 0.22, sx1: 0.04, sy1: 0.04, color: hex, intensity: 1.45, a0: 0.6, vrot: 4 });
    }
  },

  // 胸高 3D 弯月刀光 + 弧向火星 + 地面气流
  slash(tx, ty, face, color = 0xffd080) {
    if (!this.ready) return;
    const X = this.wx(tx), Z = this.wz(ty);
    const fx = Math.cos(face), fz = Math.sin(face);
    const px = X + fx * 0.85, pz = Z + fz * 0.85;
    const c = this._tmpColor.set(color);
    const warm = ((color & 0xff) < 0x90);
    // 外层宽幅弯刀弧带（slash_04 干净刀弧）
    this._emit(true, {
      tile: TILE_IDX.slash2, mode: 3, x: px, y: 1.15, z: pz, dx: fx, dy: 0, dz: fz, rot: -0.12,
      life: 0.34, sx0: 3.0, sy0: 1.7, sx1: 4.3, sy1: 2.3, color, intensity: 1.6, a0: 0.95
    });
    // 内侧弯月亮刃 + 错位回声
    this._emit(true, {
      tile: TILE_IDX.slash, mode: 3, x: px + fx * 0.2, y: 1.2, z: pz + fz * 0.2, dx: fx, dy: 0, dz: fz, rot: -0.3,
      life: 0.28, sx0: 2.1, sy0: 1.6, sx1: 3.2, sy1: 2.0, color: warm ? 0xffe6b0 : 0xe8fbff, intensity: 1.9, a0: 0.9
    });
    // 沿挥砍弧线喷射火星（火焰泪滴拉伸条带，不是闪电贴图）
    const ns = this._scaled(14, 5);
    for (let i = 0; i < ns; i++) {
      const t = (i / Math.max(1, ns - 1) - 0.5) * 2.4;
      const dirX = fx * Math.cos(t) - fz * Math.sin(t), dirZ = fx * Math.sin(t) + fz * Math.cos(t);
      const spd = 5 + Math.random() * 7;
      this._emit(true, {
        tile: warm ? TILE_IDX.flame2 : TILE_IDX.star, mode: warm ? 2 : 0, x: px + (Math.random() - .5) * 0.8, y: 0.95 + Math.random() * 0.6, z: pz + (Math.random() - .5) * 0.8,
        vx: dirX * spd, vy: (Math.random() - 0.2) * 2.2, vz: dirZ * spd, gy: -12, drag: 3.2,
        life: 0.2 + Math.random() * 0.22, sx0: warm ? 0.12 : 0.28, sy0: warm ? 0.44 : 0.28, sx1: 0.03, sy1: 0.1,
        color, intensity: 1.75, a0: 0.95, followDir: true
      });
    }
    // 地面淡气流环（非白圈：低透明度、同色）
    this._emit(true, { tile: TILE_IDX.circle, mode: 1, x: X, y: 0.05, z: Z, rot: -face, life: 0.26, size: 1.6, sx1: 3.8, sy1: 3.8, color, intensity: 0.45, a0: 0.3 });
  },

  // 旋风斩：多层旋转刀光 + 旋涡底盘 + 持续螺旋火星/尘烟发射器
  spin(tx, ty) {
    if (!this.ready) return;
    this.ring(tx, ty, 0xffd88a, 3.4, 0.36);
    // 3 层不同高度的旋风弯月（初始相错 120°，发射器持续追加螺旋刀风）
    for (let k = 0; k < 3; k++) {
      const ang = k * 2.09;
      this._emit(true, {
        tile: TILE_IDX.slash, mode: 3, x: this.wx(tx) + Math.cos(ang) * 0.7, y: 0.75 + k * 0.3, z: this.wz(ty) + Math.sin(ang) * 0.7,
        dx: Math.cos(ang), dz: Math.sin(ang), rot: -0.22 + k * 0.2,
        life: 0.38, sx0: 4.0, sy0: 2.4, sx1: 6.2, sy1: 3.2, color: k === 1 ? 0xffe8b0 : 0xffb85c, intensity: 1.7, a0: 0.9
      });
    }
    // 持续 0.42s 的发射器：旋涡纹盘 + 螺旋上升火星
    this.emitters.push({
      t: 0, life: 0.42, acc: 0, tx, ty,
      tick: (em, dt) => {
        const cx = this.wx(em.tx), cz = this.wz(em.ty);
        em.acc += dt;
        while (em.acc > 0.045) {
          em.acc -= 0.045;
          const a = Math.random() * 6.28, r = 0.85 + Math.random() * 0.95;
          const spd = 9 + Math.random() * 5;
          // 旋转小弯月刀风（薄月牙 slash，紧贴身周高速环绕，不向外飘散）
          this._emit(true, {
            tile: TILE_IDX.slash, mode: 0, x: cx + Math.cos(a) * r, y: 0.65 + Math.random() * 1.1, z: cz + Math.sin(a) * r,
            vx: -Math.sin(a) * spd + Math.cos(a) * 0.8, vy: 0.4 + Math.random() * 0.6, vz: Math.cos(a) * spd + Math.sin(a) * 0.8, drag: 1.2,
            rot: -a + Math.PI * 0.5, vrot: 7,
            life: 0.26 + Math.random() * 0.14, sx0: 1.35, sy0: 0.95, sx1: 0.45, sy1: 0.3, color: 0xffd888, intensity: 1.6, a0: 0.88
          });
          this._emit(true, {
            tile: TILE_IDX.star, mode: 0, x: cx + Math.cos(a) * (r * 0.7), y: 0.5 + Math.random() * 1.4, z: cz + Math.sin(a) * (r * 0.7),
            vx: -Math.sin(a) * spd * 1.2, vy: 2.4, vz: Math.cos(a) * spd * 1.2, life: 0.28, sx0: 0.32, sy0: 0.32, sx1: 0.05, sy1: 0.05, color: 0xfff0c0, intensity: 1.8, a0: 0.95
          });
          if (Math.random() < 0.25 * this.qualityScale) {
            this._emit(false, { tile: TILE_IDX.smoke, x: cx + Math.cos(a) * 1.4, y: 0.25, z: cz + Math.sin(a) * 1.4, vx: -Math.sin(a) * 3, vy: 1.1, vz: Math.cos(a) * 3, life: 0.75, size: 0.9, sx1: 2.0, sy1: 2.0, color: 0x5a5048, alpha: 0.18 });
          }
        }
      }
    });
    // 地面螺旋涡盘（twirl2 螺旋纹盘，贴地高速旋转）
    this._emit(true, { tile: TILE_IDX.twirl2, mode: 1, x: this.wx(tx), y: 0.06, z: this.wz(ty), rot: 0, vrot: 13, life: 0.46, size: 5.4, sx1: 6.2, sy1: 6.2, color: 0xffb85c, intensity: 0.85, a0: 0.56 });
  },

  // 冲击环：地面符文阵 + 细冲击环外扩 + 外圈少量上喷火星（杜绝白色大饼）
  ring(tx, ty, color = 0x6ad8ff, radius = 3, life = 0.5) {
    if (!this.ready) return;
    const X = this.wx(tx), Z = this.wz(ty), r = Math.max(0.6, radius || 2);
    // 主冲击细环（circle_03 是中空细环贴图，不是实心圆饼）
    this._emit(true, { tile: TILE_IDX.circle, mode: 1, x: X, y: 0.07, z: Z, life: life, size: r * 0.9, sx1: r * 2.05, sy1: r * 2.05, color, intensity: 1.05, a0: 0.68 });
    // 缓转符文法阵（柔和叠加在地面）
    this._emit(true, { tile: TILE_IDX.magic, mode: 1, x: X, y: 0.05, z: Z, vrot: 1.2, life: life * 1.25, size: r * 1.85, sx1: r * 2.0, sy1: r * 2.0, color, intensity: 0.55, a0: 0.42 });
    // 外扩尘土薄烟（普通混合，非发光白圈）
    this._emit(false, { tile: TILE_IDX.smoke2, mode: 1, x: X, y: 0.1, z: Z, life: life * 1.2, size: r * 1.2, sx1: r * 2.6, sy1: r * 2.6, color: 0x4a4238, alpha: 0.22 });
  },

  // 施法口火光/冰星/电星：手前方向性星芒 + 8 方向小火舌
  muzzle(tx, ty, face, kind = "cast", elem = "phys") {
    if (!this.ready) return;
    const color = elem === "fire" ? 0xff8a30 : elem === "ice" ? 0x7ce8ff : elem === "light" ? 0xb8f6ff : elem === "chaos" ? 0x9dff57 : 0xffe0a0;
    const fx = Math.cos(face), fz = Math.sin(face);
    const X = this.wx(tx) + fx * 0.65, Z = this.wz(ty) + fz * 0.65, Y = kind === "bow" ? 1.35 : 1.5;
    this._emit(true, { tile: TILE_IDX.muzzle, x: X, y: Y, z: Z, life: 0.16, size: 1.5, sx1: 0.7, sy1: 0.7, color, intensity: 1.7, a0: 0.85, rot: -face });
    const n = this._scaled(kind === "whirl" ? 0 : 8, 2);
    for (let i = 0; i < n; i++) {
      const spread = (Math.random() - .5) * 0.9;
      const dx = fx * Math.cos(spread) - fz * Math.sin(spread), dz = fx * Math.sin(spread) + fz * Math.cos(spread);
      const v = 4 + Math.random() * 5;
      this._emit(true, { tile: elem === "fire" || elem === "phys" ? TILE_IDX.flame2 : TILE_IDX.star, mode: elem === "fire" ? 2 : 0, x: X, y: Y, z: Z, vx: dx * v, vy: (Math.random() - .3) * 2, vz: dz * v, drag: 3, life: 0.2 + Math.random() * 0.15, sx0: 0.28, sy0: 0.38, sx1: 0.05, sy1: 0.08, color, intensity: 1.6, followDir: true });
    }
  },

  // 闪电链/电弧：锯齿折线用速度条带画双股（白亮内芯 + 蓝紫外光晕）+ 支路分叉 + 端点电星
  lightning(x1, y1, x2, y2, hex = 0x9ef4ff, life = 0.34) {
    if (!this.ready) return;
    const ax = this.wx(x1), az = this.wz(y1), bx = this.wx(x2), bz = this.wz(y2);
    const segs = Math.max(4, Math.min(12, Math.round(Math.hypot(bx - ax, bz - az) * 1.5)));
    const pts = [[ax, 1.05, az]];
    for (let i = 1; i < segs; i++) {
      const t = i / segs, j = 0.55 * (1 - Math.abs(t - 0.5) * 1.2);
      pts.push([ax + (bx - ax) * t + (Math.random() - .5) * j * 2.2, 1.0 + (Math.random() - .5) * 0.7, az + (bz - az) * t + (Math.random() - .5) * j * 2.2]);
    }
    pts.push([bx, 0.95, bz]);
    const drawChain = (list, thick, alpha, col, inten, dyOff) => {
      for (let i = 0; i < list.length - 1; i++) {
        const p0 = list[i], p1 = list[i + 1];
        const mx = (p0[0] + p1[0]) * 0.5, my = (p0[1] + p1[1]) * 0.5 + dyOff, mz = (p0[2] + p1[2]) * 0.5;
        const lx = p1[0] - p0[0], ly = p1[1] - p0[1], lz = p1[2] - p0[2];
        const len = Math.hypot(lx, ly, lz) || 0.2;
        this._emit(true, {
          tile: TILE_IDX.trace, mode: 2, x: mx, y: my, z: mz,
          dx: lx, dy: ly, dz: lz,
          life, size: 1, sx0: thick, sy0: len * 1.28, sx1: thick * 0.85, sy1: len * 1.12,
          color: col, intensity: inten, a0: alpha, a1: 0
        });
      }
    };
    drawChain(pts, 0.44, 0.52, hex === 0x9ef4ff ? 0x35b8ff : hex, 1.35, 0); // 高饱和蓝紫外光晕
    drawChain(pts, 0.11, 0.96, 0xdcfcff, 1.75, 0.01); // 白炽内芯
    // 一条短分叉
    const mid = pts[Math.floor(pts.length * 0.55)];
    const bPts = [mid, [mid[0] + (Math.random() - .5) * 2.2, mid[1] + (Math.random() - .5) * 1.2, mid[2] + (Math.random() - .5) * 2.2], [mid[0] + (Math.random() - .5) * 3.2, mid[1] - 0.5, mid[2] + (Math.random() - .5) * 3.2]];
    drawChain(bPts, 0.09, 0.8, hex, 1.5, 0);
    // 端点电芒星 + 细火花
    this._emit(true, { tile: TILE_IDX.star2, x: bx, y: 1.0, z: bz, life: life * 0.9, size: 1.6, sx1: 0.4, sy1: 0.4, color: hex, intensity: 1.7, a0: 0.85, vrot: 4 });
    const ns = this._scaled(8, 3);
    for (let i = 0; i < ns; i++) {
      const a = Math.random() * 6.28, v = 3 + Math.random() * 5;
      this._emit(true, { tile: TILE_IDX.spark, mode: 2, x: bx, y: 1.0, z: bz, vx: Math.cos(a) * v, vy: Math.random() * 4, vz: Math.sin(a) * v, gy: -14, life: 0.22 + Math.random() * 0.18, sx0: 0.08, sy0: 0.4, sx1: 0.02, sy1: 0.1, color: 0xd8fcff, intensity: 1.8, followDir: 1 });
    }
  },

  // 陨石坠落尾迹（世界坐标 wx/wz 输入）
  meteorTrail(x, y, z, dt) {
    if (!this.ready) return;
    this._emit(true, { tile: TILE_IDX.flame, x: x + (Math.random() - .5) * .5, y: y + (Math.random() - .5) * .5, z: z + (Math.random() - .5) * .5, vx: (Math.random() - .5) * 1.2, vy: 1.5 + Math.random() * 2, vz: (Math.random() - .5) * 1.2, life: 0.42 + Math.random() * 0.2, size: 1.5 + Math.random() * 0.8, sx1: 0.3, sy1: 0.3, color: 0xff7a22, intensity: 1.4, a0: 0.85, rot: Math.random() * 6.28 });
    if (Math.random() < 0.8 * this.qualityScale) {
      this._emit(false, { tile: TILE_IDX.smoke, x: x, y: y + 0.4, z: z, vx: (Math.random() - .5) * 1.5, vy: 1.2, vz: (Math.random() - .5) * 1.5, life: 1.1 + Math.random() * 0.5, size: 1.3, sx1: 3.4, sy1: 3.4, color: 0x2d2622, alpha: 0.45, rot: Math.random() * 6.28 });
    }
    this._emit(true, { tile: TILE_IDX.spark, mode: 2, x, y, z, vx: (Math.random() - .5) * 6, vy: -2 - Math.random() * 4, vz: (Math.random() - .5) * 6, gy: -9, life: 0.35, sx0: 0.14, sy0: 0.6, sx1: 0.05, sy1: 0.15, color: 0xffb040, intensity: 2.0, followDir: 1 });
  },

  // 陨石落地分层大爆炸
  meteorImpact(tx, ty, r) {
    if (!this.ready) return;
    const X = this.wx(tx), Z = this.wz(ty), rr = Math.max(1.5, r);
    // 核心柔光（star2 径向对称无硬边，mode 1 贴地火环绝不穿地）+ 火焰球群 + 蘑菇烟柱 + 熔岩弹片
    this._emit(true, { tile: TILE_IDX.star2, x: X, y: Math.max(2.2, rr * 0.9), z: Z, life: 0.18, size: rr * 1.25, sx1: rr * 2.1, sy1: rr * 2.1, color: 0xffe4a8, intensity: 1.65, a0: 0.82 });
    this._emit(true, { tile: TILE_IDX.glow, x: X, y: 0.1, z: Z, mode: 1, life: 0.34, size: rr * 2.2, sx1: rr * 3.6, sy1: rr * 3.6, color: 0xff7a24, intensity: 1.05, a0: 0.68 });
    const nf = this._scaled(36, 12);
    for (let i = 0; i < nf; i++) {
      const a = Math.random() * 6.28, rad = Math.random() * rr * 0.75, s0 = 1.15 + Math.random() * 0.85;
      this._emit(true, {
        tile: Math.random() < 0.5 ? TILE_IDX.fire : TILE_IDX.flame, x: X + Math.cos(a) * rad, y: 1.45 + Math.random() * 1.2, z: Z + Math.sin(a) * rad,
        vx: Math.cos(a) * (2 + Math.random() * 4.2), vy: 2.2 + Math.random() * 4.5, vz: Math.sin(a) * (2 + Math.random() * 4.2), gy: -1.5, drag: 2.5,
        life: 0.45 + Math.random() * 0.4, size: s0, sx1: s0 * 1.35, sy1: s0 * 1.45, color: Math.random() < 0.5 ? 0xff9a38 : 0xff6218, intensity: 1.45, a0: 0.85, rot: Math.random() * 6.28, vrot: (Math.random() - .5) * 2
      });
    }
    const ns = this._scaled(20, 8);
    for (let i = 0; i < ns; i++) {
      const a = Math.random() * 6.28, rad = Math.random() * rr * 0.6;
      this._emit(false, {
        tile: TILE_IDX.smoke, x: X + Math.cos(a) * rad, y: 0.5, z: Z + Math.sin(a) * rad,
        vx: Math.cos(a) * (1.5 + Math.random() * 3), vy: 1.8 + Math.random() * 2.8, vz: Math.sin(a) * (1.5 + Math.random() * 3), drag: 1.6,
        life: 1.5 + Math.random() * 0.9, size: 1.4 + Math.random(), sx1: 4.2, sy1: 4.2, color: 0x342b25, alpha: 0.46, rot: Math.random() * 6.28, vrot: (Math.random() - .5) * 1.2
      });
    }
    this.burst(tx, ty, 0xff8a30, 60, 5.5, { y: 0.8 });
    this.ring(tx, ty, 0xff8a3c, rr, 0.48);
  },

  // 地面持续区域（火海/毒潭）上方粒子上冒
  groundTick(g, dt) {
    if (!this.ready || !g) return;
    const px = g.x + (Math.random() - .5) * g.r * 1.4, py = g.y + (Math.random() - .5) * g.r * 1.4;
    if (!walkableSafe(this.wx, px, py)) return;
    // 地面底色法阵/熔岩柔光盘（低频补一层，叠加出浓郁地色）
    g._poolAcc = (g._poolAcc || 0) + dt;
    if (g._poolAcc > 0.12) {
      g._poolAcc = 0;
      if (g.type === "poison") {
        this._emit(true, { tile: TILE_IDX.glow, mode: 1, x: this.wx(g.x), y: 0.08, z: this.wz(g.y), life: 0.34, sx0: g.r * 1.7, sy0: g.r * 1.7, sx1: g.r * 1.7, sy1: g.r * 1.7, color: 0x52d828, intensity: 0.95, a0: 0.14 });
      } else {
        this._emit(true, { tile: TILE_IDX.glow, mode: 1, x: this.wx(g.x), y: 0.08, z: this.wz(g.y), life: 0.34, sx0: g.r * 1.7, sy0: g.r * 1.7, sx1: g.r * 1.7, sy1: g.r * 1.7, color: 0xff4e14, intensity: 0.95, a0: 0.16 });
      }
    }
    if (g.type === "poison") {
      if (Math.random() < 0.55) {
        this._emit(true, { tile: TILE_IDX.circle, x: this.wx(px), y: 0.28, z: this.wz(py), vy: 1.5, life: 0.55, sx0: 0.18, sy0: 0.18, sx1: 0.4, sy1: 0.4, color: 0x9dff48, intensity: 1.2, a0: 0.75 });
      } else {
        this._emit(false, { tile: TILE_IDX.smoke2, x: this.wx(px), y: 0.4, z: this.wz(py), vy: 0.95, vx: (Math.random() - .5) * .4, vz: (Math.random() - .5) * .4, life: 1.2, sx0: 0.8, sy0: 0.8, sx1: 2.1, sy1: 2.1, color: 0x528c2a, alpha: 0.28 });
      }
    } else {
      // 火焰完整露出地面（中心 y=0.46，半高 ~0.55 → 底部贴地 0.0，不插进地板被剔除）
      this._emit(true, { tile: Math.random() < 0.45 ? TILE_IDX.flame : TILE_IDX.flame2, x: this.wx(px), y: 0.58, z: this.wz(py), vy: 0.9 + Math.random() * 0.8, vx: (Math.random() - .5) * 0.25, vz: (Math.random() - .5) * 0.25, life: 0.56 + Math.random() * 0.22, sx0: 1.05, sy0: 1.55, sx1: 0.45, sy1: 0.5, color: 0xff8428, intensity: 1.45, a0: 0.85, rot: (Math.random() - .5) * 0.3 });
      if (Math.random() < 0.28) {
        this._emit(true, { tile: TILE_IDX.star, x: this.wx(px), y: 0.7, z: this.wz(py), vy: 2.4, life: 0.6, sx0: 0.16, sy0: 0.16, sx1: 0.03, sy1: 0.03, color: 0xffc050, intensity: 1.7, a0: 0.9 });
      }
    }
  },

  // 火盆燃烧（分层火舌 + 金黄焰芯 + 火星 + 顶部袅袅灰烟），从火盆碗口正中燃起
  torchTick(t, time, dt) {
    if (!this.ready || !t) return;
    t._fxAcc = (t._fxAcc || 0) + dt;
    const fy = t.fireY || 1.48;
    const interval = 0.058 / Math.max(0.35, this.qualityScale);
    let guard = 0;
    while (t._fxAcc >= interval && guard++ < 4) {
      t._fxAcc -= interval;
      const fx = t.px + (Math.random() - .5) * 0.14, fz = t.pz + (Math.random() - .5) * 0.14;
      // 火舌外焰（更少更大的干净火苗，降低手机填充率压力，ambient 永不抢战斗粒子槽）
      this._emit(true, { ambient: true, tile: Math.random() < 0.35 ? TILE_IDX.flame : TILE_IDX.flame2, x: fx, y: fy + 0.2, z: fz, vy: 1.6 + Math.random() * 0.8, vx: (Math.random() - .5) * 0.2, vz: (Math.random() - .5) * 0.2, life: 0.52 + Math.random() * 0.22, sx0: 0.66, sy0: 1.16, sx1: 0.18, sy1: 0.3, color: 0xff6f18, intensity: 1.42, a0: 0.92, rot: (Math.random() - .5) * 0.35 });
      // 金黄内焰芯
      this._emit(true, { ambient: true, tile: TILE_IDX.flame2, x: fx * 0.3 + t.px * 0.7, y: fy + 0.2, z: fz * 0.3 + t.pz * 0.7, vy: 1.4, life: 0.4, sx0: 0.38, sy0: 0.68, sx1: 0.12, sy1: 0.16, color: 0xffd45c, intensity: 1.62, a0: 0.95 });
      // 上升火星
      if (Math.random() < 0.32) {
        this._emit(true, { ambient: true, tile: TILE_IDX.star, x: fx, y: fy + 0.35, z: fz, vx: (Math.random() - .5) * 1.2, vy: 2.0 + Math.random() * 1.8, vz: (Math.random() - .5) * 1.2, life: 0.75 + Math.random() * 0.45, sx0: 0.14, sy0: 0.14, sx1: 0.03, sy1: 0.03, color: 0xffb848, intensity: 1.8, a0: 0.95 });
      }
      // 顶部袅袅灰烟
      if (Math.random() < 0.1) {
        this._emit(false, { ambient: true, tile: TILE_IDX.smoke, x: fx, y: fy + 0.9, z: fz, vx: 0.2 + Math.random() * 0.25, vy: 1.1, vz: -0.12, life: 1.6 + Math.random() * 0.8, size: 0.38, sx1: 1.4, sy1: 1.4, color: 0x262324, alpha: 0.2, rot: Math.random() * 6.28, vrot: 0.35 });
      }
    }
  },

  dropSparkle(x, y, hex) {
    if (!this.ready) return;
    this._emit(true, { ambient: true, tile: TILE_IDX.star, x: this.wx(x) + (Math.random() - .5) * .7, y: 0.15, z: this.wz(y) + (Math.random() - .5) * .7, vy: 0.9 + Math.random() * 0.6, life: 1.1, size: 0.22, sx1: 0.04, sy1: 0.04, color: hex, intensity: 1.4, a0: 0.8, vrot: 2 });
  },

  update(dt) {
    if (!this.ready) return;
    if (!this.buckets.add.mat.uniforms.uMap.value && LP_ASSETS.atlasTex) this.setAtlas(LP_ASSETS.atlasTex);
    this.stats.updCalls = (this.stats.updCalls || 0) + 1;
    this.stats.lastDt = dt;
    for (let e = this.emitters.length - 1; e >= 0; e--) {
      const em = this.emitters[e];
      em.t += dt;
      if (em.t >= em.life) { this.emitters.splice(e, 1); continue; }
      em.tick(em, dt);
    }
    this._updateBucket(this.buckets.add, dt);
    this._updateBucket(this.buckets.alpha, dt);
    this.stats.peakAdd = Math.max(this.stats.peakAdd, this.buckets.add.n);
    this.stats.peakAlpha = Math.max(this.stats.peakAlpha, this.buckets.alpha.n);
  },

  _updateBucket(b, dt) {
    const { aPos, aScale, aMeta, aCol, aDir } = b.arr;
    let n = b.n;
    for (let i = 0; i < n; i++) {
      const p = b.pool[i];
      p.age += dt;
      if (p.age >= p.life) {
        // swap-remove 与最后一个存活交换
        n--;
        if (i !== n) { b.pool[i] = b.pool[n]; b.pool[n] = p; }
        i--;
        continue;
      }
      const dragMul = p.drag > 0 ? Math.max(0, 1 - p.drag * dt) : 1;
      p.vx = p.vx * dragMul + p.gx * dt;
      p.vy = p.vy * dragMul + p.gy * dt;
      p.vz = p.vz * dragMul + p.gz * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.groundY > -100 && p.y < p.groundY) {
        p.y = p.groundY;
        p.vy = Math.abs(p.vy) * p.bounce;
        p.vx *= 0.72; p.vz *= 0.72;
      }
      const k = p.age / p.life;
      // alpha 曲线：前 12% 快速淡入，其余线性衰减（避免硬切闪现）
      const fadeIn = k < 0.12 ? k / 0.12 : 1;
      const alpha = (p.a0 + (p.a1 - p.a0) * k) * fadeIn;
      const sx = p.sx0 + (p.sx1 - p.sx0) * k;
      let sy = p.sy0 + (p.sy1 - p.sy0) * k;
      let dx = p.dx, dy = p.dy, dz = p.dz;
      if (p.mode === 2) {
        if (p.followDir) { dx = p.vx; dy = p.vy; dz = p.vz; }
        if (p.stretchBySpeed) {
          const sp = Math.hypot(dx, dy, dz);
          sy *= Math.max(0.45, Math.min(2.4, sp * 0.14));
        }
      }
      const i3 = i * 3, i2 = i * 2, i4 = i * 4;
      aPos[i3] = p.x; aPos[i3 + 1] = p.y; aPos[i3 + 2] = p.z;
      aScale[i2] = sx; aScale[i2 + 1] = sy;
      aMeta[i4] = p.tile; aMeta[i4 + 1] = p.mode; aMeta[i4 + 2] = p.rot + p.vrot * p.age; aMeta[i4 + 3] = 0;
      aCol[i4] = p.r; aCol[i4 + 1] = p.g; aCol[i4 + 2] = p.b; aCol[i4 + 3] = alpha;
      aDir[i3] = dx; aDir[i3 + 1] = dy; aDir[i3 + 2] = dz;
    }
    b.n = n;
    b.geo.instanceCount = n;
    for (const key of ["aPos", "aScale", "aMeta", "aCol", "aDir"]) {
      b.attrs[key].needsUpdate = true;
      b.attrs[key].clearUpdateRanges && b.attrs[key].clearUpdateRanges();
    }
  }
};

function walkableSafe(wx, px, py) {
  // 用逆变换判断格子大致在世界范围内即可（避免引入全局依赖）
  const tx = px / 2 + 23, ty = py / 2 + 23;
  return tx >= 1 && ty >= 1 && tx < 45 && ty < 45;
}

// 生成一片 UV 精确落在指定图集格子的平面 Mesh（供地面光环、陨石预警阵等少量常驻网格使用）
const _tileGeoCache = new Map();
export function makeTileMesh(tileName, size = 1, color = 0xffffff, opacity = 0.5, additive = true) {
  const key = tileName + "@" + Number(size).toFixed(3);
  let geo = _tileGeoCache.get(key);
  if (!geo) {
    const rect = LP_ASSETS.tiles[tileName] || [0, 0.75, 0.2, 0.25];
    geo = new THREE.PlaneGeometry(size, size);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, rect[0] + uv.getX(i) * rect[2], rect[1] + uv.getY(i) * rect[3]);
    }
    uv.needsUpdate = true;
    geo.userData = geo.userData || {};
    geo.userData.sharedGeo = true; // 按尺寸缓存共享，不随单个地贴销毁而 dispose
    _tileGeoCache.set(key, geo);
  }
  const mat = new THREE.MeshBasicMaterial({
    map: LP_ASSETS.atlasTex, color, transparent: true, opacity,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: false, side: THREE.DoubleSide
  });
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 4;
  m.userData.disposeMat = true;
  return m;
}
