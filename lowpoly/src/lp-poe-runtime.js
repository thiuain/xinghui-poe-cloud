/* =========================================================================
   星辉秘境 PoE 构筑运行时（本文件内容会被构建器原样注入主模块作用域）
   - 装备孔驱动技能（技能石 / 辅助石镶嵌进装备孔 → 学会技能 / 连携强化）
   - 共享星盘（6 职业出发点 + 跨区绕路）由 lp-poe-data.js 提供数据逻辑
   - 武器类型决定技能能否释放；装备有力量/敏捷/智慧属性需求
   - 吃鸡式装备台：左侧装备栏 + 右侧背包（由 lp-poe-ui.js 渲染）
   ========================================================================= */

const POE_HUB = {
  selWhere: "equip", selKey: "weapon", msg: "", msgErr: false, filter: "all",
  prefGemUid: 0, targetSockIdx: -1, sockIdxIdx: 0, targetEq: "auto", uiState: { targetEq: "auto" },
  skillLibTab: "active", showSkillHelp: false, talSel: null, talZoom: 0
};
let _poeInited = false;
let _poeSyncing = false;
let _poeGearGroupsCache = [];
const POE_INV_MAX = 20;

function poeDeps() { return { SKILL_MAP, SUPPORT_MAP, canSupport }; }
function poeToastHtml() { return (typeof toastBarHtml === "function") ? toastBarHtml() : ""; }

/* ---------------- 属性需求与武器判定 ---------------- */
// 标记装备 _reqFail（不依赖 stats()，防递归）；力敏智来自：属性点 + 职业加成 + 天赋（+ 未失败装备的力敏智词缀，两遍收敛）
function poeMarkReqFailsImpl(cls, T) {
  if (!player) return;
  const c = cls || CLASSES[player.cls] || CLASSES.slayer;
  const b = c.bonus || {};
  const t = T || {};
  const base = {
    str: (player.str || 10) + (b.str || 0) + (t.str || 0),
    dex: (player.dex || 10) + (b.dex || 0) + (t.dex || 0),
    int: (player.int || 10) + (b.int || 0) + (t.int || 0)
  };
  let attrs = base;
  for (let pass = 0; pass < 3; pass++) {
    const add = { str: 0, dex: 0, int: 0 };
    for (const k in player.equip) {
      const it = player.equip[k];
      if (!it || it.isGem) continue;
      if (it.slot === "weapon" && !it.wtype) it.wtype = POE_DATA.inferWeaponType(it);
      if (!it.req) it.req = (it.slot === "weapon" && it.wtype && !it.arch) ? POE_DATA.computeItemReq(it) : POE_DATA.computeItemReq(it);
      const ok = pass === 0 ? true : POE_DATA.isItemReqMet(it, attrs);
      it._reqFail = !ok;
      if (ok && Array.isArray(it.aff)) {
        for (const a of it.aff) {
          if (a.k === "str" || a.k === "dex" || a.k === "int") add[a.k] += a.v;
        }
      }
    }
    attrs = { str: base.str + add.str, dex: base.dex + add.dex, int: base.int + add.int };
  }
  for (const k in player.equip) {
    const it = player.equip[k];
    if (!it || it.isGem) continue;
    it._reqFail = !POE_DATA.isItemReqMet(it, attrs);
  }
}

// 当前手持武器类型（武器未穿 / 属性不达标 / 未识别 → null）
function activeWeaponType() {
  if (!player || !player.equip) return null;
  const w = player.equip.weapon;
  if (!w || w.isGem) return null;
  if (w._reqFail) return null;
  // 复用 stats 内的需求判定：若 stats 尚未跑过本轮，主动确认一次
  if (w.req && typeof w.req === "object") {
    const s = stats();
    const attrs = { str: s.str, dex: s.dex, int: s.int };
    if (!POE_DATA.isItemReqMet(w, attrs)) return null;
  }
  return w.wtype || POE_DATA.inferWeaponType(w);
}

function poeBasicRangeForWeapon(wt) {
  if (wt === "bow") return 10.5;
  if (wt === "wand" || wt === "staff") return 9.5;
  return 1.85;
}
function basicAttackRange() { return poeBasicRangeForWeapon(activeWeaponType()); }

/* ---------------- 装备/宝石标准化辅助 ---------------- */
function poeFinalizeItem(it) {
  if (!it || it.isGem) return it;
  const deps = poeDeps();
  if (it.slot === "weapon" && !it.wtype) it.wtype = POE_DATA.inferWeaponType(it.base || it.name);
  POE_DATA.normalizeItemSockets(it, deps);
  if (it.slot !== "weapon" && !it.arch) POE_DATA.finalizeGeneratedItem(it, deps);
  if (!it.req) {
    const deps2 = deps;
    // 先由 slot 决定 arch（饰品 none），再算需求
    if (it.slot !== "weapon" && !it.arch) it.arch = POE_DATA.rollArmorArch(it.slot);
    it.req = POE_DATA.computeItemReq(it);
  }
  return it;
}

/* ---------------- 装备孔驱动技能 ---------------- */
function poeAutoBindSlot(i) {
  const sl = player.slots && player.slots[i];
  if (!sl || !sl.skill) return null;
  const ex = inputsForAction(i, player);
  if (ex.length) return ex[0];
  const sk = SKILL_MAP[sl.skill];
  if (sk && sk.tags.includes("aura")) return null; // 光环为开关型，不需要常驻快捷键
  const cands = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "KeyE", "KeyF", "KeyT", "KeyG", "KeyZ", "KeyX", "KeyV"];
  for (const k of cands) {
    if (RESERVED_BIND_CODES.has(k)) continue;
    if (player.binds && player.binds[k] !== undefined) continue;
    const r = rebindInput(k, i, player);
    if (r.ok) return k;
  }
  const fb = fallbackKeyForAction(i, player.binds || {});
  const r2 = rebindInput(fb, i, player);
  return r2.ok ? fb : null;
}
function remapSlotBinds(oldSlots, newSlots) {
  const b = player.binds || (player.binds = {});
  for (const k of Object.keys(b)) {
    if (typeof b[k] !== "number") continue;
    const oldSl = oldSlots[b[k]];
    if (!oldSl || !oldSl.skill) { delete b[k]; continue; }
    const nIdx = newSlots.findIndex(x => x && x.skill === oldSl.skill);
    if (nIdx >= 0) b[k] = nIdx; else delete b[k];
  }
}

// 由当前已穿戴且属性达标的装备孔宝石重建 8 个技能槽（PoE：技能来自装备孔）
function syncSkillSlotsFromGear(force) {
  if (!player || _poeSyncing) return false;
  if (!force && !player._gearDriven) return false;
  const deps = poeDeps();
  const sig = POE_DATA.computeSocketGemSig(player, deps);
  if (!force && player._socketSig === sig) return false;
  const s = stats();
  const attrs = { str: s.str, dex: s.dex, int: s.int };
  const groups = POE_DATA.collectEquippedSocketGroups(player, attrs, deps);
  if (!groups.length && !player._gearDriven) { player._socketSig = sig; return false; }
  _poeSyncing = true;
  try {
    player._socketSig = sig;
    const oldSlots = (player.slots || []).map(x => x ? { skill: x.skill, sup: (x.sup || []).slice(), on: !!x.on } : { skill: null, sup: [null, null], on: false });
    const newSlots = [];
    const usedOld = [];
    for (const g of groups) {
      let oi = -1;
      for (let i = 0; i < oldSlots.length; i++) {
        if (usedOld.indexOf(i) >= 0) continue;
        if (oldSlots[i].skill === g.skill) { oi = i; break; }
      }
      let sl;
      if (oi >= 0) {
        usedOld.push(oi);
        sl = { skill: g.skill, sup: [g.sup[0] || null, g.sup[1] || null], on: oldSlots[oi].on };
      } else {
        sl = { skill: g.skill, sup: [g.sup[0] || null, g.sup[1] || null], on: false };
      }
      const sk = SKILL_MAP[g.skill];
      if (!sk || !sk.tags.includes("aura")) sl.on = false;
      newSlots.push(sl);
      if (newSlots.length >= 8) break;
    }
    const gearDrivenNow = groups.length > 0;
    while (newSlots.length < 8) newSlots.push({ skill: null, sup: [null, null], on: false });
    const changed = JSON.stringify(oldSlots) !== JSON.stringify(newSlots);
    player.slots = newSlots;
    player._gearDriven = gearDrivenNow;
    if (changed) {
      remapSlotBinds(oldSlots, newSlots);
      const bound = [];
      for (let i = 0; i < 8; i++) {
        const sl = player.slots[i];
        if (sl && sl.skill && !inputsForAction(i, player).length) {
          const k = poeAutoBindSlot(i);
          if (k) bound.push(SKILL_MAP[sl.skill].name + " → " + inputLabel(k));
        }
      }
      player._poeBoundNow = bound;
      // 自动清理指向空槽的键位
      for (const k of Object.keys(player.binds || {})) {
        const v = player.binds[k];
        if (typeof v === "number" && (!player.slots[v] || !player.slots[v].skill)) delete player.binds[k];
      }
      buildSkillBar();
    } else {
      player._poeBoundNow = [];
    }
    return changed;
  } finally {
    _poeSyncing = false;
  }
}

// 装备/镶嵌任何变动后统一走这里（重算属性 → 重新从装备孔同步技能 → 刷新 UI）
function poeAfterGearChange() {
  if (!player) return;
  player._socketSig = "";
  if (!player._gearDriven && POE_DATA.hasSocketedGemsOnEquipped(player, poeDeps())) player._gearDriven = true;
  recalc(false);
  player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps());
  buildSkillBar();
  if ($("invPanel") && $("invPanel").style.display === "block") renderInv();
  if ($("buildPanel") && $("buildPanel").style.display === "block") { try { renderBuildPanel(); } catch (e) {} }
}

/* ---------------- 新开局：0 技能纯普攻 + 初始带孔旧剑 + 背包几颗技能石 ---------------- */
function applyFreshStartBuildState() {
  const p = player;
  if (!p) return;
  p.slots = [];
  for (let i = 0; i < 8; i++) p.slots.push({ skill: null, sup: [null, null], on: false });
  p.binds = { MouseLeft: "move", KeyQ: "potion" };
  p.cds = [0, 0, 0, 0, 0, 0, 0, 0];
  p.talents = [];
  p.talentPoints = 6;
  p._gearDriven = false;
  p._poeSandboxGems = true;
  p._socketSig = "";
  p._poeBoundNow = [];
  const sw = {
    uid: 0, slot: "weapon", rar: 0, ilvl: 1, name: "旅人的旧剑", base: "旅人的旧剑", dmg: 8, aff: [], gold: 5,
    wtype: "sword", maxSockets: 3, socketCount: 2, sockets: [null, null], req: {}
  };
  p.equip = { weapon: sw };
  p.inv = [];
  const starter = [["skill", "whirlwind"], ["skill", "fireball"], ["skill", "icespear"], ["sup", "gmp"]];
  for (const [kind, id] of starter) {
    if (kind === "skill" && SKILL_MAP[id]) p.inv.push(POE_DATA.makeSkillGemItem(id, itemUid++, 1, SKILL_MAP));
    else if (kind === "sup" && SUPPORT_MAP[id]) p.inv.push(POE_DATA.makeSupportGemItem(id, itemUid++, 1, SUPPORT_MAP));
  }
  p.gold = 100;
}

/* ---------------- 预设流派：确保手持武器能释放主力技能 ---------------- */
function poeEnsurePresetWeaponMatch(p) {
  let need = null, firstNeed = null;
  for (const sl of (p.slots || [])) {
    if (!sl || !sl.skill) continue;
    const sk = SKILL_MAP[sl.skill];
    if (!sk) continue;
    const wt = POE_DATA.skillWtypesOf(sk);
    if (wt.indexOf("any") >= 0) continue;
    if (!firstNeed) firstNeed = wt.slice();
    need = need === null ? wt.slice() : need.filter(x => wt.indexOf(x) >= 0);
  }
  if (need === null) return false;
  if (!need.length) need = firstNeed.slice();
  const wOk = it => !!(it && it.slot === "weapon" && need.indexOf(it.wtype || POE_DATA.inferWeaponType(it)) >= 0);
  let w = p.equip.weapon;
  if (wOk(w)) { if (!w.wtype) w.wtype = POE_DATA.inferWeaponType(w); return false; }
  let nw = null;
  const bi = (p.inv || []).findIndex(wOk);
  if (bi >= 0) { nw = p.inv.splice(bi, 1)[0]; }
  else {
    const b = POE_DATA.POE_WEAPON_BASES.find(x => need.indexOf(x.wtype) >= 0) || POE_DATA.POE_WEAPON_BASES[0];
    const ilvl = Math.max(1, p.level || 1);
    nw = {
      uid: itemUid++, slot: "weapon", rar: 1, ilvl, name: b.name, base: b.name, wtype: b.wtype,
      dmg: Math.round((8 + ilvl * 2.6) * 1.05), aff: [], gold: 40, req: {}
    };
    POE_DATA.finalizeGeneratedItem(nw, poeDeps());
    nw.req = {};
  }
  if (!nw.wtype) nw.wtype = POE_DATA.inferWeaponType(nw);
  POE_DATA.normalizeItemSockets(nw, poeDeps());
  if (w) { if (p.inv.length < POE_INV_MAX) p.inv.push(w); else spawnDrop({ kind: "item", item: w, x: p.x + 0.4, y: p.y }); }
  p.equip.weapon = nw;
  return true;
}

/* ---------------- 基础攻击（近战 / 弓·魔杖·法杖远程普攻） ---------------- */
function poePlayerBasicAttack(m, pt) {
  if (gameState !== "play" || player.dead || player.atkT > 0) return false;
  const wt = activeWeaponType();
  if (wt === "bow" || wt === "wand" || wt === "staff") {
    const s = stats();
    player.atkT = 1 / Math.max(0.35, s.atkSpd);
    player.atkAnim = 1;
    player._castKind = wt === "bow" ? "bow" : "cast";
    let ang = player.face || 0;
    if (m && !m.dead) ang = Math.atan2(m.y - player.y, m.x - player.x);
    else if (pt && typeof pt.x === "number") ang = Math.atan2(pt.y - player.y, pt.x - player.x);
    else if (player.target && !player.target.dead) ang = Math.atan2(player.target.y - player.y, player.target.x - player.x);
    player.face = ang;
    const isBow = wt === "bow";
    const hex = isBow ? 0xa8e8b8 : (wt === "wand" ? 0xffd86a : 0x8ae8ff);
    const tags = isBow ? ["attack", "proj", "phys"] : ["spell", "lightning"];
    const dmg = s.dmg * conditionalDamageMul(tags, s, false);
    const p = {
      x: player.x + Math.cos(ang) * 0.55, y: player.y + Math.sin(ang) * 0.55,
      dx: Math.cos(ang), dy: Math.sin(ang),
      spd: isBow ? 22 : 18, dmg, friendly: true, basicAtk: true,
      color: isBow ? "#d8ffd0" : "#ffe8b0", hex, life: isBow ? 0.95 : 0.78, r: isBow ? 0.18 : 0.22,
      aoe: 0, pierce: 0, chains: 0, hits: [], spec: null
    };
    p.mesh = makeProjectileMesh(hex);
    p.mesh.position.set(wx(p.x), 0.85, wz(p.y));
    scene.add(p.mesh);
    projectiles.push(p);
    sfx(isBow ? "swing" : "fire", 0.55);
    return true;
  }
  let tgt = m;
  if (!tgt || tgt.dead) {
    tgt = nearestMonsterInRange(poeBasicRangeForWeapon(wt));
  }
  if (!tgt) return false;
  playerAttackBuildImpl(tgt);
  return true;
}

