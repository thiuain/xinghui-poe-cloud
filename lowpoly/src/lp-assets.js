// 《星辉秘境》低模秘境版 —— 离线 CC0 资产包加载、骨骼实例化与动画控制器
// 资产：KayKit Adventurers / Skeletons / Dungeon Remastered (CC0) + Kenney Particle Pack (CC0) + Quaternius Creep (CC0)
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as skClone } from "three/addons/utils/SkeletonUtils.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { unzlibSync } from "three/addons/libs/fflate.module.js";
import { LP_ASSETS_DEFLATE_B64 } from "../assets_out/assets-packed.mjs";
import MANIFEST from "../assets_out/asset-manifest.json";

export const LP_ASSETS = {
  models: {},
  props: {},
  propGeos: {},
  atlasTex: null,
  tiles: MANIFEST.atlas.tiles || {},
  norm: {},
  loaded: false,
  stats: { models: 0, props: 0, rawBytes: 0, unpackMs: 0 }
};

if (typeof window !== "undefined") window.__LP_ASSETS = LP_ASSETS;
export const MODEL_CFG = {
  slayer:       { h: 2.04, yaw: 0 },
  marauder:     { h: 2.14, yaw: 0 },
  ranger:       { h: 1.96, yaw: 0 },
  witch:        { h: 2.02, yaw: 0 },
  templar:      { h: 2.08, yaw: 0 },
  assassin:     { h: 1.96, yaw: 0 },
  skel_warrior: { h: 2.06, yaw: 0 },
  skel_mage:    { h: 2.12, yaw: 0 },
  skel_rogue:   { h: 2.04, yaw: 0 },
  skel_minion:  { h: 1.96, yaw: 0 },
  creep:        { h: 1.22, yaw: 0 }
};

// 游戏职业 ID -> 模型 key（一一对应，换职业即换专属武器/服装模型）
export const CLASS_MODEL_MAP = {
  slayer: "slayer",
  marauder: "marauder",
  ranger: "ranger",
  witch: "witch",
  templar: "templar",
  assassin: "assassin"
};

const KAY_CLIP = {
  Idle: "Idle", Idle2H: "2H_Melee_Idle", Run: "Running_A", Walk: "Walking_A",
  Whirl: "2H_Melee_Attack_Spinning", Slash: "1H_Melee_Attack_Slice_Diagonal",
  Slash2H: "2H_Melee_Attack_Slice", Chop: "2H_Melee_Attack_Chop", Dual: "Dualwield_Melee_Attack_Slice",
  Bow: "1H_Ranged_Shoot", Cast: "Spellcast_Shoot", Raise: "Spellcast_Raise", CastLoop: "Spellcasting",
  Hit: "Hit_A", Death: "Death_A", Dodge: "Dodge_Forward", Cheer: "Cheer",
  Attack: "1H_Melee_Attack_Slice_Diagonal"
};
const CREEP_CLIP = {
  Idle: "Idle1_Action", Run: "Walk1_Action", Walk: "Walk1_Action",
  Attack: "Bite_Action", Attack2: "Punch_Action", Cast: "Bite_Action", Slash: "Bite_Action", Whirl: "Bite_Action",
  Hit: "Damage_Action", Death: "Death_Action", Roar: "Roar_Action"
};

function b64ToU8(b64) {
  const bin = atob(b64);
  const n = bin.length;
  const u8 = new Uint8Array(n);
  const chunk = 0x8000;
  for (let i = 0; i < n; i += chunk) {
    const end = Math.min(n, i + chunk);
    for (let j = i; j < end; j++) u8[j] = bin.charCodeAt(j);
  }
  return u8;
}

