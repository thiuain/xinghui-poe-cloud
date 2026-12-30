// 《星辉秘境》PoE 构筑规则核心数据（纯数据 / 纯函数，不访问 DOM、Three 或顶层 player）
// 覆盖：武器类型体系、装备属性需求（力/敏/智间接职业化）、装备孔位与宝石连携、
//       技能石/辅助石物品、武器类型技能需求、64 节点共享天赋星网（6 职业出发点 + 旅途点 + 功能性天赋）。

export const CLASS_RING_ORDER = ["templar", "witch", "assassin", "ranger", "slayer", "marauder"];
export const CLASS_START_TALENT = {
  templar: "st_templar",
  witch: "st_witch",
  assassin: "st_assassin",
  ranger: "st_ranger",
  slayer: "st_slayer",
  marauder: "st_marauder"
};

export const CLASS_START_INFO = {
  templar: { emblem: "圣", angle: -150, group: "star", color: "#ffe08a", label: "圣堂出发点",
    eff: { int: 10, esPct: 20 }, desc: "圣堂职业在共享星盘上的专属起点：智慧 +10，能量护盾上限 +20%。（本职业出生免费激活，0 消耗）" },
  witch: { emblem: "巫", angle: -90, group: "star", color: "#b48cff", label: "女巫出发点",
    eff: { int: 12, spellPct: 12 }, desc: "女巫职业在共享星盘上的专属起点：智慧 +12，法术伤害 +12%。（本职业出生免费激活，0 消耗）" },
  assassin: { emblem: "刺", angle: -30, group: "rune", color: "#6ad8ff", label: "刺客出发点",
    eff: { dex: 8, critAdd: 4, critMultAdd: 0.15 }, desc: "暗影刺客在共享星盘上的专属起点：敏捷 +8，暴击率 +4%，暴击伤害 +0.15 倍。（本职业出生免费激活，0 消耗）" },
  ranger: { emblem: "侠", angle: 30, group: "wind", color: "#5ce6b8", label: "游侠出发点",
    eff: { dex: 12, msPct: 6 }, desc: "游侠在共享星盘上的专属起点：敏捷 +12，移动速度 +6%。（本职业出生免费激活，0 消耗）" },
  slayer: { emblem: "决", angle: 90, group: "blade", color: "#ff8a5c", label: "决斗者出发点",
    eff: { physPct: 12, asPct: 8 }, desc: "决斗者在共享星盘上的专属起点：物理伤害 +12%，攻击速度 +8%。（本职业出生免费激活，0 消耗）" },
  marauder: { emblem: "蛮", angle: 150, group: "blade", color: "#ff5a4a", label: "野蛮人出发点",
    eff: { str: 14, hpPct: 6 }, desc: "野蛮人在共享星盘上的专属起点：力量 +14，最大生命 +6%。（本职业出生免费激活，0 消耗）" }
};

/* ---------------- 1. 武器类型体系 ---------------- */
export const WEAPON_TYPES = {
  sword:  { name: "剑",   full: "单手/双手剑", ico: "🗡️", color: "#9ad8ff" },
  axe:    { name: "斧",   full: "战斧",       ico: "🪓", color: "#ff8a5c" },
  mace:   { name: "锤",   full: "战锤/钝器",   ico: "🔨", color: "#f0c070" },
  bow:    { name: "弓",   full: "弓弩远程",    ico: "🏹", color: "#7ef0a8" },
  dagger: { name: "匕首", full: "匕首/双刃",   ico: "🔪", color: "#d8a8ff" },
  wand:   { name: "魔杖", full: "魔杖",        ico: "🪄", color: "#ffd86a" },
  staff:  { name: "法杖", full: "长法杖",      ico: "🔮", color: "#8ae8ff" }
};
export const WEAPON_TYPE_KEYS = Object.keys(WEAPON_TYPES);

export const POE_WEAPON_BASES = [
  { name: "锈蚀短剑", wtype: "sword" }, { name: "军用长剑", wtype: "sword" }, { name: "骑士重剑", wtype: "sword" }, { name: "符文之刃", wtype: "sword" },
  { name: "手斧", wtype: "axe" }, { name: "战斧", wtype: "axe" }, { name: "狂战巨斧", wtype: "axe" },
  { name: "钉头锤", wtype: "mace" }, { name: "圣堂战锤", wtype: "mace" }, { name: "双手重锤", wtype: "mace" },
  { name: "猎弓", wtype: "bow" }, { name: "逐风长弓", wtype: "bow" }, { name: "符文战弓", wtype: "bow" }, { name: "重弩", wtype: "bow" },
  { name: "铁匕首", wtype: "dagger" }, { name: "淬毒短匕", wtype: "dagger" }, { name: "暗影双刃", wtype: "dagger" },
  { name: "学徒魔杖", wtype: "wand" }, { name: "秘法魔杖", wtype: "wand" }, { name: "晶石魔杖", wtype: "wand" },
  { name: "橡木法杖", wtype: "staff" }, { name: "秘术长杖", wtype: "staff" }, { name: "古木咒杖", wtype: "staff" }
];

export function inferWeaponType(nameOrItem) {
  if (nameOrItem && typeof nameOrItem === "object" && nameOrItem.wtype && WEAPON_TYPES[nameOrItem.wtype]) return nameOrItem.wtype;
  const s = String(typeof nameOrItem === "string" ? nameOrItem : (nameOrItem && (nameOrItem.base || nameOrItem.name)) || "");
  if (/弓|弩/.test(s)) return "bow";
  if (/斧/.test(s)) return "axe";
  if (/锤|钝/.test(s)) return "mace";
  if (/魔杖/.test(s)) return "wand";
  if (/法杖|长杖|咒杖|木杖/.test(s)) return "staff";
  if (/匕|双刃|爪|拳刃/.test(s)) return "dagger";
  return "sword";
}

