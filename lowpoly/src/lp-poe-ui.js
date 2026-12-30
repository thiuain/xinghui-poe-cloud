// 《星辉秘境》PoE 构筑系统 HTML / SVG 渲染器（纯函数输出字符串，不直接改游戏状态）
import {
  WEAPON_TYPES, WEAPON_TYPE_KEYS, CLASS_START_INFO, CLASS_RING_ORDER, CLASS_START_TALENT,
  ARMOR_ARCH_INFO, skillWtypesOf, skillWeaponLabel, skillWeaponFullLabel, canSkillUseWeapon,
  normalizeItemSockets, itemReqText, itemReqMissingText, itemArchLabel, isItemReqMet,
  collectItemSocketGroups, collectEquippedSocketGroups, talentCostToReach, isTalentLit
} from "./lp-poe-data.js";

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
  const {
    player, s, SLOTS, RARITY, SKILL_MAP, SUPPORT_MAP, deps, hub, rarityColor, affName
  } = ctx;
  const attrs = { str: s.str, dex: s.dex, int: s.int };
  const wc = player.equip.weapon && isItemReqMet(player.equip.weapon, attrs)
    ? (player.equip.weapon.wtype || "sword") : null;

  // 解析当前选中的物品
  let selIt = null, selWhere = hub.selWhere || "equip", selKey = hub.selKey || "weapon";
  if (selWhere === "equip") {
    selIt = player.equip[selKey] || player.equip.weapon || Object.values(player.equip).find(Boolean) || null;
    if (!selIt || selIt !== player.equip[selKey]) {
      selKey = selIt ? Object.keys(player.equip).find(k => player.equip[k] === selIt) : "weapon";
      selWhere = "equip";
    }
  } else {
    selIt = player.inv.find(x => x.uid === selKey) || player.inv[0] || null;
    if (!selIt && player.equip.weapon) { selIt = player.equip.weapon; selWhere = "equip"; selKey = "weapon"; }
  }

  let h = "";
  // 顶部标题栏（大号金边深色 ✕ 关闭钮，绝不叠在浅色底上）
  h += `<div class="poeHubHead">
    <div>
      <div class="poeHubTitle">🛡 战术装备台 <span class="poeHubSub">角色装备 · 背包物品栏 · 宝石孔镶嵌</span></div>
      <div class="poeHubHintLine">点击左侧穿戴部位可卸下或镶嵌 · 点击背包物品查看属性与镶嵌 · 快捷键 <b>I</b> / <b>C</b> 开关，<b>Esc</b> 或右上角 <b>✕</b> 关闭</div>
    </div>
    <div class="poeHubHeadR">
      <span class="poeGoldPill">💰 ${player.gold || 0} 金</span>
      ${player.points > 0 ? `<span class="poePtPill">属性点 +${player.points}</span>` : ""}
      <button type="button" class="closeX poeCloseX" id="invCloseX" data-close="invPanel" title="关闭装备界面（Esc）" aria-label="关闭">✕</button>
    </div>
  </div>`;

  if (hub.msg) h += `<div class="poeHubMsg ${hub.msgErr ? "err" : ""}">${esc(hub.msg)}</div>`;

  h += `<div class="poeHubGrid">`;

  /* ---------- 左栏：装备栏（穿在身上） ---------- */
  h += `<div class="poeCol poeColEquip">
    <div class="poeColHead"><span>⚔ 装备栏（穿在身上）</span><small>7 部位</small></div>
    <div id="equipRow" class="poeDoll">`;

  const dollPos = {
    helm: [1, 1], amulet: [3, 1],
    weapon: [1, 2], chest: [3, 2],
    gloves: [1, 3], ring: [3, 3],
    boots: [2, 4]
  };
  for (const slot of ["helm", "weapon", "gloves", "boots", "chest", "amulet", "ring"]) {
    const [gx, gy] = dollPos[slot];
    const it = player.equip[slot];
    const sInfo = SLOTS[slot] || { name: slot };
    const rc = it ? rarityColor(it) : "#3c485e";
    const fail = it && !isItemReqMet(it, attrs);
    const sel = selWhere === "equip" && selKey === slot;
    const wLabel = it && slot === "weapon" ? `<span class="poeCellWT">${(WEAPON_TYPES[it.wtype || "sword"] || WEAPON_TYPES.sword).name}</span>` : "";
    h += `<div class="poeDollCell ${sel ? "sel" : ""} ${fail ? "reqFail" : ""}" style="grid-column:${gx};grid-row:${gy}" data-poe-hub="selEquip:${slot}" title="${sInfo.name}${it ? "：" + esc(it.name) : "（空）"}">
      <div class="poeCellTop"><span>${sInfo.name}</span>${wLabel}</div>
      <div class="poeCellBox ${it ? "" : "empty"}" style="border-color:${it ? rc : "#33405a"};${it ? `box-shadow:inset 0 0 14px ${rc}22` : ""}">
        ${it ? itemIconSvgHtml(it, sInfo.ico, 42) : slotSilhouetteSvg(slot, 34)}
        ${it ? `<span class="poeIlv">${it.ilvl || 1}</span>` : ""}
        ${fail ? `<span class="poeFailBadge" title="${esc(itemReqMissingText(it, attrs))}">需求不足</span>` : ""}
      </div>
      ${socketDotsHtml(it, deps)}
    </div>`;
  }

  // 中间纸娃娃角色剪影块（跨 3 行）
  const clsIco = (ctx.clsIco || "⚔️");
  h += `<div class="poeAvatarBox" style="grid-column:2;grid-row:1 / span 3">
    <svg viewBox="0 0 80 130" width="80" height="122" style="display:block">
      <defs><radialGradient id="avGlow" cx="50%" cy="40%" r="55%"><stop offset="0%" stop-color="#ffd86a" stop-opacity=".32"/><stop offset="100%" stop-color="#ffd86a" stop-opacity="0"/></radialGradient></defs>
      <ellipse cx="40" cy="62" rx="38" ry="56" fill="url(#avGlow)"/>
      <circle cx="40" cy="27" r="14" fill="#2c3850" stroke="#d8b468" stroke-width="1.6"/>
      <path d="M22 48 Q40 40 58 48 L62 86 L50 86 L48 118 L33 118 L30 86 L18 86Z" fill="#2c3850" stroke="#d8b468" stroke-width="1.6"/>
      <text x="40" y="76" text-anchor="middle" font-size="22">${clsIco}</text>
    </svg>
    <div class="poeAvLv">Lv.${player.level} ${wc ? "持" + WEAPON_TYPES[wc].name : "空手/普攻"}</div>
  </div>`;

  // 第 4 行两侧放镶嵌统计
  let sockSkillN = 0, sockSupN = 0, sockFreeN = 0;
  for (const k in player.equip) {
    const it = player.equip[k];
    if (!it || it.isGem || !Array.isArray(it.sockets)) continue;
    for (const g of it.sockets) {
      if (!g) sockFreeN++;
      else if (g.gemKind === "skill") sockSkillN++;
      else if (g.gemKind === "sup") sockSupN++;
    }
  }
  h += `<div class="poeMiniStatCard" style="grid-column:1;grid-row:4"><b>${sockSkillN}</b><span>身上主动石</span></div>`;
  h += `<div class="poeMiniStatCard" style="grid-column:3;grid-row:4"><b>${sockSupN}</b><span>身上辅助石</span></div>`;
  h += `</div>`; // #equipRow

  // 精简属性与加点
  const addBtn = k => player.points > 0 ? `<button type="button" class="poePlusBtn" data-poe-hub="addstat:${k}" title="消耗 1 点属性点 +1（剩余 ${player.points} 点）">+1</button>` : `<span class="poePlusDis">+1</span>`;
  h += `<div class="poeAttrBox">
    <div class="poeAttrRow"><span>力量 <small>近战/力装</small></span><b>${s.str}</b>${addBtn("str")}</div>
    <div class="poeAttrRow"><span>敏捷 <small>弓匕/敏装</small></span><b>${s.dex}</b>${addBtn("dex")}</div>
    <div class="poeAttrRow"><span>体能 <small>生命护甲</small></span><b>${s.vit}</b>${addBtn("vit")}</div>
    <div class="poeAttrRow"><span>智慧 <small>法术/智装</small></span><b>${s.int}</b>${addBtn("int")}</div>
  </div>
  <div class="poeQuickStats">
    <span>生命 <b>${Math.round(player.hp)}/${s.maxhp}</b></span><span>护盾 <b style="color:#7ce8ff">${Math.round(player.shield || 0)}/${s.es}</b></span>
    <span>伤害 <b>${Math.round(s.dmg || 0)}</b></span><span>暴击 <b>${(s.crit || 0).toFixed ? (s.crit || 0).toFixed(0) : (s.crit || 0)}%</b></span>
  </div>`;

  h += `<div class="poeModeBox">
    <div>技能栏模式：<b style="color:${player._gearDriven ? "#8ef0a8" : "#ffd86a"}">${player._gearDriven ? "装备孔位驱动" : "手动/预设自由搭配"}</b></div>
    <div class="poeMiniNote">在身上装备孔里镶入或取下主动技能石，技能栏会自动按装备孔刷新；也可按 <b>K</b> 在技能界面自由调配与改键。</div>
  </div>`;
  h += `</div>`; // left col

  /* ---------- 中栏：物品栏（背包格子） ---------- */
  const filt = hub.filter || "all";
  const bagItems = [];
  for (let i = 0; i < player.inv.length; i++) {
    const it = player.inv[i];
    if (filt === "equip" && it.isGem) continue;
    if (filt === "gem" && !it.isGem) continue;
    bagItems.push({ it, idx: i });
  }
  h += `<div class="poeCol poeColBag">
    <div class="poeColHead"><span>🎒 物品栏（背包 ${player.inv.length}/20）</span><small>${sockFreeN} 个身上空孔可镶</small></div>
    <div class="poeBagTools">
      ${[["all", "全部"], ["equip", "装备"], ["gem", "宝石"]].map(([k, lb]) => `<button type="button" class="poeToolBtn ${filt === k ? "on" : ""}" data-poe-hub="filter:${k}">${lb}</button>`).join("")}
      <span style="flex:1"></span>
      <button type="button" class="poeToolBtn" data-poe-hub="sortbag">整理</button>
    </div>
    <div id="invGrid" class="poeBagGrid">`;
  for (let i = 0; i < 20; i++) {
    const entry = bagItems[i]; // 过滤时紧凑显示在对应格子
    const it = entry ? entry.it : null;
    const sel = it && selWhere === "bag" && selIt && it.uid === selIt.uid;
    if (!it) {
      h += `<div class="poeSlot empty" aria-hidden="true"><span class="poeEmptyDot"></span></div>`;
      continue;
    }
    const rc = rarityColor(it);
    const icon = it.isGem
      ? itemIconSvgHtml(it, it.gemKind === "sup" ? "辅" : "技", 38)
      : itemIconSvgHtml(it, SLOTS[it.slot] ? SLOTS[it.slot].ico : "✦", 38);
    h += `<div class="slot poeSlot ${it.isGem ? "gemCell" : "equipCell"} ${sel ? "sel" : ""}" style="border-color:${sel ? "#ffd86a" : rc};${sel ? "box-shadow:0 0 0 2px rgba(255,216,106,.35),inset 0 0 12px rgba(255,216,106,.14)" : ""}" data-poe-hub="selBag:${it.uid}" data-uid="${it.uid}" title="${esc(it.name)}">
      ${icon}
      ${!it.isGem ? socketDotsHtml(it, deps) : `<span class="poeGemTag">${it.gemKind === "skill" ? "主动" : "辅助"}</span>`}
      ${!it.isGem ? `<span class="poeIlv">${it.ilvl || 1}</span>` : ""}
    </div>`;
  }
  h += `</div>`; // #invGrid
  h += `<div class="poeBagFoot">
    <div class="poeBagSellRow">
      <button type="button" class="poeToolBtn" data-poe-hub="sellrar:0">卖白装</button>
      <button type="button" class="poeToolBtn" data-poe-hub="sellrar:1">卖蓝装</button>
      <span class="poeMiniNote">（只卖装备，绝不出售技能石/辅助石）</span>
    </div>
    <div class="poeLegendRow">
      <span><i class="sd" style="background:#ff8066"></i>主动技能石孔</span>
      <span><i class="sd" style="background:#5be38a"></i>辅助石孔</span>
      <span><i class="sd empty" style="display:inline-block"></i>空孔</span>
    </div>
  </div>`;
  h += `</div>`; // middle col

  /* ---------- 右栏：物品详情与镶嵌台 ---------- */
  h += `<div class="poeCol poeColDetail"><div class="poeColHead"><span>🔍 详情与镶嵌工坊</span><small>${selIt ? (selWhere === "equip" ? "身上穿戴中" : "在背包") : "未选择"}</small></div>`;
  if (!selIt) {
    h += `<div class="poeDetailEmpty">点击左侧穿戴装备或中间背包物品查看详情。<br/>双击背包装备可直接穿戴；双击背包宝石可镶入当前有空孔的武器。</div>`;
  } else {
    h += detailCardHtml(ctx, selIt, selWhere, selKey, attrs, wc);
  }
  h += `</div>`; // right col

  h += `</div>`; // .poeHubGrid
  return h;
}