// 将一组 GLTF Mesh（已烘到统一世界矩阵）合并成单个非索引 BufferGeometry + 材质分组
function mergePropMeshes(root) {
  root.updateMatrixWorld(true);
  const items = [];
  root.traverse(o => {
    if (!o.isMesh || !o.geometry) return;
    let g = o.geometry.clone();
    if (g.index) { const ni = g.toNonIndexed(); g.dispose(); g = ni; }
    g.applyMatrix4(o.matrixWorld);
    for (const name of Object.keys(g.attributes)) {
      if (name !== "position" && name !== "normal" && name !== "uv") g.deleteAttribute(name);
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    const count = g.attributes.position.count;
    if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    g.morphAttributes = {};
    g.clearGroups();
    items.push({ g, mat: o.material });
  });
  if (!items.length) return null;
  let total = 0;
  for (const it of items) total += it.g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  const mats = [], groups = [];
  let offset = 0;
  for (const it of items) {
    const p = it.g.attributes.position.array;
    const n = it.g.attributes.normal.array;
    const u = it.g.attributes.uv.array;
    pos.set(p, offset * 3);
    nor.set(n, offset * 3);
    uv.set(u, offset * 2);
    mats.push(it.mat);
    groups.push({ start: offset, count: it.g.attributes.position.count, materialIndex: mats.length - 1 });
    offset += it.g.attributes.position.count;
    it.g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  for (const gr of groups) geo.addGroup(gr.start, gr.count, gr.materialIndex);
  // 统一归一化到“底面 y=0、XZ 中心在原点、高度=1”的标准米空间，彻底消除 Meshopt int16 量化坐标差异
  geo.computeBoundingBox();
  const minY0 = geo.boundingBox.min.y, maxY0 = geo.boundingBox.max.y;
  const minX0 = geo.boundingBox.min.x, maxX0 = geo.boundingBox.max.x;
  const minZ0 = geo.boundingBox.min.z, maxZ0 = geo.boundingBox.max.z;
  const rawH = Math.max(1e-6, maxY0 - minY0);
  const rawCX = (minX0 + maxX0) * 0.5, rawCZ = (minZ0 + maxZ0) * 0.5;
  const k = 1 / rawH;
  geo.scale(k, k, k);
  geo.translate(-rawCX * k, -minY0 * k, -rawCZ * k);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  const box = geo.boundingBox;
  return { geo, mats, box, h: 1, w: Math.max(box.max.x - box.min.x, box.max.z - box.min.z) };
}

export async function loadLPAssets() {
  if (LP_ASSETS.loaded) return LP_ASSETS;
  const t0 = performance.now();
  const comp = b64ToU8(LP_ASSETS_DEFLATE_B64);
  const raw = unzlibSync(comp);
  LP_ASSETS.stats.rawBytes = raw.length;
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const jsonLen = dv.getUint32(0, true);
  const index = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + jsonLen)));
  const dataStart = 4 + jsonLen;
  const sliceAB = entry => {
    const u8 = raw.subarray(dataStart + entry.o, dataStart + entry.o + entry.n);
    return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
  };

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  // 1) 图集 WebP（白色 RGB + Alpha 形状遮罩）
  const atlasBytes = raw.subarray(dataStart + index.atlas.o, dataStart + index.atlas.o + index.atlas.n);
  const atlasBlob = new Blob([atlasBytes], { type: "image/webp" });
  const atlasUrl = URL.createObjectURL(atlasBlob);
  const texLoader = new THREE.TextureLoader();
  LP_ASSETS.atlasTex = await texLoader.loadAsync(atlasUrl);
  URL.revokeObjectURL(atlasUrl);
  LP_ASSETS.atlasTex.colorSpace = THREE.SRGBColorSpace;
  LP_ASSETS.atlasTex.flipY = true;
  LP_ASSETS.atlasTex.needsUpdate = true;

  // 2) 11 个模型并行解码
  const modelKeys = Object.keys(index.models);
  await Promise.all(modelKeys.map(async key => {
    const ab = sliceAB(index.models[key]);
    const gltf = await loader.parseAsync(ab, "");
    const clips = {};
    for (const c of gltf.animations) clips[c.name] = c;
    gltf.scene.updateMatrixWorld(true);
    const box = computeDequantBindBox(gltf.scene);
    const hRaw = Math.max(0.05, box.max.y - box.min.y);
    LP_ASSETS.models[key] = { key, gltf, clips, box: box.clone(), hRaw, minY: box.min.y };
    LP_ASSETS.norm[key] = { hRaw, minY: box.min.y };
  }));
  LP_ASSETS.stats.models = modelKeys.length;

  // 3) 10 种地牢道具（合并几何 + 共享材质）
  const propKeys = Object.keys(index.props);
  await Promise.all(propKeys.map(async key => {
    const ab = sliceAB(index.props[key]);
    const gltf = await loader.parseAsync(ab, "");
    const merged = mergePropMeshes(gltf.scene);
    if (!merged) return;
    for (const m of merged.mats) {
      if ("metalness" in m) m.metalness = Math.min(m.metalness || 0, 0.2);
      if ("roughness" in m) m.roughness = Math.max(m.roughness || 0.8, 0.65);
    }
    LP_ASSETS.propGeos[key] = merged;
    LP_ASSETS.props[key] = gltf;
  }));
  LP_ASSETS.stats.props = Object.keys(LP_ASSETS.propGeos).length;
  LP_ASSETS.stats.unpackMs = +(performance.now() - t0).toFixed(1);
  collectWeaponTemplates();
  LP_ASSETS.loaded = true;
  return LP_ASSETS;
}

export function getPropGeo(key) { return LP_ASSETS.propGeos[key] || null; }

