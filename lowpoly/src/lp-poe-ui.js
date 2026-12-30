// 《星辉秘境》PoE 构筑系统 HTML / SVG 渲染器（纯函数输出字符串，不直接改游戏状态）
import {
  WEAPON_TYPES, WEAPON_TYPE_KEYS, CLASS_START_INFO, CLASS_RING_ORDER, CLASS_START_TALENT,
  ARMOR_ARCH_INFO, skillWtypesOf, skillWeaponLabel, skillWeaponFullLabel, canSkillUseWeapon,
  normalizeItemSockets, itemReqText, itemReqMissingText, itemArchLabel, isItemReqMet,
  collectItemSocketGroups, collectEquippedSocketGroups, talentCostToReach, isTalentLit
} from "./lp-poe-data.js";
import { computeTagResonance, skillMatchesResonance } from "./lp-poe-auto.js";

export function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/* ================= 高清内联 SVG 图标库（深底高对比、不依赖 emoji 在白底上的辨识度） ================= */
export function weaponSvgInner(wtype, col) {
  const c = col || "#9ad8ff";
  switch (wtype) {
    case "axe":
      return `<line x1="11" y1="33" x2="28" y2="7" stroke="#c89a5c" stroke-width="3.4" stroke-linecap="round"/>
        <path d="M22 5 Q35 3 37 14 Q31 16 26 14 Q20 18 16 12 Q18 6 22 5Z" fill="${c}" stroke="#1a2230" stroke-width="1.4"/>
        <path d="M20 6 Q27 8 27 14" stroke="#ffffff" stroke-width="1.5" fill="none" opacity=".8"/>`;
    case "mace":
      return `<line x1="10" y1="34" x2="25" y2="14" stroke="#c89a5c" stroke-width="3.4" stroke-linecap="round"/>
        <rect x="20" y="4" width="15" height="14" rx="3" transform="rotate(-35 27 11)" fill="${c}" stroke="#1a2230" stroke-width="1.5"/>
        <circle cx="27" cy="11" r="3" fill="#fff4c8"/>`;
    case "bow":
      return `<path d="M12 5 Q33 20 12 35" fill="none" stroke="${c}" stroke-width="3.4" stroke-linecap="round"/>
        <line x1="12" y1="5" x2="12" y2="35" stroke="#e8d8b0" stroke-width="1.3"/>
        <line x1="6" y1="20" x2="33" y2="20" stroke="#ffd86a" stroke-width="2.2"/>
        <polygon points="35,20 29,16 29,24" fill="#ffd86a"/>`;
    case "dagger":
      return `<polygon points="31,5 26,23 21,20" fill="${c}" stroke="#1a2230" stroke-width="1.2"/>
        <line x1="24" y1="7" x2="23" y2="21" stroke="#ffffff" stroke-width="1.2" opacity=".8"/>
        <line x1="17" y1="22" x2="29" y2="26" stroke="#e8c16a" stroke-width="2.6" stroke-linecap="round"/>
        <line x1="21" y1="24" x2="13" y2="34" stroke="#c89a5c" stroke-width="3.4" stroke-linecap="round"/>`;
    case "wand":
      return `<line x1="10" y1="33" x2="28" y2="13" stroke="#d8b478" stroke-width="3" stroke-linecap="round"/>
        <polygon points="30,4 32,10 38,11 33,15 35,21 30,17 25,21 27,15 22,11 28,10" fill="${c}" stroke="#3a2c12" stroke-width="1"/>`;
    case "staff":
      return `<path d="M10 35 L27 13 Q35 4 27 3 Q20 3 23 11" fill="none" stroke="#c89a5c" stroke-width="3.2" stroke-linecap="round"/>
        <circle cx="28" cy="8" r="5.4" fill="${c}" stroke="#ffffff" stroke-width="1.2"/>`;
    default: // sword
      return `<polygon points="32,4 29,23 23,18" fill="${c}" stroke="#1a2230" stroke-width="1.2"/>
        <polygon points="32,4 25,20 23,18" fill="#ffffff" opacity=".65"/>
        <line x1="18" y1="22" x2="29" y2="27" stroke="#ffd86a" stroke-width="2.8" stroke-linecap="round"/>
        <line x1="21" y1="25" x2="13" y2="34" stroke="#d8a868" stroke-width="3.4" stroke-linecap="round"/>
        <circle cx="12" cy="35" r="2.3" fill="#ffd86a"/>`;
  }
}

export function armorSvgInner(slot, col) {
  const c = col || "#9fb4d8";
  switch (slot) {
    case "helm":
      return `<path d="M9 20 Q9 7 20 7 Q31 7 31 20 L31 32 L24 32 L24 24 L16 24 L16 32 L9 32Z" fill="${c}" stroke="#101724" stroke-width="1.6"/>
        <rect x="13" y="18" width="14" height="3.2" rx="1.5" fill="#141b28"/><path d="M20 6 L20 22" stroke="#ffffff" stroke-width="1.4" opacity=".7"/>`;
    case "chest":
      return `<path d="M12 8 L16 6 Q20 10 24 6 L28 8 L33 13 L29 18 L28 34 L12 34 L11 18 L7 13Z" fill="${c}" stroke="#101724" stroke-width="1.6"/>
        <path d="M14 15 Q20 19 26 15" stroke="#ffffff" stroke-width="1.4" fill="none" opacity=".65"/><line x1="20" y1="11" x2="20" y2="33" stroke="#101724" stroke-width="1.4" opacity=".6"/>`;
    case "gloves":
      return `<path d="M12 30 L10 18 Q10 10 15 10 L23 11 Q28 12 28 18 L27 30Z" fill="${c}" stroke="#101724" stroke-width="1.6"/>
        <rect x="11" y="26" width="16" height="6" rx="2" fill="#d8b468" stroke="#101724" stroke-width="1.3"/><line x1="15" y1="11" x2="15" y2="17" stroke="#101724" stroke-width="1.3"/>`;
    case "boots":
      return `<path d="M12 8 L24 8 L24 24 Q31 25 32 31 L32 33 L10 33 L12 22Z" fill="${c}" stroke="#101724" stroke-width="1.6"/>
        <rect x="10" y="30" width="22" height="3.5" rx="1" fill="#d8b468"/>`;
    case "ring":
      return `<circle cx="20" cy="23" r="10" fill="none" stroke="#f0c86a" stroke-width="4"/>
        <polygon points="20,6 25,12 20,16 15,12" fill="${c}" stroke="#ffffff" stroke-width="1.2"/>`;
    case "amulet":
      return `<path d="M10 6 Q20 22 30 6" fill="none" stroke="#f0c86a" stroke-width="2.4"/>
        <polygon points="20,17 28,25 20,35 12,25" fill="${c}" stroke="#f0c86a" stroke-width="2"/>`;
    default:
      return `<circle cx="20" cy="20" r="9" fill="${c}"/>`;
  }
}