function detailCardHtml(ctx, it, where, key, attrs, curWeaponType) {
  const { player, SLOTS, RARITY, SKILL_MAP, SUPPORT_MAP, deps, affName } = ctx;
  const rc = it.isGem ? (it.gemKind === "sup" ? "#5be38a" : "#6ad8ff") : rarityColorFn(ctx, it);
  let h = `<div class="poeDetailCard">`;
  h += `<div class="poeDetTitleRow">
    <div class="poeDetIcon" style="border-color:${rc}">${it.isGem
      ? itemIconSvgHtml(it, it.gemKind === "sup" ? "辅" : "技", 44)
      : itemIconSvgHtml(it, SLOTS[it.slot] ? SLOTS[it.slot].ico : "✦", 44)}</div>
    <div style="flex:1;min-width:0">
      <div class="poeDetName" style="color:${rc}">${esc(it.name)}</div>
      <div class="poeDetSub">${it.isGem
        ? (it.gemKind === "skill" ? "主动技能石 · 镶入装备孔学习" : "辅助技能石 · 被动连携强化")
        : `${itemArchLabel(it)} · ${SLOTS[it.slot] ? SLOTS[it.slot].name : it.slot} · ilvl ${it.ilvl || 1}`}</div>
    </div>
  </div>`;

  if (it.isGem) {
    if (it.gemKind === "skill") {
      const sk = SKILL_MAP[it.skillId];
      const wtLabel = skillWeaponLabel(it.skillId);
      const okW = canSkillUseWeapon(it.skillId, curWeaponType);
      h += `<div class="poeDetDesc" style="color:#d8e4ff">${sk ? esc(sk.desc) : ""}</div>`;
      h += `<div class="poeReqBox">
        <div>技能类型：<b>主动技能石</b>（任何职业都能镶嵌学习，无职业锁）</div>
        <div>释放武器需求：<b style="color:#ffd86a">${esc(skillWeaponFullLabel(it.skillId))}</b></div>
        <div style="color:${okW ? "#7ef0a8" : "#ff8a70"}">${okW
          ? `✓ 当前武器（${curWeaponType ? WEAPON_TYPES[curWeaponType].name : "无"}）可以直接释放`
          : `✗ 当前手持${curWeaponType ? WEAPON_TYPES[curWeaponType].full : "无"}——可以学会镶嵌，但需换用【${wtLabel}】才能释放`}</div>
      </div>`;
    } else {
      const sp = SUPPORT_MAP[it.supId];
      h += `<div class="poeDetDesc" style="color:#c8f0d4">${sp ? esc(sp.desc) : ""}</div>`;
      h += `<div class="poeReqBox"><div>作用方式：<b>被动加成 / 机制改造</b>，镶在同一件装备上自动辅助兼容的主动技能</div><div>蓝耗倍率：<b>×${sp ? sp.mpMul : 1}</b></div></div>`;
    }
    // 镶嵌操作区：镶到身上哪件装备？
    h += `<div class="poeBenchBox"><div class="poeBenchTitle">选择要镶入的装备（优先填入选中孔或第一个空孔）</div>`;
    const eqOrder = ["weapon", "chest", "helm", "gloves", "boots", "ring", "amulet"];
    for (const ek of eqOrder) {
      const eIt = player.equip[ek];
      if (!eIt || eIt.isGem) continue;
      normalizeItemSockets(eIt, deps);
      const freeIdx = eIt.sockets.findIndex(g => !g);
      const sNm = SLOTS[ek].name;
      if (freeIdx < 0) {
        const canDrill = eIt.sockets.length < (eIt.maxSockets || 1);
        h += `<div class="poeEmbedRow"><span class="poeEmbedEqName">${sNm} · ${esc(eIt.name)}</span><span class="poeEmbedFull">孔已满${canDrill ? "" : "（满孔上限）"}</span></div>`;
        continue;
      }
      const useIdx = (it.uid === ctx.hub.prefGemUid && ctx.hub.targetSockIdx >= 0 && eIt.sockets[ctx.hub.targetSockIdx] === null) ? ctx.hub.targetSockIdx : freeIdx;
      h += `<button type="button" class="poeEmbedBtn" data-poe-hub="embedbag:${it.uid}:${ek}:${useIdx}">
        镶入【${sNm}·${esc(eIt.name)}】第 ${useIdx + 1} 空孔 ${it.gemKind === "skill" ? "→ 学会此技能" : "→ 辅助连携"}
      </button>`;
    }
    h += `</div>`;
    h += `<div class="poeDetBtns"><button type="button" class="poeBtn danger" data-poe-hub="sellbaguid:${it.uid}">出售（+${it.gold || 32} 金）</button></div>`;
  } else {
    // 装备详情
    const met = isItemReqMet(it, attrs);
    h += `<div class="poeReqBox">
      <div>属性需求：${itemReqText(it)} ${met ? `<span style="color:#7ef0a8">✓ 达标</span>` : `<span style="color:#ff6a55">✗ 未达标</span>`}</div>`;
    if (!met) h += `<div style="color:#ff8a70">${esc(itemReqMissingText(it, attrs))}（力量/敏捷/智慧可通过属性点与星盘提升）</div>`;
    if (it.slot === "weapon") h += `<div>武器类型：<b style="color:${(WEAPON_TYPES[it.wtype || "sword"] || WEAPON_TYPES.sword).color}">${esc(itemArchLabel(it))}</b> · 基础伤害 <b>${it.dmg || 0}</b></div>`;
    else if (it.armor) h += `<div>基础护甲：<b>${it.armor}</b></div>`;
    h += `</div>`;

    if (it.aff && it.aff.length) {
      h += `<div class="poeAffList">${it.aff.map(a => `<div>◆ ${esc(affName ? affName(a) : (a.k + " +" + a.v))}</div>`).join("")}</div>`;
    } else h += `<div class="poeMiniNote" style="margin:4px 0">无额外词缀</div>`;
    if (it.legTxt) h += `<div class="poeLegTxt">✦ ${esc(it.legTxt)}</div>`;

    // 孔位镶嵌台（连珠线 + 圆孔 + 取下/镶入）
    normalizeItemSockets(it, deps);
    h += `<div class="poeBenchBox">
      <div class="poeBenchTitle">宝石孔镶嵌台 <span class="poeMiniNote">（${it.sockets.length} / ${it.maxSockets || 1} 孔 · 有些装备天生无孔）</span></div>`;
    if (!it.sockets.length) {
      h += `<div class="poeMiniNote" style="color:#c8b28a;margin:4px 0">这件装备当前 <b>0 孔（无孔装备）</b>，不能镶嵌宝石。</div>`;
      if (it.sockets.length < (it.maxSockets || 1)) {
        h += `<button type="button" class="poeEmbedBtn" data-poe-hub="drill:${where}:${it.uid || key}">🔨 开孔打孔（50 金 → 获得第 1 个孔）</button>`;
      }
    } else {
      const tIdx = (typeof ctx.hub.sockIdxIdx === "number") ? Math.max(0, Math.min(ctx.hub.sockIdxIdx, Math.max(0, it.sockets.length - 1))) : 0;
      h += `<div class="poeSocketChain">`;
      it.sockets.forEach((g, i) => {
        const on = i === tIdx;
        let inner = `<span class="poeSockPlus">+</span>`, col = on ? "#ffd86a" : "#7e8da8";
        if (g) {
          if (g.gemKind === "skill") {
            const sk = SKILL_MAP[g.skillId];
            inner = `<span style="color:${sk ? sk.color : "#6ad8ff"};font-size:15px;font-weight:800">${sk ? sk.ico : "技"}</span>`;
            col = sk ? sk.color : "#6ad8ff";
          } else {
            const sp = SUPPORT_MAP[g.supId];
            inner = `<span style="color:${sp ? sp.color : "#5be38a"};font-size:14px;font-weight:800">辅</span>`;
            col = sp ? sp.color : "#5be38a";
          }
        }
        h += `<div class="poeSockNodeWrap">
          <button type="button" class="poeSocketCircle ${on ? "sel" : ""} ${g ? "filled" : ""}" style="border-color:${col};${on ? `box-shadow:0 0 0 3px rgba(255,216,106,.3),0 0 12px ${col}66` : ""}" data-poe-hub="sockpick:${i}" title="${g ? (g.gemKind === "skill" ? (SKILL_MAP[g.skillId] || {}).name : (SUPPORT_MAP[g.supId] || {}).name) : "空孔（点击选择）"}">${inner}</button>
          <div class="poeSockNodeLb">${g ? (g.gemKind === "skill" ? ((SKILL_MAP[g.skillId] || {}).name || "技能").slice(0, 2) : ((SUPPORT_MAP[g.supId] || {}).name || "辅助").slice(0, 2)) : "空孔"}</div>
        </div>`;
        if (i < it.sockets.length - 1) h += `<div class="poeSockBridge"><i></i></div>`;
      });
      h += `</div><div class="poeMiniNote" style="margin:4px 0 6px">规则：同一件装备上的辅助石自动连给兼容的主动石（就近分配，每颗主动最多 2 颗辅助）。</div>`;

      // 当前选中孔位操作
      const curG = it.sockets[tIdx];
      if (curG) {
        const nm = curG.gemKind === "skill" ? (SKILL_MAP[curG.skillId] || {}).name : (SUPPORT_MAP[curG.supId] || {}).name;
        h += `<div class="poeSockActionRow">
          <span>第 ${tIdx + 1} 孔：<b style="color:${curG.gemKind === "skill" ? "#6ad8ff" : "#5be38a"}">${esc(nm || "宝石")}</b></span>
          <button type="button" class="poeBtn sm" data-poe-hub="unsock:${where}:${key}:${tIdx}">取下回背包</button>
        </div>`;
      } else {
        // 列出背包里的宝石可直接点镶进这个孔
        const gems = player.inv.filter(g => g.isGem);
        h += `<div class="poeMiniNote" style="margin:2px 0 4px">镶入背包宝石到 <b>第 ${tIdx + 1} 孔</b>（点击直接镶入）：</div>`;
        if (!gems.length) h += `<div class="poeMiniNote" style="color:#7e8da8">背包里暂无宝石。击杀怪物会掉落技能石与辅助石，也可在【K · 技能】界面研习或购买。</div>`;
        else {
          h += `<div class="poeGemPickList">`;
          for (const g of gems.slice(0, 10)) {
            const gLabel = g.gemKind === "skill" ? (SKILL_MAP[g.skillId] || {}).name : (SUPPORT_MAP[g.supId] || {}).name;
            const wcTag = g.gemKind === "skill" ? `<small>需${skillWeaponLabel(g.skillId)}</small>` : `<small>辅助</small>`;
            h += `<button type="button" class="poeGemChip ${g.gemKind}" data-poe-hub="embedbag:${g.uid}:${where === "equip" ? ("equip:" + key) : ("bag:" + it.uid)}:${tIdx}" title="镶入当前这件装备的第 ${tIdx + 1} 孔">${esc(gLabel || "宝石")} ${wcTag}</button>`;
          }
          h += `</div>`;
          // 注意：若当前装备在背包里（where === "bag"），不能直接镶在未穿戴装备上后立刻生效？——支持镶进背包装备，穿上时生效！
        }
      }
      if (it.sockets.length < (it.maxSockets || 1)) {
        h += `<button type="button" class="poeToolBtn" style="margin-top:6px" data-poe-hub="drill:${where}:${it.uid || key}">🔨 再开一个孔（50 金，上限 ${it.maxSockets}）</button>`;
      }
    }
    h += `</div>`; // poeBenchBox

    h += `<div class="poeDetBtns">`;
    if (where === "equip") {
      h += `<button type="button" class="poeBtn" data-poe-hub="unequip:${key}">卸下装备到背包</button>`;
    } else {
      const failDis = !met;
      h += `<button type="button" class="poeBtn gold" data-poe-hub="equipbag:${it.uid}" style="${failDis ? "opacity:.6;border-color:#ff6a55" : ""}">穿上装备${failDis ? "（属性不足将失败）" : ""}</button>`;
      h += `<button type="button" class="poeBtn danger" data-poe-hub="sellbaguid:${it.uid}">出售（+${it.gold || 5} 金）</button>`;
    }
    h += `</div>`;
  }
  h += `</div>`;
  return h;
}
function rarityColorFn(ctx, it) {
  return ctx.rarityColor(it);
}