// 给克隆材质统一记录自发光基准，并收敛金属度让手绘贴图明快不发黑
function prepMaterial(m, opts, outArr, seen) {
  if (!m || seen.has(m)) return;
  seen.add(m);
  const cm = m.clone();
  if ("metalness" in cm) cm.metalness = Math.min(cm.metalness || 0, opts.boss ? 0.2 : 0.12);
  if ("roughness" in cm) cm.roughness = Math.max(cm.roughness ?? 0.85, 0.6);
  cm.userData = cm.userData || {};
  if (opts.ghost) {
    if (cm.color) cm.color.lerp(new THREE.Color(0x7ce6ff), 0.58);
    cm.transparent = true; cm.opacity = 0.78; cm.depthWrite = true;
    if (cm.emissive) { cm.emissive.setHex(0x1f88e8); cm.emissiveIntensity = 0.62; }
  }
  if (opts.tint && cm.color) cm.color.lerp(new THREE.Color(opts.tint), opts.tintAmt ?? 0.2);
  if (opts.boss && /eyes/i.test(cm.name || "")) {
    if (cm.emissive) { cm.emissive.setHex(0xff3010); cm.emissiveIntensity = 2.6; }
    if (cm.color) cm.color.setHex(0xff5030);
  }
  cm.userData.e0 = cm.emissive ? cm.emissive.getHex() : 0;
  cm.userData.i0 = cm.emissiveIntensity !== undefined ? cm.emissiveIntensity : 1;
  outArr.push(cm);
}

export function makeLPInstance(modelKey, opts = {}) {
  const asset = LP_ASSETS.models[modelKey];
  if (!asset) return null;
  const cfg = MODEL_CFG[modelKey] || { h: 1.85, yaw: 0 };
  const targetH = opts.height || cfg.h;
  const inner = skClone(asset.gltf.scene);
  const sc = targetH / asset.hRaw;
  inner.scale.setScalar(sc);
  // 贴地：骨骼根在地面原点时保持 0，否则按脚底包围盒最小值对齐（不偏移 XZ，避免武器把角色重心拉偏）
  inner.position.y = -asset.minY * sc;

  const instMats = [], matMap = new Map();
  const castShadow = opts.shadow !== undefined ? opts.shadow : true;
  const cloneOne = orig => {
    if (matMap.has(orig)) return matMap.get(orig);
    const box = [];
    prepMaterial(orig, opts, box, new Set());
    const cm = box[0];
    matMap.set(orig, cm);
    instMats.push(cm);
    return cm;
  };
  inner.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = castShadow;
    o.receiveShadow = true;
    o.frustumCulled = o.isSkinnedMesh ? false : true;
    if (/Eyes/i.test(o.name) && !Array.isArray(o.material)) {
      const cm = cloneOne(o.material).clone();
      cm.color && cm.color.setHex(opts.boss ? 0xff5533 : 0xffbb44);
      if (cm.emissive) {
        cm.emissive.setHex(opts.boss ? 0xff2210 : 0xff8c1a);
        cm.emissiveIntensity = opts.boss ? 4.5 : 2.8;
      }
      cm.userData = cm.userData || {};
      cm.userData.e0 = cm.emissive ? cm.emissive.getHex() : 0;
      cm.userData.i0 = cm.emissiveIntensity !== undefined ? cm.emissiveIntensity : 1;
      instMats.push(cm);
      o.material = cm;
      return;
    }
    o.material = Array.isArray(o.material) ? o.material.map(cloneOne) : cloneOne(o.material);
  });

  const wrap = new THREE.Group();
  inner.rotation.y = cfg.yaw;
  wrap.add(inner);
  const mixer = new THREE.AnimationMixer(inner);
  const actions = {};
  for (const clip of asset.gltf.animations) actions[clip.name] = mixer.clipAction(clip);
  const bones = {};
  inner.traverse(o => { if (o.isBone) bones[o.name] = o; });
  // 骨骼子网格按共享材质合并：凯吉特模型 6–9 块躯干共用一个贴图材质，合成 1 个 SkinnedMesh + 1 套共享骨架
  mergeSkinnedGroupsInPlace(inner, asset, castShadow);

  wrap.userData.faceOffset = 0;
  wrap.userData.parts = {};
  wrap.userData.mats = instMats;
  wrap.userData.modelKey = modelKey;
  wrap.userData.rig = {
    inner, mixer, actions, bones, clips: asset.clips,
    cur: null, curKey: null, lockT: 0, atkLatch: false, dead: false,
    mats: instMats, modelKey
  };
  // 立即摆上默认待机姿势，第一帧截图/特写就不出现 T-Pose
  const idleKey = (modelKey === "creep" ? CREEP_CLIP.Idle : KAY_CLIP.Idle);
  if (actions[idleKey]) {
    actions[idleKey].play();
    actions[idleKey].time = Math.random() * actions[idleKey].getClip().duration;
    wrap.userData.rig.cur = "Idle"; wrap.userData.rig.curKey = idleKey;
    mixer.update(0.001);
  }
  return wrap;
}

// KHR_mesh_quantization 去量化矩阵 Q_m：root 骨骼位于模型原点（B_root = I），其逆绑定矩阵 boneInv[root] 即该网格的纯缩放+平移去量化矩阵
function getMeshDequantMatrix(sk) {
  const out = new THREE.Matrix4();
  if (!sk || !sk.boneInverses || !sk.boneInverses.length) return out;
  let ri = sk.bones.findIndex(b => b && /^root$/i.test(b.name || ""));
  if (ri < 0) ri = 0;
  return out.copy(sk.boneInverses[ri]);
}