/* ---------------- 几何小工具（技能用） ---------------- */
function poeAngleNorm(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

/* ---------------- 背包与装备操作 ---------------- */
function poeHubItem(where, key) {
  if (where === "equip") {
    if (player.equip[key]) return player.equip[key];
    const k = Object.keys(player.equip).find(x => String(player.equip[x].uid) === String(key));
    return k ? player.equip[k] : null;
  }
  return player.inv.find(x => x && String(x.uid) === String(key)) || null;
}
function poeFindBagGem(kind, id) {
  return player.inv.find(x => x && x.isGem && x.gemKind === kind && (kind === "skill" ? x.skillId === id : x.supId === id));
}
function poeFindFreeSocketItem(preferredEq) {
  const order = (preferredEq && preferredEq !== "auto") ? [preferredEq] : ["weapon", "chest", "helm", "gloves", "boots", "ring", "amulet"];
  for (const k of order) {
    const it = player.equip[k];
    if (!it || it.isGem) continue;
    POE_DATA.normalizeItemSockets(it, poeDeps());
    if (it.sockets.some(g => !g)) return k;
  }
  return null;
}
function poeAcquireGem(gemKind, id) {
  const bag = poeFindBagGem(gemKind, id);
  if (bag) return { ok: true, gem: bag, fromBag: true };
  const sandboxOn = player._poeSandboxGems !== false;
  if (sandboxOn) {
    const g = gemKind === "skill" ? POE_DATA.makeSkillGemItem(id, itemUid++, 1, SKILL_MAP) : POE_DATA.makeSupportGemItem(id, itemUid++, 1, SUPPORT_MAP);
    return { ok: true, gem: g, fromBag: false };
  }
  if ((player.gold || 0) >= 50) {
    player.gold -= 50;
    const g = gemKind === "skill" ? POE_DATA.makeSkillGemItem(id, itemUid++, 1, SKILL_MAP) : POE_DATA.makeSupportGemItem(id, itemUid++, 1, SUPPORT_MAP);
    return { ok: true, gem: g, fromBag: false };
  }
  return { ok: false, msg: "金币不足（需 50 金），背包里也没有这颗宝石" };
}
function poeEmbedGem(gemItem, where, key, tIdx) {
  const deps = poeDeps();
  let it = null;
  if (where === "equip") it = player.equip[key] || poeHubItem("equip", key);
  else it = player.inv.find(x => x && !x.isGem && String(x.uid) === String(key));
  if (!it || it.isGem) return { ok: false, msg: "目标装备不存在" };
  POE_DATA.normalizeItemSockets(it, deps);
  if (!it.sockets.length) return { ok: false, msg: "这件装备没有孔位，先用 🔨 开孔" };
  const ti = (typeof tIdx === "number" && tIdx >= 0) ? tIdx : -1;
  let idx = (ti >= 0 && ti < it.sockets.length && it.sockets[ti] === null) ? ti : it.sockets.findIndex(g => !g);
  if (idx < 0) return { ok: false, msg: "这件装备没有空孔了" };
  const entry = POE_DATA.gemItemToSocketEntry(gemItem);
  if (!entry) return { ok: false, msg: "无效的宝石" };
  it.sockets[idx] = entry;
  if (entry.gemKind === "sup") {
    const groups = POE_DATA.collectItemSocketGroups(it, deps);
    const connected = groups.some(g => g.sup[0] === entry.supId || g.sup[1] === entry.supId);
    if (!connected) {
      it.sockets[idx] = null;
      return { ok: false, msg: "该辅助石与这件装备上的主动技能不兼容（需先镶入可连携的主动技能石）" };
    }
  }
  // 消耗宝石（若它在背包里）
  const bi = player.inv.indexOf(gemItem);
  if (bi >= 0) player.inv.splice(bi, 1);
  const name = (entry.gemKind === "skill" ? (SKILL_MAP[entry.skillId].name + " 技能石") : (SUPPORT_MAP[entry.supId].name + " 辅助石"));
  player._gearDriven = true;
  poeAfterGearChange();
  const bound = player._poeBoundNow || [];
  return {
    ok: true,
    msg: `已把【${name}】镶入「${it.name}」第 ${idx + 1} 孔` + (entry.gemKind === "skill" ? (bound.length ? `，学会技能并自动绑定 ${bound.join("、")}` : "，技能已就位") : "，已连给该装备上的主动技能"),
    item: it
  };
}
function poeUnsockItem(where, key, tIdx) {
  const it = poeHubItem(where, key);
  if (!it || it.isGem) return;
  POE_DATA.normalizeItemSockets(it, poeDeps());
  const g = it.sockets[tIdx];
  if (!g) { POE_HUB.msg = "这个孔本来就是空的"; POE_HUB.msgErr = true; return; }
  if (player.inv.length >= POE_INV_MAX) { POE_HUB.msg = "背包已满，无法取下宝石"; POE_HUB.msgErr = true; return; }
  const gemItem = POE_DATA.socketEntryToGemItem(g, itemUid++, 1, SKILL_MAP, SUPPORT_MAP);
  player.inv.push(gemItem);
  it.sockets[tIdx] = null;
  poeAfterGearChange();
  POE_HUB.msg = `已从「${it.name}」取下【${gemItem.name}】，放回背包`;
  POE_HUB.msgErr = false;
  sfx("pickup", 0.5);
}
function poeDrill(where, key) {
  const it = poeHubItem(where, key);
  if (!it || it.isGem) return;
  POE_DATA.normalizeItemSockets(it, poeDeps());
  const maxS = it.maxSockets || POE_DATA.defaultMaxSockets(it.slot);
  if (it.sockets.length >= maxS) { POE_HUB.msg = `「${it.name}」已达到孔数上限（${maxS} 孔）`; POE_HUB.msgErr = true; return; }
  if ((player.gold || 0) < 50) { POE_HUB.msg = "金币不足（开孔需 50 金）"; POE_HUB.msgErr = true; return; }
  player.gold -= 50;
  it.sockets.push(null);
  it.socketCount = it.sockets.length;
  POE_HUB.msg = `🔨 开孔成功！「${it.name}」现在有 ${it.sockets.length} 个孔`;
  POE_HUB.msgErr = false;
  sfx("buff", 0.5);
}
function poeEquipFromBag(uid) {
  // 1 换 1 换装净占用不变，背包满时也应允许换装
  const idx = player.inv.findIndex(x => x && String(x.uid) === String(uid));
  if (idx < 0) return;
  const it = player.inv[idx];
  if (it.isGem) { POE_HUB.msg = "宝石不能直接穿戴：请镶进装备孔（或到技能页研习）"; POE_HUB.msgErr = true; return; }
  poeFinalizeItem(it);
  const slot = it.slot;
  const old = player.equip[slot];
  player.inv.splice(idx, 1);
  if (old) {
    if (player.inv.length < POE_INV_MAX) player.inv.push(old);
    else spawnDrop({ kind: "item", item: old, x: player.x + 0.4, y: player.y });
  }
  player.equip[slot] = it;
  poeAfterGearChange();
  const s = stats();
  const attrs = { str: s.str, dex: s.dex, int: s.int };
  const fail = !POE_DATA.isItemReqMet(it, attrs);
  POE_HUB.msg = fail
    ? `已穿上「${it.name}」，但属性需求未达标（${POE_DATA.itemReqMissingText(it, attrs)}），装备暂未生效`
    : `已穿上「${it.name}」`;
  POE_HUB.msgErr = fail;
  POE_HUB.selWhere = "equip"; POE_HUB.selKey = slot; POE_HUB.sockIdxIdx = 0;
  sfx("pickup", 0.6);
}
function poeUnequip(key) {
  const it = player.equip[key];
  if (!it) return;
  if (player.inv.length >= POE_INV_MAX) { POE_HUB.msg = "背包已满，无法卸下"; POE_HUB.msgErr = true; return; }
  delete player.equip[key];
  player.inv.push(it);
  poeAfterGearChange();
  POE_HUB.msg = `已卸下「${it.name}」到背包`;
  POE_HUB.msgErr = false;
  POE_HUB.selWhere = "bag"; POE_HUB.selKey = it.uid; POE_HUB.sockIdxIdx = 0;
  sfx("pickup", 0.5);
}
function poeSellBagItem(uid) {
  const idx = player.inv.findIndex(x => x && String(x.uid) === String(uid));
  if (idx < 0) return;
  const it = player.inv[idx];
  player.inv.splice(idx, 1);
  const g = it.gold || 10;
  player.gold = (player.gold || 0) + g;
  if (POE_HUB.selWhere === "bag" && String(POE_HUB.selKey) === String(uid)) { POE_HUB.selWhere = "equip"; POE_HUB.selKey = "weapon"; }
  POE_HUB.msg = `出售「${it.name}」获得 ${g} 金币`;
  POE_HUB.msgErr = false;
  sfx("gold");
  poeAfterGearChange();
}
function poeSellRarity(r) {
  const its = player.inv.filter(i => i && !i.isGem && i.rar === r);
  if (!its.length) { POE_HUB.msg = "没有可出售的" + RARITY[r].name + "装备"; POE_HUB.msgErr = true; return; }
  const g = its.reduce((a, i) => a + (i.gold || 8), 0);
  player.inv = player.inv.filter(i => !(i && !i.isGem && i.rar === r));
  player.gold = (player.gold || 0) + g;
  POE_HUB.msg = `出售 ${its.length} 件${RARITY[r].name}装备，获得 ${g} 金币`;
  POE_HUB.msgErr = false;
  sfx("gold");
  poeAfterGearChange();
}

/* ---------------- 装备台点击处理（#invPanel 事件委派） ---------------- */
function poeHubClick(e) {
  const t = e.target;
  if (!t || !t.closest) return;
  const pxEl = t.closest("[data-poe-x]");
  if (pxEl) { e.preventDefault(); poeUiPoeXAction(pxEl); return; }
  const closeEl = t.closest("[data-close]");
  if (closeEl) {
    const el = document.getElementById(closeEl.dataset.close);
    if (el) el.style.display = "none";
    hideBuildTip();
    e.preventDefault();
    return;
  }
  const btn = t.closest("[data-poe-hub]");
  if (!btn) return;
  e.preventDefault();
  const parts = String(btn.dataset.poeHub).split(":");
  const act = parts[0];
  POE_HUB.msg = ""; POE_HUB.msgErr = false;
  if (act === "selEquip") { POE_HUB.selWhere = "equip"; POE_HUB.selKey = parts[1]; POE_HUB.sockIdxIdx = 0; }
  if (act === "selBag") {
    POE_HUB.selWhere = "bag"; POE_HUB.selKey = +parts[1]; POE_HUB.sockIdxIdx = 0;
    if (e.detail >= 2) {
      const dbIt = player.inv.find(x => x && String(x.uid) === String(parts[1]));
      if (dbIt && !dbIt.isGem) { poeEquipFromBag(+parts[1]); if ($("invPanel") && $("invPanel").style.display === "block") renderInv(); return; }
    }
  }
  else if (act === "filter") { POE_HUB.filter = parts[1] || "all"; }
  else if (act === "sortbag") {
    player.inv.sort((a, b) => {
      if (a.isGem !== b.isGem) return a.isGem ? 1 : -1;
      if (a.rar !== b.rar) return b.rar - a.rar;
      return (b.gold || 0) - (a.gold || 0);
    });
    POE_HUB.msg = "背包已整理（按品质与价值排序，宝石在后）";
  }
  else if (act === "sockpick") { POE_HUB.sockIdxIdx = Math.max(0, +parts[1] || 0); }
  else if (act === "addstat") {
    if (player.points <= 0) { POE_HUB.msg = "没有剩余属性点"; POE_HUB.msgErr = true; }
    else { autoAllocStatsBuild(parts[1]); POE_HUB.msg = "已分配 1 点属性点（剩余 " + player.points + "）"; sfx("buff", 0.4); poeAfterGearChange(); }
  }
  else if (act === "sellrar") { poeSellRarity(+parts[1]); }
  else if (act === "unequip") { poeUnequip(parts[1]); }
  else if (act === "equipbag") { poeEquipFromBag(+parts[1]); }
  else if (act === "sellbaguid") { poeSellBagItem(+parts[1]); }
  else if (act === "drill") { poeDrill(parts[1], parts[2]); }
  else if (act === "unsock") { poeUnsockItem(parts[1], parts[2], +parts[3] || 0); }
  else if (act === "embedbag") {
    const gemUid = +parts[1];
    const dest = parts[2];
    const destKey = parts[3];
    const tIdx = +parts[4];
    const gem = player.inv.find(x => x && x.isGem && x.uid === gemUid);
    if (!gem) { POE_HUB.msg = "背包里找不到这颗宝石"; POE_HUB.msgErr = true; }
    else {
      const r = poeEmbedGem(gem, dest, destKey, tIdx);
      POE_HUB.msg = r.msg; POE_HUB.msgErr = !r.ok;
      if (r.ok) { sfx("pickup", 0.6); POE_HUB.selWhere = dest; POE_HUB.selKey = dest === "equip" ? destKey : +destKey; }
    }
  }
  if ($("invPanel") && $("invPanel").style.display === "block") renderInv();
  if ((act === "selBag" || act === "selEquip") && e.detail < 2 && document.body.classList.contains("lp-mobile")) {
    setTimeout(() => {
      try {
        const dc = document.querySelector("#invPanel .poeColDetail");
        const sc = document.querySelector("#invPanel .poeHubWrap");
        if (dc && sc && act === "selBag") {
          const dr = dc.getBoundingClientRect(), sr = sc.getBoundingClientRect();
          if (dr.top < sr.top + 40 || dr.bottom > sr.bottom) sc.scrollTop += (dr.top - sr.top) - 8;
        }
      } catch (_e) {}
    }, 30);
  }
}

/* ---------------- 技能页（buildPanel）里的宝石操作 ---------------- */
function poeFindHostItemForSkill(skillId) {
  const deps = poeDeps();
  const order = ["weapon", "chest", "helm", "gloves", "boots", "ring", "amulet"];
  for (const k of order) {
    const it = player.equip[k];
    if (!it || it.isGem) continue;
    POE_DATA.normalizeItemSockets(it, deps);
    const groups = POE_DATA.collectItemSocketGroups(it, deps);
    if (groups.some(g => g.skill === skillId)) return k;
  }
  return null;
}
function poeUiPickSkillGem(skillId) {
  const sk = SKILL_MAP[skillId];
  if (!sk) return;
  const acq = poeAcquireGem("skill", skillId);
  if (!acq.ok) { setBuildToast("✕ " + acq.msg, true); renderBuildPanel(); return; }
  const slotKey = poeFindFreeSocketItem(POE_HUB.targetEq || "auto");
  if (slotKey) {
    const r = poeEmbedGem(acq.gem, "equip", slotKey, -1);
    if (r.ok) { setBuildToast(r.msg, false); sfx("pickup", 0.6); renderBuildPanel(); return; }
    setBuildToast("✕ " + r.msg, true); renderBuildPanel(); return;
  }
  // 身上装备没有空孔 → 回退到手动直配当前选中槽位
  const ok = grantSkillToSlotBuild(buildSelectedSlot, skillId);
  if (ok) {
    player._gearDriven = false;
    player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps());
    const kb = poeAutoBindSlot(buildSelectedSlot);
    setBuildToast(`槽位 ${buildSelectedSlot + 1} 已装备【${sk.name}】` + (kb ? `，自动绑定快捷键 ${inputLabel(kb)}` : "") + "（装备暂无空孔，当前为手动搭配模式）", false);
    sfx("pickup", 0.5);
  }
  buildSkillBar();
  renderBuildPanel();
}
function poeUiPickSupport(supId) {
  const sp = SUPPORT_MAP[supId];
  if (!sp) return;
  const selSl = player.slots[buildSelectedSlot];
  const selSk = selSl && selSl.skill ? SKILL_MAP[selSl.skill] : null;
  if (!selSk) { setBuildToast("✕ 请先为槽位 " + (buildSelectedSlot + 1) + " 选择主动技能", true); renderBuildPanel(); return; }
  const otherSocketSup = selSl.sup[buildSupportSocket === 0 ? 1 : 0];
  const chk = supDefAllowCheck(sp, selSk, otherSocketSup);
  if (chk !== true) { setBuildToast("✕ 无法镶嵌：" + chk, true); renderBuildPanel(); return; }
  if (player._gearDriven) {
    const hostKey = poeFindHostItemForSkill(selSk.id);
    if (hostKey) {
      const acq = poeAcquireGem("sup", supId);
      if (!acq.ok) { setBuildToast("✕ " + acq.msg, true); renderBuildPanel(); return; }
      const r = poeEmbedGem(acq.gem, "equip", hostKey, -1);
      if (r.ok) { setBuildToast(r.msg, false); sfx("pickup", 0.6); renderBuildPanel(); return; }
      setBuildToast("✕ " + r.msg, true); renderBuildPanel(); return;
    }
  }
  const acq2 = poeAcquireGem("sup", supId);
  if (!acq2.ok) { setBuildToast("✕ " + acq2.msg, true); renderBuildPanel(); return; }
  const r = equipSupportToSlotBuild(buildSelectedSlot, buildSupportSocket, supId);
  if (!r.ok) { setBuildToast("✕ 无法镶嵌：" + r.why, true); renderBuildPanel(); return; }
  player._gearDriven = false;
  player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps());
  setBuildToast(`槽位 ${buildSelectedSlot + 1} 辅助孔 ${buildSupportSocket + 1} 已镶嵌【${sp.name}】`);
  sfx("pickup", 0.6);
  buildSkillBar();
  renderBuildPanel();
}
function poeUiClearSupport() {
  const selSl = player.slots[buildSelectedSlot];
  const selSk = selSl && selSl.skill ? SKILL_MAP[selSl.skill] : null;
  const curSup = selSl ? selSl.sup[buildSupportSocket] : null;
  if (!curSup) { equipSupportToSlotBuild(buildSelectedSlot, buildSupportSocket, null); renderBuildPanel(); return; }
  if (player._gearDriven && selSk) {
    const hostKey = poeFindHostItemForSkill(selSk.id);
    const host = hostKey ? player.equip[hostKey] : null;
    if (host) {
      POE_DATA.normalizeItemSockets(host, poeDeps());
      const si = host.sockets.findIndex(g => g && g.gemKind === "sup" && g.supId === curSup);
      if (si >= 0 && player.inv.length < POE_INV_MAX) {
        player.inv.push(POE_DATA.socketEntryToGemItem(host.sockets[si], itemUid++, 1, SKILL_MAP, SUPPORT_MAP));
        host.sockets[si] = null;
        poeAfterGearChange();
        setBuildToast(`已从「${host.name}」取下【${SUPPORT_MAP[curSup].name}】辅助石，放回背包`, false);
        renderBuildPanel();
        return;
      }
    }
  }
  equipSupportToSlotBuild(buildSelectedSlot, buildSupportSocket, null);
  player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps());
  setBuildToast("已卸下辅助石", false);
  renderBuildPanel();
}
function poeUiPoeXAction(actionEl) {
  const act = actionEl.dataset.poeX;
  if (act === "togglesandbox") {
    player._poeSandboxGems = (player._poeSandboxGems === false);
    setBuildToast("研习模式：" + (player._poeSandboxGems ? "开（点击未拥有的技能石可免费研习并直接镶嵌）" : "关（未拥有的技能石需 50 金购买或打怪掉落）"), false);
    renderBuildPanel();
    return true;
  }
  if (act === "openhub") {
    $("buildPanel").style.display = "none";
    $("invPanel").style.display = "block";
    renderInv();
    return true;
  }
  if (act === "picktarget") {
    POE_HUB.targetEq = actionEl.dataset.tgt || "auto";
    POE_HUB.uiState.targetEq = POE_HUB.targetEq;
    renderBuildPanel();
    return true;
  }
  if (act === "skilllibtab") {
    POE_SKILL_LIB_TAB = actionEl.dataset.libtab === "sup" ? "sup" : "active";
    POE_HUB.skillLibTab = POE_SKILL_LIB_TAB;
    renderBuildPanel();
    return true;
  }
  if (act === "skillhelp") {
    POE_HUB.showSkillHelp = !POE_HUB.showSkillHelp;
    renderBuildPanel();
    return true;
  }
  if (act === "jumpgearslot") {
    buildSelectedSlot = Math.max(0, Math.min(7, +actionEl.dataset.slot || 0));
    buildSupportSocket = 0;
    renderBuildPanel();
    return true;
  }
  if (act === "openauto") {
    poeSetAutoSheet(true);
    return true;
  }
  if (act === "openbuildskill") {
    $("invPanel").style.display = "none";
    openBuildPanel("skills", true);
    return true;
  }
  if (act === "talzoom") {
    POE_HUB.talZoom = ((POE_HUB.talZoom || 0) + 1) % 3;
    renderBuildPanel();
    return true;
  }
  if (act === "talclose") {
    POE_HUB.talSel = null;
    renderBuildPanel();
    return true;
  }
  if (act === "talalloc") {
    const id = actionEl.dataset.id;
    if (id && TALENT_MAP[id]) {
      const r = allocTalentBuild(id);
      if (r && r.ok) { POE_HUB.talSel = id; sfx("buff", 0.5); setBuildToast("✦ 点亮星点【" + TALENT_MAP[id].name + "】"); }
      else setBuildToast("✕ 无法点亮：" + ((r && r.why) || "不可达"), true);
      renderBuildPanel();
    }
    return true;
  }
  return false;
}

