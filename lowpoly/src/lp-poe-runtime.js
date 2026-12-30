/* =========================================================================
   星辉秘境 PoE 构筑运行时（本文件内容会被构建器原样注入主模块作用域）
   - 装备孔驱动技能（技能石 / 辅助石镶嵌进装备孔 → 学会技能 / 连携强化）
   - 共享星盘（6 职业出发点 + 跨区绕路）由 lp-poe-data.js 提供数据逻辑
   - 武器类型决定技能能否释放；装备有力量/敏捷/智慧属性需求
   - 吃鸡式装备台：左侧装备栏 + 右侧背包（由 lp-poe-ui.js 渲染）
   ========================================================================= */

const POE_HUB = {
  selWhere: "equip", selKey: "weapon", msg: "", msgErr: false, filter: "all",
  prefGemUid: 0, targetSockIdx: -1, sockIdxIdx: 0, targetEq: "auto", uiState: { targetEq: "auto" }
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
  if (player.inv.length >= POE_INV_MAX) { POE_HUB.msg = "背包已满"; POE_HUB.msgErr = true; return; }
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
  else if (act === "selBag") { POE_HUB.selWhere = "bag"; POE_HUB.selKey = +parts[1]; POE_HUB.sockIdxIdx = 0; }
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
    clsIco: cls.ico || "⚔️"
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
    player, s, SKILL_DEFS, SUPPORT_DEFS, SKILL_MAP, SUPPORT_MAP, SKILL_ICO_TAG,
    buildSelectedSlot, buildSupportSocket, inputsForAction, inputLabel, actionDisplayName,
    supDefAllowCheck, calcSkillSpec, stats, skillGemHtml, tagLabel: SKILL_ICO_TAG,
    currentWeaponType: activeWeaponType(),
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
    if (bi) bi.textContent = _mob ? "背包" : "背包 I";
    if (bb) bb.textContent = _mob ? "技能" : "技能 K";
  } catch (e) {}
  // 修复移动端技能图标字段（原先误用 .icon 导致永远是「技能」）
  try {
    if (typeof LP_MOBILE !== "undefined" && LP_MOBILE.api) {
      LP_MOBILE.api.skillIcon = (id) => (SKILL_MAP[id] && SKILL_MAP[id].ico) || "⚔️";
      LP_MOBILE.api.basicAttack = (pt) => poePlayerBasicAttack(null, pt);
    }
  } catch (e) {}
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