// 计算去量化后真实绑定姿态包围盒（修复量化顶点直接进 Box3 导致身高/贴地不准）
function computeDequantBindBox(scene) {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const invScene = scene.matrixWorld.clone().invert();
  scene.traverse(o => {
    if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
    const pos = o.geometry.attributes.position;
    const M = new THREE.Matrix4().multiplyMatrices(invScene, o.matrixWorld);
    if (o.isSkinnedMesh) {
      const Qm = getMeshDequantMatrix(o.skeleton);
      for (let i = 0; i < pos.count; i++) {
        v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(Qm).applyMatrix4(M);
        box.expandByPoint(v);
      }
    } else {
      for (let i = 0; i < pos.count; i++) {
        v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(M);
        box.expandByPoint(v);
      }
    }
  });
  if (box.isEmpty()) return new THREE.Box3().setFromObject(scene, true);
  return box;
}

// 将共享同一材质的多个 SkinnedMesh 合并成 1 个 SkinnedMesh（骨骼按骨名重映射到该组参考骨架）
// 关键：每块源网格的顶点先乘各自去量化矩阵 Q_m 还原到统一模型绑定空间，目标 boneInverses 乘 Q_0^-1 还原纯刚性逆绑定矩阵 B_k^-1
// 数学恒等式：(B_k^-1 * Q_m) * v_raw 与 (B_k^-1) * (Q_m * v_raw) 完全等价，故合并后与原生未合并蒙皮每一帧完全一致，且保持 1 draw call
function mergeSkinnedGroupsInPlace(inner, asset, castShadow) {
  const sms = [];
  inner.traverse(o => { if (o.isSkinnedMesh && !Array.isArray(o.material) && o.geometry && o.geometry.attributes.skinIndex) sms.push(o); });
  if (sms.length < 2) return;
  const groups = new Map();
  for (const o of sms) {
    const key = o.material;
    let g = groups.get(key);
    if (!g) { g = { key, list: [] }; groups.set(key, g); }
    g.list.push(o);
  }
  if (!asset._skGeoCache) asset._skGeoCache = new Map();
  for (const g of groups.values()) {
    if (g.list.length < 2) continue;
    g.list.sort((a, b) => a.name.localeCompare(b.name));
    const g0 = g.list[0];
    const gKey = g.list.map(x => x.name).join("|");
    let cached = asset._skGeoCache.get(gKey);
    if (!cached) {
      const masterBones = g0.skeleton.bones;
      const nameToIdx = new Map(masterBones.map((b, i) => [b.name, i]));
      const Q0 = getMeshDequantMatrix(g0.skeleton);
      const Q0Inv = Q0.clone().invert();
      const rigidInverses = g0.skeleton.boneInverses.map(m => m.clone().multiply(Q0Inv));
      const geos = [];
      let ok = true;
      for (const sm of g.list) {
        const srcG = sm.geometry;
        const pos = srcG.attributes.position;
        const si = srcG.attributes.skinIndex, sw = srcG.attributes.skinWeight;
        if (!pos || !si || !sw) { ok = false; break; }
        const Qm = getMeshDequantMatrix(sm.skeleton);
        const vcount = pos.count;
        const out = new THREE.BufferGeometry();
        const posArr = new Float32Array(vcount * 3);
        const vt = new THREE.Vector3();
        for (let v = 0; v < vcount; v++) {
          vt.set(pos.getX(v), pos.getY(v), pos.getZ(v)).applyMatrix4(Qm);
          posArr[v * 3] = vt.x; posArr[v * 3 + 1] = vt.y; posArr[v * 3 + 2] = vt.z;
        }
        out.setAttribute("position", new THREE.BufferAttribute(posArr, 3));
        const nrm = srcG.attributes.normal;
        if (nrm) {
          const nArr = new Float32Array(vcount * 3);
          const nv = new THREE.Vector3();
          for (let v = 0; v < vcount; v++) {
            nv.set(nrm.getX(v), nrm.getY(v), nrm.getZ(v)).transformDirection(Qm);
            nArr[v * 3] = nv.x; nArr[v * 3 + 1] = nv.y; nArr[v * 3 + 2] = nv.z;
          }
          out.setAttribute("normal", new THREE.BufferAttribute(nArr, 3));
        } else out.computeVertexNormals();
        const uv = srcG.attributes.uv;
        const uvArr = new Float32Array(vcount * 2);
        if (uv) for (let v = 0; v < vcount; v++) { uvArr[v * 2] = uv.getX(v); uvArr[v * 2 + 1] = uv.getY(v); }
        out.setAttribute("uv", new THREE.BufferAttribute(uvArr, 2));
        const siOut = new Uint16Array(vcount * 4), swOut = new Float32Array(vcount * 4);
        const sb = sm.skeleton.bones, nb = masterBones.length;
        const gFn = (a, v, k) => k === 0 ? a.getX(v) : k === 1 ? a.getY(v) : k === 2 ? a.getZ(v) : a.getW(v);
        for (let v = 0; v < vcount; v++) {
          for (let k = 0; k < 4; k++) {
            const rawIdx = gFn(si, v, k);
            const bObj = sb[rawIdx];
            const mi = bObj ? nameToIdx.get(bObj.name) : 0;
            siOut[v * 4 + k] = (mi !== undefined && mi >= 0 && mi < nb) ? mi : 0;
            swOut[v * 4 + k] = gFn(sw, v, k) || 0;
          }
        }
        out.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(siOut, 4));
        out.setAttribute("skinWeight", new THREE.Float32BufferAttribute(swOut, 4));
        if (srcG.index) {
          const ic = srcG.index.count, idxArr = new Uint32Array(ic);
          for (let ii = 0; ii < ic; ii++) idxArr[ii] = srcG.index.getX(ii);
          out.setIndex(new THREE.Uint32BufferAttribute(idxArr, 1));
        }
        geos.push(out);
      }
      if (ok && geos.length === g.list.length) {
        if (geos.some(x => !x.attributes.normal)) for (const gg of geos) { if (!gg.attributes.normal) gg.computeVertexNormals(); }
        const mergedGeo = mergeGeometries(geos, false);
        for (const gg of geos) gg.dispose();
        if (mergedGeo) {
          mergedGeo.computeBoundingSphere();
          mergedGeo.computeBoundingBox();
          cached = { geo: mergedGeo, g0Name: g0.name, boneNames: masterBones.map(b => b.name), inverses: rigidInverses };
        }
      }
      asset._skGeoCache.set(gKey, cached || null);
    }
    if (!cached) continue;
    const ref = g.list.find(x => x.name === cached.g0Name) || g0;
    const localBonesByName = new Map();
    inner.traverse(o => { if (o.isBone && !localBonesByName.has(o.name)) localBonesByName.set(o.name, o); });
    const instBones = cached.boneNames.map(n => localBonesByName.get(n));
    if (instBones.some(b => !b)) continue;
    const sharedSkel = new THREE.Skeleton(instBones, cached.inverses.map(m => m.clone()));
    const mesh = new THREE.SkinnedMesh(cached.geo, ref.material);
    mesh.name = "LP_Merged_" + ref.name;
    mesh.castShadow = castShadow; mesh.receiveShadow = true; mesh.frustumCulled = false;
    mesh.position.copy(ref.position); mesh.quaternion.copy(ref.quaternion); mesh.scale.copy(ref.scale);
    mesh.bind(sharedSkel, ref.bindMatrix);
    mesh.updateMatrixWorld(true);
    if (mesh.parent !== ref.parent && ref.parent) ref.parent.add(mesh);
    else if (!mesh.parent) (ref.parent || inner).add(mesh);
    for (const sm of g.list) { if (sm.parent) sm.parent.remove(sm); }
  }
}