/* ---------------- 装备台渲染入口 ctx ---------------- */
function poeHubCtx(s) {
  const deps = poeDeps();
  const st = s || stats();
  const cls = CLASSES[player.cls] || CLASSES.slayer;
  poeMarkReqFailsImpl(cls, st.T);
  const attrs = { str: st.str, dex: st.dex, int: st.int };
  const groups = POE_DATA.collectEquippedSocketGroups(player, attrs, deps);
  _poeGearGroupsCache = groups;
  return {
    player, s: st, SLOTS, RARITY, SKILL_MAP, SUPPORT_MAP, deps, hub: POE_HUB,
    rarityColor: it => (RARITY[it && it.rar] || RARITY[0]).color,
    affName: k => (AFFIXES[k] ? AFFIXES[k].name : k),
    clsIco: cls.ico || "⚔️",
    curWeaponType: activeWeaponType(),
    portrait: (() => { try { return renderHeroPortrait(player.cls, activeWeaponType()) || ""; } catch (e) { return ""; } })(),
    autoOn: !!(POE_AUTO_CFG && POE_AUTO_CFG.on),
    fmtAff: (a) => (a && AFFIXES[a.k] && typeof AFFIXES[a.k].fmt === "function") ? AFFIXES[a.k].fmt(a.v) : (a ? (String(a.k) + " +" + a.v) : ""),
    recommendTargets: (gemIt) => poeRecommendEmbedTargets(gemIt)
  };
}
function poeSkillsPageCtx() {
  const s = stats();
  const deps = poeDeps();
  const cls = CLASSES[player.cls] || CLASSES.slayer;
  poeMarkReqFailsImpl(cls, s.T);
  const attrs = { str: s.str, dex: s.dex, int: s.int };
  const gearGroups = POE_DATA.collectEquippedSocketGroups(player, attrs, deps);
  _poeGearGroupsCache = gearGroups;
  return {
    player, s, SLOTS, SKILL_DEFS, SUPPORT_DEFS, SKILL_MAP, SUPPORT_MAP, SKILL_ICO_TAG,
    buildSelectedSlot, buildSupportSocket, inputsForAction, inputLabel, actionDisplayName,
    supDefAllowCheck, calcSkillSpec, stats, skillGemHtml, tagLabel: SKILL_ICO_TAG,
    currentWeaponType: activeWeaponType(),
    skillLibTab: POE_SKILL_LIB_TAB,
    talentMap: TALENT_MAP,
    showHelp: !!POE_HUB.showSkillHelp,
    uiState: { targetEq: POE_HUB.targetEq || "auto" },
    gearGroups: gearGroups.map(g => ({ skill: g.skill, itemName: g.itemName, equipKey: g.equipKey })),
    toastHtml: () => poeToastHtml()
  };
}

/* ---------------- 初始化（在 window.D 建立后由主 IIFE 调用） ---------------- */
function initPoeSystems() {
  if (_poeInited) return;
  _poeInited = true;
  const ip = $("invPanel");
  if (ip) ip.addEventListener("click", poeHubClick);
  // 旧入口按钮文案对齐新界面
  try {
    const _mob = (typeof LP_MOBILE !== "undefined" && LP_MOBILE && LP_MOBILE.isMobile);
    const bc = $("btnChar"), bi = $("btnInv"), bb = $("btnBuild");
    if (bc) bc.textContent = _mob ? "装备" : "装备 C";
    if (bi) bi.textContent = _mob ? "装备" : "背包 I";
    if (bb) bb.textContent = _mob ? "技能" : "技能 K";
  } catch (e) {}
  // 修复移动端技能图标字段（原先误用 .icon 导致永远是「技能」）
  try {
    if (typeof LP_MOBILE !== "undefined" && LP_MOBILE.api) {
      LP_MOBILE.api.skillIcon = (id) => (SKILL_MAP[id] && SKILL_MAP[id].ico) || "⚔️";
      LP_MOBILE.api.basicAttack = (pt) => poePlayerBasicAttack(null, pt);
      LP_MOBILE.api.canUseSkill = (skId) => POE_DATA.canSkillUseWeapon(skId, activeWeaponType());
    }
  } catch (e) {}
  try { poeBuildAutoDom(); } catch (e) {}
}
/* ---------------- 星盘 Tooltip / SVG 渲染 ctx ---------------- */
function poeTalentCtx() {
  return {
    player, TALENT_NODES, TALENT_MAP, TALENT_GROUP_COLOR, canAllocTalent,
    isTalentLit: (id, p) => POE_DATA.isTalentLit(id, p || player),
    esc: POE_UI.esc
  };
}
function poeRenderTalentTooltip(id) { return POE_UI.renderPoeTalentTooltip(poeTalentCtx(), id); }
function poeRenderTalentSvg() { return POE_UI.renderPoeTalentSvgHtml(poeTalentCtx()); }

/* ---------------- 测试/调试辅助：直接发宝石·给装备 ---------------- */
function poeGiveGem(kind, id) {
  const g = kind === "skill" ? POE_DATA.makeSkillGemItem(id, itemUid++, 1, SKILL_MAP) : POE_DATA.makeSupportGemItem(id, itemUid++, 1, SUPPORT_MAP);
  player.inv.push(g);
  return g;
}
function poeGiveTestItem(slot, rar, wtype, socketCount) {
  const it = { uid: itemUid++, slot, rar: rar || 0, ilvl: Math.max(1, player.level || 1), aff: [], base: "" };
  if (slot === "weapon") {
    const b = (POE_DATA.POE_WEAPON_BASES.find(x => x.wtype === (wtype || "bow")) || POE_DATA.POE_WEAPON_BASES[0]);
    it.base = b.name; it.name = b.name; it.wtype = b.wtype; it.dmg = 12;
  } else {
    const b = BASES[slot] || ["测试装备"];
    it.base = b[0]; it.name = b[0];
    if (slot !== "ring" && slot !== "amulet") it.armor = 6;
  }
  if (typeof socketCount === "number") {
    it.maxSockets = POE_DATA.defaultMaxSockets(slot);
    it.socketCount = Math.min(it.maxSockets, socketCount);
    it.sockets = new Array(it.socketCount).fill(null);
  }
  POE_DATA.finalizeGeneratedItem(it, poeDeps());
  it.req = {};
  player.inv.push(it);
  return it;
}
function poeEquipItemDirect(uid) {
  const idx = player.inv.findIndex(x => x && String(x.uid) === String(uid));
  if (idx < 0) return false;
  const it = player.inv[idx];
  if (it.isGem) return false;
  player.inv.splice(idx, 1);
  const old = player.equip[it.slot];
  if (old) player.inv.push(old);
  player.equip[it.slot] = it;
  poeAfterGearChange();
  return true;
}

function poeTalentLitCount(p) {
  let n = 0;
  const list = (p && p.talents) || [];
  for (const id of list) { const t = TALENT_MAP[id]; if (t && !t.isStart) n++; }
  return n;
}


/* =========================================================================
   移动端自动化、一键构筑助手、手动施法/标签共鸣提示与统一 HUD（低模移动版）
   - 自动只做下限保底：不自动使用 CoC/CWDT 触发机关、不自动点 Keystone/功能性机制天赋、不自动下层
   - 手动最高优先：WASD/摇杆/按住手动技能键立即打断自动追击，松手后宽限 0.85s 再恢复
   - 手动配技与同标签共鸣让手动上限明显高于一键自动（数值见 calcSkillSpec 补丁）
   ========================================================================= */
let POE_AUTO_CFG = POE_AUTO.normalizeAutoCfg(null);
let POE_SKILL_LIB_TAB = "active";
const POE_ENG = {
  loaded: false, manualGraceT: 0, castT: 0, pathT: 0, auraT: 1.5, lootT: 0, moveSkillT: 0,
  autoTarget: null, tickN: 0, sheetOpen: false, toastTimer: null
};

function poeLoadAutoCfg() {
  try {
    const raw = localStorage.getItem(POE_AUTO.AUTO_CFG_KEY);
    POE_AUTO_CFG = POE_AUTO.normalizeAutoCfg(raw ? JSON.parse(raw) : null);
  } catch (_e) { POE_AUTO_CFG = POE_AUTO.normalizeAutoCfg(null); }
  POE_ENG.loaded = true;
}
function poeSaveAutoCfg() {
  try { localStorage.setItem(POE_AUTO.AUTO_CFG_KEY, JSON.stringify(POE_AUTO_CFG)); } catch (_e) {}
}

function poeAutoNotify(msg, isErr) {
  try { log(`<span style="color:${isErr ? "#ff9a80" : "#ffe08a"}">${msg}</span>`); } catch (_e) {}
  try {
    let el = document.getElementById("poeAutoFloatToast");
    if (!el) {
      el = document.createElement("div");
      el.id = "poeAutoFloatToast";
      document.body.appendChild(el);
    }
    el.textContent = String(msg || "").replace(/<[^>]+>/g, "");
    el.classList.toggle("err", !!isErr);
    el.classList.add("show");
    if (POE_ENG.toastTimer) clearTimeout(POE_ENG.toastTimer);
    POE_ENG.toastTimer = setTimeout(() => { try { el.classList.remove("show"); } catch (_e) {} }, 3200);
  } catch (_e) {}
}

function poeSetAutoOn(on) {
  POE_AUTO_CFG.on = !!on;
  poeSaveAutoCfg();
  poeAutoSyncDom();
  try { renderInv(); } catch (_e) {}
  poeAutoNotify(on ? "自动战斗已开启（点摇杆或技能键立即手动接管）" : "自动战斗已暂停", false);
  if (on) sfx("buff", 0.4);
}

function poeSetAutoSheet(open) {
  POE_ENG.sheetOpen = !!open;
  poeAutoSyncDom();
}