export function gemSvgInner(gemKind, color, glyph) {
  const c = color || (gemKind === "sup" ? "#5be38a" : "#6ad8ff");
  const outer = gemKind === "sup" ? "#2c7a48" : "#4a3b6e";
  return `<polygon points="20,3 34,11 34,29 20,37 6,29 6,11" fill="${outer}" stroke="#f0d18a" stroke-width="1.6"/>
    <polygon points="20,7 30,13 30,27 20,33 10,27 10,13" fill="${c}"/>
    <polygon points="20,7 30,13 20,19 10,13" fill="#ffffff" opacity=".32"/>
    <text x="20" y="25" text-anchor="middle" font-size="13" font-weight="700" fill="#0d1320" style="paint-order:stroke" stroke="#ffffff" stroke-opacity=".45" stroke-width="1">${esc(glyph || (gemKind === "sup" ? "辅" : "技"))}</text>`;
}

export function itemIconSvgHtml(it, fallbackIco, size = 40) {
  let inner = "";
  if (it && it.isGem) {
    const g = fallbackIco || (it.gemKind === "sup" ? "辅" : "技");
    inner = gemSvgInner(it.gemKind, it.iconColor, g);
  } else if (it) {
    if (it.slot === "weapon") inner = weaponSvgInner(it.wtype || "sword", it.wcol || "#9ad8ff");
    else inner = armorSvgInner(it.slot, it.acol || "#a8bddc");
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 40 40" style="display:block;pointer-events:none">${inner}</svg>`;
}

// 空槽位的暗色部位剪影（不发白、不刺眼）
export function slotSilhouetteSvg(slot, size = 34) {
  let inner = "";
  if (slot === "weapon") inner = weaponSvgInner("sword", "#39455c");
  else inner = armorSvgInner(slot, "#323d52");
  return `<svg width="${size}" height="${size}" viewBox="0 0 40 40" style="display:block;opacity:.55;pointer-events:none">${inner}</svg>`;
}

// 格子底部的镶嵌孔圆点预览（空孔灰圈、技能孔彩色、辅助孔绿色）
export function socketDotsHtml(it, deps, big = false) {
  if (!it || it.isGem || !it.sockets || !it.sockets.length) return `<span class="poeNoSock">${it && !it.isGem && it.socketCount === 0 ? "无孔" : ""}</span>`;
  return `<span class="poeSockDots">${it.sockets.map(g => {
    if (!g) return `<i class="sd empty"></i>`;
    if (g.gemKind === "skill") {
      const sk = deps.SKILL_MAP[g.skillId];
      return `<i class="sd" style="background:${sk ? sk.color : "#6ad8ff"}"></i>`;
    }
    const sp = deps.SUPPORT_MAP[g.supId];
    return `<i class="sd sup" style="background:${sp ? sp.color : "#5be38a"}"></i>`;
  }).join("")}</span>`;
}

/* ================= 吃鸡式战术装备面板（左：装备栏 · 中：物品栏背包 · 右：详情与镶嵌台） ================= */
export function renderEquipHubHtml(ctx) {
  const { player, s, SLOTS, RARITY, SKILL_MAP, SUPPORT_MAP, deps, hub } = ctx;
  const attrs = { str: s.str, dex: s.dex, int: s.int };
  const curWeaponType = ctx.curWeaponType || null;
  const curWtLabel = curWeaponType && WEAPON_TYPES[curWeaponType] ? WEAPON_TYPES[curWeaponType].name : "空手";
  const wtCol = curWeaponType && WEAPON_TYPES[curWeaponType] ? WEAPON_TYPES[curWeaponType].color : "#c8b28a";

  // 当前选中物品
  const selWhere = hub.selWhere || "equip";
  let selIt = null, selKey = hub.selKey;
  if (selWhere === "equip") {
    selKey = SLOTS[selKey] ? selKey : "weapon";
    selIt = player.equip[selKey] || null;
    selKey = selIt ? selIt.slot || selKey : selKey;
  } else {
    selIt = player.inv.find(x => x && String(x.uid) === String(hub.selKey)) || null;
    selKey = selIt ? selIt.uid : hub.selKey;
  }

  let h = `<div class="poeHubHead">
    <div class="poeHubHeadL">
      <span class="poeHubTitle">装备 · 镶嵌</span>
      <span class="poeGoldPill">◈ ${player.gold || 0}</span>
      ${(player.points || 0) > 0 ? `<span class="poePtPill">属性点 ${player.points}</span>` : ""}
    </div>
    <div class="poeHubHeadR">
      <button type="button" class="poeBtn gold sm" data-poe-auto="equip" title="自动穿上背包里数值与词缀最优且属性达标的装备，宝石自动无损迁移">⚡ 一键配装</button>
      <button type="button" id="invCloseX" class="closeX poeCloseX" data-close="invPanel" title="关闭">✕</button>
    </div>
  </div>`;
  if (hub.msg) h += `<div class="poeHubMsg${hub.msgErr ? " err" : ""}">${esc(hub.msg)}</div>`;

  h += `<div class="poeHubGrid">`;

  // ---------- 左列：3D 纸娃娃（4×3 严丝合缝网格，中央 2×2 立绘，无空格） ----------
  h += `<section class="poeCol poeColEquip">`;
  h += `<div class="poeColHead"><span>已装备 <small>点击查看</small></span><span class="poeWtBadge" style="color:${wtCol};border-color:${wtCol}">手持：${esc(curWtLabel)}</span></div>`;
  h += `<div class="poeDoll">`;
  // 中央 2×2 立绘
  h += `<div class="poeDollCell poeAvatarCell" style="grid-column:2 / span 2;grid-row:1 / span 2" data-poe-x="openauto" title="当前角色形象">
    <div class="poeAvatarImgBox">${ctx.portrait ? `<img class="poeAvatarImg" src="${ctx.portrait}" alt="角色">` : `<div class="poeAvatarFallback">${esc(ctx.clsIco || "⚔️")}</div>`}</div>
    <div class="poeAvatarCap">Lv.${player.level || 1} · ${esc(curWtLabel)}</div>
  </div>`;
  const posMap = {
    helm: [1, 1], amulet: [4, 1],
    weapon: [1, 2], chest: [4, 2],
    gloves: [1, 3], boots: [2, 3], ring: [3, 3]
  };
  for (const k of Object.keys(SLOTS)) {
    if (!posMap[k]) continue;
    const [gc, gr] = posMap[k];
    const it = player.equip[k];
    const sel = selWhere === "equip" && String(hub.selKey) === k;
    const fail = !!(it && it._reqFail);
    const icoHtml = it ? itemIconSvgHtml(it, SLOTS[k].ico, 36) : slotSilhouetteSvg(k, 30);
    h += `<div class="poeDollCell ${it ? "filled" : "empty"} ${sel ? "sel" : ""} ${fail ? "reqFail" : ""}" style="grid-column:${gc};grid-row:${gr}" data-poe-hub="selEquip:${k}" title="${esc(it ? it.name : SLOTS[k].name)}">
      <span class="poeSlotPos">${esc(SLOTS[k].name)}</span>
      ${fail ? `<span class="poeFailBadge">属性不足</span>` : ""}
      <div class="poeCellIcoBox">${icoHtml}</div>
      <div class="poeCellName">${it ? esc(it.name.replace(/ 技能石$/, "")) : "空"}</div>
      ${it && !it.isGem ? `<div class="poeCellSocks">${socketDotsHtml(it, deps)}</div>` : ""}
    </div>`;
  }
  // 第 12 格：自动化开关快捷小卡（点亮即开关自动战斗）
  const autoOn = !!(ctx.autoOn);
  h += `<div class="poeDollCell poeAutoMiniCell ${autoOn ? "autoOn" : ""}" style="grid-column:4;grid-row:3" data-poe-auto="toggle" title="点击开启/关闭自动战斗">
    <div class="poeAutoMiniIco">${autoOn ? "⚔️" : "🛡️"}</div>
    <div class="poeCellName">${autoOn ? "自动·开" : "自动·关"}</div>
  </div>`;
  h += `</div>`; // poeDoll

  // 四维属性紧凑胶囊条
  const stLabels = { str: "力量", dex: "敏捷", vit: "体能", int: "智慧" };
  h += `<div class="poeAttrStrip">${["str", "dex", "vit", "int"].map(k =>
    `<div class="poeAttrPill"><span class="poeAttrLb">${stLabels[k]}</span><b>${s[k]}</b>${(player.points || 0) > 0 ? `<button type="button" class="poePlusBtn" data-poe-hub="addstat:${k}" title="加 1 点${stLabels[k]}">+</button>` : ""}</div>`
  ).join("")}</div>`;
  const esTxt = (s.es || 0) > 0 ? ` · 盾 ${Math.round(s.es)}` : "";
  h += `<div class="poeQuickLine">生命 ${Math.round(s.maxhp)}${esTxt} · 伤害 ${Math.round(s.dmg)} · 暴击 ${s.crit.toFixed(1)}% · 护甲 ${Math.round(s.armor || 0)}</div>`;
  h += `</section>`;

  // ---------- 中列：背包（正方形格子 5×4） ----------
  const filter = hub.filter || "all";
  const allBag = (player.inv || []).slice().sort((a, b) => {
    if (a.isGem !== b.isGem) return a.isGem ? 1 : -1;
    if ((b.rar || 0) !== (a.rar || 0)) return (b.rar || 0) - (a.rar || 0);
    return (b.gold || 0) - (a.gold || 0);
  });
  const shown = allBag.filter(it => filter === "all" ? true : filter === "equip" ? !it.isGem : it.isGem);
  const bagGems = (player.inv || []).filter(x => x && x.isGem).length;
  h += `<section class="poeCol poeColBag">`;
  h += `<div class="poeColHead"><span>背包 <small>${player.inv.length}/20 格 · 宝石 ${bagGems} 颗</small></span>
    <div class="poeBagTools">
      <button type="button" class="poeToolBtn ${filter === "all" ? "on" : ""}" data-poe-hub="filter:all">全部</button>
      <button type="button" class="poeToolBtn ${filter === "equip" ? "on" : ""}" data-poe-hub="filter:equip">装备</button>
      <button type="button" class="poeToolBtn ${filter === "gem" ? "on" : ""}" data-poe-hub="filter:gem">宝石</button>
      <button type="button" class="poeToolBtn" data-poe-hub="sortbag">整理</button>
    </div></div>`;
  h += `<div class="poeBagGrid">`;
  for (const it of shown) {
    const sel = selWhere === "bag" && String(hub.selKey) === String(it.uid);
    const rc = it.isGem ? (it.gemKind === "sup" ? "#4e8a5e" : "#8a6a3a") : rarityColorFn(ctx, it);
    const subTag = it.isGem ? (it.gemKind === "sup" ? "辅" : "技") : "";
    h += `<div class="poeSlot ${it.isGem ? "gemCell" : "equipCell"} ${sel ? "sel" : ""}" style="border-color:${sel ? "#e8c16a" : rc}" data-poe-hub="selBag:${it.uid}" title="${esc(it.name)}（双击直接穿上）">
      ${itemIconSvgHtml(it, it.isGem ? subTag : (SLOTS[it.slot] ? SLOTS[it.slot].ico : "✦"), 38)}
      ${it.isGem ? `<span class="poeGemCorner ${it.gemKind}">${subTag}</span>` : `<span class="poeBagSocketMini">${it.sockets ? it.sockets.map(g => `<i class="${g ? (g.gemKind === "skill" ? "sk" : "sp") : ""}"></i>`).join("") : ""}</span>`}
      ${!it.isGem && it._reqFail ? `<span class="poeBagReqDot" title="属性不足"></span>` : ""}
    </div>`;
  }
  if (filter === "all") {
    const pad = Math.max(0, 20 - shown.length);
    for (let i = 0; i < pad; i++) h += `<div class="poeSlot empty"></div>`;
  }
  h += `</div>`; // poeBagGrid
  h += `<div class="poeBagFoot"><span>点选后看下方详情 · 双击穿上</span><div class="poeBagSellRow">
    <button type="button" class="poeToolBtn" data-poe-hub="sellrar:0" title="出售背包内全部白装">卖白</button>
    <button type="button" class="poeToolBtn" data-poe-hub="sellrar:1" title="出售背包内全部蓝装">卖蓝</button>
  </div></div>`;
  h += `</section>`;

  // ---------- 详情列（纸娃娃之后、背包之前？DOM 保持装备→背包→详情，移动端用 CSS order 调整） ----------
  h += `<section class="poeCol poeColDetail">${detailCardHtml(ctx, selIt, selWhere, selKey, attrs, curWeaponType)}</section>`;
  h += `</div>`; // poeHubGrid
  return h;
}

function fmtAffLine(ctx, a) {
  if (ctx.fmtAff) return ctx.fmtAff(a);
  return `${a.k} +${a.v}`;
}

function detailCardHtml(ctx, it, where, key, attrs, curWeaponType) {
  const { player, SLOTS, SKILL_MAP, SUPPORT_MAP, deps } = ctx;
  if (!it) {
    return `<div class="poeDetailCard"><div class="poeDetailEmpty">点上方装备位或背包物品查看属性与宝石孔<br><small>点击装备上的「+ 空孔」可直接镶入背包里的宝石</small></div></div>`;
  }
  const rc = it.isGem ? (it.gemKind === "sup" ? "#5be38a" : "#e8c16a") : rarityColorFn(ctx, it);
  const curWtName = curWeaponType && WEAPON_TYPES[curWeaponType] ? WEAPON_TYPES[curWeaponType].name : "无";
  let h = `<div class="poeDetailCard">`;
  h += `<div class="poeDetTitleRow">
    <div class="poeDetIcon" style="border-color:${rc}">${itemIconSvgHtml(it, it.isGem ? (it.gemKind === "sup" ? "辅" : "技") : (SLOTS[it.slot] ? SLOTS[it.slot].ico : "✦"), 44)}</div>
    <div style="flex:1;min-width:0">
      <div class="poeDetName" style="color:${rc}">${esc(it.name)}</div>
      <div class="poeDetSub">${it.isGem
        ? (it.gemKind === "skill" ? "主动技能石 · 任意职业可学" : "辅助技能石 · 被动强化")
        : `${itemArchLabel(it)} · ${SLOTS[it.slot] ? SLOTS[it.slot].name : it.slot}`}</div>
    </div>
  </div>`;

  if (it.isGem) {
    if (it.gemKind === "skill") {
      const okW = canSkillUseWeapon(it.skillId, curWeaponType);
      const sk = SKILL_MAP[it.skillId];
      h += `<div class="poeGemInfoLine"><span>需武器：<b style="color:#f0d18a">${esc(skillWeaponLabel(it.skillId))}</b></span><span class="${okW ? "ok" : "bad"}">${okW ? `✓ 当前${esc(curWtName)}可用` : `✗ 当前${esc(curWtName)}不可用`}</span></div>`;
      if (sk && sk.desc) h += `<div class="poeDetDesc">${esc(sk.desc)}</div>`;
    } else {
      const sp = SUPPORT_MAP[it.supId];
      h += `<div class="poeGemInfoLine"><span>蓝耗倍率 <b>×${sp ? sp.mpMul : 1}</b></span><span>连携至同槽/同装主动</span></div>`;
      if (sp && sp.desc) h += `<div class="poeDetDesc">${esc(sp.desc)}</div>`;
    }
    // 推荐镶嵌目标：优先有兼容主动技能的装备（辅助石不会镶嵌失败），其次其他有空孔的装备
    const targets = (ctx.recommendTargets ? ctx.recommendTargets(it) : []);
    h += `<div class="poeBenchBox"><div class="poeBenchTitle">镶入身上装备空孔（点击即镶）</div>`;
    if (!targets.length) h += `<div class="poeMiniNote">身上装备没有可用空孔了。可在下方背包或装备详情里点「开孔」，或开启自动配装。</div>`;
    else {
      h += `<div class="poeEmbedGrid">`;
      for (const t of targets) {
        h += `<button type="button" class="poeEmbedBtn ${t.good ? "good" : ""}" data-poe-hub="embedbag:${it.uid}:equip:${t.key}:${t.idx}" title="镶入 ${esc(t.itemName)} 第 ${t.idx + 1} 孔">${esc(SLOTS[t.key].name)}·${esc(String(t.itemName).slice(0, 5))}<small>#${t.idx + 1}</small></button>`;
      }
      h += `</div>`;
    }
    h += `</div>`;
    h += `<div class="poeDetBtns">
      ${where === "bag" ? `<button type="button" class="poeBtn danger sm" data-poe-hub="sellbaguid:${it.uid}">出售 +${it.gold || 32}金</button>` : ""}
      <button type="button" class="poeBtn sm" data-poe-x="openbuildskill">去技能页配槽位</button>
    </div>`;
    h += `</div>`;
    return h;
  }

  // 装备详情
  const met = isItemReqMet(it, attrs);
  h += `<div class="poeReqBox ${met ? "ok" : "bad"}">
    <span>需求 ${itemReqText(it)}</span><span>${met ? "✓ 达标" : "✗ 未达标"}</span>
    ${it.slot === "weapon" ? `<span class="poeReqRight">基础伤害 <b>${it.dmg || 0}</b></span>` : (it.armor ? `<span class="poeReqRight">护甲 <b>${it.armor}</b></span>` : "")}
  </div>`;
  if (!met) h += `<div class="poeReqMissing">${esc(itemReqMissingText(it, attrs))}</div>`;

  if (it.aff && it.aff.length) {
    h += `<div class="poeAffList">${it.aff.map(a => `<div>◆ ${esc(fmtAffLine(ctx, a))}</div>`).join("")}</div>`;
  } else h += `<div class="poeMiniNote" style="margin:4px 0">无额外词缀</div>`;
  if (it.legTxt) h += `<div class="poeLegTxt">✦ ${esc(it.legTxt)}</div>`;

  normalizeItemSockets(it, deps);
  const sockCount = it.sockets.length;
  const maxS = it.maxSockets || 1;
  h += `<div class="poeBenchBox"><div class="poeBenchTitle">宝石孔 <small>${sockCount}/${maxS}</small>
    ${sockCount < maxS ? `<button type="button" class="poeToolBtn inline" data-poe-hub="drill:${where}:${it.uid || key}">🔨 开孔 50金</button>` : ""}
  </div>`;
  if (!sockCount) {
    h += `<div class="poeMiniNote">无孔装备，点上方「开孔」获得第一个宝石孔。</div>`;
  } else {
    const tIdx = (typeof ctx.hub.sockIdxIdx === "number") ? Math.max(0, Math.min(ctx.hub.sockIdxIdx, sockCount - 1)) : 0;
    h += `<div class="poeSocketChain">`;
    it.sockets.forEach((g, i) => {
      const on = i === tIdx;
      let inner = `<span class="poeSockPlus">+</span>`, col = on ? "#e8c16a" : "#8a7a5c";
      let lb = `空${i + 1}`;
      if (g) {
        if (g.gemKind === "skill") {
          const sk = SKILL_MAP[g.skillId];
          inner = `<span style="color:${sk ? sk.color : "#ffd86a"};font-size:15px;font-weight:800">${sk ? sk.ico : "技"}</span>`;
          col = sk ? sk.color : "#6ad8ff";
          lb = sk ? sk.name.slice(0, 2) : "技能";
        } else {
          const sp = SUPPORT_MAP[g.supId];
          inner = `<span style="color:${sp ? sp.color : "#5be38a"};font-size:13px;font-weight:800">辅</span>`;
          col = sp ? sp.color : "#5be38a";
          lb = sp ? sp.name.slice(0, 2) : "辅助";
        }
      }
      h += `<div class="poeSockNodeWrap">
        <button type="button" class="poeSocketCircle ${on ? "sel" : ""} ${g ? "filled" : ""}" style="border-color:${col};${on ? "box-shadow:0 0 0 2px rgba(232,193,106,.35)" : ""}" data-poe-hub="sockpick:${i}" title="${g ? "已镶宝石（点选可取下）" : "空孔"}">${inner}</button>
        <div class="poeSockNodeLb">${esc(lb)}</div>
      </div>`;
      if (i < it.sockets.length - 1) h += `<div class="poeSockBridge"><i></i></div>`;
    });
    h += `</div>`;

    const curG = it.sockets[tIdx];
    if (curG) {
      const nm = curG.gemKind === "skill" ? (SKILL_MAP[curG.skillId] || {}).name : (SUPPORT_MAP[curG.supId] || {}).name;
      h += `<div class="poeSockActionRow"><span class="poeMiniNote">选中孔 ${tIdx + 1}：${esc(nm || "宝石")}</span><button type="button" class="poeBtn sm" data-poe-hub="unsock:${where}:${key}:${tIdx}">取下回背包</button></div>`;
    }
    // 始终展示背包宝石快捷镶入（优先选中的空孔，否则第一个空孔）——保证有孔可镶时 embedbag 可用
    const freeIdx = it.sockets[tIdx] === null ? tIdx : it.sockets.findIndex(g => !g);
    const bagGems = (player.inv || []).filter(g => g && g.isGem).slice(0, 12);
    if (bagGems.length && sockCount > 0) {
      const destIdx = freeIdx >= 0 ? freeIdx : tIdx;
      const destStr = where === "equip" ? ("equip:" + key) : ("bag:" + it.uid);
      h += `<div class="poeMiniNote" style="margin:6px 0 3px">点宝石镶入${freeIdx >= 0 ? `第 ${destIdx + 1} 空孔` : "空孔（先腾孔）"}：</div>`;
      h += `<div class="poeGemPickList">`;
      for (const g of bagGems) {
        const nm = g.gemKind === "skill" ? (SKILL_MAP[g.skillId] || {}).name : (SUPPORT_MAP[g.supId] || {}).name;
        h += `<button type="button" class="poeGemChip ${g.gemKind}" ${freeIdx >= 0 ? `data-poe-hub="embedbag:${g.uid}:${destStr}:${destIdx}"` : `data-poe-hub="sockpick:${tIdx}"`} title="${esc(nm || "")}">${esc(nm || "宝石")}</button>`;
      }
      h += `</div>`;
    }
  }
  h += `</div>`; // poeBenchBox

  h += `<div class="poeDetBtns">`;
  if (where === "equip") {
    h += `<button type="button" class="poeBtn" data-poe-hub="unequip:${key}">卸下</button>`;
  } else {
    h += `<button type="button" class="poeBtn gold" data-poe-hub="equipbag:${it.uid}">穿上装备${met ? "" : "（属性不足）"}</button>`;
    h += `<button type="button" class="poeBtn danger" data-poe-hub="sellbaguid:${it.uid}">卖 +${it.gold || 5}金</button>`;
  }
  h += `</div>`;
  h += `</div>`;
  return h;
}