/* ---------------- 2. 技能武器需求与新增武器专属技能 ---------------- */
// ["any"] 表示不限制武器（法术、光环、增益）；列出的武器类型才允许释放（学习/镶嵌不受限！）
export const SKILL_WTYPES = {
  whirlwind: ["sword", "axe", "mace", "staff"],
  cleave: ["sword", "axe", "mace"],
  lacerate: ["sword", "dagger", "mace", "staff"],
  fireball: ["any"],
  icespear: ["any"],
  spark: ["any"],
  arc: ["any"],
  frostnova: ["any"],
  meteor: ["any"],
  caustic: ["any"],
  summon: ["any"],
  flamedash: ["any"],
  bloodrage: ["any"],
  aura_anger: ["any"],
  aura_haste: ["any"],
  aura_purity: ["any"]
};

export const NEW_SKILL_DEFS = [
  { id: "bow_barrage", name: "箭雨弹幕", ico: "🏹", color: "#8ef0a8", hex: 0x8ef0a8,
    wtypes: ["bow"], tags: ["attack", "proj", "bow", "phys"], mp: 9, cd: 0.7, dmgMul: 1.05, range: 14, aoe: 0, baseProj: 7,
    desc: "【弓专属】拉弓齐射扇形箭雨（天生 7 支箭矢！），可连多重投射、穿透、连锁。必须装备【弓】类武器才能释放。" },
  { id: "bow_snipe", name: "穿云狙击", ico: "🎯", color: "#c8ff8a", hex: 0xc8ff8a,
    wtypes: ["bow"], tags: ["attack", "proj", "bow", "phys"], mp: 14, cd: 1.5, dmgMul: 4.5, range: 19, aoe: 0, basePierce: 4, baseCritAdd: 8,
    desc: "【弓专属】蓄力射出超远距重箭，天生穿透 4 个敌人、暴击率 +8%、460% 物理倍率。必须装备【弓】类武器才能释放。" },
  { id: "shadow_strike", name: "影袭绝杀", ico: "🗡️", color: "#d8a8ff", hex: 0xd8a8ff,
    wtypes: ["dagger", "sword"], tags: ["melee", "attack", "aoe", "phys"], mp: 8, cd: 0.75, dmgMul: 3.1, range: 4.6, aoe: 1.8,
    desc: "【匕首/剑专属】化作暗影突进到目标身侧，对周围敌人斩出高暴击背刺（暴击率额外 +12%）。需装备【匕首】或【剑】。" },
  { id: "mace_slam", name: "雷霆震击", ico: "🔨", color: "#ffd070", hex: 0xffd070,
    wtypes: ["mace", "axe", "staff"], tags: ["melee", "attack", "aoe", "lightning"], mp: 12, cd: 1.05, dmgMul: 2.6, range: 3.4, aoe: 3.2,
    desc: "【锤/斧/法杖专属】猛击地面引发雷电震波，对周围敌人造成范围伤害并弹跳 2 道电弧。需装备【锤】【斧】或【法杖】。" }
];

export function skillWtypesOf(skOrId) {
  const id = typeof skOrId === "string" ? skOrId : (skOrId && skOrId.id);
  if (skOrId && typeof skOrId === "object" && Array.isArray(skOrId.wtypes)) return skOrId.wtypes;
  return SKILL_WTYPES[id] || ["any"];
}
export function skillWeaponLabel(skOrId) {
  const wt = skillWtypesOf(skOrId);
  if (!wt.length || wt.includes("any")) return "任意武器";
  return wt.map(w => (WEAPON_TYPES[w] ? WEAPON_TYPES[w].name : w)).join("/");
}
export function skillWeaponFullLabel(skOrId) {
  const wt = skillWtypesOf(skOrId);
  if (!wt.length || wt.includes("any")) return "任意武器（法术/光环不限武器）";
  return wt.map(w => (WEAPON_TYPES[w] ? WEAPON_TYPES[w].full : w)).join(" / ");
}
export function canSkillUseWeapon(skOrId, weaponType) {
  const wt = skillWtypesOf(skOrId);
  if (!wt.length || wt.includes("any")) return true;
  return !!weaponType && wt.includes(weaponType);
}

/* ---------------- 3. 装备孔位、属性需求与词缀类型 ---------------- */
export const ARMOR_ARCH_INFO = {
  str: { label: "力量护甲", color: "#ff7a5c", sub: "力量向防御，偏生命与护甲" },
  dex: { label: "敏捷护甲", color: "#5ce6b8", sub: "敏捷向护甲，偏闪避与攻速" },
  int: { label: "智慧护甲", color: "#8ab8ff", sub: "智慧向护甲，偏护盾与法术" },
  sd:  { label: "力敏混甲", color: "#ffc878", sub: "力量+敏捷混合需求" },
  di:  { label: "敏智混甲", color: "#8ef0e0", sub: "敏捷+智慧混合需求" },
  si:  { label: "力智混甲", color: "#e898ff", sub: "力量+智慧混合需求" },
  none:{ label: "通用饰品", color: "#d8c8a8", sub: "无属性门槛，全职业通用" }
};

export function rollArmorArch(slot, rnd = Math.random()) {
  if (slot === "ring" || slot === "amulet") return "none";
  const r = rnd;
  if (r < 0.28) return "str";
  if (r < 0.56) return "dex";
  if (r < 0.84) return "int";
  if (r < 0.90) return "sd";
  if (r < 0.96) return "di";
  return "si";
}

// 由装备部位、武器类别、护甲流派、ilvl、稀有度计算属性需求（戒指/护符无属性需求）
export function computeItemReq(it) {
  if (!it || it.isGem) return {};
  const slot = it.slot;
  if (slot === "ring" || slot === "amulet") return {};
  const ilvl = Math.max(1, it.ilvl || 1);
  const rar = it.rar || 0;
  const tier = 9 + ilvl * 2.5 + (rar >= 2 ? 3 : 0);
  const R1 = v => Math.max(1, Math.round(v));
  if (slot === "weapon") {
    const wt = it.wtype || inferWeaponType(it);
    switch (wt) {
      case "sword": return { str: R1(tier * 0.78), dex: R1(tier * 0.62) };
      case "axe": return { str: R1(tier * 1.06) };
      case "mace": return { str: R1(tier * 1.0) };
      case "bow": return { dex: R1(tier * 1.05) };
      case "dagger": return { dex: R1(tier * 0.92) };
      case "wand": return { int: R1(tier * 1.0) };
      case "staff": return { int: R1(tier * 0.95), str: R1(tier * 0.3) };
      default: return { str: R1(tier * 0.8) };
    }
  }
  const arch = it.arch || "str";
  switch (arch) {
    case "str": return { str: R1(tier) };
    case "dex": return { dex: R1(tier) };
    case "int": return { int: R1(tier) };
    case "sd": return { str: R1(tier * 0.72), dex: R1(tier * 0.72) };
    case "di": return { dex: R1(tier * 0.72), int: R1(tier * 0.72) };
    case "si": return { str: R1(tier * 0.72), int: R1(tier * 0.72) };
    default: return {};
  }
}