/* ---------------- 无损宝石迁移工具 ---------------- */
function poeRecommendEmbedTargets(gemIt) {
  const out = [];
  if (!gemIt || !gemIt.isGem) return out;
  const deps = poeDeps();
  const order = ["weapon", "chest", "helm", "gloves", "boots", "ring", "amulet"];
  for (const k of order) {
    const eIt = player.equip[k];
    if (!eIt || eIt.isGem) continue;
    POE_DATA.normalizeItemSockets(eIt, deps);
    const freeIdx = eIt.sockets.findIndex(g => !g);
    if (freeIdx < 0) continue;
    let good = gemIt.gemKind === "skill";
    if (gemIt.gemKind === "sup" && SUPPORT_MAP[gemIt.supId]) {
      const sp = SUPPORT_MAP[gemIt.supId];
      good = eIt.sockets.some(g => {
        if (!g || g.gemKind !== "skill") return false;
        const sk = SKILL_MAP[g.skillId];
        return sk && canSupport(sp, sk) === true;
      });
    }
    out.push({ key: k, idx: freeIdx, itemName: eIt.name, good });
  }
  out.sort((a, b) => (b.good ? 1 : 0) - (a.good ? 1 : 0));
  return out.slice(0, 9);
}

function poeCurAttrs() {
  const s = stats();
  return { str: s.str, dex: s.dex, int: s.int };
}

// 一键配装：只穿属性达标且评分更高的装备；旧装备被换到背包前记录孔中宝石，事后优先无损迁移回身上装备孔
function poeExecAutoEquip() {
  const s = stats();
  const attrs = { str: s.str, dex: s.dex, int: s.int };
  const profile = POE_AUTO.buildProfile(player, SKILL_MAP, activeWeaponType());
  const moves = POE_AUTO.planAutoEquip(player, profile, attrs, POE_DATA, SLOTS);
  if (!moves.length) return { n: 0, msg: "当前背包没有明显更强且属性达标的装备，保持现有配装" };

  const displacedItems = [];
  let swapped = 0;
  for (const mv of moves) {
    try {
      const idx = player.inv.findIndex(x => x && !x.isGem && String(x.uid) === String(mv.uid));
      if (idx < 0) continue;
      const bagIt = player.inv[idx];
      const curAttrs = poeCurAttrs();
      if (!POE_DATA.isItemReqMet(bagIt, curAttrs)) continue;
      const oldIt = player.equip[mv.slot] || null;
      const oldHadGems = !!(oldIt && oldIt.sockets && oldIt.sockets.some(g => !!g));
      poeEquipItemDirect(bagIt.uid);
      if (oldIt && oldHadGems) displacedItems.push(oldIt);
      swapped++;
    } catch (_e) {}
  }

  // 无损迁移：先从被换下装备收集孔位记录（不立即清除），放进身上达标装备的空孔后再清除原孔位
  let movedGems = 0, leftGems = 0;
  const skillRecs = [], supRecs = [];
  for (const src of displacedItems) {
    if (!src.sockets) continue;
    src.sockets.forEach((g, gi) => {
      if (!g) return;
      const rec = { src, gi, g };
      if (g.gemKind === "skill") skillRecs.push(rec); else supRecs.push(rec);
    });
  }
  const slotOrder = ["weapon", "chest", "helm", "gloves", "boots", "ring", "amulet"];
  const freeSocketsOnGear = (preferActiveForSup) => {
    const list = [];
    const curA = poeCurAttrs();
    for (const k of slotOrder) {
      const it = player.equip[k];
      if (!it || it.isGem || !POE_DATA.isItemReqMet(it, curA)) continue;
      POE_DATA.normalizeItemSockets(it, poeDeps());
      it.sockets.forEach((g, gi) => { if (!g) list.push({ it, key: k, gi }); });
    }
    return list;
  };
  const placeRec = (rec, onlyCompatibleHost) => {
    const cands = freeSocketsOnGear();
    for (const c of cands) {
      if (rec.g.gemKind === "sup" && onlyCompatibleHost) {
        const sp = SUPPORT_MAP[rec.g.supId];
        if (!sp) continue;
        const hasCompatActive = c.it.sockets.some(g => g && g.gemKind === "skill" && SKILL_MAP[g.skillId] && canSupport(sp, SKILL_MAP[g.skillId]) === true);
        if (!hasCompatActive) continue;
      }
      // 确认原孔还是这颗宝石，才执行迁移
      if (rec.src.sockets[rec.gi] !== rec.g) continue;
      c.it.sockets[c.gi] = rec.g;
      rec.src.sockets[rec.gi] = null;
      movedGems++;
      return true;
    }
    return false;
  };
  for (const r of skillRecs) placeRec(r, false);
  for (const r of supRecs) { if (!placeRec(r, true)) leftGems++; }
  // 把背包里多余散落的技能石也尽量镶进身上空孔（优先当前武器可用技能），空位不足则原样留背包
  try {
    const wtNow = activeWeaponType();
    const bagGems = player.inv.filter(x => x && x.isGem);
    const skGems = bagGems.filter(g => g.gemKind === "skill").sort((a, b) => {
      const aw = POE_DATA.canSkillUseWeapon(a.skillId, wtNow) ? 1 : 0, bw = POE_DATA.canSkillUseWeapon(b.skillId, wtNow) ? 1 : 0;
      return bw - aw;
    });
    for (const g of skGems.slice(0, 4)) {
      const r = poeEmbedGem(g, "equip", "auto", -1);
      if (!r.ok) break;
    }
  } catch (_e) {}

  player._gearDriven = true;
  poeAfterGearChange();
  recalc(false);
  buildSkillBar();
  const tail = leftGems ? `，${leftGems} 颗未适配辅助石保留在原装备上（无丢失）` : (movedGems ? `，无损迁移 ${movedGems} 颗宝石` : "");
  return { n: swapped, msg: swapped ? `一键配装完成：换上 ${swapped} 件更优装备${tail}` : `背包中没有属性达标的更优散件${leftGems ? `；宝石均已妥善保留` : ""}` };
}

// 一键配技能与辅助：只挑当前武器可释放的技能；不碰 CoC/CWDT；设置 _gearDriven=false 保持稳定不被装备孔覆盖
function poeExecAutoSkills() {
  let wt = activeWeaponType();
  if (!wt) { try { poeExecAutoEquip(); } catch (_e) {} wt = activeWeaponType(); }
  if (!wt) return { n: 0, msg: "请先穿上一件属性达标的武器再配技能" };

  const bagSkillIds = new Set(), bagSupIds = new Set(), slotSkillIds = new Set(), slotSupIds = new Set();
  for (const g of (player.inv || [])) {
    if (g && g.isGem) { if (g.gemKind === "skill") bagSkillIds.add(g.skillId); else bagSupIds.add(g.supId); }
  }
  const prevAuraOn = {};
  for (const sl of (player.slots || [])) {
    if (!sl || !sl.skill) continue;
    slotSkillIds.add(sl.skill);
    if (sl.on) prevAuraOn[sl.skill] = true;
    for (const sid of (sl.sup || [])) if (sid) slotSupIds.add(sid);
  }
  const sandboxOn = player._poeSandboxGems !== false;
  const allowSkills = SKILL_DEFS.filter(sk => sk && (sandboxOn || bagSkillIds.has(sk.id) || slotSkillIds.has(sk.id)));
  const allowSupMap = {};
  for (const id of Object.keys(SUPPORT_MAP)) {
    const sp = SUPPORT_MAP[id];
    if (id === "coc" || id === "cwdt") continue; // 触发机关保留给手动精配
    if (sandboxOn || bagSupIds.has(id) || slotSupIds.has(id)) allowSupMap[id] = sp;
  }
  const preset = (PRESET_BUILDS || []).find(p => p.cls === player.cls) || (PRESET_BUILDS || [])[0];
  const plan = POE_AUTO.planAutoSkills(player, SKILL_MAP, allowSupMap, allowSkills, wt, POE_DATA, supDefAllowCheck, preset ? preset.slots : null);

  player._gearDriven = false;
  for (let i = 0; i < 8; i++) player.slots[i] = { skill: null, sup: [null, null], on: false };
  let put = 0;
  plan.slice(0, 8).forEach((p, i) => {
    if (!p || !p.id || !player.slots[i]) return;
    if (grantSkillToSlotBuild(i, p.id)) {
      put++;
      const sk = SKILL_MAP[p.id];
      if (sk && sk.tags.includes("aura")) player.slots[i].on = !!prevAuraOn[p.id];
      for (let j = 0; j < 2; j++) {
        if (p.sup && p.sup[j]) equipSupportToSlotBuild(i, j, p.sup[j]);
      }
      poeAutoBindSlot(i);
    }
  });
  player._gearDriven = false;
  player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps());
  recalc(false);
  buildSkillBar();
  if ($("buildPanel") && $("buildPanel").style.display === "block") { try { renderBuildPanel(); } catch (_e) {} }
  return { n: put, msg: `一键配技完成：已按【${(POE_DATA.WEAPON_TYPES[wt] || {}).name || wt}】适配 ${put} 个技能与连携辅助（未含 CoC 触发机关，手动精配同系标签伤害更高）` };
}

function poeExecAutoTalents() {
  const prof = POE_AUTO.buildProfile(player, SKILL_MAP, activeWeaponType());
  const ids = POE_AUTO.planAutoTalents(player, TALENT_NODES, TALENT_MAP, (id, fake) => canAllocTalent(id, fake), prof, player.talentPoints || 0);
  let added = 0;
  for (const id of ids) {
    try {
      const r = allocTalentBuild(id);
      if (r && r.ok) added++; else break;
    } catch (_e) { break; }
  }
  const stN = poeExecAutoStats();
  recalc(false);
  return { n: added, msg: `一键点天赋完成：新点亮 ${added} 个星点（跳过了 Keystone 基石与「机」功能性天赋，留给你手动构筑取舍）` + (stN.n ? `，并分配 ${stN.n} 点属性点` : "") };
}

function poeExecAutoStats() {
  let pts = player.points || 0;
  if (pts <= 0) return { n: 0, msg: "没有剩余属性点" };
  // 1) 若背包里有差一点属性就能穿的高分装备，优先补对应属性
  const reqFocus = { str: 0, dex: 0, int: 0 };
  try {
    for (const it of player.inv) {
      if (!it || it.isGem || !it.req) continue;
      for (const k of ["str", "dex", "int"]) {
        const need = it.req[k] || 0;
        const cur = stats()[k] || 0;
        if (need > cur && need - cur <= 30) reqFocus[k] = Math.max(reqFocus[k], need - cur);
      }
    }
  } catch (_e) {}
  let n = 0;
  const bump = (k) => { player[k] = (player[k] || 10) + 1; player.points = Math.max(0, (player.points || 0) - 1); pts--; n++; };
  for (const k of ["str", "dex", "int"]) {
    while (pts > 0 && reqFocus[k] > 0) {
      bump(k); reqFocus[k]--;
      if (n % 5 === 0) { try { recalc(false); } catch (_e) {} }
    }
  }
  const wt = activeWeaponType();
  const mainK = (wt === "bow" || wt === "dagger") ? "dex" : (wt === "wand" || wt === "staff") ? "int" : "str";
  let i = 0;
  while (pts > 0) {
    // 主属性为主、穿插体能提升生存
    bump((i % 4 === 3) ? "vit" : mainK);
    i++;
  }
  recalc(false);
  poeAfterGearChange();
  return { n, msg: `已分配 ${n} 点属性点` };
}

function poeMagnetLoot(radius) {
  const R = radius || 12;
  let n = 0;
  try {
    for (const d of (drops || [])) {
      if (!d || d.got) continue;
      if (dist(d, player) > R) continue;
      if (d.kind === "item" && player.inv.length >= POE_INV_MAX && !(d.item && d.item.isGem)) continue;
      const ang = Math.random() * 6.28;
      d.x = player.x + Math.cos(ang) * 0.3;
      d.y = player.y + Math.sin(ang) * 0.3;
      if (d.mesh) { d.mesh.position.x = wx(d.x); d.mesh.position.z = wz(d.y); }
      n++;
    }
    updateDrops(0.02);
  } catch (_e) {}
  return n;
}

function poeRunOneKey(kind) {
  try {
    sfx("click", 0.4);
    if (kind === "toggle") { poeSetAutoOn(!POE_AUTO_CFG.on); return; }
    if (kind === "sheet") { poeSetAutoSheet(!POE_ENG.sheetOpen); return; }
    if (kind === "close") { poeSetAutoSheet(false); return; }
    if (kind && kind.startsWith("cfg:")) {
      const k = kind.slice(4);
      if (Object.prototype.hasOwnProperty.call(POE_AUTO_CFG, k) && k !== "on") {
        POE_AUTO_CFG[k] = !POE_AUTO_CFG[k];
        poeSaveAutoCfg();
        poeAutoSyncDom();
      }
      return;
    }
    let r = null;
    if (kind === "full") {
      try { poeExecAutoEquip(); } catch (_e1) {}
      try { poeExecAutoSkills(); } catch (_e2) {}
      try { poeExecAutoTalents(); } catch (_e3) {}
      POE_AUTO_CFG = POE_AUTO.normalizeAutoCfg({ on: true, atk: true, skills: true, potion: true, loot: true, chase: true });
      poeSaveAutoCfg();
      poeAutoSyncDom();
      r = { msg: "一键全托管就绪：装备/技能/天赋已配齐，自动战斗已开启！想打更高伤害可手动专精同系技能吃共鸣。" };
    } else if (kind === "equip") {
      r = poeExecAutoEquip();
      try { buildSkillBar(); } catch (_e) {}
    } else if (kind === "skills") {
      r = poeExecAutoSkills();
    } else if (kind === "talents") {
      r = poeExecAutoTalents();
      if ($("buildPanel") && $("buildPanel").style.display === "block") { try { renderBuildPanel(); } catch (_e) {} }
    } else if (kind === "respec_talents") {
      try { resetTalentsBuild(player); } catch (_e) {}
      r = poeExecAutoTalents();
      if ($("buildPanel") && $("buildPanel").style.display === "block") { try { renderBuildPanel(); } catch (_e) {} }
    } else if (kind === "stats") {
      r = poeExecAutoStats();
    } else if (kind === "loot") {
      const n = poeMagnetLoot(13);
      r = { msg: n ? `已吸取附近 ${n} 件掉落物` : "附近没有可拾取的掉落（或装备背包已满）" };
    }
    poeAutoSyncDom();
    if (r && r.msg) poeAutoNotify(r.msg, false);
  } catch (_e) {
    poeAutoNotify("操作未完成，请稍后再试", true);
  }
}