function rarityColorFn(ctx, it) {
  return ctx.rarityColor(it);
}

/* ================= 独立技能界面（技能页：8 槽卡片 + 武器需求 + 快捷键绑定 + 20 主动石 + 14 辅助石） ================= */
export function renderPoeSkillsPageHtml(ctx) {
  const { player, s, SLOTS = {}, SKILL_DEFS, SUPPORT_DEFS, SKILL_MAP, SUPPORT_MAP, skillGemHtml, buildSelectedSlot, buildSupportSocket, inputsForAction, inputLabel, supDefAllowCheck, calcSkillSpec, currentWeaponType } = ctx;
  const curWt = currentWeaponType;
  const curWtName = curWt && WEAPON_TYPES[curWt] ? WEAPON_TYPES[curWt].name : "空手";
  const sandboxOn = player._poeSandboxGems !== false;
  const tab = ctx.skillLibTab === "sup" ? "sup" : "active";
  const selIdx = Math.max(0, Math.min(7, buildSelectedSlot || 0));
  const selSl = player.slots[selIdx] || { skill: null, sup: [null, null], on: false };
  const selSk = selSl.skill ? SKILL_MAP[selSl.skill] : null;
  const selSpec = selSk ? calcSkillSpec(selIdx) : null;
  const res = computeTagResonance(player, SKILL_MAP, SUPPORT_MAP, ctx.talentMap || null);

  let h = toastBar(ctx);

  // 顶部一行：当前武器 + 驱动方式 + 研习/装备台入口
  h += `<div class="poeSkillTopBar">
    <span class="poeChip gold" title="技能释放由当前手持武器类型决定">武器：${esc(curWtName)}</span>
    <span class="poeChip ${player._gearDriven ? "blue" : "orange"}">${player._gearDriven ? "装备孔同步中" : "手动配技模式"}</span>
    <span class="poeTopSpacer"></span>
    <button type="button" class="poeChipBtn ${sandboxOn ? "on" : ""}" data-poe-x="togglesandbox" title="开启后可在下方直接研习任意技能石/辅助石；关闭后仅限已拥有宝石或50金购买">研习${sandboxOn ? "开" : "关"}</button>
    <button type="button" class="poeChipBtn" data-poe-x="openhub">去镶嵌装备孔</button>
  </div>`;

  // 手动构筑收益细条（手动上限 > 自动下限 的直观展示）
  h += `<div class="poeManualStrip">
    <span>手动施法 <b class="goldTxt">+18%伤/+5%暴</b></span>
    <span class="poeResNow" style="color:${res.tier ? res.color : "#a49372"}">${res.ico} 共鸣：${res.tier ? `${esc(res.bestName)}·${res.tierLabel}(+${Math.round(res.dmg * 100)}%伤)` : `${esc(res.bestName)} ${res.score}点`}</span>
  </div>`;

  // 一键助手小条（不占 HUD）
  h += `<div class="poeQuickRow">
    <button type="button" class="bpBtn sm" data-poe-auto="skills">⚡ 一键配技</button>
    <button type="button" class="bpBtn sm" data-poe-auto="talents">✦ 一键天赋</button>
    <button type="button" class="bpBtn gold sm" data-poe-auto="full">🔥 一键全托管</button>
  </div>`;

  // 第一阶段：8 槽紧凑小卡（恰好 8 个 [data-slotcard]）
  h += `<div class="poeSlotGrid8">`;
  for (let i = 0; i < 8; i++) {
    const sl = player.slots[i] || { skill: null, sup: [] };
    const sk = sl.skill ? SKILL_MAP[sl.skill] : null;
    const sel = i === selIdx;
    const wOk = sk ? canSkillUseWeapon(sk, curWt) : true;
    const binds = inputsForAction(i, player);
    const keyLb = binds.length ? inputLabel(binds[0]) : "未绑";
    const sups = (sl.sup || []).filter(Boolean);
    h += `<div class="slotCard poeSlotCard poeMiniSlot ${sel ? "sel" : ""} ${!wOk ? "wMismatch" : ""}" data-slotcard="${i}" title="点击选择槽位 ${i + 1}">
      <div class="poeMsTop"><span class="poeMsIdx">${i + 1}</span><span class="poeMsKey">${esc(keyLb.length > 3 ? keyLb.replace("鼠标", "") : keyLb)}</span></div>
      <div class="poeMsIcon">${sk ? skillGemHtml(sk.color, sk.ico) : `<span class="poeEmptyIco">◇</span>`}</div>
      <div class="poeMsName">${sk ? esc(sk.name) : "空槽"}</div>
      <div class="poeMsSupRow">${sk && sk.tags.includes("aura") ? `<span class="poeAuraMini ${sl.on ? "on" : ""}">${sl.on ? "光环·开" : "光环·关"}</span>` : (sups.length ? sups.map(sid => `<i class="poeSupDotMini" title="${esc((SUPPORT_MAP[sid] || {}).name || "")}"></i>`).join("") : `<span class="poeMsNoSup">${sk ? (wOk ? "" : "武器不符") : ""}</span>`)}</div>
    </div>`;
  }
  h += `</div>`; // poeSlotGrid8

  // 第一阶段半：当前选中槽的操作条（辅助孔选择、快捷键改绑、数值一行）
  const otherSup = selSl.sup[buildSupportSocket === 0 ? 1 : 0];
  const curSocketSup = selSl.sup[buildSupportSocket];
  const curBinds = inputsForAction(selIdx, player).map(k => inputLabel(k)).join("/") || "未绑定";
  h += `<div class="poeSelBar">
    <div class="poeSelLine">
      <b class="poeSelTitle">槽 ${selIdx + 1} · ${selSk ? esc(selSk.name) : "空槽"}</b>
      ${selSk ? `<span class="poeChip ${canSkillUseWeapon(selSk, curWt) ? "green" : "red"}">需${esc(skillWeaponLabel(selSk))}</span>` : ""}
      <span class="poeSelKeyLabel">快捷键 ${esc(curBinds)}</span>
      <button type="button" class="bpBtn sm" data-act="rebind" data-target="${selIdx}">改绑…</button>
      <button type="button" class="bpBtn sm" data-act="quickmouse" data-target="${selIdx}" data-mouse="MouseLeft" title="绑定到鼠标左键">左键</button>
      <button type="button" class="bpBtn sm" data-act="quickmouse" data-target="${selIdx}" data-mouse="MouseRight" title="绑定到鼠标右键">右键</button>
      ${selSk && selSk.tags.includes("aura") ? `<button type="button" class="bpBtn sm gold" data-act="aura" data-slot="${selIdx}">${selSl.on ? "关光环" : "开光环"}</button>` : ""}
    </div>
    <div class="poeSelLine">
      <span class="poeMiniNote">辅助连携孔（点选要装/改哪孔）：</span>
      ${[0, 1].map(si => {
        const sid = selSl.sup[si];
        const sp = sid ? SUPPORT_MAP[sid] : null;
        const selS = buildSupportSocket === si;
        return `<button type="button" class="poeSupSockChip ${selS ? "sel" : ""} ${sid ? "filled" : ""}" data-socketpick="${si}" data-slot="${selIdx}">${si + 1}孔：${sp ? esc(sp.name) : "空"}</button>`;
      }).join("")}
      ${curSocketSup ? `<button type="button" class="bpBtn sm danger" data-clear-sup="${buildSupportSocket}">卸下</button>` : ""}
    </div>
    ${selSpec ? `<div class="poeSelSpecLine">${selSpec.isAura
      ? `光环 · 保留 ${selSpec.reservePct}% 法力上限 · 对兼容技能常驻加成`
      : `蓝耗 ${selSpec.mpCost} · CD ${selSpec.cd.toFixed(2)}s · 均伤 <b>${Math.round(selSpec.rawPerHit)}</b> · 暴击 ${selSpec.critChance.toFixed(1)}% · 范围 ${selSpec.aoeR.toFixed(1)}m${skillMatchesResonance(selSk.tags, res) ? ` · <span style="color:${res.color}">吃共鸣加成</span>` : ""}`}</div>`
      : `<div class="poeSelSpecLine">点下方<b>主动技能石</b>装入此槽，再点<b>辅助孔</b>装被动辅助石。</div>`}
  </div>`;

  // 第二阶段：宝石库 Tab（主动技能石 / 辅助石）——只渲染当前 Tab 网格，屏幕不再一屏塞 34 张卡
  const activeCount = SKILL_DEFS.length, supCount = SUPPORT_DEFS.length;
  h += `<div class="poeLibBar">
    <div class="poeLibTabs">
      <button type="button" class="poeLibTab ${tab === "active" ? "on" : ""}" data-poe-x="skilllibtab" data-libtab="active">主动技能石 (${activeCount})</button>
      <button type="button" class="poeLibTab ${tab === "sup" ? "on" : ""}" data-poe-x="skilllibtab" data-libtab="sup">辅助石 (${supCount})</button>
    </div>
    <button type="button" class="poeToolBtn ${ctx.showHelp ? "on" : ""}" data-poe-x="skillhelp" title="规则说明">?</button>
  </div>`;
  if (ctx.showHelp) {
    h += `<div class="poeHelpBox">主动技能石决定你会什么招式（释放受武器类型限制，不受职业限制）；辅助石被动连携强化技能（多重投射、连锁、穿透等）。<b>暴击时释放 CoC / 受伤时释放 CWDT</b> 等功能性触发机关适合手动围绕暴击/承伤精配。<br>目标孔装备栏可指定新技能石优先镶进哪件装备；本页「点宝石装槽」为<b>手动配技</b>（技能随时换，不随换装备而丢失，且自动绑定空闲快捷键）。</div>`;
  }

  // 目标镶嵌部位紧凑一行（仅当用户想看装备孔时展开在 details 内，保持界面干净）
  h += `<div class="poeGemPoolWrap">`;
  if (tab === "active") {
    h += `<div class="gemGrid poeSkillGemGrid">`;
    for (const sk of SKILL_DEFS) {
      const wOk = canSkillUseWeapon(sk, curWt);
      const inSlot = player.slots.some(x => x && x.skill === sk.id);
      const wtLb = skillWeaponLabel(sk);
      h += `<div class="gemItem poeGemCard ${inSlot ? "on" : ""} ${!wOk ? "wDim" : ""}" data-gem="${sk.id}" title="${esc(sk.desc || sk.name)}">
        <div class="poeGemCardL">${skillGemHtml(sk.color, sk.ico, false)}</div>
        <div class="poeGemCardTx">
          <div class="gName">${esc(sk.name)} ${inSlot ? `<small class="poeInSlotTag">已装</small>` : ""}</div>
          <div class="gTag"><span class="poeMiniWT ${wOk ? "" : "bad"}">${esc(wtLb)}</span> · ${sk.tags.map(t => (ctx.tagLabel ? ctx.tagLabel(t) : t)).slice(0, 2).join(" ")}</div>
        </div>
      </div>`;
    }
    h += `</div>`;
  } else {
    h += `<div class="gemGrid poeSupGemGrid">`;
    for (const sp of SUPPORT_DEFS) {
      let reason = null;
      if (!selSk) reason = "先选主动技能";
      else {
        const r = supDefAllowCheck(sp, selSk, otherSup);
        if (r !== true) reason = r;
      }
      const on = curSocketSup === sp.id;
      h += `<div class="gemItem poeGemCard supCard ${on ? "on" : ""} ${reason ? "dis" : ""}" data-sup="${sp.id}" data-reason="${esc(reason || "")}" title="${esc(sp.desc || sp.name)}${reason ? "（当前不可用：" + esc(reason) + "）" : ""}">
        <div class="poeGemCardL">${skillGemHtml(sp.color, sp.ico, true)}</div>
        <div class="poeGemCardTx">
          <div class="gName">${esc(sp.name)}</div>
          <div class="gTag">${reason ? `<span class="poeReasonTxt">${esc(String(reason).slice(0, 10))}</span>` : `蓝耗×${sp.mpMul}`}</div>
        </div>
      </div>`;
    }
    h += `</div>`;
  }
  h += `</div>`;

  // 进阶装备孔镶嵌（折叠收纳，默认不占屏）
  const eqOrder = ["weapon", "chest", "helm", "gloves", "boots", "ring", "amulet"];
  h += `<details class="poeAdvBox"><summary>高级：宝石镶入装备孔（装备驱动连携）· 当前目标：${POE_DATA_TARGET_LABEL(ctx.uiState ? ctx.uiState.targetEq : "auto", SLOTS)}</summary>`;
  h += `<div class="poeTargetRow"><span class="poeMiniNote">新技能石优先镶入：</span>`;
  h += `<button type="button" class="poeToolBtn ${(ctx.uiState ? ctx.uiState.targetEq : "auto") === "auto" ? "on" : ""}" data-poe-x="picktarget" data-tgt="auto">自动</button>`;
  for (const ek of eqOrder) {
    const on = (ctx.uiState ? ctx.uiState.targetEq : "auto") === ek;
    h += `<button type="button" class="poeToolBtn ${on ? "on" : ""}" data-poe-x="picktarget" data-tgt="${ek}">${(SLOTS[ek] ? SLOTS[ek].name : ek)}</button>`;
  }
  h += `</div>`;
  if (ctx.gearGroups && ctx.gearGroups.length) {
    h += `<div class="poeMiniNote" style="margin-top:4px">装备孔已连携技能（点选切换槽位）：</div><div class="poeOwnedSkillRow">`;
    ctx.gearGroups.slice(0, 8).forEach(g => {
      const sk = SKILL_MAP[g.skill];
      if (!sk) return;
      const slIdx = player.slots.findIndex(x => x && x.skill === g.skill);
      h += `<button type="button" class="poeToolBtn" data-poe-x="jumpgearslot" data-slot="${slIdx >= 0 ? slIdx : 0}">${sk.ico}${esc(sk.name)}<small>(${esc(g.itemName.slice(0, 4))})</small></button>`;
    });
    h += `</div>`;
  }
  h += `<div class="poeMiniNote" style="margin-top:4px">提示：在下方 Tab 点技能/辅助默认直接装到上方选中的槽位（手动配技）；若想像《流放之路》一样镶进装备孔，请点右侧「去镶嵌装备孔」打开装备台。</div>`;
  h += `</details>`;
  return h;
}
function POE_DATA_TARGET_LABEL(t, SLOTS) {
  if (t === "auto" || !t) return "自动";
  return (SLOTS && SLOTS[t]) ? SLOTS[t].name : String(t);
}

