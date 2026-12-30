// 《星辉秘境》移动端自动化与「手动上限 > 自动下限」纯计算模块
// 纯函数，不直接改游戏状态、不访问 DOM（由 lp-poe-runtime.js 注入运行时调用并落地）

export const AUTO_CFG_KEY = "xy_poe_auto_cfg_v1";

export const DEFAULT_AUTO_CFG = {
  on: false,       // 自动战斗总开关（自动追击 + 按子开关执行普攻/技能/药水/拾取）
  atk: true,       // 自动普攻
  skills: true,    // 自动释放技能
  potion: true,    // 自动喝药
  loot: true,      // 自动拾取（脱战且附近无怪贴身时）
  chase: true      // 自动追击靠近怪物
};

export function normalizeAutoCfg(c) {
  const out = Object.assign({}, DEFAULT_AUTO_CFG);
  if (c && typeof c === "object") {
    for (const k of Object.keys(DEFAULT_AUTO_CFG)) if (typeof c[k] === "boolean") out[k] = c[k];
  }
  return out;
}

/* ================= 1. 构筑倾向画像（用于一键配装与一键点天赋） ================= */
export function buildProfile(player, SKILL_MAP, activeWtype) {
  const p = {
    phys: 0, fire: 0, cold: 0, lightning: 0, proj: 0, melee: 0, spell: 0,
    aoe: 0, minion: 0, crit: 0, str: 1, dex: 1, int: 1, weaponTypes: {}
  };
  const bumpTags = (tags, w) => {
    if (!tags) return;
    if (tags.includes("phys")) p.phys += w;
    if (tags.includes("fire")) p.fire += w;
    if (tags.includes("cold")) p.cold += w;
    if (tags.includes("lightning")) p.lightning += w;
    if (tags.includes("poison")) p.phys += w * 0.6;
    if (tags.includes("proj")) p.proj += w;
    if (tags.includes("melee")) p.melee += w;
    if (tags.includes("spell")) p.spell += w;
    if (tags.includes("aoe")) p.aoe += w;
    if (tags.includes("minion")) p.minion += w;
    if (tags.includes("crit")) p.crit += w;
  };
  for (const sl of (player && player.slots) || []) {
    if (!sl || !sl.skill || !SKILL_MAP) continue;
    const sk = SKILL_MAP[sl.skill];
    if (!sk) continue;
    bumpTags(sk.tags, sk.tags.includes("aura") ? 0.5 : 1.4);
    for (const sid of (sl.sup || [])) {
      if (!sid) continue;
      if (sid === "gmp" || sid === "pierce") p.proj += 0.8;
      if (sid === "brut") { p.phys += 1; p.melee += 0.6; }
      if (sid === "fireadd") p.fire += 1;
      if (sid === "coldadd") p.cold += 1;
      if (sid === "critdmg") p.crit += 1.2;
      if (sid === "coc" || sid === "cwdt") { p.crit += 0.8; p.spell += 0.8; }
      if (sid === "minion") p.minion += 1;
    }
    const wt = sk.wtypes;
    if (Array.isArray(wt) && !wt.includes("any")) for (const w of wt) p.weaponTypes[w] = (p.weaponTypes[w] || 0) + 1.5;
  }
  if (activeWtype) {
    p.weaponTypes[activeWtype] = (p.weaponTypes[activeWtype] || 0) + 4;
    if (activeWtype === "bow") { p.proj += 3; p.phys += 2; p.dex += 3; }
    else if (activeWtype === "dagger") { p.melee += 2; p.crit += 2; p.dex += 3; }
    else if (activeWtype === "wand") { p.spell += 3; p.int += 3; }
    else if (activeWtype === "staff") { p.spell += 2.5; p.melee += 1; p.int += 2.5; }
    else if (activeWtype === "mace") { p.phys += 2; p.melee += 2.5; p.str += 3; }
    else { p.phys += 2.5; p.melee += 2.5; p.str += 3; }
  }
  return p;
}

/* ================= 2. 一键配装（保守配装：不追求传奇机制联动，只比基础数值、孔位、词缀与武器契合） ================= */
const AFFIX_W = {
  dmgp: 2.4, crit: 1.8, as: 1.4, hp: 1.1, armor: 1.1, ls: 2.2,
  str: 1.3, dex: 1.3, int: 1.3, vit: 1.4, ms: 1.1
};