/* ================= 独立技能界面（技能页：8 槽卡片 + 武器需求 + 快捷键绑定 + 20 主动石 + 14 辅助石） ================= */
export function renderPoeSkillsPageHtml(ctx) {
  const {
    player, s, SKILL_DEFS, SUPPORT_DEFS, SKILL_MAP, SUPPORT_MAP, SKILL_ICO_TAG,
    buildSelectedSlot, buildSupportSocket, inputsForAction, inputLabel, actionDisplayName,
    supDefAllowCheck, calcSkillSpec, stats, skillGemHtml, tagLabel
  } = ctx;
  const curWeaponType = ctx.currentWeaponType;
  const selSl = player.slots[buildSelectedSlot] || { skill: null, sup: [null, null], on: false };
  const selSk = selSl.skill ? SKILL_MAP[selSl.skill] : null;
  const curSocketSup = selSl.sup[buildSupportSocket];
  const ui = ctx.uiState || {};
  const sandboxOn = player._poeSandboxGems !== false;

  // 统计每个技能石在身上的镶嵌数和背包持有数
  const ownedBagSkill = {}, equippedSkill = {}, ownedBagSup = {};
  for (const it of player.inv) {
    if (!it || !it.isGem) continue;
    if (it.gemKind === "skill") ownedBagSkill[it.skillId] = (ownedBagSkill[it.skillId] || 0) + 1;
    else ownedBagSup[it.supId] = (ownedBagSup[it.supId] || 0) + 1;
  }
  const slotToEquip = {};
  const gearGroups = ctx.gearGroups || [];
  if (player._gearDriven) {
    for (let i = 0; i < gearGroups.length && i < 8; i++) {
      const g = gearGroups[i];
      if (g.skill && SKILL_MAP[g.skill]) equippedSkill[g.skill] = (equippedSkill[g.skill] || 0) + 1;
      slotToEquip[i] = { itemName: g.itemName, equipKey: g.equipKey };
    }
  } else {
    // 即便处于手动模式也统计身上镶嵌数供展示
    for (const k in player.equip) {
      const it = player.equip[k];
      if (!it || !Array.isArray(it.sockets)) continue;
      for (const g of it.sockets) if (g && g.gemKind === "skill") equippedSkill[g.skillId] = (equippedSkill[g.skillId] || 0) + 1;
    }
  }

  let h = "";
  h += `<div class="poeSkillBanner">
    <div class="poeSkillBannerL">
      <b>💎 技能石镶嵌体系（PoE 式）：</b>技能来自<b>主动技能石</b>，镶进装备孔即可学习，<b>无职业锁</b>（任何职业可学任何技能）；
      <b>武器决定能否释放</b>（弓专属技能必须持弓）。<b>辅助石</b>提供被动加成，镶在同一件装备上自动连给主动技能。
    </div>
    <div class="poeSkillBannerR">
      <span class="poeChip ${player._gearDriven ? "green" : "gold"}">${player._gearDriven ? "装备孔驱动中" : "手动/预设搭配中"}</span>
      <button type="button" class="bpBtn sm ${sandboxOn ? "gold" : ""}" data-poe-x="togglesandbox" title="开启：点未拥有的技能宝石免费研习并镶入装备空孔；关闭：未拥有的技能需花 50 金购买或打怪掉落">研习模式：${sandboxOn ? "开" : "关（硬核掉落/金币）"}</button>
      <button type="button" class="bpBtn sm" data-poe-x="openhub">🛡 打开装备镶嵌台（I）</button>
    </div>
  </div>`;

  h += `<div class="poeTargetRow">
    <span class="bpMiniNote">从宝石库镶入时的目标装备：</span>
    ${[["auto", "自动选空孔"], ["weapon", "武器"], ["chest", "胸甲"], ["helm", "头盔"], ["gloves", "手套"], ["boots", "靴子"]].map(([k, lb]) =>
      `<button type="button" class="bpBtn sm ${(ui.targetEq || "auto") === k ? "gold" : ""}" data-poe-x="picktarget" data-tgt="${k}">${lb}</button>`).join("")}
    <span class="bpMiniNote">当前手持武器：<b style="color:#ffd86a">${curWeaponType ? WEAPON_TYPES[curWeaponType].full : "无（或属性不足未生效）"}</b></span>
  </div>`;

  h += toastBar(ctx);

  h += `<div class="skillsLayout poeSkillsLayout">`; // 左 8 槽 / 右 宝石库
  h += `<div class="slotList">`;

  for (let i = 0; i < 8; i++) {
    const sl = player.slots[i] || { skill: null, sup: [null, null], on: false };
    const sk = sl.skill ? SKILL_MAP[sl.skill] : null;
    const isSel = buildSelectedSlot === i;
    const isAura = sk && sk.tags.includes("aura");
    const wt = sk ? skillWtypesOf(sk) : ["any"];
    const wOk = sk ? canSkillUseWeapon(sk, curWeaponType) : true;
    const wBadge = sk
      ? `<span class="poeChip ${wt.includes("any") ? "blue" : "orange"}" title="释放此技能所需武器类型">武器：${esc(skillWeaponLabel(sk))}</span>
         <span class="poeChip ${wOk ? "green" : "red"}">${wOk ? "✓ 当前可释放" : "✗ 武器不符"}</span>`
      : `<span class="poeChip dim">空槽 · 镶入技能石</span>`;
    const keys = inputsForAction(i, player).map(k => inputLabel(k));
    const keyTxt = keys.length ? keys.join(" / ") : `<span style="color:#ff8a70">未绑键</span>`;

    const supGem = (idx) => {
      const sid = sl.sup[idx];
      const selCls = (isSel && buildSupportSocket === idx) ? " socketPickSel" : "";
      if (sid && SUPPORT_MAP[sid]) {
        return `<span data-socketpick="${idx}" data-slot="${i}" title="选择辅助孔 ${idx + 1}（当前：${esc(SUPPORT_MAP[sid].name)}）" class="socketWrap${selCls}" style="display:inline-flex">${skillGemHtml(SUPPORT_MAP[sid].color, SUPPORT_MAP[sid].ico, true)}</span>`;
      }
      return `<span data-socketpick="${idx}" data-slot="${i}" class="socketEmpty${selCls}" title="空辅助孔：点击后到右侧选辅助石镶嵌">+</span>`;
    };

    h += `<div class="slotCard poeSlotCard${isSel ? " sel" : ""}${isAura && sl.on ? " auraOnCard" : ""}${sk && !wOk ? " wMismatch" : ""}" data-slotcard="${i}">
      <div class="scIdx">${i + 1}</div>
      ${sk ? skillGemHtml(sk.color, sk.ico) : `<span class="gemHex poeEmptyHex"><span class="glyph">+</span></span>`}
      <div class="scMain">
        <div class="scNameRow">
          <span class="scName" style="${sk ? "color:" + sk.color : "color:#8c9ab8"}">${sk ? sk.name : `空技能槽 ${i + 1}`}</span>
          ${sk ? sk.tags.slice(0, 2).map(t => `<span class="scTag">${esc(SKILL_ICO_TAG(t))}</span>`).join("") : ""}
          ${isAura && sl.on ? `<span class="scTag" style="color:#ffd86a;border-color:#ffd86a">光环中</span>` : ""}
        </div>
        <div class="poeWTLine">${wBadge}</div>
        <div class="scSupRow">
          <span class="bpMiniNote">辅助：</span>${supGem(0)}${supGem(1)}
          ${sl.sup[0] || sl.sup[1] ? `<span class="bpMiniNote" style="color:#8ee8a0">${sl.sup.filter(Boolean).map(id => SUPPORT_MAP[id].short).join("+")}</span>` : `<span class="bpMiniNote">未连辅助</span>`}
          ${slotToEquip[i] ? `<span class="poeChip dim" title="该技能来自身上装备孔">孔：${esc(String(slotToEquip[i].itemName).slice(0, 5))}</span>` : ""}
        </div>
      </div>
      <div class="scBtns">
        <span class="scKeyPill" title="当前绑定快捷键">${keyTxt}</span>
        <div style="display:flex;gap:3px;flex-wrap:wrap;justify-content:flex-end">
          <button type="button" class="bpBtn sm" data-act="rebind" data-target="${i}" title="自由改绑键盘键或鼠标键">改键</button>
          <button type="button" class="bpBtn sm" data-act="quickmouse" data-target="${i}" data-mouse="MouseRight" title="绑定到鼠标右键">右键</button>
          ${isAura ? `<button type="button" class="bpBtn sm ${sl.on ? "danger" : "gold"}" data-act="aura" data-slot="${i}">${sl.on ? "关" : "开"}</button>` : ""}
        </div>
      </div>
    </div>`;
  }

  h += `</div><div>`; // 右栏开始
  h += `<div class="pickerBox"><div class="bpSectionTitle" style="margin-top:0">主动技能石库（${SKILL_DEFS.length} 种 · 无职业锁 · 武器定释放）
    <span style="font-size:11px;color:#9ab0d8">点技能：优先镶入装备空孔并学习</span></div>`;
  h += `<div class="gemGrid poeSkillGemGrid">`;
  for (const sk of SKILL_DEFS) {
    const on = selSl.skill === sk.id;
    const bagN = ownedBagSkill[sk.id] || 0, eqN = equippedSkill[sk.id] || 0;
    const wOk = canSkillUseWeapon(sk, curWeaponType);
    const wtTxt = skillWeaponLabel(sk);
    let statusTag;
    if (eqN > 0) statusTag = `<span class="gTag" style="color:#8ef0a8">身上已镶${eqN > 1 ? "×" + eqN : ""}</span>`;
    else if (bagN > 0) statusTag = `<span class="gTag" style="color:#6ad8ff">背包×${bagN}</span>`;
    else if (sandboxOn) statusTag = `<span class="gTag" style="color:#ffd86a">研习镶入</span>`;
    else statusTag = `<span class="gTag" style="color:#ffb86a">50金购入</span>`;
    h += `<div class="gemItem poeGemCard${on ? " on" : ""}" data-gem="${sk.id}" data-tipkind="skill" title="${esc(skillWeaponFullLabel(sk))}｜${esc(sk.desc)}">
      ${skillGemHtml(sk.color, sk.ico)}
      <div class="poeGemCardTx">
        <div class="gName">${sk.name} <span class="poeMiniWT ${wOk ? "" : "bad"}">${wOk ? "✓" : "武"}</span></div>
        <div class="gTag">需：${esc(wtTxt)}</div>
        ${statusTag}
      </div>
    </div>`;
  }
  h += `</div></div>`;

  // 辅助宝石库
  h += `<div class="pickerBox"><div class="bpSectionTitle" style="margin-top:0">辅助宝石库（${SUPPORT_DEFS.length} 颗 · 给技能被动加成/改机制）
    <span style="font-size:11px;color:#8ee8a0">→ 连给槽位 ${buildSelectedSlot + 1}（辅助孔 ${buildSupportSocket + 1}）</span></div>`;
  h += `<div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;flex-wrap:wrap">
    <span class="bpMiniNote">目标孔：</span>
    <button type="button" class="bpBtn sm ${buildSupportSocket === 0 ? "gold" : ""}" data-set-socket="0">孔1${selSl.sup[0] ? ":" + SUPPORT_MAP[selSl.sup[0]].short : "(空)"}</button>
    <button type="button" class="bpBtn sm ${buildSupportSocket === 1 ? "gold" : ""}" data-set-socket="1">孔2${selSl.sup[1] ? ":" + SUPPORT_MAP[selSl.sup[1]].short : "(空)"}</button>
    ${curSocketSup ? `<button type="button" class="bpBtn sm danger" data-clear-sup="1">卸下【${SUPPORT_MAP[curSocketSup].name}】</button>` : ""}
  </div>`;
  h += `<div class="gemGrid poeSupGemGrid">`;
  const otherSocketSup = selSl.sup[buildSupportSocket === 0 ? 1 : 0];
  for (const sp of SUPPORT_DEFS) {
    let reason = null;
    if (!selSk) reason = "先选一颗主动技能";
    else {
      const r = supDefAllowCheck(sp, selSk, otherSocketSup);
      if (r !== true) reason = r;
    }
    const on = curSocketSup === sp.id;
    h += `<div class="gemItem poeGemCard${on ? " on" : ""}${reason ? " dis" : ""}" data-sup="${sp.id}" data-reason="${esc(reason || "")}" title="${esc(sp.desc)}">
      ${skillGemHtml(sp.color, sp.ico, true)}
      <div class="poeGemCardTx"><div class="gName">${sp.name}</div>
      <div class="gTag">${reason ? `<span style="color:#ff9a80">${esc(String(reason).slice(0, 8))}</span>` : `蓝耗×${sp.mpMul}`}</div></div>
    </div>`;
  }
  h += `</div><div class="bpMiniNote" style="margin-top:6px">辅助石是被动的技能强化（多重投射、穿透、连锁、附加元素、暴击时释放、受伤释放等）。当槽位来自装备孔时，辅助石会真实镶进同一件装备的空孔并自动连携。</div></div>`;

  // 实战数值预览
  h += `<div class="pickerBox" style="margin-bottom:0"><div class="bpSectionTitle" style="margin-top:0;color:#9fe0ff">槽位 ${buildSelectedSlot + 1} · 实时面板</div>`;
  if (selSk) {
    const sp = calcSkillSpec(buildSelectedSlot);
    const wOk = canSkillUseWeapon(selSk, curWeaponType);
    h += `<div class="bpMiniNote">${selSk.name} · 释放武器需求：<b style="color:${wOk ? "#8ef0a8" : "#ff8a70"}">${esc(skillWeaponLabel(selSk))}</b></div>`;
    h += `<div class="specGrid">`;
    h += `<div>蓝耗：<b>${sp.isAura ? "保留型" : sp.mpCost}</b></div><div>冷却：<b>${sp.isAura ? "开关型" : sp.cd.toFixed(2) + "s"}</b></div>`;
    if (sp.isMinion) h += `<div>幽魂上限：<b>${sp.minionCap}</b></div><div>召唤倍率：<b>×${sp.minionDmgMul.toFixed(2)}</b></div>`;
    else if (!sp.isAura && !selSk.tags.includes("buff")) {
      h += `<div>均伤（未暴击）：<b>${Math.round(sp.rawPerHit)}</b></div><div>暴击：<b>${sp.critChance.toFixed(1)}% / ${sp.critMult.toFixed(2)}×</b></div>`;
      if (sp.projCount) h += `<div>投射物数：<b>${sp.projCount}</b></div>`;
      if (sp.aoeR) h += `<div>范围半径：<b>${sp.aoeR.toFixed(2)}</b></div>`;
    }
    h += `</div>`;
  } else {
    h += `<div class="bpMiniNote" style="padding:8px 0;line-height:1.7">此槽位暂无技能。<br/>方式一：点右侧<b>主动技能石库</b>镶嵌学习（会自动绑快捷键）。<br/>方式二：打开【装备 I】把掉落/背包里的技能石镶进装备孔。<br/>方式三：在【职业·星盘】页一键装载预设。</div>`;
  }
  h += `</div>`;

  h += `</div></div>`; // end 右列 + skillsLayout
  return h;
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