function toastBar(ctx) {
  return ctx.toastHtml ? ctx.toastHtml() : "";
}

/* ================= 64 节点共享星盘 SVG（6 职业出发点、旅途小点、功能天赋、Keystone） ================= */
export function renderPoeTalentSvgHtml(ctx) {
  const { player, TALENT_NODES, TALENT_MAP, TALENT_GROUP_COLOR, canAllocTalent, isTalentLit } = ctx;
  const litSet = new Set(player.talents || []);
  if (player.cls && CLASS_START_TALENT[player.cls]) litSet.add(CLASS_START_TALENT[player.cls]);
  const cx = 530, cy = 380;
  let s = `<svg id="talentSvg" viewBox="0 0 1060 760" xmlns="http://www.w3.org/2000/svg">`;
  s += `<style>
    #talentSvg .poeStartNode:hover .startHalo{stroke:#ffffff;stroke-width:3}
    #talentSvg .tnode:not(.on):not(.isMajor) .tLab{opacity:0}
    #talentSvg .tnode:hover .tLab{opacity:1;fill:#fff3c8}
    #talentSvg .tnode.fnNode .fnInner{stroke:#c8f0ff;stroke-width:1.2}
  </style>`;

  // 背景内环/外环装饰与扇区文字
  s += `<circle cx="${cx}" cy="${cy}" r="128" fill="none" stroke="#27365a" stroke-width="1.2" stroke-dasharray="3 6"/>`;
  s += `<circle cx="${cx}" cy="${cy}" r="212" fill="none" stroke="#27365a" stroke-width="1" stroke-dasharray="4 7"/>`;
  s += `<circle cx="${cx}" cy="${cy}" r="292" fill="none" stroke="#3a4668" stroke-width="1" stroke-dasharray="2 8" opacity=".7"/>`;
  s += `<circle cx="${cx}" cy="${cy}" r="34" fill="rgba(30,42,72,.45)" stroke="#4e608c" stroke-width="1.2"/>`;
  s += `<text x="${cx}" y="${cy - 2}" text-anchor="middle" fill="#d8e4ff" font-size="13" font-weight="700">共享星网</text><text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="#8fa8e8" font-size="10">64 星点 · 6 起点</text>`;

  // 扇区小标签（4 大星群）
  const sectorLabels = [
    { deg: -120, r: 335, t: "星蓝 · 奥术护盾", c: TALENT_GROUP_COLOR.star },
    { deg: -60, r: 335, t: "秘金 · 光环触发", c: TALENT_GROUP_COLOR.rune },
    { deg: 0, r: 352, t: "风羽 · 弹幕锐眼", c: TALENT_GROUP_COLOR.wind },
    { deg: 120, r: 335, t: "赤刃 · 物理狂怒", c: TALENT_GROUP_COLOR.blade },
    { deg: 60, r: 338, t: "旷野旅途区", c: "#b8c8e8" },
    { deg: 180, r: 338, t: "铁壁旅途区", c: "#b8c8e8" }
  ];
  for (const sl of sectorLabels) {
    const a = sl.deg * Math.PI / 180, x = cx + sl.r * Math.cos(a), y = cy + sl.r * Math.sin(a);
    s += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" fill="${sl.c}" font-size="12" font-weight="700" opacity=".72">${sl.t}</text>`;
  }

  // 无向连线去重绘制
  const drawn = new Set();
  for (const n of TALENT_NODES) {
    for (const nb of (n.links || n.req || [])) {
      if (!TALENT_MAP[nb]) continue;
      const key = n.id < nb ? n.id + "|" + nb : nb + "|" + n.id;
      if (drawn.has(key)) continue;
      drawn.add(key);
      const p = TALENT_MAP[nb];
      const bothLit = litSet.has(n.id) && litSet.has(nb);
      const frontier = !bothLit && ((litSet.has(n.id) && canAllocTalent(nb, player).ok) || (litSet.has(nb) && canAllocTalent(n.id, player).ok));
      if (bothLit) s += `<line x1="${p.x}" y1="${p.y}" x2="${n.x}" y2="${n.y}" stroke="#f2cb6c" stroke-width="2.6" opacity=".9" style="filter:drop-shadow(0 0 4px rgba(242,203,108,.5))"/>`;
      else if (frontier) s += `<line x1="${p.x}" y1="${p.y}" x2="${n.x}" y2="${n.y}" stroke="#9ec4ff" stroke-width="2" stroke-dasharray="4 3" opacity=".78"/>`;
      else s += `<line x1="${p.x}" y1="${p.y}" x2="${n.x}" y2="${n.y}" stroke="#2e3d60" stroke-width="1.8" stroke-dasharray="3 5" opacity=".8"/>`;
    }
  }

  // 节点本体
  for (const n of TALENT_NODES) {
    const isStart = !!n.isStart;
    const on = isStart ? isTalentLit(n.id, player) : litSet.has(n.id);
    const ownStart = player.cls && CLASS_START_TALENT[player.cls] === n.id;
    const c = isStart ? { ok: false } : canAllocTalent(n.id, player);
    const col = isStart ? (n.clsColor || "#ffd86a") : (TALENT_GROUP_COLOR[n.group] || "#9ad8ff");
    const clsStr = "tnode" + (on ? " on" : "") + (c.ok ? " okable" : "") + (n.keystone ? " keystone" : "") + (n.fn ? " fnNode" : "") + (isStart ? " poeStartNode" : "") + (n.isMajor ? " isMajor" : "");

    s += `<g class="${clsStr}" data-tal="${n.id}">`;
    s += `<circle class="hitC" cx="${n.x}" cy="${n.y}" r="${isStart || n.keystone ? 30 : 21}" fill="transparent" pointer-events="all"></circle>`;
    if (isStart) {
      const otherStart = !ownStart;
      s += `<circle class="startHalo" cx="${n.x}" cy="${n.y}" r="27" fill="${otherStart ? "rgba(20,28,46,.9)" : "rgba(54,40,16,.92)"}" stroke="${on ? col : "#475878"}" stroke-width="${ownStart ? 3.2 : 1.8}" ${otherStart ? 'stroke-dasharray="4 3"' : ""}/>`;
      s += `<circle class="ring" cx="${n.x}" cy="${n.y}" r="20" style="fill:${on ? "#2c2412" : "#111a2e"};stroke:${col}"/>`;
      s += `<text x="${n.x}" y="${n.y + 6}" text-anchor="middle" font-size="17" font-weight="800" fill="${col}">${esc(n.emblem || "✦")}</text>`;
      const shortLb = n.name.replace("出发点", "起点");
      s += `<text x="${n.x}" y="${n.y + 44}" text-anchor="middle" font-size="11.5" font-weight="700" fill="${ownStart ? "#ffe08a" : "#aebce0"}">${esc(shortLb)}</text>`;
      if (ownStart) s += `<text x="${n.x}" y="${n.y - 34}" text-anchor="middle" font-size="10" font-weight="700" fill="#8ef0a8">本职业起点</text>`;
    } else if (n.keystone) {
      s += `<circle cx="${n.x}" cy="${n.y}" r="23" fill="none" stroke="${on ? col : "#4e5d80"}" stroke-width="1.2" opacity=".6"/>`;
      s += `<circle class="ring" cx="${n.x}" cy="${n.y}" r="16" style="${on ? `fill:#2a2212;stroke:${col}` : ""}"/>`;
      s += `<text x="${n.x}" y="${n.y + 5}" text-anchor="middle" font-size="15" fill="${on ? col : (c.ok ? "#dce8ff" : "#7b8db0")}" font-weight="700">✦</text>`;
      s += `<text class="tLab" x="${n.x}" y="${n.y + 34}" style="font-size:11.5px;font-weight:700">${esc(n.name)}</text>`;
    } else if (n.fn) {
      const r = 13, pts = `${n.x},${n.y - r} ${n.x + r},${n.y} ${n.x},${n.y + r} ${n.x - r},${n.y}`;
      s += `<circle class="ring" cx="${n.x}" cy="${n.y}" r="15" style="fill:#0e1828;stroke:${on ? col : "#2f3d60"};stroke-width:1"/>`;
      s += `<polygon class="fnInner" points="${pts}" fill="${on ? col : (c.ok ? "#2b4468" : "#1a2740")}" stroke="${on ? "#ffffff" : col}" stroke-width="1.4"/>`;
      s += `<text x="${n.x}" y="${n.y + 4}" text-anchor="middle" font-size="11" font-weight="800" fill="${on ? "#0d1320" : "#d8ecff"}">机</text>`;
      s += `<text class="tLab" x="${n.x}" y="${n.y + 31}" style="font-size:11px;fill:${on ? "#ffe49e" : "#8fd8f0"}">${esc(n.name)}</text>`;
    } else if (n.cat === "travel") {
      s += `<circle class="ring" cx="${n.x}" cy="${n.y}" r="${c.ok ? 8.5 : 7}" style="${on ? `fill:#2a2212;stroke:${col}` : `fill:#121c30;stroke:${c.ok ? "#9ec4ff" : "#4a5c84"};stroke-width:1.8`}"/>`;
      s += `<text class="tLab" x="${n.x}" y="${n.y + 22}" style="font-size:10px">${esc(n.name)}</text>`;
    } else {
      s += `<circle class="ring" cx="${n.x}" cy="${n.y}" r="11" style="${on ? `fill:#2a2212;stroke:${col}` : ""}"/>`;
      s += `<text x="${n.x}" y="${n.y + 4}" text-anchor="middle" font-size="10" fill="${on ? col : (c.ok ? "#dce8ff" : "#7b8db0")}" font-weight="700">${on ? "✓" : (c.ok ? "·" : "")}</text>`;
      s += `<text class="tLab" x="${n.x}" y="${n.y + 25}" style="font-size:10.5px">${esc(n.name)}</text>`;
    }
    s += `</g>`;
  }
  s += `</svg>`;
  return s;
}