/* ---------------- 自动战斗主循环 ---------------- */
function poeAutoCastBestSkill() {
  const wt = activeWeaponType();
  const near = [];
  for (const m of (monsters || [])) {
    if (!m || m.dead) continue;
    const d = dist(m, player);
    if (d <= 14.5) near.push({ m, d });
  }
  if (!near.length) return;
  near.sort((a, b) => a.d - b.d);
  const m0 = near[0];
  POE_ENG.moveSkillT = Math.max(0, (POE_ENG.moveSkillT || 0) - 0.13);

  let best = null; // { i, tx, ty, val }
  for (let i = 0; i < 8; i++) {
    const sl = player.slots[i];
    if (!sl || !sl.skill) continue;
    const sk = SKILL_MAP[sl.skill];
    if (!sk || (sk.tags && sk.tags.includes("aura"))) continue;
    if (player.cds[i] > 0) continue;
    if (!POE_DATA.canSkillUseWeapon(sk, wt)) continue;

    const spec = calcSkillSpec(i, { auto: true });
    if (!spec) continue;
    const isFreeTrigger = false;
    if (!isFreeTrigger && player.mp < spec.mpCost) continue;
    const tags = sk.tags || [];

    // 1) 狂暴增益：无 Buff 且周围有怪时优先开
    if (tags.includes("buff")) {
      if (player.buffT > 1.2 || m0.d > 9) continue;
      const val = 1e6 + spec.rawPerHit;
      if (!best || val > best.val) best = { i, tx: player.x, ty: player.y, val };
      continue;
    }

    // 2) 位移冲刺技：只在远处有怪需要拉近距离时朝怪方向冲，不乱闪
    if (tags.includes("move") || spec.isMove) {
      if (POE_ENG.moveSkillT <= 0 && m0.d >= 5.6 && m0.d <= 12 && player.mp >= spec.mpCost + 22) {
        const cr = spec.castRange || 6;
        const tx = m0.m.x, ty = m0.m.y;
        best = best && best.val > 2e5 ? best : { i, tx, ty, val: 18000, isMove: true };
      }
      continue;
    }

    // 3) 自我中心圆环类（旋风斩/冰霜新星/雷霆震击）：必须怪物已在圈内
    const isSelfNova = (sk.id === "whirlwind" || sk.id === "frostnova" || sk.id === "mace_slam" || (tags.includes("aoe") && !tags.includes("ground") && !tags.includes("proj") && !tags.includes("melee") && sk.id !== "cleave"));
    if (isSelfNova) {
      const rr = (spec.aoeR || sk.aoe || 2.8) * 0.88;
      let cnt = 0, sumHpVal = 0;
      for (const it of near) if (it.d <= rr + (it.m.r || 0.3)) { cnt++; sumHpVal += (it.m.hp || 30); }
      if (!cnt) continue;
      const val = spec.rawPerHit * (1 + (cnt - 1) * 0.85);
      if (!best || (!best.isMove && val > best.val)) best = { i, tx: player.x, ty: player.y, val };
      continue;
    }

    // 4) 影袭（闪现突袭至固定距离）：保证落点靠近目标
    if (sk.id === "shadow_strike") {
      const cr = spec.castRange || 4.5;
      for (const it of near) {
        const lo = Math.max(1.4, cr - (spec.aoeR || 1.8) * 0.7);
        const hi = cr + (spec.aoeR || 1.8) * 0.5;
        if (it.d >= lo && it.d <= hi) {
          const val = spec.rawPerHit * 1.25;
          if (!best || (!best.isMove && val > best.val)) best = { i, tx: it.m.x, ty: it.m.y, val };
        }
      }
      continue;
    }

    // 5) 投射/落点/近战方向技：射程内找最佳目标（地面 AOE 优先怪群中心）
    const cr = sk.tags.includes("melee") ? Math.max(2.2, spec.castRange || sk.range || 2.8) : Math.min(12.5, spec.castRange || sk.range || 10);
    for (const it of near) {
      if (it.d > cr) continue;
      let pack = 1;
      if (sk.tags.includes("aoe") || sk.tags.includes("ground")) {
        let c = 0;
        const pr = Math.max(1.6, spec.aoeR || 2.4);
        for (const jt of near) if (Math.hypot(jt.m.x - it.m.x, jt.m.y - it.m.y) <= pr) c++;
        pack = Math.min(4.2, 1 + (c - 1) * 0.75);
      }
      const pc = spec.projCount > 1 ? Math.min(2.1, 1 + (spec.projCount - 1) * 0.28) : 1;
      const val = spec.rawPerHit * pack * pc * (it.m.boss ? 1.5 : 1);
      if (!best || (!best.isMove && val > best.val)) best = { i, tx: it.m.x, ty: it.m.y, val };
    }
  }

  if (best) {
    const ok = castSlot(best.i, { auto: true, tx: best.tx, ty: best.ty });
    if (ok && best.isMove) POE_ENG.moveSkillT = 1.8;
  }
}

function poeAutoTick(dt) {
  if (!POE_AUTO_CFG || !POE_AUTO_CFG.on) return;
  if (typeof gameState === "undefined" || gameState !== "play" || !player || player.dead) return;
  if (anyBuildBlocking()) return;
  try { const cp = $("charPanel"); if (cp && cp.style.display === "block") return; } catch (_e) {}

  // 1) 保命喝药（不受手动移动宽限影响）
  if (POE_AUTO_CFG.potion) {
    try {
      const st = stats();
      if (st.maxhp > 0 && player.hp / st.maxhp < 0.45 && player.potions > 0 && player.potionCd <= 0) usePotion();
    } catch (_e) {}
  }

  // 2) 手动输入绝对优先：WASD / 摇杆 / 按住手动按键 → 立即清空自动目标与路径
  let manualNow = false;
  try { manualNow = !!keyboardMoveVec() || !!joyOn() || (typeof heldInputs !== "undefined" && heldInputs.size > 0); } catch (_e) {}
  if (manualNow) {
    player.target = null;
    player.path = [];
    POE_ENG.autoTarget = null;
    POE_ENG.manualGraceT = 0.85;
    return;
  }
  if (POE_ENG.manualGraceT > 0) {
    POE_ENG.manualGraceT = Math.max(0, POE_ENG.manualGraceT - dt);
    player.target = null;
    player.path = [];
    return;
  }

  // 3) 光环自动补开（只开不存在的，绝不把已开的关掉）
  POE_ENG.auraT -= dt;
  if (POE_AUTO_CFG.skills && POE_ENG.auraT <= 0) {
    POE_ENG.auraT = 5.0;
    try {
      for (let i = 0; i < 8; i++) {
        const sl = player.slots[i];
        if (!sl || !sl.skill || sl.on) continue;
        const sk = SKILL_MAP[sl.skill];
        if (sk && sk.tags && sk.tags.includes("aura") && POE_DATA.canSkillUseWeapon(sk, activeWeaponType())) { toggleAuraSlot(i); break; }
      }
    } catch (_e) {}
  }

  // 4) 扫描周围怪物
  let nearest = null, nearestD = 999, closeThreats = 0;
  for (const m of (monsters || [])) {
    if (!m || m.dead) continue;
    const d = dist(m, player);
    if (d < 7) closeThreats++;
    if (d < nearestD) { nearestD = d; nearest = m; }
  }

  // 5) 近处掉落直接轻磁吸（走路经过就顺手吸进包，满包装备不吸）
  POE_ENG.lootT -= dt;
  if (POE_AUTO_CFG.loot && POE_ENG.lootT <= 0) {
    POE_ENG.lootT = 0.45;
    poeMagnetLoot(closeThreats > 0 ? 2.4 : 4.2);
  }

  // 6) 追击与普攻目标（交给原生 player.target 追击/索敌节流）
  const engageR = 13;
  let chaseM = (nearest && nearestD <= engageR) ? nearest : null;
  // 若玩家自己点了某个怪（非自动设置的 target），优先尊重玩家点选的目标
  if (player.target && !player.target.dead && player.target !== POE_ENG.autoTarget) {
    const md = dist(player.target, player);
    if (md < 18) chaseM = player.target;
  }

  if (chaseM) {
    POE_ENG.lootT = Math.max(POE_ENG.lootT, 0.2);
    if (POE_AUTO_CFG.atk) {
      if (player.target !== chaseM) player.target = chaseM;
      POE_ENG.autoTarget = chaseM;
    } else {
      if (player.target === POE_ENG.autoTarget) player.target = null;
      POE_ENG.autoTarget = null;
      POE_ENG.pathT -= dt;
      const stopD = 4.0;
      if (nearestD > stopD && POE_ENG.pathT <= 0) {
        POE_ENG.pathT = 0.65;
        try { player.path = smoothPath(player.x, player.y, findPath(player.x, player.y, chaseM.x, chaseM.y)); } catch (_e) {}
      } else if (nearestD <= stopD) {
        player.path = [];
      }
    }
  } else {
    if (player.target === POE_ENG.autoTarget) player.target = null;
    POE_ENG.autoTarget = null;
    // 附近没有要打的怪时，自动走去拾取附近的高价值掉落（不自动下楼，把下层选择权留给玩家）
    if (POE_AUTO_CFG.loot) {
      POE_ENG.pathT -= dt;
      if (POE_ENG.pathT <= 0 && (!player.path || player.path.length < 2)) {
        POE_ENG.pathT = 0.8;
        let bestD = null, bestSc = -1;
        for (const d of (drops || [])) {
          if (!d || d.got) continue;
          const dd = dist(d, player);
          if (dd > 12 || dd < 1.1) continue;
          if (d.kind === "item" && player.inv.length >= POE_INV_MAX) continue;
          let sc = 20 - dd;
          if (d.kind === "gold") sc = 16 - dd * 1.5;
          else if (d.kind === "potion") sc = 28 - dd;
          else if (d.item) sc = (d.item.isGem ? 34 : 22 + (d.item.rar || 0) * 8) - dd;
          if (sc > bestSc) { bestSc = sc; bestD = d; }
        }
        if (bestD) {
          try { player.path = smoothPath(player.x, player.y, findPath(player.x, player.y, bestD.x, bestD.y)); } catch (_e) {}
        }
      }
    }
  }

  // 7) 自动释放技能（非光环、非 CoC 派生、显式传 auto:true 与怪物坐标）
  POE_ENG.castT -= dt;
  if (POE_AUTO_CFG.skills && POE_ENG.castT <= 0) {
    POE_ENG.castT = 0.13;
    try { poeAutoCastBestSkill(); } catch (_e) {}
  }
}