export function isItemReqMet(it, attrs) {
  if (!it || !it.req) return true;
  const a = attrs || {};
  if (it.req.str && (a.str || 0) < it.req.str) return false;
  if (it.req.dex && (a.dex || 0) < it.req.dex) return false;
  if (it.req.int && (a.int || 0) < it.req.int) return false;
  return true;
}

export function itemReqText(it) {
  if (!it || !it.req || (!it.req.str && !it.req.dex && !it.req.int)) return "无属性需求";
  const parts = [];
  if (it.req.str) parts.push(`力量 ${it.req.str}`);
  if (it.req.dex) parts.push(`敏捷 ${it.req.dex}`);
  if (it.req.int) parts.push(`智慧 ${it.req.int}`);
  return parts.join(" · ");
}

export function itemReqMissingText(it, attrs) {
  if (isItemReqMet(it, attrs)) return "";
  const a = attrs || {}, parts = [];
  if (it.req.str && (a.str || 0) < it.req.str) parts.push(`力量不足（需 ${it.req.str}，当前 ${Math.floor(a.str || 0)}）`);
  if (it.req.dex && (a.dex || 0) < it.req.dex) parts.push(`敏捷不足（需 ${it.req.dex}，当前 ${Math.floor(a.dex || 0)}）`);
  if (it.req.int && (a.int || 0) < it.req.int) parts.push(`智慧不足（需 ${it.req.int}，当前 ${Math.floor(a.int || 0)}）`);
  return parts.join("；");
}

export function itemArchLabel(it) {
  if (!it) return "";
  if (it.slot === "weapon") return (WEAPON_TYPES[it.wtype || inferWeaponType(it)] || WEAPON_TYPES.sword).full;
  const info = ARMOR_ARCH_INFO[it.arch || "str"] || ARMOR_ARCH_INFO.str;
  if (it.slot === "ring" || it.slot === "amulet") return info.label;
  return info.label;
}

export function defaultMaxSockets(slot) {
  if (slot === "weapon" || slot === "chest") return 4;
  if (slot === "ring" || slot === "amulet") return 2;
  return 3;
}

// 有些装备有孔（0~4 个）、有些装备天生无孔（0 孔）
export function rollSocketsFor(slot, rar = 0, rnd = Math.random) {
  const maxSockets = defaultMaxSockets(slot);
  let count = 0;
  const r = rnd();
  if (slot === "weapon" || slot === "chest") {
    if (r < 0.14) count = 0; else if (r < 0.44) count = 1; else if (r < 0.80) count = 2; else count = 3;
    if (rar === 2 && count < 1) count = 1;
    if (rar >= 3 && count < 2) count = 2;
  } else if (slot === "ring" || slot === "amulet") {
    count = r < 0.68 ? 0 : (r < 0.93 ? 1 : 2);
    if (rar >= 3 && count < 1) count = 1;
  } else {
    if (r < 0.30) count = 0; else if (r < 0.72) count = 1; else count = 2;
    if (rar >= 2 && count < 1) count = 1;
    if (rar >= 3 && count < 2) count = 2;
  }
  count = Math.min(maxSockets, count);
  return { maxSockets, socketCount: count, sockets: new Array(count).fill(null) };
}

export function normalizeItemSockets(it, deps) {
  if (!it || it.isGem) return it;
  if (typeof it.maxSockets !== "number" || it.maxSockets < 1) it.maxSockets = defaultMaxSockets(it.slot);
  if (!Array.isArray(it.sockets)) {
    const rolled = rollSocketsFor(it.slot, it.rar || 0);
    it.sockets = rolled.sockets;
  }
  // 裁剪/补齐到 maxSockets 范围
  if (it.sockets.length > it.maxSockets) it.sockets = it.sockets.slice(0, it.maxSockets);
  const wantCount = Math.min(it.maxSockets, Math.max(it.sockets.length, it.socketCount || 0));
  while (it.sockets.length < wantCount) it.sockets.push(null);
  it.socketCount = it.sockets.length;
  for (let i = 0; i < it.sockets.length; i++) {
    const g = it.sockets[i];
    if (!g) { it.sockets[i] = null; continue; }
    if (g.gemKind === "skill" && (!deps || !deps.SKILL_MAP || deps.SKILL_MAP[g.skillId])) continue;
    if (g.gemKind === "sup" && (!deps || !deps.SUPPORT_MAP || deps.SUPPORT_MAP[g.supId])) continue;
    it.sockets[i] = null;
  }
  return it;
}

// 同一件装备上的辅助石按「兼容性 + 就近平衡」连携给同装备主动石（每颗主动石最多 2 颗辅助）
export function collectItemSocketGroups(it, deps) {
  normalizeItemSockets(it, deps);
  const skSlots = [];
  const supItems = [];
  it.sockets.forEach((g, idx) => {
    if (!g) return;
    if (g.gemKind === "skill" && deps.SKILL_MAP[g.skillId]) skSlots.push({ skillId: g.skillId, socketIdx: idx });
    else if (g.gemKind === "sup" && deps.SUPPORT_MAP[g.supId]) supItems.push({ supId: g.supId, socketIdx: idx });
  });
  const supLists = skSlots.map(() => []);
  // 已镶嵌的同种辅助在同一主动技能上不重复（各取最高，不叠同名）
  for (const s of supItems) {
    let bestJ = -1, bestScore = 1e9;
    for (let j = 0; j < skSlots.length; j++) {
      if (supLists[j].length >= 2 || supLists[j].includes(s.supId)) continue;
      const skObj = deps.SKILL_MAP[skSlots[j].skillId];
      if (deps.canSupport(deps.SUPPORT_MAP[s.supId], skObj, supLists[j]) !== true) continue;
      const score = supLists[j].length * 10 + Math.abs(j - skSlots.findIndex(x => x.socketIdx <= s.socketIdx)) + Math.abs(skSlots[j].socketIdx - s.socketIdx) * 0.6;
      if (score < bestScore) { bestScore = score; bestJ = j; }
    }
    if (bestJ >= 0) supLists[bestJ].push(s.supId);
  }
  return skSlots.map((s, j) => ({
    skill: s.skillId,
    sup: [supLists[j][0] || null, supLists[j][1] || null],
    socketIdx: s.socketIdx
  }));
}