export function disposeLPInstance(wrap) {
  if (!wrap) return;
  const R = wrap.userData && wrap.userData.rig;
  const done = new Set();
  if (R) {
    try { R.mixer.stopAllAction(); R.mixer.uncacheRoot(R.mixer.getRoot()); } catch (e) {}
    for (const m of R.mats || []) { if (m && !done.has(m)) { done.add(m); try { m.dispose(); } catch (e) {} } }
  }
  // 释放骨骼 Skeleton 的 GPU boneTexture 与独立材质；几何体全部共享模板/缓存，绝不 dispose
  const skelSet = new Set();
  wrap.traverse(o => { if (o.skeleton) skelSet.add(o.skeleton); });
  for (const sk of skelSet) {
    try {
      if (typeof sk.dispose === "function") sk.dispose();
      else if (sk.boneTexture) { sk.boneTexture.dispose(); sk.boneTexture = null; }
    } catch (e) {}
  }
  wrap.traverse(c => {
    if (c.material && !c.isSkinnedMesh && !c.userData.isOutline) {
      const ms = Array.isArray(c.material) ? c.material : [c.material];
      for (const m of ms) { if (m && !done.has(m)) { done.add(m); try { m.dispose(); } catch (e) {} } }
    }
  });
  if (R) {
    R.actions = {}; R.bones = {}; R.mats = [];
    wrap.userData.rig = null;
  }
  if (wrap.parent) wrap.parent.remove(wrap);
}

function resolveClipKey(R, sem) {
  const map = R.modelKey === "creep" ? CREEP_CLIP : KAY_CLIP;
  const want = map[sem] || sem;
  if (R.actions[want]) return want;
  // 兜底：别名（直接给了 Death / Run 等原名或异名）
  if (sem === "Run" && R.actions.Running_A) return "Running_A";
  if (sem === "Walk" && R.actions.Walking_A) return "Walking_A";
  if (sem === "Death" && R.actions.Death_A) return "Death_A";
  if (sem === "Idle" && R.actions.Idle1_Action) return "Idle1_Action";
  return R.curKey || Object.keys(R.actions)[0] || null;
}