export function scoreItemForAuto(it, profile, attrs, POE_DATA) {
  if (!it || it.isGem) return -1e9;
  if (attrs && POE_DATA && !POE_DATA.isItemReqMet(it, attrs)) return -1e9; // 属性不达标不自动穿（穿了也失效）
  let sc = (it.ilvl || 1) * 1.6 + (it.rar || 0) * 6 + (it.socketCount || (it.sockets ? it.sockets.length : 0)) * 5;
  if (it.slot === "weapon") {
    const wt = it.wtype || (POE_DATA ? POE_DATA.inferWeaponType(it) : "sword");
    sc += (it.dmg || 0) * 3.8;
    const wFit = profile.weaponTypes[wt] || 0;
    // 如果身上技能严格依赖武器类型，换不兼容武器会锁死技能：重罚
    const totalWFit = Object.values(profile.weaponTypes).reduce((a, b) => a + b, 0);
    if (totalWFit > 3 && wFit < 1.5) sc -= 260;
    else sc += wFit * 14;
    if (wt === "bow" || wt === "wand" || wt === "staff") sc += (it.dmg || 0) * 0.4; // 远程武器基础面板重要
  } else {
    sc += (it.armor || 0) * 2.2;
  }
  for (const a of (it.aff || [])) {
    if (!a || !a.k) continue;
    let w = AFFIX_W[a.k] || 1.0;
    if (a.k === "str") w *= (0.7 + profile.str * 0.25);
    if (a.k === "dex") w *= (0.7 + profile.dex * 0.25);
    if (a.k === "int") w *= (0.7 + profile.int * 0.25);
    if (a.k === "crit") w *= (1 + profile.crit * 0.1);
    sc += (a.v || 0) * w;
  }
  if (it.legKey || it.legMod) sc += 18; // 传奇基础面板好，但不给联动机制额外加分（手动构筑优势）
  return sc;
}

// 返回纯计划：[{ slot, uid, score, curScore, name }]
export function planAutoEquip(player, profile, attrs, POE_DATA, SLOTS) {
  const order = ["weapon", "chest", "helm", "gloves", "boots", "ring", "amulet"];
  const slotsOrder = SLOTS ? Object.keys(SLOTS) : order;
  const list = order.filter(k => slotsOrder.indexOf(k) >= 0 || order.includes(k));
  const moves = [];
  for (const slot of list) {
    const cur = player.equip ? player.equip[slot] : null;
    const curSc = cur ? scoreItemForAuto(cur, profile, attrs, POE_DATA) : -1e9;
    let best = null, bestSc = curSc + 4; // 至少高出 4 分才换，避免来回抖动
    for (const it of (player.inv || [])) {
      if (!it || it.isGem || it.slot !== slot) continue;
      const sc = scoreItemForAuto(it, profile, attrs, POE_DATA);
      if (sc > bestSc) { bestSc = sc; best = it; }
    }
    if (best) moves.push({ slot, uid: best.uid, name: best.name, curName: cur ? cur.name : "无", score: Math.round(bestSc), curScore: Math.round(curSc) });
  }
  return moves;
}

/* ================= 3. 一键配技能与辅助（强泛用直伤，不用 CoC/CWDT 触发机关；预留手动构筑压制空间） ================= */
const SUP_AUTO_WEIGHT = {
  conc: 32, gmp: 30, critdmg: 28, brut: 26, fireadd: 24, coldadd: 24,
  pierce: 22, chain: 20, incao: 20, splash: 24, echo: 28, minion: 30
};

export function scoreSupportForSkillAuto(supId, sk) {
  if (supId === "coc" || supId === "cwdt") return -1e9; // 触发机关留给手动搭配
  const t = sk.tags || [];
  let w = SUP_AUTO_WEIGHT[supId] !== undefined ? SUP_AUTO_WEIGHT[supId] : 10;
  if (supId === "conc" && !(t.includes("aoe") || t.includes("spell"))) w -= 30;
  if (supId === "brut" && sk.baseCritAdd) w -= 18; // 自身高暴技能不压暴击
  if (supId === "gmp" && !t.includes("proj")) w -= 30;
  if (supId === "splash" && !t.includes("melee")) w -= 30;
  return w;
}