export function computeSocketGemSig(p, deps) {
  const parts = [];
  for (const k of ["weapon", "chest", "helm", "gloves", "boots", "ring", "amulet"]) {
    const it = p && p.equip ? p.equip[k] : null;
    if (!it) { parts.push(k + ":-"); continue; }
    normalizeItemSockets(it, deps);
    parts.push(k + ":" + it.sockets.map(g => !g ? "_" : (g.gemKind === "skill" ? "S" + g.skillId : "U" + g.supId)).join("."));
  }
  return parts.join("|");
}

export function hasSocketedGemsOnEquipped(p, deps) {
  if (!p || !p.equip) return false;
  for (const k in p.equip) {
    const it = p.equip[k];
    if (it && Array.isArray(it.sockets) && it.sockets.some(g => !!g)) return true;
  }
  return false;
}

// 收集当前已穿戴（且属性需求达标）装备上镶嵌的所有主动技能组
export function collectEquippedSocketGroups(p, attrs, deps) {
  const order = ["weapon", "chest", "helm", "gloves", "boots", "ring", "amulet"];
  const out = [];
  for (const k of order) {
    const it = p.equip ? p.equip[k] : null;
    if (!it || it.isGem || !isItemReqMet(it, attrs)) continue;
    const groups = collectItemSocketGroups(it, deps);
    for (const g of groups) out.push(Object.assign({ equipKey: k, itemUid: it.uid, itemName: it.name }, g));
  }
  return out;
}

/* ---------------- 4. 技能石与辅助石物品 ---------------- */
export function makeSkillGemItem(skillId, uid, ilvl = 1, SKILL_MAP) {
  const sk = SKILL_MAP[skillId];
  const name = (sk ? sk.name : skillId) + " 技能石";
  return {
    uid, isGem: true, gemKind: "skill", skillId, slot: "gem", rar: 1, ilvl,
    name, base: name, aff: [], gold: 32, iconColor: sk ? sk.color : "#6ad8ff", wtypes: skillWtypesOf(skillId)
  };
}

export function makeSupportGemItem(supId, uid, ilvl = 1, SUPPORT_MAP) {
  const sp = SUPPORT_MAP[supId];
  const name = (sp ? sp.name : supId) + " 辅助石";
  return {
    uid, isGem: true, gemKind: "sup", supId, slot: "gem", rar: 2, ilvl,
    name, base: name, aff: [], gold: 48, iconColor: sp ? sp.color : "#5be38a"
  };
}

export function gemItemToSocketEntry(gemItem) {
  if (!gemItem || !gemItem.isGem) return null;
  if (gemItem.gemKind === "skill") return { gemKind: "skill", skillId: gemItem.skillId };
  if (gemItem.gemKind === "sup") return { gemKind: "sup", supId: gemItem.supId };
  return null;
}

export function socketEntryToGemItem(entry, uid, ilvl = 1, SKILL_MAP, SUPPORT_MAP) {
  if (!entry) return null;
  if (entry.gemKind === "skill") return makeSkillGemItem(entry.skillId, uid, ilvl, SKILL_MAP);
  return makeSupportGemItem(entry.supId, uid, ilvl, SUPPORT_MAP);
}

export function finalizeGeneratedItem(it, deps, rnd = Math.random) {
  if (!it || it.isGem) return it;
  if (it.slot === "weapon") {
    if (!it.wtype || !WEAPON_TYPES[it.wtype]) it.wtype = inferWeaponType(it.base || it.name);
  } else if (!it.arch) {
    it.arch = rollArmorArch(it.slot, rnd);
  }
  if (!Array.isArray(it.sockets)) {
    const rolled = rollSocketsFor(it.slot, it.rar || 0, rnd);
    it.maxSockets = rolled.maxSockets;
    it.socketCount = rolled.socketCount;
    it.sockets = rolled.sockets;
  }
  normalizeItemSockets(it, deps);
  if (!it.req) it.req = computeItemReq(it);
  return it;
}