// 播放骨骼动画（支持语义名或直接片段名；once 动画播放期间锁定 Idle/Run 打断）
export function lpPlay(wrap, sem, fade = 0.14, once = false, ts = 1, opts = {}) {
  const R = wrap && wrap.userData && wrap.userData.rig;
  if (!R || R.dead) return false;
  if (sem !== "Death" && R.lockT > 0 && !opts.force && !once) return false;
  const key = opts.clipKey && R.actions[opts.clipKey] ? opts.clipKey : resolveClipKey(R, sem);
  if (!key || !R.actions[key]) return false;
  const act = R.actions[key];
  if (!once && R.curKey === key && act.isRunning()) {
    if (ts !== undefined) act.setEffectiveTimeScale(ts);
    return true;
  }
  if (once && sem === "Death") { R.dead = true; R.lockT = 999; }
  const clipDur = act.getClip().duration || 0.6;
  R.lockT = once ? Math.max(0.12, (clipDur / Math.max(0.1, ts)) * (opts.lockRatio || 0.78)) : 0;

  act.reset();
  act.enabled = true;
  act.setEffectiveTimeScale(ts || 1);
  act.setEffectiveWeight(1);
  if (once) { act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true; }
  else { act.setLoop(THREE.LoopRepeat, Infinity); act.clampWhenFinished = false; }

  const prev = R.curKey && R.actions[R.curKey] !== act ? R.actions[R.curKey] : null;
  if (prev) prev.fadeOut(fade);
  act.fadeIn(fade).play();
  R.cur = sem; R.curKey = key;
  return true;
}

export function lpTickRig(wrap, dt) {
  const R = wrap && wrap.userData && wrap.userData.rig;
  if (!R) return;
  if (R.lockT > 0) R.lockT = Math.max(0, R.lockT - dt);
  R.mixer.update(Math.min(0.1, dt));
}

/* =========================================================================
   动态手持武器外观（装备什么武器类型，角色手里就持什么武器）
   - KayKit 原生武器节点模板（位置/四元数/缩放均为原生握持变换），挂到同名 handslot 骨骼下
   - 程序化低模战锤与魔杖（几何体全局缓存一次，材质按实例克隆并随网格销毁）
   ========================================================================= */
const BUILTIN_HELD_RE = /^(2H_Sword|1H_Sword|2H_Axe|1H_Crossbow|2H_Staff|Knife|Knife_Offhand|Spellbook_open|Badge_Shield)$/i;
const WEAPON_TPL = { byKind: {} };
const PROC_GEO_CACHE = new Map();

function cachedProcGeo(key, maker) {
  if (!PROC_GEO_CACHE.has(key)) PROC_GEO_CACHE.set(key, maker());
  return PROC_GEO_CACHE.get(key);
}
function solidMat(color, rough = 0.6, metal = 0.1, emissive = 0x000000, ei = 0) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive, emissiveIntensity: ei });
  m.userData.e0 = emissive; m.userData.i0 = ei;
  return m;
}

function buildMaceGroup() {
  const g = new THREE.Group();
  const wood = solidMat(0x5c3c24, 0.85, 0.0);
  const iron = solidMat(0x6d7788, 0.42, 0.45);
  const gold = solidMat(0xd9a84e, 0.35, 0.5);
  const add = (geo, mat, y, ry = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y; m.rotation.y = ry;
    m.castShadow = true; m.userData.poeWeaponItem = true; m.userData.ownMat = true;
    g.add(m); return m;
  };
  add(cachedProcGeo("mace_handle", () => new THREE.CylinderGeometry(0.036, 0.042, 1.1, 8)), wood, 0.3);
  add(cachedProcGeo("mace_pommel", () => new THREE.SphereGeometry(0.062, 8, 6)), gold, -0.26);
  add(cachedProcGeo("mace_collar", () => new THREE.CylinderGeometry(0.068, 0.052, 0.08, 8)), gold, 0.62);
  add(cachedProcGeo("mace_head", () => new THREE.CylinderGeometry(0.15, 0.13, 0.32, 6)), iron, 0.8);
  add(cachedProcGeo("mace_band", () => new THREE.CylinderGeometry(0.158, 0.158, 0.055, 6)), gold, 0.8);
  add(cachedProcGeo("mace_spike", () => new THREE.ConeGeometry(0.075, 0.18, 6)), iron, 1.04);
  return g;
}