/* ---------------- 自动化与手动收益 HUD DOM / 样式 ---------------- */
const POE_HUD_CSS = `
#poeAutoDock{position:fixed;z-index:24;display:none;align-items:center;gap:6px;pointer-events:auto;user-select:none;-webkit-user-select:none}
#buildPanel .bpToast{position:absolute !important;top:50px;left:50%;transform:translateX(-50%);z-index:60;pointer-events:none;width:max-content;max-width:min(560px,90%);padding:7px 14px;border-radius:8px;border:1px solid rgba(210,165,85,.55);background:rgba(30,23,16,.95);color:#f6deb0;font-size:12.5px;line-height:1.35;box-shadow:0 8px 24px rgba(0,0,0,.55);white-space:normal;text-align:center}
#buildPanel .bpPage{position:absolute}
body:not(.is-title) #poeAutoDock{display:flex;top:auto;right:14px;bottom:14px}
#poeAutoDock button{touch-action:manipulation;cursor:pointer;font-family:"Microsoft YaHei","PingFang SC",sans-serif;font-weight:800;border-radius:10px;border:1px solid #6d5634;background:linear-gradient(180deg,#292015,#17120c);color:#d8c59a;box-shadow:0 4px 14px rgba(0,0,0,.55),inset 0 0 8px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;gap:5px}
#poeAutoToggle{height:34px;padding:0 12px;font-size:13px;letter-spacing:1px}
#poeAutoToggle .adot{width:7px;height:7px;border-radius:50%;background:#6d5d43;box-shadow:none}
#poeAutoToggle.on{background:linear-gradient(180deg,#6a4c1d,#3a280d);border-color:#f0c86a;color:#fff0c4;box-shadow:0 0 14px rgba(240,200,106,.45),inset 0 0 8px rgba(255,214,106,.25)}
#poeAutoToggle.on .adot{background:#ffe07a;box-shadow:0 0 6px #ffd24d}
#poeAutoGear{width:34px;height:34px;font-size:16px;color:#e8c878}
#poeAutoGear.open{border-color:#f0c86a;background:#3d2d12;color:#fff0c4}

#poeAutoSheet{position:fixed;z-index:45;width:min(310px,calc(100vw - 20px));max-height:58dvh;overflow-y:auto;touch-action:pan-y;box-sizing:border-box;padding:10px 11px 12px;border-radius:12px;background:linear-gradient(170deg,rgba(30,23,15,.97),rgba(15,11,8,.98));border:1px solid #b89552;box-shadow:0 0 0 2px rgba(12,9,6,.85),0 16px 44px rgba(0,0,0,.8);color:#e6d8b8;font:12px/1.45 "Microsoft YaHei","PingFang SC",sans-serif;display:none}
#poeAutoSheet.open{display:block}
.poeAsHead{display:flex;justify-content:space-between;align-items:center;margin-bottom:7px}
.poeAsTitle{font-size:14px;font-weight:800;color:#f2d48b;letter-spacing:1px}
.poeAsX{width:28px;height:28px;border-radius:8px;border:1px solid #7d6237;background:#241b10;color:#f0d48f;font-size:15px;cursor:pointer;touch-action:manipulation}
.poeAsInfo{padding:6px 8px;border-radius:8px;background:rgba(56,41,19,.55);border:1px solid rgba(200,160,82,.35);font-size:11px;line-height:1.55;color:#e3cf9f;margin-bottom:8px}
.poeAsGrid2{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px}
.poeAsChip{padding:7px 8px;border-radius:8px;border:1px solid #4e3f29;background:#1a140d;color:#cbb990;font-size:12px;font-weight:700;text-align:center;cursor:pointer;touch-action:manipulation}
.poeAsChip.on{background:linear-gradient(180deg,#5a4119,#32230c);border-color:#e8c16a;color:#ffe7ad;box-shadow:inset 0 0 8px rgba(232,193,106,.15)}
.poeAsSecT{font-size:11px;color:#b8a378;margin:4px 0 5px;font-weight:700}
.poeAsBtns{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.poeAsBtn{padding:8px 6px;border-radius:8px;border:1px solid #6d5836;background:linear-gradient(180deg,#2f2417,#1a130c);color:#f0d694;font-size:12px;font-weight:700;cursor:pointer;touch-action:manipulation;text-align:center}
.poeAsBtn.gold{background:linear-gradient(180deg,#6b4f1e,#36260e);border-color:#e8c16a;color:#fff1cc}
.poeAsFoot{margin-top:7px;font-size:10.5px;color:#a39272;line-height:1.5}

#poeAutoFloatToast{position:fixed;left:50%;top:84px;transform:translate(-50%,-8px);z-index:120;max-width:min(88vw,480px);padding:8px 14px;border-radius:10px;background:rgba(26,20,12,.95);border:1px solid #d8b468;color:#ffe7ad;font:600 12px/1.45 "Microsoft YaHei",sans-serif;box-shadow:0 8px 26px rgba(0,0,0,.7);opacity:0;pointer-events:none;transition:all .2s;text-align:center}
#poeAutoFloatToast.show{opacity:1;transform:translate(-50%,0)}
#poeAutoFloatToast.err{border-color:#b85a4a;color:#ffc4b4}

#skillBar .skill.resOn{box-shadow:0 0 0 2px rgba(255,208,92,.85),0 0 14px rgba(255,196,60,.45),inset 0 0 12px rgba(255,196,60,.25) !important}
#skillBar .skill.wMismatch{filter:saturate(.45) brightness(.72)}

/* ---------- 移动端 HUD 精简与统一暗金风（高优先级，顺序无关） ---------- */
body.lp-mobile div#playerPlate{display:flex !important;align-items:center !important;flex-wrap:nowrap !important;gap:6px !important;padding:3px 8px !important;border-radius:8px !important;background:rgba(24,18,12,.9) !important;border:1px solid rgba(200,164,92,.55) !important;box-shadow:0 3px 12px rgba(0,0,0,.5) !important;max-width:46vw !important;min-height:0 !important;height:26px !important;box-sizing:border-box !important;overflow:hidden !important;z-index:13}
body.lp-mobile div#playerPlate .nm{display:flex !important;align-items:center !important;font-size:11px !important;margin:0 !important;white-space:nowrap !important;overflow:hidden !important;max-width:46% !important}
body.lp-mobile div#playerPlate #pClassBadge{display:none !important}
body.lp-mobile div#playerPlate .lv{display:inline-block !important;font-size:10px !important;margin:0 !important;white-space:nowrap !important;overflow:hidden !important;text-overflow:ellipsis !important;max-width:34% !important}
body.lp-mobile div#playerPlate .lv.lvEs,body.lp-mobile div#playerPlate .lv:nth-of-type(3){display:none !important}
body.lp-mobile div#playerPlate .lv:nth-child(3){display:none !important}
body.lp-mobile div#playerPlate .gd{display:inline-block !important;font-size:10.5px !important;margin:0 0 0 auto !important;color:#f2d068 !important;white-space:nowrap !important;flex:0 0 auto !important}
body.lp-mobile div#playerPlate .gd,body.lp-mobile div#playerPlate #pGold{flex:0 0 auto}
body.lp-mobile #lpVitals{top:38px !important;left:8px !important;width:142px !important;z-index:12}
body.lp-mobile #lpVitals .bar{height:9px !important;border-radius:4px !important;margin-bottom:3px !important}
body.lp-mobile #lpVitals .bar span{font-size:8.5px !important;top:-1.5px !important}

body.lp-mobile #mapWrap #minimap{display:block !important}
body.lp-mobile #mapWrap #sysBtns{display:flex !important;flex-direction:row !important;flex-wrap:nowrap !important;align-items:center !important;justify-content:flex-end !important;gap:4px !important;width:max-content !important;margin-top:5px !important;margin-left:auto !important;margin-right:0 !important;padding:0 !important}
body.lp-mobile #mapWrap #sysBtns #btnChar{display:none !important}
body.lp-mobile #mapWrap #sysBtns .sysBtn{margin:0 !important;min-height:25px !important;height:25px !important;padding:0 7px !important;font-size:10.5px !important;line-height:1 !important;border-radius:6px !important;background:linear-gradient(180deg,#2c2115,#18120b) !important;border:1px solid rgba(200,164,92,.55) !important;color:#eed08c !important;box-shadow:0 2px 8px rgba(0,0,0,.45) !important;white-space:nowrap !important;flex:0 0 auto !important}
body.lp-mobile #mapWrap #sysBtns #lpBtnQuality{min-width:54px}
body.lp-mobile #log{background:rgba(18,14,10,.55) !important;border-radius:6px !important;padding:2px 6px !important;font-size:9.5px !important;line-height:1.35 !important;max-height:34px !important;max-width:38vw !important}

/* 自动胶囊定位：避开 8 个审计元素（竖屏在技能轮盘上方右侧、横屏在右侧按钮栏与药瓶之间） */
body.lp-mobile #poeAutoDock{right:10px;left:auto;top:auto;bottom:calc(188px + env(safe-area-inset-bottom))}
body.lp-mobile #poeAutoSheet{right:10px;left:auto;bottom:calc(230px + env(safe-area-inset-bottom));top:auto}
@media (orientation: portrait) and (max-width: 370px) {
  body.lp-mobile #poeAutoDock{bottom:calc(170px + env(safe-area-inset-bottom))}
  body.lp-mobile #poeAutoSheet{bottom:calc(212px + env(safe-area-inset-bottom))}
}
@media (orientation: landscape) {
  body.lp-mobile #poeAutoDock{right:16px;left:auto;top:136px;bottom:auto}
  body.lp-mobile #poeAutoSheet{right:14px;left:auto;top:178px;bottom:auto;max-height:calc(100dvh - 190px)}
}

/* ---------- 构筑面板 / 装备台 暗金铜铁统一风格覆盖 ---------- */
#buildPanel .bpHead{gap:8px !important;padding:10px 14px !important;border-bottom:1px solid #3d311f !important;background:linear-gradient(180deg,rgba(78,56,25,.32),rgba(20,16,11,.2)) !important;flex-wrap:nowrap !important}
#buildPanel .bpTitle{font-size:17px !important;letter-spacing:1px !important}
#buildPanel .bpSub{display:none !important}
#buildPanel .bpTabs{margin-left:6px !important;gap:5px !important}
#buildPanel .bpTab{padding:7px 12px !important;border-radius:7px !important;font-size:12.5px !important;background:#1c1610 !important;border:1px solid #4e3f29 !important;color:#cbb990 !important}
#buildPanel .bpTab.on{background:linear-gradient(180deg,#6b5024,#3b2b12) !important;border-color:#e8c16a !important;color:#fff0c8 !important}
#bpCloseBtn{background:#241b11 !important;border-color:#7a6136 !important;color:#f0d48f !important}
body.lp-mobile #buildPanel{width:calc(100vw - 10px) !important;height:90dvh !important;max-height:90dvh !important;border-radius:12px}
body.lp-mobile #buildPanel .bpHead{padding:8px 9px !important;gap:5px !important}
body.lp-mobile #buildPanel .bpTitle{font-size:15px !important}
body.lp-mobile #buildPanel .bpTab{padding:7px 8px !important;font-size:12px !important}
#buildPanel .bpBody{height:calc(100% - 54px) !important;padding:0 !important}
#buildPanel .bpPage{padding:10px 12px 18px !important;touch-action:pan-y}
body.lp-mobile #buildPanel .bpPage{touch-action:pan-y !important}
#buildPanel .bpBtn.blue{border-color:#8a7040 !important;background:linear-gradient(180deg,#302517,#1c150c) !important;color:#e8d098 !important}
#buildPanel .bpBtn.green{border-color:#5c8a62 !important;background:linear-gradient(180deg,#1e3522,#121e15) !important;color:#a8ecc0 !important}
#buildPanel .bpHint{background:rgba(34,26,16,.55);border:1px solid rgba(110,88,52,.3);border-radius:8px;padding:6px 9px;margin-bottom:8px;font-size:11.5px;color:#c7b690;line-height:1.55}
#buildTip{background:linear-gradient(165deg,rgba(26,20,13,.97),rgba(14,11,8,.98)) !important;border-color:#b89552 !important;color:#e8dcc4 !important}
#rebindOverlay .rbBox{background:linear-gradient(170deg,#211a11,#110d09) !important;border-color:#b89552 !important;color:#e6d8b8 !important}
#rebindOverlay .rbDesc{font-size:11.5px !important;line-height:1.55 !important;color:#c7b690 !important}

/* 键位页移动端紧凑 */
body.lp-mobile .bindRow{grid-template-columns:1fr !important;gap:5px !important;padding:8px 9px !important;margin-bottom:6px !important}
body.lp-mobile .bindActionSub{display:none !important}
body.lp-mobile .bindBtnGroup{display:flex !important;flex-wrap:nowrap !important;gap:4px !important}
body.lp-mobile .bindBtnGroup .bpBtn{flex:1 !important;padding:6px 4px !important;font-size:11px !important}
body.lp-mobile .schemeRow{display:grid !important;grid-template-columns:1fr !important;gap:6px !important}
body.lp-mobile .schemeRow .bpBtn{white-space:normal !important;font-size:11.5px !important}

/* 装备台配色与布局全面暗金化 */
#invPanel.panel{background:radial-gradient(ellipse at 50% 0%,#241b11 0%,#14100b 68%,#0b0907 100%) !important;border-color:#9c7c46 !important;color:#e6d8b8 !important}
#invPanel .poeHubWrap{max-height:90vh;overflow-y:auto;padding:12px 14px 16px;touch-action:pan-y}
.poeHubHead{display:flex;justify-content:space-between;align-items:center;gap:10px;padding-bottom:8px;margin-bottom:8px;border-bottom:1px solid #3d311f}
.poeHubHeadL{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.poeHubTitle{font-size:17px;font-weight:800;color:#f2d48b;letter-spacing:1px}
.poeGoldPill{background:#2a2110;border-color:#8a6f2a;color:#ffd86a}
.poePtPill{background:#1f2b1e;border-color:#6d8a52;color:#c8f0a0}
#invPanel .poeCloseX{background:#241b11 !important;border:1px solid #8a6f3a !important;color:#f2d48b !important;border-radius:50% !important;width:36px !important;height:36px !important;font-size:17px !important}
.poeHubMsg{padding:6px 10px;font-size:12px;border-radius:7px;margin-bottom:8px;background:#262815;border-color:#7d7a36;color:#ffe89a}
.poeHubMsg.err{background:#2a1512;border-color:#8a4034;color:#ffb0a0}
.poeHubGrid{display:grid;grid-template-columns:minmax(280px,1fr) minmax(290px,1.08fr) minmax(270px,1fr);gap:10px;align-items:start}
.poeCol{background:rgba(28,22,15,.78);border:1px solid #3d311f;border-radius:10px;padding:10px;box-sizing:border-box;min-width:0}
.poeColHead{display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:13px;font-weight:800;color:#f0d18a;margin-bottom:8px}
.poeColHead small{font-size:10.5px;color:#a49372;font-weight:400}
.poeWtBadge{font-size:11px;padding:1px 7px;border:1px solid;border-radius:999px;background:#1a140c}
.poeDoll{display:grid !important;grid-template-columns:repeat(4,1fr) !important;grid-template-rows:repeat(3,74px) !important;gap:6px !important}
.poeDollCell{position:relative;border:1px solid #4a3b25;border-radius:9px;background:linear-gradient(170deg,#1e170e,#120e09);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:4px 3px;box-sizing:border-box;min-width:0;min-height:0;overflow:hidden;cursor:pointer;transition:border-color .12s}
.poeDollCell:hover{border-color:#c8a45c}
.poeDollCell.sel{border-color:#e8c16a !important;box-shadow:0 0 0 2px rgba(232,193,106,.3),inset 0 0 12px rgba(232,193,106,.12) !important}
.poeDollCell.reqFail{border-color:#a84034 !important}
.poeDollCell .poeSlotPos{position:absolute;top:2px;left:5px;font-size:9.5px;color:#a89672}
.poeDollCell .poeCellIcoBox{display:flex;align-items:center;justify-content:center;margin-top:5px}
.poeDollCell .poeCellName{font-size:10px;color:#e2d2ae;margin-top:1px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.poeDollCell .poeCellSocks{margin-top:1px}
.poeDollCell .poeFailBadge{position:absolute;top:2px;right:2px;font-size:8px;background:#5a1414;color:#ffb0a0;border-radius:3px;padding:0 3px}
.poeDollCell.empty .poeCellName{color:#7d6e52}
.poeAvatarCell{background:radial-gradient(circle at 50% 42%,rgba(102,74,32,.32),rgba(20,15,10,.96) 78%) !important;border-color:#7d6338 !important;padding:2px 4px !important;cursor:pointer}
.poeAvatarImgBox{flex:1;min-height:0;width:100%;display:flex;align-items:center;justify-content:center;overflow:hidden}
.poeAvatarImg{height:100%;width:100%;object-fit:contain;display:block;filter:drop-shadow(0 4px 8px rgba(0,0,0,.7))}
.poeAvatarFallback{font-size:38px}
.poeAvatarCap{font-size:10.5px;color:#f0d48b;font-weight:700;white-space:nowrap;margin-top:1px}
.poeAutoMiniCell.autoOn{border-color:#e8c16a;background:linear-gradient(170deg,#3a2b10,#1e1608) !important}
.poeAutoMiniIco{font-size:22px;line-height:1.2}
.poeSockDots{display:inline-flex;gap:2px}
.poeSockDots i{width:6px !important;height:6px !important;border-radius:50%;display:inline-block;background:#0b0906;border:1px solid #6d5b3b}
.poeSockDots i.sd:not(.empty){border-color:rgba(255,255,255,.45)}
.poeSockDots i.sd.empty{background:#0b0906;border-color:#5c4d34}

.poeAttrStrip{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin-top:8px}
.poeAttrPill{display:flex;align-items:center;justify-content:center;gap:3px;padding:4px 2px;border-radius:7px;background:#1a140d;border:1px solid #3d311f;font-size:10.5px;color:#cbb990;flex-wrap:nowrap}
.poeAttrPill b{color:#f2d48b;font-size:11.5px}
.poeAttrPill .poePlusBtn{padding:0 5px;font-size:12px;line-height:16px;border-radius:4px;background:#2a3a1c;border-color:#6d8a52;color:#c8f0a0;cursor:pointer}
.poeQuickLine{margin-top:7px;font-size:10.5px;color:#b8a682;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

.poeBagTools{display:flex;flex-wrap:wrap;gap:4px}
.poeToolBtn{background:#211a11;border-color:#5a482d;color:#d8c59a;border-radius:6px;padding:3px 7px;font-size:11px;cursor:pointer}
.poeToolBtn.on{background:#3a2c12;border-color:#e8c16a;color:#ffe08a;font-weight:700}
.poeToolBtn.inline{margin-left:6px;padding:1px 6px;font-size:10px}
.poeBagGrid{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
.poeBagGrid .poeSlot{width:auto;height:auto;aspect-ratio:1/1;min-height:0;background:linear-gradient(170deg,#1e170e,#120e09);border:1px solid #3d311f;border-radius:8px;display:flex;align-items:center;justify-content:center;position:relative;cursor:pointer;padding:3px;box-sizing:border-box}
.poeBagGrid .poeSlot.sel{border-color:#e8c16a !important;box-shadow:0 0 0 2px rgba(232,193,106,.35),inset 0 0 12px rgba(232,193,106,.15) !important}
.poeBagGrid .poeSlot.empty{opacity:.35;border-style:dashed;cursor:default}
.poeGemCorner{position:absolute;left:3px;top:1px;font-size:9px;color:#e8c16a;font-weight:700}
.poeGemCorner.sup{color:#8ae8a8}
.poeBagSocketMini{position:absolute;bottom:2px;left:0;right:0;display:flex;justify-content:center;gap:2px}
.poeBagSocketMini i{width:5px;height:5px;border-radius:50%;background:#15100b;border:1px solid #6d5b3b;display:inline-block}
.poeBagSocketMini i.sk{background:#e8c16a;border-color:#e8c16a}
.poeBagSocketMini i.sp{background:#5be38a;border-color:#5be38a}
.poeBagReqDot{position:absolute;right:3px;top:3px;width:6px;height:6px;border-radius:50%;background:#e85a4a}
.poeBagFoot{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-top:7px;font-size:10.5px;color:#a49372}
.poeBagSellRow{display:flex;gap:4px}

.poeDetailCard{background:rgba(20,15,10,.92) !important;border:1px solid #4a3b25 !important;border-radius:10px;padding:10px}
.poeDetailEmpty{color:#b8a682;font-size:12px;line-height:1.8;padding:14px 4px;text-align:center}
.poeDetTitleRow{display:flex;gap:9px;align-items:center}
.poeDetIcon{width:48px;height:48px;border-radius:9px;background:#19130c;border:1px solid #4a3b25;display:flex;align-items:center;justify-content:center;flex:0 0 auto}
.poeDetName{font-size:14px;font-weight:800;line-height:1.3}
.poeDetSub{font-size:11px;color:#a49372;margin-top:2px}
.poeDetDesc{font-size:11.5px;color:#d8c9aa;line-height:1.55;margin-top:6px}
.poeGemInfoLine{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px;margin-top:8px;font-size:11.5px;color:#cbb990;padding:5px 8px;border-radius:7px;background:#1c1610;border:1px solid #3d311f}
.poeGemInfoLine .ok{color:#8ae8a8;font-weight:700}
.poeGemInfoLine .bad{color:#ff8a70;font-weight:700}
.poeReqBox{margin-top:8px;padding:5px 8px;border-radius:7px;font-size:11px;display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;line-height:1.5}
.poeReqBox.ok{background:#182215;border-color:#4a7a42;color:#b8ecc0}
.poeReqBox.bad{background:#291412;border-color:#8a4034;color:#ffb0a0}
.poeReqRight{margin-left:auto;color:#e8d098}
.poeReqMissing{font-size:11px;color:#ff8a70;margin-top:4px}
.poeAffList{margin-top:6px;font-size:11.5px;line-height:1.6;color:#d8c9a6}
.poeLegTxt{margin-top:5px;font-size:11px;color:#ffb86a;line-height:1.5;border-left:2px solid #c88a3a;padding-left:6px}
.poeBenchBox{margin-top:8px;padding:8px;border-radius:9px;background:#17120c;border:1px solid #3d311f}
.poeBenchTitle{font-size:12px;font-weight:800;color:#f0d18a;margin-bottom:4px;display:flex;justify-content:space-between;align-items:center}
.poeBenchTitle small{font-size:10.5px;color:#a49372;font-weight:400}
.poeSocketChain{margin:6px 0;display:flex;align-items:center;justify-content:center;gap:3px;padding:6px 4px;border-radius:8px;background:#120e09;border:1px solid #33291b;overflow-x:auto}
.poeSockNodeWrap{display:flex;flex-direction:column;align-items:center;gap:2px;min-width:38px;flex:0 0 auto}
.poeSocketCircle{width:34px;height:34px;border-radius:50%;background:#1a140d;border:2px solid #5c4a2e;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;color:#e6d8b8}
.poeSocketCircle.filled{background:#221b10}
.poeSocketCircle.sel{border-color:#ffd86a}
.poeSockNodeLb{font-size:9px;color:#b8a682;line-height:1.1;white-space:nowrap}
.poeSockBridge{flex:1 1 8px;min-width:6px;height:2px;background:repeating-linear-gradient(90deg,#7d6338 0 3px,transparent 3px 6px)}
.poeSockPlus{font-size:14px;color:#a89672}
.poeSockActionRow{display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-top:4px}
.poeGemPickList{display:flex;flex-wrap:wrap;gap:4px}
.poeGemChip{background:#241c11;border:1px solid #6d5634;color:#eed08c;border-radius:6px;padding:3px 7px;font-size:10.5px;cursor:pointer}
.poeGemChip.sup{background:#192618;border-color:#4e7a4e;color:#b8f0c8}
.poeEmbedGrid{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-top:4px}
.poeEmbedBtn{padding:5px 6px;border-radius:6px;font-size:10.5px;background:#211a11;border:1px solid #5a482d;color:#e6d4ab;cursor:pointer;text-align:left;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.poeEmbedBtn.good{background:#1b2c19;border-color:#5a9a5e;color:#c8f8d4}
.poeEmbedBtn small{font-size:9.5px;color:#b8a682;margin-left:3px}
.poeDetBtns{display:flex;gap:6px;flex-wrap:wrap;margin-top:9px}
.poeBtn{background:#241b11;border:1px solid #6d5634;color:#f0d694;border-radius:7px;padding:6px 11px;font-size:12px;cursor:pointer;font-weight:700}
.poeBtn.gold{background:linear-gradient(180deg,#5a4119,#2e210d);border-color:#c89f52;color:#ffe7ad}
.poeBtn.danger{background:#291613;border-color:#8a4a42;color:#ffab9c}
.poeBtn.sm{padding:4px 8px;font-size:11px}

/* ---------- 技能页两段式 ---------- */
.poeSkillTopBar{display:flex;align-items:center;flex-wrap:wrap;gap:5px;margin-bottom:6px}
.poeTopSpacer{flex:1}
.poeChip{display:inline-block;padding:2px 8px;border-radius:999px;font-size:10.5px;border:1px solid #5a482d;color:#d8c59a;background:#1c1610;white-space:nowrap}
.poeChip.gold{border-color:#c8a45c;color:#ffd86a;background:#2a210c}
.poeChip.green{border-color:#5a9a5e;color:#a8f0c0;background:#162815}
.poeChip.red{border-color:#b85a4a;color:#ffb0a0;background:#2a1414}
.poeChip.orange{border-color:#a87a2a;color:#ffcf80;background:#2a1e0c}
.poeChip.blue{border-color:#8a7040;color:#e8d098;background:#211a10}
.poeChipBtn{padding:3px 8px;border-radius:999px;font-size:10.5px;border:1px solid #5a482d;background:#1c1610;color:#cbb990;cursor:pointer}
.poeChipBtn.on{border-color:#e8c16a;color:#ffe08a;background:#332710}
.poeManualStrip{display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px 10px;padding:5px 9px;border-radius:8px;background:rgba(44,32,15,.65);border:1px solid rgba(200,164,92,.32);font-size:11px;color:#d8c59a;margin-bottom:6px}
.poeManualStrip .goldTxt{color:#ffd86a}
.poeResNow{font-weight:700}
.poeQuickRow{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}
.poeSlotGrid8{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:8px}
.poeMiniSlot{margin:0 !important;padding:5px 6px !important;border-radius:9px !important;flex-direction:column !important;gap:2px !important;background:linear-gradient(160deg,#241c12,#15100a) !important;border:1px solid #4a3b25 !important;min-height:88px;justify-content:flex-start !important}
.poeMiniSlot.sel{border-color:#e8c16a !important;background:linear-gradient(160deg,#3a2b12,#1d160b) !important;box-shadow:0 0 12px rgba(232,193,106,.2) !important}
.poeMiniSlot.wMismatch{border-color:#8a4034 !important}
.poeMsTop{width:100%;display:flex;justify-content:space-between;align-items:center;font-size:9.5px;color:#b8a682}
.poeMsIdx{color:#e8c16a;font-weight:800}
.poeMsKey{max-width:60px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.poeMsIcon{margin:1px 0}
.poeMsIcon .gemHex{width:26px !important;height:28px !important}
.poeEmptyIco{font-size:20px;color:#6d5d43}
.poeMsName{font-size:11.5px;font-weight:700;color:#f0dfc0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.poeMsSupRow{min-height:11px;display:flex;align-items:center;gap:3px;justify-content:center;font-size:9px}
.poeSupDotMini{width:7px;height:7px;border-radius:50%;background:#5be38a;border:1px solid #1e4229;display:inline-block}
.poeAuraMini{font-size:9px;color:#a89672}
.poeAuraMini.on{color:#ffd86a;font-weight:700}
.poeMsNoSup{color:#ff8a70;font-size:9px}

.poeSelBar{padding:7px 9px;border-radius:10px;background:rgba(26,20,13,.9);border:1px solid #4a3b25;margin-bottom:9px}
.poeSelLine{display:flex;align-items:center;flex-wrap:wrap;gap:5px;margin-bottom:5px}
.poeSelLine:last-of-type{margin-bottom:4px}
.poeSelTitle{font-size:12.5px;color:#ffe4a3;margin-right:2px}
.poeSelKeyLabel{font-size:11px;color:#cbb990;margin-left:auto}
.poeSupSockChip{padding:4px 8px;border-radius:7px;font-size:11px;border:1px solid #4a5c42;background:#172015;color:#a8d8b0;cursor:pointer}
.poeSupSockChip.sel{border-color:#e8c16a;background:#3a2c12;color:#ffe08a;box-shadow:0 0 0 1px rgba(232,193,106,.4)}
.poeSupSockChip:not(.filled){background:#1b150e;border-style:dashed;color:#b8a682}
.poeSelSpecLine{font-size:10.5px;color:#cbb990;line-height:1.45}
.poeSelSpecLine b{color:#ffe08a}

.poeLibBar{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:7px;border-bottom:1px solid #3d311f;padding-bottom:7px}
.poeLibTabs{display:flex;gap:5px}
.poeLibTab{padding:7px 12px;border-radius:8px;font-size:12px;font-weight:700;border:1px solid #4e3f29;background:#1c1610;color:#cbb990;cursor:pointer}
.poeLibTab.on{background:linear-gradient(180deg,#6b5024,#3b2b12);border-color:#e8c16a;color:#fff0c8}
.poeHelpBox{font-size:11px;line-height:1.6;color:#cbb990;background:#1d170e;border:1px solid #4a3b25;border-radius:8px;padding:7px 9px;margin-bottom:8px}
.poeGemPoolWrap{margin-bottom:8px}
.poeSkillGemGrid,.poeSupGemGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(165px,1fr));gap:6px}
.poeGemCard{display:flex !important;flex-direction:row !important;align-items:center !important;gap:7px !important;padding:6px 8px !important;border-radius:9px !important;background:linear-gradient(180deg,#1e170e,#140f0a) !important;border:1px solid #443722 !important;text-align:left !important;min-height:48px;box-sizing:border-box}
.poeGemCard:hover{border-color:#c8a45c !important}
.poeGemCard.on{border-color:#e8c16a !important;box-shadow:0 0 0 1px rgba(232,193,106,.3),inset 0 0 10px rgba(232,193,106,.1) !important}
.poeGemCard.dis{opacity:.52 !important}
.poeGemCard.wDim .poeGemCardTx .gName{color:#c8a898}
.poeGemCard .gemHex{width:28px !important;height:30px !important;flex:0 0 auto}
.poeGemCardTx{min-width:0;flex:1;line-height:1.3}
.poeGemCardTx .gName{font-size:12px !important;font-weight:700 !important;color:#f0dfc0 !important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:0 !important}
.poeGemCardTx .gTag{font-size:10px !important;color:#b8a682 !important;margin-top:3px !important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block}
.poeInSlotTag{font-size:9px;color:#ffd86a;font-weight:400;margin-left:3px}
.poeMiniWT{font-size:9.5px;color:#c8f0a0}
.poeMiniWT.bad{color:#ffb0a0}
.poeReasonTxt{color:#ff9a80}
.poeAdvBox{margin-top:4px;border:1px solid #3d311f;border-radius:8px;padding:6px 9px;background:rgba(24,19,12,.65);font-size:11.5px;color:#cbb990}
.poeAdvBox summary{cursor:pointer;color:#d8c59a;font-weight:700;outline:none;touch-action:manipulation}
.poeTargetRow{display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin-top:7px}
.poeOwnedSkillRow{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}
.poeOwnedSkillRow small{color:#a49372;margin-left:2px}

/* ---------- 职业/星盘页星盘优先紧凑化 ---------- */
.poeTalHead{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:6px}
.poeTalTitle{font-size:14px;font-weight:800;color:#f0d18a}
.poeTalTools{display:flex;flex-wrap:wrap;gap:5px;align-items:center;margin-bottom:7px}
body:not(.lp-mobile) .talentWrap{overflow:visible !important;max-height:none !important;border-color:#33291b !important;background:#0f0c08 !important}
body.lp-mobile .talentWrap{overflow:auto !important;border:1px solid #33291b !important;border-radius:10px;background:#0f0c08;max-height:50dvh !important;touch-action:pan-x pan-y !important;-webkit-overflow-scrolling:touch}
#talentSvg .tnode .hitC{fill:transparent;stroke:none;pointer-events:all}
.poeTalSelBox{margin:0 0 8px;padding:7px 9px;border-radius:9px;background:#221a0f;border:1px solid #7d6338;font-size:11.5px;color:#e6d4ab;line-height:1.5}
.poePresMiniGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px}
.poeClsMiniGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(235px,1fr));gap:7px}

/* 移动端星盘双指/横向滚动区域按钮确保 manipulation */
body.lp-mobile #talentSvg [data-tal]{touch-action:manipulation}

/* ---------- 移动端装备台重排：纸娃娃 → 详情镶嵌 → 背包（纵向单列，方格宽敞） ---------- */
@media (max-width: 1080px) {
  .poeHubGrid{grid-template-columns:minmax(260px,1fr) minmax(270px,1.1fr);gap:10px}
  .poeColDetail{grid-column:1 / -1}
}
body.lp-mobile #invPanel .poeHubWrap{max-height:calc(90dvh - 4px);padding:10px 9px 14px}
body.lp-mobile .poeHubGrid{display:flex !important;flex-direction:column !important;gap:10px}
body.lp-mobile .poeColEquip{order:1}
body.lp-mobile .poeColDetail{order:2}
body.lp-mobile .poeColBag{order:3}
body.lp-mobile .poeDoll{grid-template-rows:repeat(3,68px) !important;gap:6px !important}
body.lp-mobile .poeCol{padding:9px 8px}
body.lp-mobile .poeBagGrid{gap:6px}
body.lp-mobile .poeHubTitle{font-size:15px}
body.lp-mobile .poeSkillGemGrid,body.lp-mobile .poeSupGemGrid{grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}
body.lp-mobile .poeGemCard{padding:5px 6px !important;gap:5px !important;min-height:44px}
body.lp-mobile .poeGemCardTx .gName{font-size:11.5px !important}
body.lp-mobile .poeGemCardTx .gTag{font-size:9.5px !important}
body.lp-mobile .poeSlotGrid8{gap:5px}
body.lp-mobile .poeMiniSlot{min-height:84px;padding:4px 4px !important}
body.lp-mobile .poeMsName{font-size:10.5px}
body.lp-mobile .poeSelKeyLabel{margin-left:0}
body.lp-mobile .poeLibTab{padding:7px 9px;font-size:11.5px}
body.lp-mobile .poeTalentLayoutMobile{display:block !important}
body.lp-mobile .talentSide{margin-top:8px;font-size:11px !important;line-height:1.55 !important;padding:8px !important}
body.lp-mobile .poePresMiniGrid{grid-template-columns:repeat(2,minmax(0,1fr))}
body.lp-mobile .poeClsMiniGrid{grid-template-columns:1fr}
`;