/* ---------------- 5. 64 节点共享星盘构建（六边形星网：6 出发点 + 32 原星点 + 14 旅途点 + 12 功能性点） ---------------- */
// 12 个功能性天赋：不只是数值，而是真实改变战斗机制（由构建器接入对应战斗钩子）
export const FUNCTIONAL_TALENT_DEFS = [
  { id: "fn_pierce", name: "贯穿箭意", group: "wind", fn: true, cat: "fn",
    eff: { fnPierce: 1 }, r: 214, deg: 52,
    desc: "【功能性机制】所有投射物技能额外穿透 +1 名敌人（与穿透辅助石叠加）。弓、电光斩、烈焰弹、冰棱全部受益。" },
  { id: "fn_chain", name: "雷霆共鸣", group: "star", fn: true, cat: "fn",
    eff: { fnChain: 1 }, r: 232, deg: -14,
    desc: "【功能性机制】你的闪电技能跳跃次数 +1、投射物技能连锁次数 +1（电弧、电火花、电光斩均生效）。" },
  { id: "fn_atk_arc", name: "电刃附体", group: "wind", fn: true, cat: "fn",
    eff: { fnAtkArc: 1 }, r: 196, deg: 66,
    desc: "【功能性机制】普通攻击命中敌人时，有 35% 概率释放一道弹跳 3 次的连锁闪电（无需镶嵌主动技能也能触发）。" },
  { id: "fn_kill_nova", name: "霜寒爆裂", group: "star", fn: true, cat: "fn",
    eff: { fnKillNova: 1 }, r: 210, deg: -104,
    desc: "【功能性机制】击杀敌人时在其尸体处爆发冰环，对周围 2.6 格敌人造成冰霜伤害并减速（每次击杀只触发一层，防止无限连锁）。" },
  { id: "fn_es_steady", name: "静滞护盾", group: "star", fn: true, cat: "fn",
    eff: { fnEsSteady: 1 }, r: 192, deg: -132,
    desc: "【功能性机制】能量护盾充能不再因受到伤害而中断！挨打时护盾依然持续回复，护盾流终极质变点。" },
  { id: "fn_block", name: "圣光格挡", group: "rune", fn: true, cat: "fn",
    eff: { fnBlock: 1 }, r: 226, deg: 178,
    desc: "【功能性机制】获得圣光护盾充能：每 4 秒积蓄 1 次格挡（开局即有 1 次），完全抵消下一次受到的全部伤害。" },
  { id: "fn_thorns_shock", name: "闪电荆棘", group: "rune", fn: true, cat: "fn",
    eff: { fnThorns: 1 }, r: 194, deg: 160,
    desc: "【功能性机制】受到敌人攻击时立即向周围释放电弧反击（弹跳 3 次，内置冷却 0.8 秒）。" },
  { id: "fn_crit_minion", name: "亡者契约", group: "rune", fn: true, cat: "fn",
    eff: { fnCritMinion: 1 }, r: 254, deg: 166,
    desc: "【功能性机制】暴击击杀敌人时必定在原地召唤 1 只幽魂卫士协助作战（内置 1.2 秒冷却，无需点召唤技能石）。" },
  { id: "fn_move_fire", name: "烈焰足迹", group: "blade", fn: true, cat: "fn",
    eff: { fnMoveFire: 1 }, r: 226, deg: 76,
    desc: "【功能性机制】奔跑移动时身后不断留下燃烧的火径，灼烧追击你的敌人（持续 1.8 秒的火焰地面）。" },
  { id: "fn_stationary", name: "阵地大师", group: "blade", fn: true, cat: "fn",
    eff: { fnStationary: 1 }, r: 240, deg: 102,
    desc: "【功能性机制】原地站立不动 0.45 秒后进入「蓄势」状态：所有伤害 +25%、护甲 +30%，移动后效果立即消失。" },
  { id: "fn_spell_echo_passive", name: "咒法共鸣", group: "star", fn: true, cat: "fn",
    eff: { fnPassiveEcho: 1 }, r: 264, deg: -72,
    desc: "【功能性机制】你手动施放的法术有 22% 概率在 0.15 秒后免费回响再释放一次（与回响辅助石效果可叠加）。" },
  { id: "fn_lowlife_rage", name: "背水血怒", group: "blade", fn: true, cat: "fn",
    eff: { fnLowlifeRage: 1 }, r: 236, deg: -162,
    desc: "【功能性机制】生命低于 40% 时触发濒死狂暴：移动速度 +30%、暴击率 +15%，且每秒回复 1.5% 最大生命。" }
];