// 星盘节点详情 Tooltip（含功能性机制说明、距离当前已点亮区域最短绕路点数）
export function renderPoeTalentTooltip(ctx, id) {
  const { player, TALENT_MAP, canAllocTalent, esc: _e } = ctx;
  const n = TALENT_MAP[id];
  if (!n) return "";
  const lit = isTalentLit(id, player);
  let effTxt = "";
  const labelMap = {
    str: "力量", dex: "敏捷", vit: "体能", int: "智慧", physPct: "物理伤害%", elemPct: "元素伤害%", spellPct: "法术伤害%",
    allDmgPct: "所有伤害%", critAdd: "暴击率", critMultAdd: "暴击伤害倍", asPct: "攻速%", msPct: "移速%", cdrPct: "冷却缩减%",
    esPct: "护盾%", armorPct: "护甲%", hpPct: "生命%", mpFlat: "法力", lsAdd: "吸血", projAdd: "额外投射", projSpdPct: "投射速度%",
    aoeAdd: "范围%", resEff: "抗保留", auraEff: "光环效果%", minionDmg: "召唤伤%", minionCap: "额外幽魂"
  };
  const parts = [];
  for (const k in (n.eff || {})) {
    if (!n.eff[k]) continue;
    if (k.startsWith("ks_")) continue;
    if (labelMap[k]) {
      const v = n.eff[k];
      parts.push(`${labelMap[k]} +${k === "critMultAdd" ? v : v}`);
    }
  }
  effTxt = parts.join(" · ") || (n.fn || n.keystone ? "特殊机制天赋（效果见下方描述）" : "");
  let pathHtml = "";
  if (!lit && !n.isStart) {
    const info = talentCostToReach(id, player, TALENT_MAP);
    const reach = info && typeof info === "object" ? info : { cost: 0, path: [] };
    const pNames = (reach.path || []).map(x => (TALENT_MAP[x] ? TALENT_MAP[x].name : x));
    pathHtml = `<div class="tt-aff" style="color:#ffd86a">最短绕路：从已点亮星区到此处还需点亮 <b>${reach.cost}</b> 个星点</div>` +
      (pNames.length ? `<div class="tt-base" style="font-size:11px;max-width:280px">推荐路径：${pNames.slice(0, 10).map(esc).join(" → ")}${pNames.length > 10 ? " …" : ""}</div>` : "");
  }
  const kindTag = n.isStart ? `<span style="color:#8ef0a8">[职业出发点]</span>` : n.keystone ? `<span style="color:#ffd86a">[核心 Keystone]</span>` : n.fn ? `<span style="color:#7ce8ff">[功能性机制天赋]</span>` : n.cat === "travel" ? `<span style="color:#b8c8e8">[旅途属性节点]</span>` : `<span style="color:#9fb4d8">[天赋节点]</span>`;
  const can = n.isStart ? { ok: false, why: ownStartWhy(ctx.player, id) } : canAllocTalent(id, ctx.player);
  return `<div class="tt-name">${esc(n.name)} ${kindTag}</div>
    <div class="tt-base" style="margin:4px 0">${effTxt ? `<div style="color:#8ea8ff">${esc(effTxt)}</div>` : ""}</div>
    <div class="tt-cmp" style="margin-top:4px;line-height:1.6;color:#e8dcc4">${esc(n.desc || "")}</div>
    ${pathHtml}
    <div style="margin-top:6px;font-size:11px;color:${lit ? "#8ef0a8" : (can.ok ? "#ffd86a" : "#ff9a80")}">${lit ? "✓ 已点亮" : (can.ok ? "✓ 可点亮（点击消耗 1 天赋点）" : esc(can.why))}</div>`;
}
function ownStartWhy(p, id) {
  return p.cls && CLASS_START_TALENT[p.cls] === id ? "本职业出发点已自动点亮（0 消耗）" : "其他职业出发点：本职业不能作为出发点点亮（但可沿相邻旅途路径绕经其周边星区）";
}