// presetSkills：本职业预设槽顺序（[{skill, sup}] 或字符串数组），由运行时从 PRESET_BUILDS 传入
export function planAutoSkills(player, SKILL_MAP, SUPPORT_MAP, SKILL_DEFS, activeWtype, POE_DATA, supDefAllowCheck, presetSlots) {
  const presetOrder = {};
  (presetSlots || []).forEach((s, i) => {
    const id = typeof s === "string" ? s : (s && (s.skill || s.id));
    if (id) presetOrder[id] = (presetSlots.length - i) * 4;
  });
  const usable = (SKILL_DEFS || []).filter(sk => sk && sk.id && POE_DATA.canSkillUseWeapon(sk, activeWtype));
  const dps = usable.filter(sk => !sk.tags.includes("aura") && !sk.tags.includes("buff") && !sk.tags.includes("move") && !sk.tags.includes("minion"));
  const buffs = usable.filter(sk => sk.tags.includes("buff"));
  const auras = usable.filter(sk => sk.tags.includes("aura"));
  const moves = usable.filter(sk => sk.tags.includes("move"));
  const minions = usable.filter(sk => sk.tags.includes("minion"));

  const rankScore = (sk) => {
    const tg = sk.tags || [];
    let s = (sk.dmgMul || 1) * 18 + (presetOrder[sk.id] || 0);
    if (tg.includes("aoe")) s += 9;
    if (activeWtype && !tg.includes("any")) {
      const wtypes = POE_DATA.skillWtypesOf(sk);
      if (wtypes.includes(activeWtype)) s += 14; // 当前武器专属技优先
    }
    return s;
  };

  const chosen = [];
  const usedIds = new Set();
  const take = (arr, n, filterFn) => {
    const sorted = arr.filter(sk => !usedIds.has(sk.id)).filter(filterFn || (() => true)).sort((a, b) => rankScore(b) - rankScore(a));
    let c = 0;
    for (const sk of sorted) {
      if (chosen.length >= 8 || c >= n) break;
      chosen.push(sk); usedIds.add(sk.id); c++;
    }
  };

  // 1) 先放当前武器专属核心输出（如弓的箭雨/狙击、锤的雷霆震击、匕的影袭）
  take(dps, 2, sk => activeWtype && POE_DATA.skillWtypesOf(sk).includes(activeWtype));
  // 2) 补主力直伤技能至最多 5 个
  take(dps, Math.max(0, 5 - chosen.length));
  // 3) 召唤/位移/增益/光环按需补齐到 8 格（光环最多 1 个，位移最多 1 个）
  take(minions, 1);
  take(moves, 1);
  take(buffs, 1);
  take(auras, 1);
  // 若仍不满 8 格，继续补可用直伤
  take(dps, 8 - chosen.length);

  const out = [];
  for (const sk of chosen.slice(0, 8)) {
    const supIds = (SUPPORT_MAP && Object.keys(SUPPORT_MAP)) || [];
    const ranked = supIds.map(id => ({ id, w: scoreSupportForSkillAuto(id, sk) })).filter(x => x.w > -1000).sort((a, b) => b.w - a.w);
    const sup = [];
    for (const r of ranked) {
      if (sup.length >= 2) break;
      const sp = SUPPORT_MAP[r.id];
      if (!sp) continue;
      const other = sup[0] || null;
      const ok = supDefAllowCheck ? supDefAllowCheck(sp, sk, other) : true;
      if (ok === true) sup.push(r.id);
    }
    out.push({ id: sk.id, sup: [sup[0] || null, sup[1] || null] });
  }
  return out;
}

/* ================= 4. 一键点天赋（跳过 Keystone 基石，只沿连通星点走本职业/武器契合星区） ================= */
const GROUP_FAM = { blade: "phys", wind: "proj", star: "spell", rune: "crit" };

export function scoreTalentNodeForAuto(n, profile) {
  if (!n || n.keystone || n.isStart) return -1e9;
  const eff = n.eff || {};
  // 功能性机制节点（fn*）不做全自动取舍，留给玩家手动构筑搭配（硬排除）
  if (n.fn || Object.keys(eff).some(k => /^fn[A-Z]/.test(k))) return -1e9;
  let sc = 0;
  const add = (k, w) => { if (eff[k]) sc += eff[k] * w; };
  add("allDmgPct", 1.5);
  add("physPct", profile.phys * 0.9 + 0.5);
  add("spellPct", profile.spell * 0.9 + 0.4);
  add("elemPct", (profile.fire + profile.cold + profile.lightning) * 0.4 + 0.5);
  add("projAdd", profile.proj * 4.5);
  add("projSpdPct", profile.proj * 0.5);
  add("aoeAdd", profile.aoe * 0.7);
  add("critAdd", (1.2 + profile.crit * 0.5));
  add("critMultAdd", 18 * (1 + profile.crit * 0.15));
  add("asPct", 0.6 + (profile.phys + profile.proj) * 0.08);
  add("str", 1.1 + profile.str * 0.4);
  add("dex", 1.1 + profile.dex * 0.4);
  add("int", 1.1 + profile.int * 0.4);
  add("vit", 1.2); add("hpPct", 2.0); add("armorPct", 0.55); add("esPct", 0.45);
  add("mpFlat", 0.35); add("msPct", 0.7); add("cdrPct", 0.8); add("resEff", 0.6);
  add("auraEff", 1.0); add("lsAdd", 2.2);
  add("minionDmg", profile.minion * 1.5); add("minionCap", profile.minion * 6);
  // 星区偏好：加分该流派主星区，少绕远路
  const fam = GROUP_FAM[n.group];
  if (fam === "phys" && profile.phys >= profile.spell) sc += 5;
  if (fam === "proj" && (profile.proj >= profile.spell || profile.dex >= 3)) sc += 5;
  if (fam === "spell" && (profile.spell >= profile.phys || profile.int >= 3)) sc += 5;
  if (n.cat === "travel") sc *= 0.65; // 旅途过渡点权重略低，优先点核心数值星
  return sc;
}