export function setupSharedStarMap(TALENT_NODES) {
  if (!Array.isArray(TALENT_NODES) || !TALENT_NODES.length) return null;
  if (TALENT_NODES.__poeStarBuilt) return TALENT_NODES;
  const MAP = {};
  for (const n of TALENT_NODES) {
    MAP[n.id] = n;
    n.req = [];
    n.links = [];
    n.cat = n.cat || "legacy";
  }
  const CX = 530, CY = 380;
  const polar = (r, deg) => {
    const a = deg * Math.PI / 180;
    return { x: Math.round(CX + r * Math.cos(a)), y: Math.round(CY + r * Math.sin(a)) };
  };

  // A. 6 个职业出发点（外圈 6 角，0 消耗自动激活本职业出发点）
  for (const cid of CLASS_RING_ORDER) {
    const info = CLASS_START_INFO[cid], p = polar(292, info.angle);
    const node = {
      id: CLASS_START_TALENT[cid], name: info.label, group: info.group, cat: "start", isStart: true, isMajor: true, clsId: cid,
      emblem: info.emblem, clsColor: info.color, x: p.x, y: p.y, req: [], links: [], eff: Object.assign({}, info.eff), desc: info.desc
    };
    TALENT_NODES.push(node); MAP[node.id] = node;
  }

  // B. 6 个内圈旅途枢纽 m_<cls>（r=128，六边形内环）+ 8 个旅途走廊小点（共 14 个旅途点）
  const innerIds = {};
  for (const cid of CLASS_RING_ORDER) {
    const info = CLASS_START_INFO[cid], p = polar(128, info.angle);
    const id = "m_" + cid;
    innerIds[cid] = id;
    const eff = cid === "templar" ? { str: 6, int: 6 } : cid === "witch" ? { int: 10, mpFlat: 12 } :
      cid === "assassin" ? { dex: 6, critAdd: 2 } : cid === "ranger" ? { dex: 10, msPct: 3 } :
      cid === "slayer" ? { str: 6, physPct: 6 } : { str: 10, vit: 6 };
    const descMap = {
      templar: "力量 +6，智慧 +6（内环旅途点）", witch: "智慧 +10，最大法力 +12（内环旅途点）",
      assassin: "敏捷 +6，暴击率 +2%（内环旅途点）", ranger: "敏捷 +10，移速 +3%（内环旅途点）",
      slayer: "力量 +6，物理伤害 +6%（内环旅途点）", marauder: "力量 +10，体能 +6（内环旅途点）"
    };
    const node = { id, name: info.label.slice(0, 2) + "旅途", group: info.group, cat: "travel", x: p.x, y: p.y, req: [nodeStartId(cid)], links: [], eff, desc: descMap[cid] };
    TALENT_NODES.push(node); MAP[id] = node;
  }
  function nodeStartId(cid) { return CLASS_START_TALENT[cid]; }

  // C. 4 个传统星群按四个对分扇区排布（内部保留原有 req 依赖关系，外接星网 links 由下方统一定义）
  const clusterSpecs = [
    { prefix: "s", ks: "ks", angle: -120, Rc: 208, entryLinks: ["st_templar", "st_witch"], label: "星蓝 · 奥术护盾" },
    { prefix: "r", ks: "kr", angle: -60, Rc: 208, entryLinks: ["st_witch", "st_assassin"], label: "秘金 · 光环触发" },
    { prefix: "w", ks: "kw", angle: 0, Rc: 208, entryLinks: ["st_ranger", "st_assassin"], label: "风羽 · 弹幕锐眼" },
    { prefix: "b", ks: "kb", angle: 120, Rc: 208, entryLinks: ["st_slayer", "st_marauder"], label: "赤刃 · 物理狂怒" }
  ];
  // 原始 4 星群的固定内部 req（保持和原来 32 节点完全一致的依赖拓扑）
  const origInnerReq = {
    "2": ["1"], "3": ["1"], "4": ["3"], "5": ["2"], "6": ["4", "5"], "7": ["5"]
  };
  for (const cs of clusterSpecs) {
    const a = cs.angle * Math.PI / 180;
    const evx = Math.cos(a), evy = Math.sin(a), eux = -Math.sin(a), euy = Math.cos(a);
    const place = (u, v) => ({
      x: Math.round(CX + cs.Rc * evx + u * eux + v * evx),
      y: Math.round(CY + cs.Rc * evy + u * euy + v * evy)
    });
    const localPos = {
      "1": [0, -44],
      "2": [-60, 2],
      "3": [60, 2],
      "4": [92, 56],
      "5": [-92, 56],
      "6": [0, 56],
      "7": [-46, 108]
    };
    for (let i = 1; i <= 7; i++) {
      const n = MAP[cs.prefix + i];
      if (!n) continue;
      const xy = place(localPos[String(i)][0], localPos[String(i)][1]);
      n.x = xy.x; n.y = xy.y;
      n.req = (origInnerReq[String(i)] || []).map(k => cs.prefix + k);
    }
    const kn = MAP[cs.ks];
    if (kn) {
      const xy = place(46, 112);
      kn.x = xy.x; kn.y = xy.y; kn.isMajor = true; kn.keystone = true;
      kn.req = [cs.prefix + "6", cs.prefix + "7"];
    }
    cs.entryId = cs.prefix + "1";
  }

  // D. 12 个功能性机制天赋位置（指定 r/deg 后经校验保持间距）
  for (const fd of FUNCTIONAL_TALENT_DEFS) {
    const p = polar(fd.r, fd.deg);
    const node = {
      id: fd.id, name: fd.name, group: fd.group, cat: "fn", fn: true, isMajor: true,
      x: p.x, y: p.y, req: [], links: [], eff: Object.assign({}, fd.eff), desc: fd.desc
    };
    TALENT_NODES.push(node); MAP[node.id] = node;
  }

  // E. 8 个走廊旅途点（桥接扇区与外围关键天赋，跨区必须花点数绕路）
  const corridorSpecs = [
    { id: "tj_topL", name: "北境旅路", group: "star", r: 214, deg: -152, eff: { int: 8, vit: 6 }, desc: "智慧 +8，体能 +6（旅途点）" },
    { id: "tj_topR", name: "秘法旅路", group: "star", r: 236, deg: -74, eff: { int: 8, esPct: 8 }, desc: "智慧 +8，护盾 +8%（旅途点）" },
    { id: "tj_rOut", name: "暗影旅路", group: "rune", r: 232, deg: -24, eff: { dex: 8, critAdd: 2 }, desc: "敏捷 +8，暴击率 +2%（旅途点）" },
    { id: "tj_rBot", name: "林影迷途", group: "wind", r: 208, deg: 42, eff: { dex: 8, msPct: 4 }, desc: "敏捷 +8，移速 +4%（旅途点）" },
    { id: "tj_bOutL", name: "荒野旅路", group: "blade", r: 214, deg: 152, eff: { str: 8, hpPct: 3 }, desc: "力量 +8，生命 +3%（旅途点）" },
    { id: "tj_leftMid", name: "铁壁旅路", group: "rune", r: 206, deg: 168, eff: { str: 8, armorPct: 10 }, desc: "力量 +8，护甲 +10%（旅途点）" },
    { id: "tj_sOut", name: "群星旅路", group: "star", r: 262, deg: -136, eff: { int: 10, elemPct: 6 }, desc: "智慧 +10，元素伤害 +6%（旅途点）" },
    { id: "tj_bInner", name: "血怒旅路", group: "blade", r: 196, deg: 104, eff: { str: 8, asPct: 4 }, desc: "力量 +8，攻速 +4%（旅途点）" }
  ];
  for (const c of corridorSpecs) {
    const p = polar(c.r, c.deg);
    const node = { id: c.id, name: c.name, group: c.group, cat: "travel", x: p.x, y: p.y, req: [], links: [], eff: Object.assign({}, c.eff), desc: c.desc };
    TALENT_NODES.push(node); MAP[node.id] = node;
  }

  // E2. 确定性力导向松弛：钉死 6 个职业出发点与 6 个内环枢纽，自动推开其余 52 点，确保任意两点不重叠且标签不叠字
  {
    const movable = TALENT_NODES.filter(n => !n.isStart && n.id.indexOf("m_") !== 0);
    const anchors = new Map(movable.map(n => [n.id, { x: n.x, y: n.y }]));
    const minDistFor = (a, b) => (a.isMajor && b.isMajor) ? 80 : (a.isMajor || b.isMajor) ? 66 : 52;
    for (let iter = 0; iter < 260; iter++) {
      const cool = 1 - iter / 320;
      for (let i = 0; i < movable.length; i++) {
        const a = movable[i], a0 = anchors.get(a.id);
        for (let j = i + 1; j < movable.length; j++) {
          const b = movable[j];
          let dx = b.x - a.x, dy = b.y - a.y;
          let d = Math.hypot(dx, dy);
          if (d < 0.001) { dx = 0.7; dy = 0.7; d = 1; }
          const md = minDistFor(a, b);
          if (d < md) {
            const push = (md - d) * 0.5 * 0.62 * cool;
            const ux = dx / d, uy = dy / d;
            a.x -= ux * push; a.y -= uy * push;
            b.x += ux * push; b.y += uy * push;
          }
        }
        // 与钉死的起点/内环枢纽保持最小间距
        for (const n of TALENT_NODES) {
          if (n.isStart || n.id.indexOf("m_") === 0) {
            const dx = a.x - n.x, dy = a.y - n.y, d = Math.hypot(dx, dy) || 1;
            const md = (n.isStart && a.isMajor) ? 86 : (n.isStart || a.isMajor) ? 70 : 56;
            if (d < md) { a.x += (dx / d) * (md - d) * 0.55; a.y += (dy / d) * (md - d) * 0.55; }
          }
        }
        // 弱锚点弹簧保持扇区归属
        a.x += (a0.x - a.x) * 0.035 * cool;
        a.y += (a0.y - a.y) * 0.035 * cool;
        // 限制在星盘边界与内环外圈之间
        let rx = a.x - CX, ry = a.y - CY, rr = Math.hypot(rx, ry) || 1;
        if (rr < 162) { a.x = CX + (rx / rr) * 162; a.y = CY + (ry / rr) * 162; }
        if (rr > 302) { a.x = CX + (rx / rr) * 302; a.y = CY + (ry / rr) * 302; }
        a.x = Math.max(44, Math.min(CX * 2 - 44, a.x));
        a.y = Math.max(44, Math.min(760 - 46, a.y));
      }
    }
    for (const n of TALENT_NODES) { n.x = Math.round(n.x); n.y = Math.round(n.y); }
  }

  // F. 无向连接图 links（供连通判定与连线绘制）+ 有向 req 主链（仅用于预设闭包/树形说明，首链通向职业出发点）
  const adj = {};
  for (const id in MAP) adj[id] = new Set();
  function link(a, b) {
    if (!MAP[a] || !MAP[b] || a === b) return;
    adj[a].add(b); adj[b].add(a);
  }

  // 内环六边形 + 各职业出发点接入内环
  const innerCycle = CLASS_RING_ORDER.map(c => innerIds[c]);
  for (let i = 0; i < innerCycle.length; i++) link(innerCycle[i], innerCycle[(i + 1) % innerCycle.length]);
  for (const cid of CLASS_RING_ORDER) link(CLASS_START_TALENT[cid], innerIds[cid]);

  // 4 个星群内部链接（按各自原始 req 无向连边）+ 星群入口接入星网
  const clusterIds = { s: "s1", r: "r1", w: "w1", b: "b1" };
  for (const cs of clusterSpecs) {
    for (const id of [cs.prefix + "1", cs.prefix + "2", cs.prefix + "3", cs.prefix + "4", cs.prefix + "5", cs.prefix + "6", cs.prefix + "7", cs.ks]) {
      for (const p of MAP[id].req) link(id, p);
    }
    for (const entryLink of cs.entryLinks) link(cs.entryId, entryLink);
  }
  // 关键天赋外圈延伸（Keystone 只连接自身簇末节点与外围旅途延伸，绝不直连相邻 Keystone 或起点，保证跨区必须花点数绕路）
  link("ks", "tj_sOut"); link("s5", "tj_sOut"); link("s4", "tj_topL"); link("m_templar", "tj_topL");
  link("kr", "tj_topR"); link("r4", "tj_topR"); link("tj_topR", "tj_rOut"); link("tj_rOut", "w4"); link("tj_rOut", "r3");
  link("w4", "tj_rBot"); link("kw", "tj_rBot"); link("tj_rBot", "w6");
  link("b4", "tj_bOutL"); link("b5", "tj_bOutL");
  link("b1", "tj_bInner"); link("tj_bInner", "w5"); link("tj_bInner", "b3");

  // 走廊旅途点补链 + 内环侧翼支路（让内环可通过旅途点绕入各扇区侧翼）
  link("tj_rBot", "m_ranger"); link("tj_rBot", "fn_pierce");
  link("tj_bOutL", "m_marauder"); link("tj_leftMid", "m_marauder"); link("tj_leftMid", "m_templar");
  link("tj_leftMid", "b2"); link("tj_bInner", "m_slayer"); link("tj_bInner", "m_marauder");
  link("m_templar", "s2"); link("m_witch", "r2"); link("m_assassin", "w2"); link("m_ranger", "fn_pierce");
  link("m_slayer", "fn_stationary"); link("m_marauder", "fn_thorns_shock");

  // 12 个功能性天赋接入相邻扇区/内环/外环（每个都有至少 2 条连线）
  const fnLinks = {
    fn_pierce: ["m_ranger", "w6", "tj_rBot"],
    fn_chain: ["w3", "m_assassin", "r3"],
    fn_atk_arc: ["w5", "m_ranger", "tj_rBot"],
    fn_kill_nova: ["s2", "m_witch", "tj_topR"],
    fn_es_steady: ["s3", "m_templar", "tj_topL"],
    fn_block: ["m_marauder", "m_templar"],
    fn_thorns_shock: ["m_marauder", "tj_leftMid"],
    fn_crit_minion: ["b3", "tj_bOutL"],
    fn_move_fire: ["m_slayer", "tj_rBot"],
    fn_stationary: ["m_slayer", "b1"],
    fn_spell_echo_passive: ["s5", "tj_topR"],
    fn_lowlife_rage: ["m_templar", "tj_topL"]
  };
  for (const id in fnLinks) for (const nb of fnLinks[id]) link(id, nb);

  // 写出 links 与 req（req 仅用于 addWithReq 兼容：让每个节点的 req 都指向其连通父节点，优先不指向其他职业 st_，根 m_ 指向本职业 st_）
  // 保证所有非 st_ 节点的 req[0] 在沿 req[0] 追溯时无环终止，且 req 全部在 links 内（即双向相邻）
  for (const n of TALENT_NODES) n.links = Array.from(adj[n.id]);

  function setDirectedReq(id, parentId) {
    const n = MAP[id];
    if (!n || n.isStart) { if (n) n.req = []; return; }
    n.req = parentId && adj[id].has(parentId) ? [parentId] : [];
  }
  for (const cid of CLASS_RING_ORDER) setDirectedReq(innerIds[cid], CLASS_START_TALENT[cid]);
  // 星群内部保持原有 req 语义（如 w3->w1），入口 c1 指向最近的 m_ 或 st_ 父节点
  const entryParents = { s1: "m_witch", r1: "m_witch", w1: "st_ranger", b1: "m_slayer" };
  for (const cs of clusterSpecs) setDirectedReq(cs.entryId, entryParents[cs.entryId]);
  setDirectedReq("tj_topL", "m_templar"); setDirectedReq("tj_sOut", "s5");
  setDirectedReq("tj_topR", "kr"); setDirectedReq("tj_rOut", "w4");
  setDirectedReq("tj_rBot", "m_ranger"); setDirectedReq("tj_bOutL", "m_marauder");
  setDirectedReq("tj_leftMid", "m_marauder"); setDirectedReq("tj_bInner", "m_slayer");

  // 非入口内部星点保留原始 req（原 req[0] 必在 links 中）；多父节点也保持原数组但均在 links 内
  for (const cs of clusterSpecs) {
    for (let i = 2; i <= 7; i++) {
      const id = cs.prefix + i;
      MAP[id].req = (origInnerReq[String(i)] || []).map(k => cs.prefix + k).filter(r => adj[id].has(r));
      if (!MAP[id].req.length) MAP[id].req = [cs.prefix + "1"];
    }
    MAP[cs.ks].req = [cs.prefix + "6", cs.prefix + "7"].filter(r => adj[MAP[cs.ks].id].has(r));
  }
  for (const id in fnLinks) {
    // 功能性天赋 req 指向最近的 m_ 枢纽（若无直连 m_ 则指向 links 中一个非 st_ 邻居或 st_ 自身）
    const nb = MAP[id].links.slice();
    const pref = nb.find(x => x.indexOf("m_") === 0) || nb.find(x => MAP[x].cat === "travel") || nb[0];
    MAP[id].req = pref ? [pref] : [];
  }

  // 校验图完全连通（从 st_slayer 出发 BFS 应覆盖全部节点）
  const seen = new Set(["st_slayer"]), q = ["st_slayer"];
  while (q.length) {
    const cur = q.shift();
    for (const nb of (MAP[cur].links || [])) if (!seen.has(nb)) { seen.add(nb); q.push(nb); }
  }
  TALENT_NODES.__poeStarBuilt = seen.size === TALENT_NODES.length;
  TALENT_NODES.__poeMeta = { cx: CX, cy: CY, viewW: 1060, viewH: 760, totalNodes: TALENT_NODES.length, connected: seen.size === TALENT_NODES.length };
  return TALENT_NODES.__poeMeta;
}