function buildWandGroup() {
  const g = new THREE.Group();
  const wood = solidMat(0x4a2f22, 0.78, 0.05);
  const gold = solidMat(0xe0b45c, 0.35, 0.5);
  const cry = solidMat(0x6fd8ff, 0.2, 0.1, 0x3aa8ff, 1.2);
  const rod = new THREE.Mesh(cachedProcGeo("wand_rod", () => new THREE.CylinderGeometry(0.028, 0.038, 0.82, 8)), wood);
  rod.position.y = 0.16; rod.castShadow = true; rod.userData.poeWeaponItem = true; rod.userData.ownMat = true; g.add(rod);
  const ring = new THREE.Mesh(cachedProcGeo("wand_ring", () => new THREE.CylinderGeometry(0.052, 0.045, 0.08, 8)), gold);
  ring.position.y = 0.53; ring.userData.poeWeaponItem = true; ring.userData.ownMat = true; g.add(ring);
  const gem = new THREE.Mesh(cachedProcGeo("wand_gem", () => new THREE.OctahedronGeometry(0.105, 0)), cry);
  gem.scale.set(1, 1.45, 1); gem.position.y = 0.7; gem.castShadow = true;
  gem.userData.poeWeaponItem = true; gem.userData.ownMat = true; g.add(gem);
  return g;
}

function collectWeaponTemplates() {
  if (LP_ASSETS._weaponTplDone) return;
  LP_ASSETS._weaponTplDone = true;
  const findNode = (modelKey, meshName) => {
    const a = LP_ASSETS.models[modelKey];
    let found = null;
    if (a && a.gltf && a.gltf.scene) a.gltf.scene.traverse(o => { if (!found && o.isMesh && o.name === meshName) found = o; });
    return found;
  };
  const defs = {
    sword: ["templar", "1H_Sword"],
    axe: ["marauder", "2H_Axe"],
    staff: ["witch", "2H_Staff"],
    bow: ["ranger", "1H_Crossbow"],
    daggerR: ["assassin", "Knife"],
    daggerL: ["assassin", "Knife_Offhand"],
    shield: ["templar", "Badge_Shield"],
    book: ["witch", "Spellbook_open"]
  };
  for (const k in defs) {
    const m = findNode(defs[k][0], defs[k][1]);
    if (m) {
      WEAPON_TPL.byKind[k] = {
        geometry: m.geometry, material: m.material,
        position: m.position.clone(), quaternion: m.quaternion.clone(), scale: m.scale.clone()
      };
    }
  }
}

function cloneTemplateWeapon(kind, shadow) {
  const t = WEAPON_TPL.byKind[kind];
  if (!t) return null;
  const box = [];
  prepMaterial(t.material, { shadow }, box, new Set());
  const cm = box[0] || t.material.clone();
  const m = new THREE.Mesh(t.geometry, cm);
  m.position.copy(t.position); m.quaternion.copy(t.quaternion); m.scale.copy(t.scale);
  m.castShadow = !!shadow; m.receiveShadow = true;
  m.userData.poeWeaponItem = true; m.userData.ownMat = true;
  m.name = "PoeHeld_" + kind;
  return m;
}

function tagOwnMaterials(grp) {
  grp.traverse(o => {
    if (o.isMesh) { o.userData.poeWeaponItem = true; o.userData.ownMat = true; o.castShadow = true; }
  });
}

function clearHandGroup(grp) {
  if (!grp) return;
  const mats = new Set();
  for (const c of grp.children.slice()) {
    c.traverse(o => {
      if (o.isMesh && o.material && o.userData.ownMat) {
        const list = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of list) mats.add(m);
      }
    });
    grp.remove(c);
  }
  for (const m of mats) { try { m.dispose(); } catch (e) {} }
}

function findSlotBone(wrap, side) {
  const R = wrap.userData.rig;
  const compact = side === "r" ? "handslotr" : "handslotl";
  const dotted = side === "r" ? "handslot.r" : "handslot.l";
  if (R && R.bones) { if (R.bones[compact]) return R.bones[compact]; if (R.bones[dotted]) return R.bones[dotted]; }
  const inner = R && R.inner;
  return inner ? (inner.getObjectByName(compact) || inner.getObjectByName(dotted)) : null;
}