export function planAutoTalents(player, TALENT_NODES, TALENT_MAP, canAllocFn, profile, maxCount) {
  const fake = { cls: player.cls, talents: (player.talents || []).slice(), talentPoints: Math.min(player.talentPoints || 0, maxCount || 999) };
  const out = [];
  let guard = 0;
  while (fake.talentPoints > 0 && guard++ < 200) {
    let best = null, bestSc = -1e9;
    for (const n of TALENT_NODES) {
      if (!n || n.keystone || n.isStart || n.fn || fake.talents.includes(n.id)) continue;
      const c = canAllocFn(n.id, fake);
      if (!c || !c.ok) continue;
      const sc = scoreTalentNodeForAuto(n, profile);
      if (sc > bestSc) { bestSc = sc; best = n; }
    }
    if (!best) break;
    out.push(best.id);
    fake.talents.push(best.id);
    fake.talentPoints--;
  }
  return out;
}

/* ================= 5. 标签共鸣（手动专精构筑的高上限来源）与手动精准施法加成 ================= */
export const RESONANCE_FAMS = {
  fire: { name: "烈焰", ico: "🔥", color: "#ff8a5c" },
  cold: { name: "冰霜", ico: "❄️", color: "#7cd8ff" },
  lightning: { name: "雷霆", ico: "⚡", color: "#ffe06a" },
  phys: { name: "物理", ico: "⚔️", color: "#ffb0a0" },
  poison: { name: "剧毒", ico: "☠️", color: "#9af06a" },
  proj: { name: "投射", ico: "🏹", color: "#8ef0a8" },
  melee: { name: "近战", ico: "🗡️", color: "#e8c16a" },
  minion: { name: "召唤", ico: "👑", color: "#c8a8ff" },
  trigger: { name: "触发联动", ico: "⚙️", color: "#ffd05a" }
};

const FAM_TAG_MAP = { fire: "fire", cold: "cold", lightning: "lightning", phys: "phys", poison: "poison", proj: "proj", melee: "melee", minion: "minion" };