// 判断天赋是否已点亮（含本职业出发点免费点亮）
export function isTalentLit(id, p) {
  if (!p) return false;
  if (p.cls && CLASS_START_TALENT[p.cls] === id) return true;
  return !!(p.talents && p.talents.includes(id));
}

// 共享星盘加点规则：只能沿连线从已点亮区域（本职业出发点或已点天赋）向外扩张
export function canAllocTalentShared(id, p, TALENT_MAP) {
  const n = TALENT_MAP[id];
  if (!n) return { ok: false, why: "节点不存在" };
  p.talents = p.talents || [];
  if (n.isStart) return { ok: false, why: "职业出发点已免费激活，无需加点" };
  if (p.talents.includes(id)) return { ok: false, why: "已点亮" };
  if ((p.talentPoints || 0) <= 0) return { ok: false, why: "天赋点不足（升级 +1，每深入新一层 +2）" };
  const litSet = new Set(p.talents);
  if (p.cls && CLASS_START_TALENT[p.cls]) litSet.add(CLASS_START_TALENT[p.cls]);
  else for (const k in CLASS_START_TALENT) litSet.add(CLASS_START_TALENT[k]); // 无 cls 的纯函数模拟容器：允许从任意起点测试连通
  const nb = (n.links && n.links.length ? n.links : n.req) || [];
  const okReq = nb.some(r => litSet.has(r));
  if (!okReq) return { ok: false, why: "未与本职业已点亮星区相连（需先点亮相邻星点，从本职业出发点逐步延伸）" };
  return { ok: true, why: "" };
}