function poeAutoSyncDom() {
  try {
    const dock = document.getElementById("poeAutoDock");
    const sheet = document.getElementById("poeAutoSheet");
    const tgl = document.getElementById("poeAutoToggle");
    const gr = document.getElementById("poeAutoGear");
    if (tgl) {
      tgl.classList.toggle("on", !!POE_AUTO_CFG.on);
      tgl.innerHTML = `<i class="adot"></i><span>${POE_AUTO_CFG.on ? "自动中" : "自动"}</span>`;
      tgl.title = POE_AUTO_CFG.on ? "自动战斗开启中：点击暂停（摇杆/手动按键可随时接管）" : "点击开启自动战斗";
    }
    if (gr) gr.classList.toggle("open", !!POE_ENG.sheetOpen);
    if (sheet) sheet.classList.toggle("open", !!POE_ENG.sheetOpen);
    if (sheet) {
      sheet.querySelectorAll("[data-cfgkey]").forEach(btn => {
        const k = btn.getAttribute("data-cfgkey");
        btn.classList.toggle("on", !!POE_AUTO_CFG[k]);
      });
      const info = sheet.querySelector("#poeAsInfo");
      if (info && (!POE_ENG.sheetOpen || POE_ENG.tickN % 4 === 0)) {
        const res = POE_AUTO.computeTagResonance(player, SKILL_MAP, SUPPORT_MAP, TALENT_MAP);
        info.innerHTML = `<b>手动加成</b>：手动释放 +18%伤/+5%暴<br><b style="color:${res.color}">${res.ico} 共鸣</b>：${res.tier ? `${esc2Html(res.bestName)}${res.tierLabel}（+${Math.round(res.dmg * 100)}%伤/+${Math.round(res.crit * 100)}%暴）` : `${esc2Html(res.bestName)}积累中`} <span style="color:#a8987a">${res.score}分</span>`;
      }
    }
  } catch (_e) {}
}
function esc2Html(x) { return String(x == null ? "" : x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

function poeBuildAutoDom() {
  try { poeLoadAutoCfg(); } catch (_e) {}
  if (!document.getElementById("poeHudPolishCss")) {
    const st = document.createElement("style");
    st.id = "poeHudPolishCss";
    st.textContent = POE_HUD_CSS;
    document.head.appendChild(st);
  }
  // 再次确保在 lpMobileCss 之后（同 specificity 时后加载优先）
  const st0 = document.getElementById("poeHudPolishCss");
  if (st0 && st0.parentNode && st0.parentNode.lastChild !== st0) st0.parentNode.appendChild(st0);

  if (!document.getElementById("poeAutoDock")) {
    const dock = document.createElement("div");
    dock.id = "poeAutoDock";
    dock.innerHTML = `<button type="button" id="poeAutoToggle" data-poe-auto="toggle"></button><button type="button" id="poeAutoGear" class="poeAutoGear" data-poe-auto="sheet" title="自动设置与一键助手">⚙</button>`;
    document.body.appendChild(dock);
  }
  if (!document.getElementById("poeAutoSheet")) {
    const sh = document.createElement("div");
    sh.id = "poeAutoSheet";
    sh.innerHTML = `
      <div class="poeAsHead"><span class="poeAsTitle">自动与一键助手</span><button type="button" class="poeAsX" data-poe-auto="close">✕</button></div>
      <div class="poeAsInfo" id="poeAsInfo"></div>
      <div class="poeAsSecT">自动战斗细项（总开关：右下「自动」按钮）</div>
      <div class="poeAsGrid2">
        <button type="button" class="poeAsChip" data-cfgkey="chase" data-poe-auto="cfg:chase">自动追击</button>
        <button type="button" class="poeAsChip" data-cfgkey="atk" data-poe-auto="cfg:atk">自动普攻</button>
        <button type="button" class="poeAsChip" data-cfgkey="skills" data-poe-auto="cfg:skills">自动放技能</button>
        <button type="button" class="poeAsChip" data-cfgkey="potion" data-poe-auto="cfg:potion">自动喝药</button>
        <button type="button" class="poeAsChip" data-cfgkey="loot" data-poe-auto="cfg:loot">自动拾取</button>
        <button type="button" class="poeAsChip" data-poe-auto="toggle">切换总开关</button>
      </div>
      <div class="poeAsSecT">一键构筑助手（也可在背包/技能页点对应按钮）</div>
      <div class="poeAsBtns">
        <button type="button" class="poeAsBtn gold" data-poe-auto="full" style="grid-column:1 / -1">⚡ 一键全托管（配装+配技+天赋+开自动）</button>
        <button type="button" class="poeAsBtn" data-poe-auto="equip">一键配装</button>
        <button type="button" class="poeAsBtn" data-poe-auto="skills">一键配技能</button>
        <button type="button" class="poeAsBtn" data-poe-auto="talents">一键点天赋</button>
        <button type="button" class="poeAsBtn" data-poe-auto="stats">一键加属性</button>
        <button type="button" class="poeAsBtn" data-poe-auto="loot">吸取附近掉落</button>
        <button type="button" class="poeAsBtn" data-poe-auto="respec_talents">洗点重配天赋</button>
      </div>
      <div class="poeAsFoot">手动优先：推摇杆、按 WASD 或按住技能键立即接管。自动不点 Keystone/功能性天赋、不配 CoC 机关、不自动进下一层；手动专精同标签技能吃「共鸣」与手动加成，伤害上限明显更高。</div>
    `;
    document.body.appendChild(sh);
  }
  poeAutoSyncDom();

  if (!POE_ENG._bound) {
    POE_ENG._bound = true;
    document.addEventListener("click", e => {
      try {
        const b = e.target && e.target.closest ? e.target.closest("[data-poe-auto]") : null;
        if (!b) return;
        e.preventDefault();
        e.stopPropagation();
        poeRunOneKey(b.dataset.poeAuto);
      } catch (_err) {}
    }, true);
    // 点面板/场景空白处且不在自动面板内时，收起自动设置浮层（不收起 dock）
    document.addEventListener("pointerdown", e => {
      if (!POE_ENG.sheetOpen) return;
      try {
        const t = e.target;
        if (t && t.closest && (t.closest("#poeAutoSheet") || t.closest("#poeAutoGear"))) return;
        if (t && t.closest && t.closest("#buildPanel, #invPanel")) return; // 面板内点按钮不收起
        poeSetAutoSheet(false);
      } catch (_e) {}
    }, true);
    setInterval(() => {
      try {
        POE_ENG.tickN++;
        if (POE_ENG.tickN < 30) { const st = document.getElementById("poeHudPolishCss"); if (st && st.parentNode && st.parentNode.lastElementChild !== st) st.parentNode.appendChild(st); }
        if (POE_AUTO_CFG.on || POE_ENG.sheetOpen || POE_ENG.tickN % 3 === 0) { poeAutoSyncDom(); poeAutoDecorateSkillBar(); }
        poeAutoCenterStarMapIfNeeded();
      } catch (_e) {}
    }, 260);
  }
}

// 轻量给技能栏标记当前吃共鸣的技能（不重建 DOM、不干扰移动端连发监听）
function poeAutoDecorateSkillBar() {
  if (typeof gameState === "undefined" || gameState !== "play" || !player) return;
  const bar = document.getElementById("skillBar");
  if (!bar || !bar.children || bar.children.length !== 9) return;
  const res = POE_AUTO.computeTagResonance(player, SKILL_MAP, SUPPORT_MAP, TALENT_MAP);
  for (let i = 0; i < 8; i++) {
    const el = bar.children[i];
    if (!el || !el.classList) continue;
    const sl = player.slots[i];
    const sk = sl && sl.skill ? SKILL_MAP[sl.skill] : null;
    const on = !!(res.tier > 0 && sk && POE_AUTO.skillMatchesResonance(sk.tags, res));
    if (el.classList.contains("resOn") !== on) el.classList.toggle("resOn", on);
  }
}

// 移动端打开星盘时自动横向定位到本职业出发点（不碰 scrollTop，避免影响测试与滚轮位置）
function poeAutoCenterStarMapIfNeeded() {
  try {
    if (!$("buildPanel") || $("buildPanel").style.display !== "block" || buildPanelTab !== "class") return;
    const key = player.cls + "|" + (document.body.classList.contains("lp-mobile") ? "m" : "d");
    if (POE_ENG._centeredKey === key) return;
    const wrap = document.querySelector("#bpPage_class .talentWrap");
    const tid = (POE_DATA.CLASS_START_TALENT && POE_DATA.CLASS_START_TALENT[player.cls]) || (typeof CLASS_START_TALENT !== "undefined" && CLASS_START_TALENT[player.cls]);
    const n = tid && TALENT_MAP[tid];
    if (wrap && n) {
      const svgEl = wrap.querySelector("svg");
      const svgW = svgEl ? svgEl.getBoundingClientRect().width : 680;
      const targetLeft = n.x * (svgW / 1060) - wrap.clientWidth / 2;
      if (document.body.classList.contains("lp-mobile")) wrap.scrollLeft = Math.max(0, targetLeft);
      POE_ENG._centeredKey = key;
    }
  } catch (_e) {}
}

function poeTalentEffBrief(n) {
  if (!n) return "";
  if (n.isStart) return "职业出发点（已自动点亮，向相邻星区延伸）";
  const L = { str: "力量", dex: "敏捷", vit: "体能", int: "智慧", physPct: "物理伤", elemPct: "元素伤", spellPct: "法术伤", allDmgPct: "全伤", critAdd: "暴击率", critMultAdd: "暴伤倍", asPct: "攻速", msPct: "移速", cdrPct: "冷却缩减", esPct: "护盾%", armorPct: "护甲%", hpPct: "生命%", mpFlat: "法力", lsAdd: "吸血%", projAdd: "额外投射", aoeAdd: "范围%", resEff: "抗保留", auraEff: "光环效果", minionDmg: "召唤伤", minionCap: "幽魂上限" };
  const arr = [];
  for (const k in (n.eff || {})) {
    if (!n.eff[k] || String(k).startsWith("ks_")) continue;
    if (L[k]) arr.push(`${L[k]} +${n.eff[k]}${k === "mpFlat" ? "" : (["str", "dex", "vit", "int", "lsAdd"].includes(k) ? (k === "lsAdd" ? "%" : "") : "%")}`);
  }
  let t = arr.slice(0, 4).join(" · ");
  if (n.keystone) t = "【Keystone 基石】 " + (t || "改变核心机制") + "（建议手动斟酌后点）";
  else if (n.fn) t = "【功能性机制】 " + (t ? t + " · " : "") + "提供特殊战斗机制";
  return t || "特殊机制节点";
}

// 紧凑版职业/天赋页：星盘优先、预设与职业卡片去长文、传奇试穿折叠收纳，保留所有测试 DOM 契约
function renderPoeClassPageCompact() {
  normalizeLight(player);
  const s = stats(), T = s.T;
  const clsCur = CLASSES[player.cls] || CLASSES.slayer;
  const lit = poeTalentLitCount(player);
  let h = (typeof toastBarHtml === "function") ? toastBarHtml() : "";

  // 1. 星盘天赋（置顶，手机上不用再翻过 12 张卡才看到星盘）
  h += `<div class="poeTalHead"><span class="poeTalTitle">✦ 共享星盘 <small style="font-size:11.5px;color:#cbb990;font-weight:400">可用 <b style="color:#ffd86a">${player.talentPoints || 0}</b> 点 · 已点亮 ${lit} 颗</small></span></div>`;
  h += `<div class="poeTalTools">
    <button type="button" class="bpBtn gold sm" data-poe-auto="talents">✦ 一键点天赋</button>
    <button type="button" class="bpBtn sm" data-poe-auto="respec_talents">重配天赋</button>
    <button type="button" class="bpBtn sm" data-poe-x="talzoom">缩放</button>
    <button type="button" class="bpBtn sm" data-act="giftal">+10点</button>
    <button type="button" class="bpBtn sm" data-act="resettal">重置星盘</button>
    <button type="button" class="bpBtn sm" data-act="respecstat">洗属性点</button>
    <button type="button" class="bpBtn sm" data-poe-auto="stats">一键加属性(${player.points || 0})</button>
  </div>`;

  const selId = POE_HUB.talSel;
  const selN = selId && TALENT_MAP[selId] ? TALENT_MAP[selId] : null;
  if (selN) {
    const isLit = POE_DATA.isTalentLit(selN.id, player) || (player.talents || []).includes(selN.id);
    const c = selN.isStart ? { ok: false, why: "出发点自动点亮" } : canAllocTalent(selN.id, player);
    h += `<div class="poeTalSelBox">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
        <b style="color:#ffe08a;font-size:13px">${esc2Html(selN.name)}</b>
        <div style="display:flex;gap:5px;align-items:center">
          ${isLit ? `<span style="color:#8ae8a8;font-size:11px">✓ 已点亮</span>` : `<button type="button" class="bpBtn gold sm" data-poe-x="talalloc" data-id="${selN.id}" ${c.ok ? '' : 'style="opacity:.45" disabled'}>${c.ok ? "点亮（消耗1点）" : "暂不可点"}</button>`}
          <button type="button" class="bpBtn sm" data-poe-x="talclose">收起</button>
        </div>
      </div>
      <div style="margin-top:3px;color:#ffd86a">${esc2Html(poeTalentEffBrief(selN))}</div>
      ${selN.desc ? `<div style="color:#cbb990;font-size:11px;margin-top:2px">${esc2Html(selN.desc).slice(0, 110)}</div>` : ""}
      ${(!isLit && !c.ok && c.why) ? `<div style="color:#ff9a80;font-size:10.5px;margin-top:2px">${esc2Html(c.why)}</div>` : ""}
    </div>`;
  } else {
    h += `<div class="bpHint" style="margin-bottom:6px">手机点星点先看详情再点「点亮」，桌面单击直接点亮。6 职业共享一张星网，沿相邻连线可跨区绕路点别的职业星点；Keystone 与「机」字功能性节点改变机制，建议手动搭配。</div>`;
  }

  const zWidths = ["100%", "680px", "980px"];
  const svgW = (document.body.classList.contains("lp-mobile") && (POE_HUB.talZoom || 0) % 3 === 0) ? "680px" : zWidths[(POE_HUB.talZoom || 0) % 3];
  h += `<div class="talentLayout"><div class="talentWrap"><div style="width:${svgW};min-width:${svgW};margin:0 auto">${renderTalentSvgHtml()}</div></div>`;
  h += `<div class="talentSide">
    <div style="font-weight:700;color:#f0d18a;margin-bottom:4px">${clsCur.ico} ${clsCur.name} · ${clsCur.spec}</div>
    <div>天赋四维：力+${T.str || 0} 敏+${T.dex || 0} 体+${T.vit || 0} 智+${T.int || 0}</div>
    <div>物理 +${T.physPct}% · 元素 +${T.elemPct}% · 法术 +${T.spellPct}%</div>
    <div>全伤 +${T.allDmgPct}% · 暴击 +${T.critAdd}% · 暴伤 +${T.critMultAdd.toFixed(2)}×</div>
    <div>额外投射 +${s.projCount} · 范围 +${T.aoeAdd}% · 冷却 ${s.cdr}%</div>
    <div>护盾上限 <span style="color:#8ae8ff">${s.es}</span> · 能量保留效率 ${s.resEff}%</div>
    <div style="margin-top:5px;border-top:1px solid #33291b;padding-top:5px">
      <span class="bpMiniNote">剩余属性点 ${player.points}：</span>
      ${["str", "dex", "vit", "int"].map(k => `<button type="button" class="bpBtn sm" data-addstat="${k}">${{ str: "力", dex: "敏", vit: "体", int: "智" }[k]}+1</button>`).join(" ")}
    </div>
  </div></div>`;

  // 2. 一键流派预设（6 张紧凑按钮卡，保留 6 个 [data-preset]）
  h += `<div class="bpSectionTitle" style="margin-top:12px">⚡ 一键流派预设 <span class="bpMiniNote">测试/参考构筑：包含技能、辅助、天赋与属性分配</span></div>`;
  h += `<div class="poePresMiniGrid">`;
  for (const pr of PRESET_BUILDS) {
    h += `<button type="button" class="bpBtn" data-preset="${pr.id}" title="${esc2Html(pr.desc)}" style="flex-direction:column;align-items:flex-start;padding:8px 10px;white-space:normal;text-align:left">
      <span style="font-weight:800;color:#ffe7ad">${pr.icon} ${esc2Html(pr.name)}</span>
      <small style="font-size:10px;color:#cbb990">${esc2Html((CLASSES[pr.cls] || {}).name || pr.cls)} · ${esc2Html(pr.tag || "")}</small>
    </button>`;
  }
  h += `</div>`;

  // 3. 职业基底与专精（6 个紧凑小卡）
  h += `<div class="bpSectionTitle">🧭 职业出发点切换 <span class="bpMiniNote">共享星盘不锁职业，换职业只改变出发点与基础被动</span></div>`;
  h += `<div class="poeClsMiniGrid">`;
  for (const k of Object.keys(CLASSES)) {
    const c = CLASSES[k];
    const cur = player.cls === k;
    h += `<div class="clsCard${cur ? " cur" : ""}" style="${cur ? "border-color:#e8c16a" : ""}">
      <div class="cHead" style="color:${c.color};font-weight:700;font-size:13px">${c.ico} ${c.name} · ${c.spec} ${cur ? `<small style="color:#ffd86a;font-size:10px">当前</small>` : ""}</div>
      <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:6px">
        <button type="button" class="bpBtn sm ${cur ? "" : "gold"}" data-cls="${k}" data-keep="0">${cur ? "套用本职业推荐" : "切换并配推荐"}</button>
        <button type="button" class="bpBtn sm" data-cls="${k}" data-keep="1">仅换基底被动</button>
      </div>
    </div>`;
  }
  h += `</div>`;

  // 4. 传奇试穿折叠收纳（DOM 完整保留 [data-legend]）
  h += `<details class="poeAdvBox" style="margin-top:10px"><summary>💎 传奇特效装备试穿（点开体验机制）</summary><div class="legTrialGrid" style="margin-top:8px">`;
  for (const L of LEGEND_EXTRAS) {
    h += `<div class="legTrialItem"><div style="display:flex;justify-content:space-between;align-items:center;gap:6px"><span class="ln">✦ ${esc2Html(L.name)}</span><button type="button" class="bpBtn sm gold" data-legend="${L.key}">穿上</button></div><div class="ld">${SLOTS[L.slot].name} · ${esc2Html(L.leg)}</div></div>`;
  }
  h += `</div></details>`;
  return h;
}