export function computeTagResonance(player, SKILL_MAP, SUPPORT_MAP, TALENT_MAP) {
  const scores = {};
  for (const k of Object.keys(RESONANCE_FAMS)) scores[k] = 0;
  const bumpSkTags = (tags, w) => {
    if (!tags) return;
    for (const fam in FAM_TAG_MAP) if (tags.includes(FAM_TAG_MAP[fam])) scores[fam] += w;
    if (tags.includes("poison") || tags.includes("chaos")) scores.poison += w * 0.6;
  };

  for (const sl of (player && player.slots) || []) {
    if (!sl || !sl.skill) continue;
    const sk = SKILL_MAP[sl.skill];
    if (!sk) continue;
    const isSupportOnly = sk.tags.includes("aura") || sk.tags.includes("buff");
    bumpSkTags(sk.tags, isSupportOnly ? 1.5 : 3);
    let primaryFam = null;
    for (const fam in FAM_TAG_MAP) if (sk.tags.includes(FAM_TAG_MAP[fam])) { primaryFam = fam; break; }
    if (!primaryFam && sk.tags.includes("spell")) primaryFam = null;

    for (const sid of (sl.sup || [])) {
      if (!sid) continue;
      switch (sid) {
        case "fireadd": scores.fire += 3 + (primaryFam === "fire" ? 1.5 : 0); break;
        case "coldadd": scores.cold += 3 + (primaryFam === "cold" ? 1.5 : 0); break;
        case "brut": scores.phys += 2.5; scores.melee += 1; break;
        case "splash": scores.melee += 3; scores.phys += 1.5; break;
        case "gmp": case "pierce": scores.proj += 2.5; break;
        case "chain": scores.proj += 1.5; scores.lightning += 2; break;
        case "minion": scores.minion += 3.5; break;
        case "coc": scores.trigger += 6; scores.crit = (scores.crit || 0); break;
        case "cwdt": scores.trigger += 5; break;
        case "conc": case "incao": if (primaryFam) scores[primaryFam] += 1.5; break;
        case "critdmg": if (primaryFam) scores[primaryFam] += 1.5; break;
        default: if (primaryFam) scores[primaryFam] += 1;
      }
    }
    // CoC 联动法术触发额外强化「触发联动」系
    if ((sl.sup || []).includes("coc")) {
      scores.trigger += 2;
      if (sk.tags.includes("spell")) bumpSkTags(sk.tags, 2);
    }
  }

  // 已点亮的 Keystone 大幅强化对应体系（手动构筑专属大支点）
  const keystoneBonus = { kb: ["phys", 7], kw: ["proj", 7], kr: ["trigger", 7], ks: ["_elem", 4] };
  for (const id of (player && player.talents) || []) {
    const n = TALENT_MAP ? TALENT_MAP[id] : null;
    if (!n || n.cat === "travel" || n.isStart) continue;
    const g = GROUP_FAM[n.group];
    if (g && scores[g] !== undefined) scores[g] += 0.35;
    if (keystoneBonus[id]) {
      const [fam, w] = keystoneBonus[id];
      if (fam === "_elem") { scores.fire += w; scores.cold += w; scores.lightning += w; }
      else scores[fam] += w;
    }
  }

  let bestFam = "fire", bestScore = -1;
  for (const fam in scores) {
    if (scores[fam] > bestScore) { bestScore = scores[fam]; bestFam = fam; }
  }
  const sc = Math.max(0, bestScore);
  let tier = 0;
  if (sc >= 12) tier = 1;
  if (sc >= 22) tier = 2;
  if (sc >= 32) tier = 3;
  const tierInfo = [
    { dmg: 0, crit: 0, area: 0, label: "未成形" },
    { dmg: 0.10, crit: 0.03, area: 0.05, label: "Ⅰ阶" },
    { dmg: 0.22, crit: 0.06, area: 0.10, label: "Ⅱ阶" },
    { dmg: 0.38, crit: 0.10, area: 0.18, label: "Ⅲ阶" }
  ][tier];

  // 该系是否适配本技能（只有同标签系技能吃共鸣，触发联动系对所有技能给一半收益）
  return {
    scores, bestFam, bestName: RESONANCE_FAMS[bestFam].name, ico: RESONANCE_FAMS[bestFam].ico,
    color: RESONANCE_FAMS[bestFam].color, score: Math.round(sc * 10) / 10, tier,
    tierLabel: tierInfo.label, dmg: tierInfo.dmg, crit: tierInfo.crit, area: tierInfo.area
  };
}

// 判断技能标签是否吃到当前主导共鸣系
export function skillMatchesResonance(tags, res) {
  if (!res || !res.tier || !tags) return false;
  const fam = res.bestFam;
  if (fam === "trigger") return tags.includes("spell") || tags.includes("proj") || tags.includes("melee");
  const tag = FAM_TAG_MAP[fam];
  if (tags.includes(tag)) return true;
  if (fam === "poison" && (tags.includes("chaos") || tags.includes("poison"))) return true;
  return false;
}

// 手动精准施法加成：手动 1.15x（自动 1.0x），共鸣按匹配系叠加
export function computeCastBonuses(opts, skTags, resonance) {
  const isAuto = !!(opts && opts.auto);
  const isTriggered = !!(opts && (opts.isTriggered || opts.fromTrigger || opts.fromStorm));
  let dmgMul = 1, critAdd = 0, areaMul = 1, resonant = false;
  if (!isAuto && !isTriggered) {
    dmgMul *= 1.18; // 手动精准施法 +18% 伤害（自动不享受）
    critAdd += 5;   // 手动瞄准弱点 +5% 暴击（自动不享受）
  }
  if (resonance && resonance.tier > 0 && skillMatchesResonance(skTags, resonance)) {
    resonant = true;
    dmgMul *= (1 + resonance.dmg);
    critAdd += resonance.crit * 100;
    areaMul *= (1 + resonance.area);
  }
  return { dmgMul, critAdd, areaMul, resonant, manual: !isAuto && !isTriggered };
}

// 手动专精构筑推荐（只挑同一共鸣系主动技能，玩家手动点一点就能比一键配技强得多）
export function resonanceFamOfSkill(sk, fam) {
  if (!sk) return false;
  const tags = sk.tags || [];
  const fake = { bestFam: fam, tier: 1 };
  return skillMatchesResonance(tags, fake);
}