// 多源 BFS：计算目标节点距离当前已点亮区域还需要额外点多少个未点亮节点（含目标本身，最短绕路点数）
export function talentCostToReach(id, p, TALENT_MAP, TALENT_NODES) {
  if (!TALENT_MAP[id]) return -1;
  const litSet = new Set((p && p.talents) || []);
  if (p && p.cls && CLASS_START_TALENT[p.cls]) litSet.add(CLASS_START_TALENT[p.cls]);
  else for (const k in CLASS_START_TALENT) litSet.add(CLASS_START_TALENT[k]);
  if (litSet.has(id)) return 0;
  const dist = new Map(), prev = new Map(), q = [];
  for (const l of litSet) { dist.set(l, 0); q.push(l); }
  let head = 0;
  while (head < q.length) {
    const cur = q[head++];
    if (cur === id) {
      // 回溯路径并统计未点亮节点数
      const path = [];
      let c = cur;
      while (c !== undefined && !litSet.has(c)) { path.unshift(c); c = prev.get(c); }
      return { cost: path.length, path, nodes: path.length };
    }
    const n = TALENT_MAP[cur];
    for (const nb of ((n && (n.links || n.req)) || [])) {
      if (!TALENT_MAP[nb]) continue;
      if (TALENT_MAP[nb].isStart && !litSet.has(nb)) continue; // 不可借道未点亮的其他职业起点
      if (!dist.has(nb)) { dist.set(nb, (dist.get(cur) || 0) + 1); prev.set(nb, cur); q.push(nb); }
    }
  }
  return { cost: 999, path: [], nodes: 0 };
}

// 为预设生成从本职业出发点逐步连通的合法加点顺序（保证 applyPresetBuild 与数组顺序重放均满足 canAllocTalent）
export function planTalentAllocationOrder(targetIds, clsId, TALENT_MAP) {
  const startId = CLASS_START_TALENT[clsId] || CLASS_START_TALENT.slayer;
  const litSet = new Set([startId]);
  const ordered = [];
  for (const target of targetIds || []) {
    if (!TALENT_MAP[target] || litSet.has(target)) continue;
    const info = talentCostToReach(target, { cls: clsId, talents: ordered }, TALENT_MAP);
    const path = (info && info.path) ? info.path : [];
    for (const id of path) {
      if (!litSet.has(id) && !TALENT_MAP[id].isStart) { litSet.add(id); ordered.push(id); }
      else litSet.add(id);
    }
  }
  return ordered;
}