export function syncHeroWeaponVisual(wrap, wtype, opts = {}) {
  if (!wrap || !wrap.userData || !wrap.userData.rig) return false;
  const R = wrap.userData.rig;
  const inner = R.inner;
  if (!inner) return false;
  // 首次隐藏模型自带固定武器/盾牌/法术书（仅隐藏一次，不动头盔披风）
  if (!wrap.userData._builtinWeaponsHidden) {
    wrap.userData._builtinWeaponsHidden = true;
    inner.traverse(o => {
      if (o.isMesh && !o.userData.poeWeaponItem && BUILTIN_HELD_RE.test(o.name || "")) o.visible = false;
    });
  }
  const clsId = opts.clsId || wrap.userData.clsId || "";
  const shadow = !!opts.shadow;
  const sig = (wtype || "none") + "|" + clsId + "|" + (shadow ? 1 : 0);
  const H = wrap.userData.poeHands || (wrap.userData.poeHands = { r: null, l: null, sig: "" });
  if (H.sig === sig) return true;
  const slotR = findSlotBone(wrap, "r"), slotL = findSlotBone(wrap, "l");
  if (!slotR) return false;
  if (!H.r) { H.r = new THREE.Group(); H.r.name = "PoeHandR"; slotR.add(H.r); }
  if (!H.l && slotL) { H.l = new THREE.Group(); H.l.name = "PoeHandL"; slotL.add(H.l); }
  clearHandGroup(H.r);
  clearHandGroup(H.l);

  const putR = (node) => { if (node && H.r) H.r.add(node); };
  const putL = (node) => { if (node && H.l) H.l.add(node); };
  switch (wtype) {
    case "sword":
      putR(cloneTemplateWeapon("sword", shadow));
      if (clsId === "templar" || opts.shield) putL(cloneTemplateWeapon("shield", shadow));
      break;
    case "axe":
      putR(cloneTemplateWeapon("axe", shadow));
      break;
    case "mace":
      { const g = buildMaceGroup(); tagOwnMaterials(g); putR(g); }
      break;
    case "bow":
      putR(cloneTemplateWeapon("bow", shadow));
      break;
    case "dagger":
      putR(cloneTemplateWeapon("daggerR", shadow));
      putL(cloneTemplateWeapon("daggerL", shadow));
      break;
    case "wand":
      { const g = buildWandGroup(); tagOwnMaterials(g); putR(g); }
      putL(cloneTemplateWeapon("book", shadow));
      break;
    case "staff":
      putR(cloneTemplateWeapon("staff", shadow));
      break;
    default:
      break;
  }
  // 注册新材质进实例材质表，受击闪红一致且 disposeLPInstance 自动释放
  if (wrap.userData.mats) {
    H.r.traverse(o => { if (o.isMesh && o.material && !wrap.userData.mats.includes(o.material)) wrap.userData.mats.push(o.material); });
    if (H.l) H.l.traverse(o => { if (o.isMesh && o.material && !wrap.userData.mats.includes(o.material)) wrap.userData.mats.push(o.material); });
  }
  H.sig = sig;
  return true;
}

export function heroIdleSemanticForWeapon(wtype) {
  if (wtype === "axe" || wtype === "mace" || wtype === "staff") return "2H_Melee_Idle";
  return "Idle";
}

/* ---------------- 装备台 3D 角色头像（离屏渲染，按 职业+武器类型 缓存） ---------------- */
let _portraitRenderer = null, _portraitScene = null, _portraitCam = null;
const _portraitCache = new Map();

export function renderHeroPortrait(clsId, wtype) {
  const key = (clsId || "slayer") + "|" + (wtype || "none");
  if (_portraitCache.has(key)) return _portraitCache.get(key);
  let url = "";
  try {
    if (!_portraitRenderer) {
      _portraitRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      _portraitRenderer.setPixelRatio(1);
      _portraitRenderer.setSize(192, 232, false);
      _portraitRenderer.outputColorSpace = THREE.SRGBColorSpace;
      _portraitRenderer.setClearColor(0x000000, 0);
      _portraitScene = new THREE.Scene();
      _portraitScene.add(new THREE.HemisphereLight(0xfff1dc, 0x3b4662, 1.35));
      const keyL = new THREE.DirectionalLight(0xffe2b0, 1.7); keyL.position.set(2.5, 5, 4); _portraitScene.add(keyL);
      const rimL = new THREE.DirectionalLight(0x7ad8ff, 1.1); rimL.position.set(-3, 3, -2.5); _portraitScene.add(rimL);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.72, 32), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }));
      disc.rotation.x = -Math.PI / 2; disc.position.y = 0.005; _portraitScene.add(disc);
      _portraitCam = new THREE.PerspectiveCamera(32, 192 / 232, 0.1, 30);
      _portraitCam.position.set(0, 1.22, 4.95);
      _portraitCam.lookAt(0, 1.03, 0);
    }
    const modelKey = CLASS_MODEL_MAP[clsId] || "slayer";
    const inst = makeLPInstance(modelKey, { height: MODEL_CFG[modelKey] ? MODEL_CFG[modelKey].h : 2.04, shadow: false });
    if (inst) {
      syncHeroWeaponVisual(inst, wtype, { clsId, shadow: false });
      const sem = heroIdleSemanticForWeapon(wtype);
      lpPlay(inst, sem, 0, false, 1, { force: true });
      if (inst.userData.rig) { inst.userData.rig.lockT = 0; inst.userData.rig.mixer.update(0.6); }
      inst.rotation.y = 0.36;
      _portraitScene.add(inst);
      _portraitRenderer.render(_portraitScene, _portraitCam);
      url = _portraitRenderer.domElement.toDataURL("image/png");
      _portraitScene.remove(inst);
      disposeLPInstance(inst);
    }
  } catch (e) {
    url = "";
  }
  if (_portraitCache.size > 60) _portraitCache.clear();
  _portraitCache.set(key, url);
  return url;
}
