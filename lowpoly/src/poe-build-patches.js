// PoE 构筑系统主补丁集：由 build-lowpoly.mjs 在 esbuild 前调用
// 依赖：lp-poe-data.js（纯数据/规则）、lp-poe-ui.js（HTML 渲染）、lp-poe-runtime.js（运行时注入）、lp-poe.css
export function applyPoePatches({ rep, repRange, readSrc }) {
  const POE_CSS = readSrc("lp-poe.css");
  const POE_RUNTIME = readSrc("lp-poe-runtime.js");

  /* ============ 1. 模块导入 & CSS ============ */
  rep('import {LP_MOBILE} from "./lp-mobile.js";',
`import {LP_MOBILE} from "./lp-mobile.js";
import * as POE_DATA from "./lp-poe-data.js";
import * as POE_UI from "./lp-poe-ui.js";`);

  rep("</head>", '<style id="poeCss">\n' + POE_CSS + '\n</style>\n</head>');

  /* ============ 2. 主动技能定义扩展（PoE 技能石 + 武器类型） ============ */
  rep(`const SKILL_MAP = {};
for (const s of SKILL_DEFS) SKILL_MAP[s.id] = s;`,
`// ---- PoE 主动技能石扩展：新增弓/匕首/锤专属技能，并给所有技能标注可用武器类型 ----
for (const _pd of POE_DATA.NEW_SKILL_DEFS) if (!SKILL_DEFS.some(x => x.id === _pd.id)) SKILL_DEFS.push(_pd);
for (const _sk of SKILL_DEFS) { const _wt = POE_DATA.SKILL_WTYPES[_sk.id]; if (!_sk.wtypes && _wt) _sk.wtypes = _wt.slice(); }
const SKILL_MAP = {};
for (const s of SKILL_DEFS) SKILL_MAP[s.id] = s;`);

  rep(`aura: "光环", move: "位移", buff: "增益", ground: "地面" }[t] || t : "";`,
      `aura: "光环", move: "位移", buff: "增益", ground: "地面", bow: "弓术" }[t] || t : "";`);

  /* ============ 3. 共享六边形星盘（6 职业出发点 + 跨区绕路） ============ */
  rep(`const TALENT_MAP = {};
for (const t of TALENT_NODES) TALENT_MAP[t.id] = t;`,
`POE_DATA.setupSharedStarMap(TALENT_NODES);
const TALENT_MAP = {};
for (const t of TALENT_NODES) TALENT_MAP[t.id] = t;`);

  rep(`function canAllocTalent(id, p = player) {
  const n = TALENT_MAP[id];
  if (!n) return { ok: false, why: "节点不存在" };
  p.talents = p.talents || [];
  if (p.talents.includes(id)) return { ok: false, why: "已点亮" };
  if ((p.talentPoints || 0) <= 0) return { ok: false, why: "天赋点不足（升级 +1，深入一层 +2）" };
  const okReq = n.req.some(r => p.talents.includes(r));
  if (n.req.length && !okReq) return { ok: false, why: "需先点亮相邻前置星点" };
  return { ok: true, why: "" };
}`,
`function canAllocTalent(id, p = player) {
  return POE_DATA.canAllocTalentShared(id, p, TALENT_MAP);
}`);

  rep(`function talentTooltipHtml(id) {
  const n = TALENT_MAP[id];`,
`function talentTooltipHtml(id) {
  try { const _ph = poeRenderTalentTooltip(id); if (_ph) return _ph; } catch (e) {}
  const n = TALENT_MAP[id];`);

  // sumTalents：自动把本职业出发点算作已点亮（出发点免费且不占点数）
  rep(`  const list = (p && p.talents) || [];
  for (const id of list) {`,
`  let list = (p && p.talents) || [];
  const _stId = p && p.cls && POE_DATA.CLASS_START_TALENT[p.cls];
  if (_stId && list.indexOf(_stId) < 0) list = list.concat([_stId]);
  for (const id of list) {`);

  rep(`    ks_bloodthirst: 0, ks_barrage: 0, ks_eb: 0, ks_coc: 0 };`,
`    ks_bloodthirst: 0, ks_barrage: 0, ks_eb: 0, ks_coc: 0,
    fnPierce: 0, fnChain: 0, fnAtkArc: 0, fnKillNova: 0, fnEsSteady: 0, fnBlock: 0, fnThorns: 0, fnCritMinion: 0,
    fnMoveFire: 0, fnStationary: 0, fnPassiveEcho: 0, fnLowlifeRage: 0 };`);

  /* ============ 4. 装备生成：武器 base / 孔位 / 属性需求 ============ */
  rep(`  const it={uid:itemUid++,slot,rar,ilvl,aff:[],base:pick(BASES[slot])};`,
`  const it={uid:itemUid++,slot,rar,ilvl,aff:[],base:pick(BASES[slot])};
  if(slot==="weapon"){const wb=pick(POE_DATA.POE_WEAPON_BASES);it.base=wb.name;it.wtype=wb.wtype;}`);

  rep(`  it.gold=Math.round((4+ilvl*3)*(it.rar+1)*R(.8,1.2));
  return it;
}

/* ---------------- 玩家 ---------------- */`,
`  it.gold=Math.round((4+ilvl*3)*(it.rar+1)*R(.8,1.2));
  POE_DATA.finalizeGeneratedItem(it, poeDeps());
  return it;
}

/* ---------------- 玩家 ---------------- */`);

  // 属性需求未达标的装备：词缀/传奇全部不生效
  rep(`function affSum(k){let v=0;for(const s in player.equip){const it=player.equip[s];if(!it)continue;for(const a of it.aff)if(a.k===k)v+=a.v;}return v;}`,
`function affSum(k){let v=0;for(const s in player.equip){const it=player.equip[s];if(!it||it._reqFail)continue;for(const a of it.aff)if(a.k===k)v+=a.v;}return v;}`);

  rep(`  for (const s in p.equip) {
    const k = legendKeyOf(p.equip[s]);
    if (k) out.add(k);
  }`,
`  for (const s in p.equip) {
    if (p.equip[s] && p.equip[s]._reqFail) continue;
    const k = legendKeyOf(p.equip[s]);
    if (k) out.add(k);
  }`);

  // 传奇试用装备：标准化（孔/需求/wtype），但预设传奇不卡属性需求
  rep(`  const old = p.equip[L.slot];
  if (old) {
    if (p.inv.length < 20) p.inv.push(old);
    else spawnDrop({ kind: "item", item: old, x: p.x + 0.4, y: p.y });
  }
  p.equip[L.slot] = it;`,
`  const old = p.equip[L.slot];
  if (old) {
    if (p.inv.length < 20) p.inv.push(old);
    else spawnDrop({ kind: "item", item: old, x: p.x + 0.4, y: p.y });
  }
  try { if (it.slot === "weapon" && !it.wtype) it.wtype = POE_DATA.inferWeaponType(it.base || it.name); POE_DATA.finalizeGeneratedItem(it, poeDeps()); it.req = {}; } catch (e) {}
  p.equip[L.slot] = it;`);

  /* ============ 5. 新开局 0 技能 + 存档规范化 ============ */
  rep(`function newPlayer(){
  const p={x:0,y:0,r:.3,level:1,exp:0,gold:0,potions:3,
    str:10,dex:10,vit:10,int:10,points:10,path:[],target:null,
    hp:1,mp:1,atkT:0,hurtT:0,buffT:0,dead:false,kills:0,
    cds:[0,0,0,0,0,0,0,0],potionCd:0,equip:{},inv:[],
    face:0,animT:0,atkAnim:0,moving:false,vx:0,vy:0,stepT:0,
    cls:selectedStartClass||"slayer",shield:0,esDelay:0,talentPoints:6,talents:[],cwdtAcc:0,_maxDepthVisited:1};
  normalizeBuildState(p);
  p.slots=defaultLoadoutForClass(p.cls);
  p.binds=defaultBindsForClass(p.cls);
  return p;
}`,
`function newPlayer(){
  const p={x:0,y:0,r:.3,level:1,exp:0,gold:0,potions:3,
    str:10,dex:10,vit:10,int:10,points:10,path:[],target:null,
    hp:1,mp:1,atkT:0,hurtT:0,buffT:0,dead:false,kills:0,
    cds:[0,0,0,0,0,0,0,0],potionCd:0,equip:{},inv:[],
    face:0,animT:0,atkAnim:0,moving:false,vx:0,vy:0,stepT:0,
    cls:selectedStartClass||"slayer",shield:0,esDelay:0,talentPoints:6,talents:[],cwdtAcc:0,_maxDepthVisited:1};
  normalizeBuildState(p);
  return p;
}`);

  rep(`  p.talents = p.talents.filter((id, i) => TALENT_MAP[id] && p.talents.indexOf(id) === i);`,
`  p.talents = p.talents.filter((id, i) => TALENT_MAP[id] && !TALENT_MAP[id].isStart && p.talents.indexOf(id) === i);`);

  rep(`  const defSlots = defaultLoadoutForClass(p.cls);
  if (!Array.isArray(p.slots)) p.slots = JSON.parse(JSON.stringify(defSlots));
  while (p.slots.length < 8) p.slots.push(JSON.parse(JSON.stringify(defSlots[p.slots.length])));`,
`  const defSlots = [];
  for (let _i = 0; _i < 8; _i++) defSlots.push({ skill: null, sup: [null, null], on: false });
  if (!Array.isArray(p.slots)) p.slots = JSON.parse(JSON.stringify(defSlots));
  while (p.slots.length < 8) p.slots.push({ skill: null, sup: [null, null], on: false });`);

  rep(`  if (!p.binds || typeof p.binds !== "object") p.binds = defaultBindsForClass(p.cls);`,
`  if (!p.binds || typeof p.binds !== "object") p.binds = { MouseLeft: "move", KeyQ: "potion" };`);

  rep(`  // 补缺默认未冲突项
  const defs = defaultBinds();
  for (const k of Object.keys(defs)) {
    if (cleanBinds[k] === undefined && Object.values(cleanBinds).indexOf(defs[k]) < 0) cleanBinds[k] = defs[k];
  }
  p.binds = cleanBinds;
  if (!inputsForAction("move", p).length) rebindInput("MouseLeft", "move", p);
}`,
`  // PoE 规则：不再自动补发技能快捷键；只保证基础操作键（左键移动 / Q 药水）
  if (cleanBinds.KeyQ === undefined && Object.values(cleanBinds).indexOf("potion") < 0) cleanBinds.KeyQ = "potion";
  p.binds = cleanBinds;
  if (!inputsForAction("move", p).length) rebindInput("MouseLeft", "move", p);
  if (typeof p._poeSandboxGems !== "boolean") p._poeSandboxGems = true;
}`);

  rep(`  player._mh=s.maxhp;player._mm=s.maxmp;player._um=s.usableMp;
}`,
`  player._mh=s.maxhp;player._mm=s.maxmp;player._um=s.usableMp;
  if (player._gearDriven && typeof syncSkillSlotsFromGear === "function") { try { syncSkillSlotsFromGear(false); } catch (e) {} }
}`);

  /* ============ 6. 开局流程：裸技能 + 带孔旧剑 + 初始技能石 ============ */
  rep(`  if (fresh) {
    clearMinionsAndGrounds();
    heldInputs.clear();
    player.slots = defaultLoadoutForClass(player.cls);
    player.binds = defaultBindsForClass(player.cls);
    const cls = CLASSES[player.cls] || CLASSES.slayer;
    if (cls.startWeapon) player.equip.weapon = { uid: 0, slot: "weapon", rar: 0, ilvl: 1, name: cls.startWeapon, base: cls.startWeapon, dmg: 9, aff: [], gold: 5 };
    recalc(true);
    log("欢迎来到 Build 沙盒：左键移动/普攻，右键技能，中键控场。按 <b style='color:#ffd86a'>K</b> 打开技能连携、自由改键与星盘天赋！");
  } else {`,
`  if (fresh) {
    clearMinionsAndGrounds();
    heldInputs.clear();
    applyFreshStartBuildState();
    recalc(true);
    log("欢迎来到星辉秘境：左键移动/普攻（持弓·魔杖为远程普攻），Q 药水。按 <b style='color:#ffd86a'>I</b> 打开装备台，把背包里的技能石镶进装备孔即可学会技能；按 <b style='color:#ffd86a'>K</b> 打开技能/星盘构筑。");
  } else {`);

  rep(`  if(fresh){player=newPlayer();depth=1;recalc(true);
    player.equip.weapon={uid:0,slot:"weapon",rar:0,ilvl:1,name:"旅人的旧剑",base:"旅人的旧剑",dmg:8,aff:[],gold:5};
    recalc(true);genLevel(1);`,
`  if(fresh){player=newPlayer();depth=1;recalc(true);
    player.equip.weapon={uid:0,slot:"weapon",rar:0,ilvl:1,name:"旅人的旧剑",base:"旅人的旧剑",dmg:8,aff:[],gold:5,wtype:"sword",req:{}};
    recalc(true);genLevel(1);`);

  rep(`    player=Object.assign(newPlayer(),d.p);player.path=[];player.target=null;player.dead=false;normalizeBuildState(player);
    depth=d.depth;itemUid=d.itemUid||1;`,
`    player=Object.assign(newPlayer(),d.p);player.path=[];player.target=null;player.dead=false;normalizeBuildState(player);
    player._gearDriven=false; player._socketSig=POE_DATA.computeSocketGemSig(player, poeDeps());
    if (POE_DATA.hasSocketedGemsOnEquipped(player, poeDeps())) player._gearDriven=true;
    depth=d.depth;itemUid=d.itemUid||1;`);

  /* ============ 7. 预设流派：按共享星盘规则合法连点 + 武器匹配 ============ */
  repRange("  // 星盘天赋：按目标列表补齐全部前置闭包，保证每个节点都能从根节点按 canAllocTalent 规则逐层点亮",
    "  // 沙盒额外给足自由天赋点与属性点，方便在预设之上继续自由微调而不必先刷几十层",
`  // 星盘天赋（PoE 共享星盘）：从本职业出发点按相邻关系规划合法点亮顺序，跨区节点会自动带上沿途旅途点
  const orderedTalents = POE_DATA.planTalentAllocationOrder(pr.talents, p.cls, TALENT_MAP);
  p.talentPoints = 99;
  p.talents = [];
  for (const tid of orderedTalents) {
    if (!p.talents.includes(tid) && canAllocTalent(tid, p).ok) { p.talents.push(tid); p.talentPoints--; }
  }
`, "applyPreset.talents");

  rep(`  recalc(false);
  buildSkillBar();
  return { ok: true, msg: "已载入流派【"`,
`  player._gearDriven = false;
  for (const k of Object.keys(player.binds || {})) if (typeof player.binds[k] === "number" && (!player.slots[player.binds[k]] || !player.slots[player.binds[k]].skill)) delete player.binds[k];
  poeEnsurePresetWeaponMatch(player);
  p._socketSig = POE_DATA.computeSocketGemSig(p, poeDeps());
  recalc(false);
  buildSkillBar();
  return { ok: true, msg: "已载入流派【"`);

  /* ============ 8. 切职业 / 直配技能接口 ============ */
  rep(`  if (!keepBuild) {
    player.slots = defaultLoadoutForClass(clsId);
    player.binds = defaultBindsForClass(clsId);
  }`,
`  if (!keepBuild) {
    player.slots = defaultLoadoutForClass(clsId);
    player.binds = defaultBindsForClass(clsId);
    player._gearDriven = false;
    player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps());
  }`);

  rep(`function grantSkillToSlotBuild(slotIdx, skillId) {
  normalizeLight(player);
  if (!SKILL_MAP[skillId]) return false;`,
`function grantSkillToSlotBuild(slotIdx, skillId) {
  normalizeLight(player);
  if (!SKILL_MAP[skillId]) return false;
  player._gearDriven = false;`);

  rep(`  // 二次校验两个辅助互不重名
  if (sl.sup[0] && sl.sup[0] === sl.sup[1]) sl.sup[1] = null;
  if (!sk.tags.includes("aura")) sl.on = false;
  buildSkillBar();
  return true;`,
`  // 二次校验两个辅助互不重名
  if (sl.sup[0] && sl.sup[0] === sl.sup[1]) sl.sup[1] = null;
  if (!sk.tags.includes("aura")) sl.on = false;
  if (!inputsForAction(slotIdx, player).length && !sk.tags.includes("aura")) {
    const cands = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "KeyE", "KeyF", "KeyT", "KeyG", "KeyZ", "KeyX", "KeyV"];
    for (const k of cands) { if (!RESERVED_BIND_CODES.has(k) && player.binds[k] === undefined && rebindInput(k, slotIdx, player).ok) break; }
  }
  player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps());
  buildSkillBar();
  return true;`);

  rep(`function equipSupportToSlotBuild(slotIdx, supIdx, supId) {
  normalizeLight(player);
  if (supIdx !== 0 && supIdx !== 1)`,
`function equipSupportToSlotBuild(slotIdx, supIdx, supId) {
  normalizeLight(player);
  player._gearDriven = false;
  if (supIdx !== 0 && supIdx !== 1)`);

  rep(`  if (!supId) { player.slots[slotIdx].sup[supIdx] = null; buildSkillBar(); return { ok: true }; }`,
`  if (!supId) { player.slots[slotIdx].sup[supIdx] = null; player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps()); buildSkillBar(); return { ok: true }; }`);

  rep(`  sl.sup[supIdx] = supId;
  buildSkillBar();
  return { ok: true };`,
`  sl.sup[supIdx] = supId;
  player._socketSig = POE_DATA.computeSocketGemSig(player, poeDeps());
  buildSkillBar();
  return { ok: true };`);

  /* ============ 9. 属性汇总：装备需求 / 武器失效 / 功能性天赋数值 ============ */
  rep(`  let armorRaw = affSum("armor") + Object.values(player.equip).reduce((a, it) => a + ((it && it.armor) || 0), 0);`,
`  let armorRaw = affSum("armor") + Object.values(player.equip).reduce((a, it) => a + ((it && !it._reqFail && it.armor) || 0), 0);`);

  rep(`  const w = player.equip.weapon;
  s.dmg = ((w && w.dmg) ? w.dmg : 3) + s.str * 0.7;`,
`  const w = player.equip.weapon;
  s.dmg = ((w && !w._reqFail && w.dmg) ? w.dmg : 3) + s.str * 0.7;`);

  rep(`  s.cls = cls.id;`,
`  s.cls = cls.id;
  poeMarkReqFailsImpl(cls, T);`);

  rep(`  let armorMul = (1 + T.armorPct / 100) * (cls.id === "templar" ? 1.25 : 1);`,
`  let armorMul = (1 + T.armorPct / 100) * (cls.id === "templar" ? 1.25 : 1);
  if (T.fnStationary && (player.stillT || 0) >= 0.45) armorMul += 0.3;`);

  rep(`  s.spellMul = (1 + affSum("spellp") / 100 + T.spellPct / 100 + s.int * 0.012) * (cls.id === "witch" ? 1.2 : 1) * (cls.id === "assassin" ? 1.15 : 1);`,
`  s.spellMul = (1 + affSum("spellp") / 100 + T.spellPct / 100 + s.int * 0.012) * (cls.id === "witch" ? 1.2 : 1) * (cls.id === "assassin" ? 1.15 : 1);
  { const _cw = player.equip.weapon; const _cwt = _cw && !_cw._reqFail ? (_cw.wtype || POE_DATA.inferWeaponType(_cw)) : null;
    if (_cwt === "wand") s.spellMul *= 1.12;
    else if (_cwt === "staff") s.spellMul *= 1.08; }`);

  rep(`  s.spd = 2.9 * (1 + s.ms / 100) * (player.buffT > 0 ? 1.4 : 1);
  s.atkSpd = 1 * (1 + s.as / 100) * (player.buffT > 0 ? 1.45 : 1);
  return s;`,
`  s.spd = 2.9 * (1 + s.ms / 100) * (player.buffT > 0 ? 1.4 : 1);
  s.atkSpd = 1 * (1 + s.as / 100) * (player.buffT > 0 ? 1.45 : 1);
  if (T.fnLowlifeRage && player.hp < s.maxhp * 0.4) { s.spd *= 1.3; s.crit += 15; }
  return s;`);

  /* ============ 10. 条件增伤 / 技能面板计算 ============ */
  rep(`  if (s.T.ks_bloodthirst && hpFrac < 0.5) m += 0.45;`,
`  if (s.T.ks_bloodthirst && hpFrac < 0.5) m += 0.45;
  if (s.T.fnStationary && (player.stillT || 0) >= 0.45) m += 0.25;
  if (s.T.fnLowlifeRage && hpFrac < 0.4) m += 0.2;`);

  rep(`  let projBonus = 0, pierceBonus = (sk.id === "icespear" ? 1 : 0), chainsBonus = 0;
  if (sk.id === "spark") chainsBonus = 2;
  if (sk.id === "arc") chainsBonus = 4;`,
`  let projBonus = 0, pierceBonus = (sk.id === "icespear" ? 1 : 0) + (sk.basePierce || 0) + (s.T.fnPierce || 0), chainsBonus = 0;
  if (sk.id === "spark") chainsBonus = 2;
  if (sk.id === "arc") chainsBonus = 4;
  if (s.T.fnChain) { if (sk.tags.includes("lightning")) chainsBonus += 1; if (sk.tags.includes("proj")) chainsBonus += 1; }`);

  rep(`  const baseProj = sk.id === "lacerate" ? 3 : sk.id === "icespear" ? 5 : sk.id === "spark" ? 4 : 1;`,
`  const baseProj = sk.baseProj ? sk.baseProj : (sk.id === "lacerate" ? 3 : sk.id === "icespear" ? 5 : sk.id === "spark" ? 4 : 1);`);

  rep(`  let critChance = (s.crit + critAdd) * critChanceFactor;
  if (sk.tags.includes("spell") && s.legKeys.has("voideye")) critChance += 15;`,
`  let critChance = (s.crit + critAdd + (sk.baseCritAdd || 0)) * critChanceFactor;
  if (sk.id === "shadow_strike") critChance += 12;
  if (sk.tags.includes("spell") && s.legKeys.has("voideye")) critChance += 15;`);

  /* ============ 11. 新技能执行：箭雨弹幕 / 穿云狙击 / 影袭绝杀 / 雷霆震击 ============ */
  rep(`      sfx("buff"); log("你进入了<span style='color:#ff5a6a'>狂暴</span>状态！攻速、移速与伤害大幅提升。");
      break;
    }
  }
}`,
`      sfx("buff"); log("你进入了<span style='color:#ff5a6a'>狂暴</span>状态！攻速、移速与伤害大幅提升。");
      break;
    }
    case "bow_barrage": {
      player.face = dirAng; player.atkAnim = 1;
      sfx("swing"); sfx("fire", 0.5);
      const cnt = Math.max(6, spec.projCount);
      fireFanProjectiles(spec, dirAng, cnt, sk.hex || 0x8ef0a8, { spd: 21 * s.projSpdMul, r: 0.17, life: 0.95, aoe: spec.aoeR, pierce: Math.max(0, spec.pierce), chains: spec.chains });
      break;
    }
    case "bow_snipe": {
      player.face = dirAng; player.atkAnim = 1;
      sfx("swing"); sfx("explode", 0.45);
      flashLight(player.x, player.y, sk.hex || 0xc8ff8a, 30, 0.25);
      fireFanProjectiles(spec, dirAng, Math.max(1, Math.min(spec.projCount, 3)), sk.hex || 0xc8ff8a, { spd: 30 * s.projSpdMul, r: 0.24, life: 1.05, aoe: spec.aoeR, pierce: Math.max(4, spec.pierce), chains: spec.chains });
      break;
    }
    case "shadow_strike": {
      const maxD = spec.castRange || 4.6;
      const steps = Math.floor(maxD * 3);
      let ex = player.x, ey = player.y;
      for (let i = 1; i <= steps; i++) {
        const d = i / 3;
        const nx = player.x + Math.cos(dirAng) * d, ny = player.y + Math.sin(dirAng) * d;
        if (!walkable(Math.floor(nx), Math.floor(ny))) break;
        ex = nx; ey = ny;
      }
      const sx = player.x, sy = player.y;
      ringFX(sx, sy, 0xd8a8ff, 1.6, 0.3);
      for (const m of monsters.slice()) {
        if (m.dead) continue;
        const mdx = m.x - ex, mdy = m.y - ey;
        if (Math.hypot(mdx, mdy) <= (spec.aoeR || 1.8) + (m.r || 0.3)) {
          dealSkillDamage(m, spec, 1, { isTriggered: opts.isTriggered });
        }
      }
      player.x = ex; player.y = ey; player.face = dirAng; player.path = []; player.target = null;
      playerMesh.position.set(wx(ex), 0, wz(ey));
      ringFX(ex, ey, 0xd8a8ff, (spec.aoeR || 1.8) * 1.25, 0.35);
      spawnBurst(ex, ey, 0xd8a8ff, 22, 3);
      slashFX(ex, ey, dirAng, 0xf0d8ff);
      sfx("swing"); sfx("hit", 0.5);
      break;
    }
    case "mace_slam": {
      player.face = dirAng; player.atkAnim = 1;
      const rSlam = spec.aoeR || 3.2;
      ringFX(player.x, player.y, 0xffd070, rSlam, 0.45);
      ringFX(player.x, player.y, 0xfff0b0, rSlam * 0.6, 0.3);
      spawnBurst(player.x, player.y, 0xffd070, 30, 4);
      flashLight(player.x, player.y, 0xffd070, 46, 0.35);
      shake = Math.max(shake, 0.24);
      sfx("explode", 0.65); sfx("swing", 0.7);
      for (const m of monsters.slice()) {
        if (m.dead) continue;
        if (dist(m, player) <= rSlam + (m.r || 0.3)) {
          dealSkillDamage(m, spec, 1, { isTriggered: opts.isTriggered });
        }
      }
      castChainLightningAt(player.x, player.y, spec.rawPerHit * 0.55, 2 + spec.chains, 0.85, s, false, spec, !!opts.isTriggered, true);
      break;
    }
  }
}`);

  /* ============ 12. 普攻：弓/魔杖/法杖走远程投射物，其余沿用近战 ============ */
  rep(`  dealSkillDamage(m, baseSpec, 1, { lsScale: 1, s });`,
`  dealSkillDamage(m, baseSpec, 1, { lsScale: 1, s });
  if (s.T && s.T.fnAtkArc && Math.random() < 0.35) {
    castChainLightningAt(m.x, m.y, s.dmg * 0.85, 3, 0.85, s, false, null, true, false);
    buildHitStats.fnAtkArcProcs = (buildHitStats.fnAtkArcProcs || 0) + 1;
  }`);

  rep(`function playerAttack(m){ playerAttackBuildImpl(m); }`,
      `function playerAttack(m){ return poePlayerBasicAttack(m); }`);

  // 投射物普攻命中：电刃附体触发
  rep(`          } else {
            const s = stats();
            const crit = CH(s.crit / 100);
            damageMonster(m, (p.dmg || 10) * (crit ? 1.8 : 1) * R(0.9, 1.1), crit, "#ff9a50");
          }`,
`          } else {
            const s = stats();
            const crit = CH(s.crit / 100);
            damageMonster(m, (p.dmg || 10) * (crit ? 1.8 : 1) * R(0.9, 1.1), crit, "#ff9a50");
            if (p.basicAtk && s.T && s.T.fnAtkArc && Math.random() < 0.35) {
              castChainLightningAt(p.x, p.y, (p.dmg || 10) * 0.85, 3, 0.85, s, false, null, true, false);
              buildHitStats.fnAtkArcProcs = (buildHitStats.fnAtkArcProcs || 0) + 1;
            }
          }`);

  // 普攻射程：弓 10.5 / 魔杖法杖 9.5 / 近战 1.85
  rep(`      if(d<=1.5){player.path=[];
        if(player.atkT<=0)playerAttack(m);}`,
`      const _br=basicAttackRange(); if(d<=_br){player.path=[];
        if(player.atkT<=0)playerAttack(m);}`);

  rep(`    let best = mob || nearestMonsterInRange(3.4);
    if (best && dist(best, player) < 3.4 && player.atkT <= 0) playerAttack(best);`,
`    const _br = basicAttackRange();
    let best = mob || nearestMonsterInRange(_br);
    if (best && dist(best, player) < _br && player.atkT <= 0) playerAttack(best);`);

  rep(`    if (player.target && !player.target.dead && dist(player.target, player) < 1.85 && player.atkT <= 0) playerAttack(player.target);`,
      `    if (player.target && !player.target.dead && dist(player.target, player) < basicAttackRange() && player.atkT <= 0) playerAttack(player.target);`);

  rep(`    if (dist(mob, player) < 1.85 && player.atkT <= 0) playerAttack(mob);`,
      `    if (dist(mob, player) < basicAttackRange() && player.atkT <= 0) playerAttack(mob);`, 2);

  /* ============ 13. 技能释放：武器类型门禁 + 法术回响天赋 ============ */
  rep(`  const sk = SKILL_MAP[sl.skill];
  if (!sk) return false;

  if (sk.tags.includes("aura")) {`,
`  const sk = SKILL_MAP[sl.skill];
  if (!sk) return false;
  if (!POE_DATA.canSkillUseWeapon(sk, activeWeaponType())) {
    if (!opts.held && !opts.isTriggered) {
      if (performance.now() - (window.__poeWtToastT || 0) > 1200) {
        window.__poeWtToastT = performance.now();
        addFloater(player.x, player.y - 0.6, "武器不符：" + sk.name + " 需" + POE_DATA.skillWeaponLabel(sk), "#ffb86a", 13);
        log("<span style='color:#ffb86a'>【" + sk.name + "】需要装备 " + POE_DATA.skillWeaponLabel(sk) + " 类武器才能释放（当前武器不符或未装备）</span>");
      }
    }
    return false;
  }

  if (sk.tags.includes("aura")) {`);

  rep(`  if (spec.echoCount > 0 && !opts.isEcho && !opts.isTriggered) {
    const tgt = resolveAimTarget(spec, opts);
    pendingCasts.push({ t: 0.18, slotIdx, tx: tgt.tx, ty: tgt.ty, isEcho: true, free: true });
  }
  return true;`,
`  if (spec.echoCount > 0 && !opts.isEcho && !opts.isTriggered) {
    const tgt = resolveAimTarget(spec, opts);
    pendingCasts.push({ t: 0.18, slotIdx, tx: tgt.tx, ty: tgt.ty, isEcho: true, free: true });
  }
  if (!opts.isEcho && !opts.isTriggered && !opts.free && s.T && s.T.fnPassiveEcho && sk.tags.includes("spell") && Math.random() < 0.22) {
    const tgt2 = resolveAimTarget(spec, opts);
    pendingCasts.push({ t: 0.33, slotIdx, tx: tgt2.tx, ty: tgt2.ty, isEcho: true, free: true });
    buildHitStats.fnPassiveEchoProcs = (buildHitStats.fnPassiveEchoProcs || 0) + 1;
  }
  return true;`);

  /* ============ 14. 受击钩子：格挡 / 静滞护盾 / 闪电荆棘 ============ */
  rep(`  const s = stats();
  // 1. 游侠/装备闪避（闪避不受伤害也不累计 CWDT，符合 PoE）`,
`  const s = stats();
  if (s.T && s.T.fnBlock) {
    if (!player._fnBlockInit) { player._fnBlockInit = true; player.blockCharges = 1; player.blockRechargeT = 4; }
    if ((player.blockCharges || 0) > 0) {
      player.blockCharges--;
      ringFX(player.x, player.y, 0xffe08a, 2.2, 0.4);
      addFloater(player.x, player.y - 0.5, "圣光格挡!", "#ffe08a", 16);
      buildHitStats.fnBlockProcs = (buildHitStats.fnBlockProcs || 0) + 1;
      return;
    }
  }
  // 1. 游侠/装备闪避（闪避不受伤害也不累计 CWDT，符合 PoE）`);

  rep(`  player.esDelay = 2.5;`,
      `  player.esDelay = (s.T && s.T.fnEsSteady) ? 0 : 2.5;`);

  rep(`  log("受到 " + (src || "敌人") + " 攻击 -" + Math.round(incoming));`,
`  log("受到 " + (src || "敌人") + " 攻击 -" + Math.round(incoming));
  if (s.T && s.T.fnThorns && (player.thornsIcd || 0) <= 0) {
    player.thornsIcd = 0.8;
    castChainLightningAt(player.x, player.y, s.dmg * 0.9, 3, 0.85, s, false, null, true, true);
    buildHitStats.fnThornsProcs = (buildHitStats.fnThornsProcs || 0) + 1;
  }`);

  /* ============ 15. 击杀与掉落：暴击标记 / 技能石与辅助石掉落 / 地面发光宝石 ============ */
  rep(`  dmg=Math.round(dmg);m.hp-=dmg;m.hitT=.18;m.aggro=true;`,
      `  dmg=Math.round(dmg);m.hp-=dmg;m.hitT=.18;m.aggro=true;m._lastHitCrit=!!isCrit;`);

  rep(`  if(CH(m.boss?1:m.elite?1:.16)){
    const n=m.boss?3:1;
    for(let i=0;i<n;i++){
      const it=genItem(depth,m.boss?(i===0?3:2):m.elite?Math.max(1,rollRarity(depth,.2)):-1);
      spawnDrop({x:m.x+R(-.6,.6),y:m.y+R(-.6,.6),kind:"item",item:it});
    }
  }`,
`  if(CH(m.boss?1:m.elite?1:.16)){
    const n=m.boss?3:1;
    for(let i=0;i<n;i++){
      const it=genItem(depth,m.boss?(i===0?3:2):m.elite?Math.max(1,rollRarity(depth,.2)):-1);
      spawnDrop({x:m.x+R(-.6,.6),y:m.y+R(-.6,.6),kind:"item",item:it});
    }
  }
  // PoE 掉落：技能石 / 辅助石
  if(CH(m.boss?1:m.elite?0.45:0.085)){
    const gn=m.boss?2:1;
    for(let i=0;i<gn;i++){
      let gi;
      if(Math.random()<0.62){
        const ids=SKILL_DEFS.map(x=>x.id);
        gi=POE_DATA.makeSkillGemItem(ids[Math.floor(Math.random()*ids.length)],itemUid++,Math.max(1,depth),SKILL_MAP);
      }else{
        const spx=SUPPORT_DEFS[Math.floor(Math.random()*SUPPORT_DEFS.length)];
        gi=POE_DATA.makeSupportGemItem(spx.id,itemUid++,Math.max(1,depth),SUPPORT_MAP);
      }
      spawnDrop({x:m.x+R(-.5,.5),y:m.y+R(-.5,.5),kind:"item",item:gi});
    }
  }`);

  rep(`    const slot=d.item.slot;
    if(slot==="weapon"){`,
`    const slot=d.item.slot;
    if(d.item.isGem){icon=new THREE.Mesh(new THREE.OctahedronGeometry(.28,0),mat);}
    else if(slot==="weapon"){`);

  /* ============ 16. 击杀 / 帧更新钩子：功能性天赋 ============ */
  rep(`  if (s.legKeys.has("souls") && Math.random() < 0.25) {
    const curCount = minions.filter(x => !x.dead && x.life > 0).length;
    if (curCount < 4 + s.extraMinions + 2) {
      const mn = spawnMinionAt(m.x, m.y, s.minionMul * 1.2, 18);
      if (mn) { buildHitStats.legendProcs++; ringFX(m.x, m.y, 0x6ad8ff, 2, 0.4); }
    }
  }
}`,
`  if (s.legKeys.has("souls") && Math.random() < 0.25) {
    const curCount = minions.filter(x => !x.dead && x.life > 0).length;
    if (curCount < 4 + s.extraMinions + 2) {
      const mn = spawnMinionAt(m.x, m.y, s.minionMul * 1.2, 18);
      if (mn) { buildHitStats.legendProcs++; ringFX(m.x, m.y, 0x6ad8ff, 2, 0.4); }
    }
  }
  if (s.T && s.T.fnKillNova && player && !player._killNovaLock) {
    player._killNovaLock = true;
    try {
      ringFX(m.x, m.y, 0x7ad8ff, 2.6, 0.4);
      for (const o of monsters.slice()) {
        if (o.dead || o === m) continue;
        if (Math.hypot(o.x - m.x, o.y - m.y) <= 2.6 + (o.r || 0.3)) {
          o.slowT = Math.max(o.slowT || 0, 2);
          damageMonster(o, Math.round(s.dmg * 0.8), false, "#7ad8ff");
        }
      }
      buildHitStats.fnKillNovaProcs = (buildHitStats.fnKillNovaProcs || 0) + 1;
    } finally { player._killNovaLock = false; }
  }
  if (s.T && s.T.fnCritMinion && m._lastHitCrit && (player.critMinionIcd || 0) <= 0) {
    const curCount = minions.filter(x => !x.dead && x.life > 0).length;
    if (curCount < 4 + s.extraMinions) {
      const mn = spawnMinionAt(m.x, m.y, s.minionMul * 0.9, 16);
      if (mn) { player.critMinionIcd = 1.2; ringFX(m.x, m.y, 0x6ad8ff, 2, 0.4); buildHitStats.fnCritMinionProcs = (buildHitStats.fnCritMinionProcs || 0) + 1; }
    }
  }
}`);

  rep(`  updateMinions(dt);
  updateAurasAndRegen(dt);`,
`  updateMinions(dt);
  updateAurasAndRegen(dt);
  if (player.thornsIcd > 0) player.thornsIcd = Math.max(0, player.thornsIcd - dt);
  if (player.critMinionIcd > 0) player.critMinionIcd = Math.max(0, player.critMinionIcd - dt);
  if (player.moveFireT > 0) player.moveFireT = Math.max(0, player.moveFireT - dt);
  const _ps = stats();
  if (player.moving) player.stillT = 0; else player.stillT = (player.stillT || 0) + dt;
  if (_ps.T && _ps.T.fnBlock) {
    if (!player._fnBlockInit) { player._fnBlockInit = true; player.blockCharges = 1; player.blockRechargeT = 4; }
    if ((player.blockCharges || 0) < 2) {
      player.blockRechargeT = (player.blockRechargeT || 4) - dt;
      if (player.blockRechargeT <= 0) { player.blockCharges = (player.blockCharges || 0) + 1; player.blockRechargeT = 4; }
    }
  }
  if (_ps.T && _ps.T.fnLowlifeRage && player.hp > 0 && player.hp < _ps.maxhp * 0.4) {
    player.hp = Math.min(_ps.maxhp, player.hp + _ps.maxhp * 0.015 * dt);
  }
  if (_ps.T && _ps.T.fnMoveFire && player.moving && (player.moveFireT || 0) <= 0 && !player.dead) {
    player.moveFireT = 0.28;
    spawnGroundZone(player.x, player.y, 1.5, "fire", 1.8, _ps.dmg * 0.55, { aoeR: 1.5, tags: ["fire", "ground"], critChance: 0, critMult: _ps.critMult, addFire: 0, addCold: 0, durMul: 1, rawPerHit: _ps.dmg * 0.55, chains: 0, pierce: 0, castRange: 1 }, true);
  }`);

  /* ============ 17. UI：吃鸡式装备台 / 技能页 / 共享星盘 ============ */
  // 面板开关：角色与背包统一进「装备台」
  rep(`function togglePanel(id){`,
`function togglePanel(id){
  if (id === "charPanel") id = "invPanel";`);

  // 吃鸡式三区装备台
  repRange("function renderInv(){", '$("sellWhite").addEventListener',
`function renderInv() {
  normalizeLight(player);
  if (!player.inv) player.inv = [];
  if (player.inv.length > POE_INV_MAX) player.inv.length = POE_INV_MAX;
  const s = stats();
  const ip = $("invPanel");
  const wrap = document.createElement("div");
  wrap.className = "poeHubWrap";
  wrap.innerHTML = POE_UI.renderEquipHubHtml(poeHubCtx(s));
  ip.innerHTML = "";
  ip.appendChild(wrap);
}

`, "renderInv");

  rep(`function anyBuildBlocking() {
  if (rebindCapture) return true;
  const bp = document.getElementById("buildPanel");
  if (bp && bp.style.display === "block") return true;
  return false;
}`,
`function anyBuildBlocking() {
  if (rebindCapture) return true;
  const bp = document.getElementById("buildPanel");
  if (bp && bp.style.display === "block") return true;
  const ip = document.getElementById("invPanel");
  if (ip && ip.style.display === "block") return true;
  return false;
}`);

  // 技能页替换为 PoE 技能石 / 辅助石 / 武器需求 / 快捷键页
  repRange("function renderSkillsPageHtml() {", "function renderBindsPageHtml() {",
`function renderSkillsPageHtml() {
  return POE_UI.renderPoeSkillsPageHtml(poeSkillsPageCtx());
}

`, "renderSkillsPageHtml");

  // 星盘 SVG 替换为共享大星盘（6 职业出发点 + 跨区绕路消耗显示）
  repRange("function renderTalentSvgHtml() {", "/* ---------------- Build 面板事件委派（只在 initBuildSystem 绑定一次） ---------------- */",
`function renderTalentSvgHtml() {
  return poeRenderTalentSvg();
}

`, "renderTalentSvgHtml");

  rep("已点亮 " + '${player.talents.length}' + "/32</span>",
      "已点亮 " + '${poeTalentLitCount(player)}/${TALENT_NODES.filter(n=>!n.isStart).length}' + "</span>");

  // 技能栏：武器不符高亮 + 空槽提示文案
  rep(`        const isAura = sk.tags.includes("aura");
        if (isAura && sl.on) d.classList.add("auraOn");`,
`        const isAura = sk.tags.includes("aura");
        if (isAura && sl.on) d.classList.add("auraOn");
        if (!POE_DATA.canSkillUseWeapon(sk, activeWeaponType())) d.classList.add("wMismatch");`);

  rep(`<div class="btLine">当前未放入主动技能石。点击下方按钮或按 K 打开技能构筑面板放入技能。</div>`,
      `<div class="btLine">空技能槽：把技能石镶进身上装备的孔位即可自动获得技能（按 I 打开装备台镶嵌，或按 K 在技能页研习技能石）。</div>`);

  // 构筑面板点击：新增 PoE 交互（先于旧处理器拦截）
  rep(`function onBuildPanelClick(e) {
  const t = e.target;
  if (!t || !t.closest) return;
  const bp = $("buildPanel");`,
`function onBuildPanelClick(e) {
  const t = e.target;
  if (!t || !t.closest) return;
  const bp = $("buildPanel");
  const _poeX = t.closest("[data-poe-x]");
  if (_poeX) { if (poeUiPoeXAction(_poeX)) return; }
  const _poeGem = t.closest("[data-poe-gem]");
  if (_poeGem) { poeUiPickSkillGem(_poeGem.dataset.poeGem); return; }
  const _poeSup = t.closest("[data-poe-sup]");
  if (_poeSup) { poeUiPickSupport(_poeSup.dataset.poeSup); return; }
  const _poeClearSup = t.closest("[data-poe-clearsup]");
  if (_poeClearSup) { poeUiClearSupport(); return; }
  const _poeOpenHub = t.closest("[data-poe-hubopen]");
  if (_poeOpenHub) { $("buildPanel").style.display = "none"; $("invPanel").style.display = "block"; renderInv(); return; }`);

  // 标题页职业卡点选 → 同样进入裸技能初始状态
  rep(`      if (player && gameState !== "play") {
        player.cls = selectedStartClass;
        player.slots = defaultLoadoutForClass(selectedStartClass);
        player.binds = defaultBindsForClass(selectedStartClass);
        recalc(true);
      }`,
`      if (player && gameState !== "play") {
        player.cls = selectedStartClass;
        applyFreshStartBuildState();
        recalc(true);
      }`);

  // 移动端技能接口：修正图标字段 + 挂普攻回退
  rep(`    skillIcon:(id)=>(SKILL_MAP[id]&&SKILL_MAP[id].icon)||"⚔️",`,
`    skillIcon:(id)=>(SKILL_MAP[id]&&SKILL_MAP[id].ico)||"⚔️",
    basicAttack:(pt)=>poePlayerBasicAttack(null,pt),`);

  /* ============ 18. 注入运行时 + 初始化调用 + 调试导出 ============ */
  rep(`/* ---------------- 标题页职业选择卡 ---------------- */`,
POE_RUNTIME + `
/* ---------------- 标题页职业选择卡 ---------------- */`);

  rep(`  const __dExtra={
    LP_VFX,LP_AUDIO,LP_MOBILE,`,
`  initPoeSystems();
  const __dExtra={
    LP_VFX,LP_AUDIO,LP_MOBILE,
    poe: {
      DATA: POE_DATA, UI: POE_UI, hub: POE_HUB,
      activeWeaponType, poeEmbedGem, poeAcquireGem, poeFindFreeSocketItem, syncSkillSlotsFromGear,
      applyFreshStartBuildState, poeAfterGearChange, renderInv, poeMarkReqFailsImpl,
      learnSkill: poeUiPickSkillGem, pickSupport: poeUiPickSupport, clearSupport: poeUiClearSupport,
      basicAttack: (pt) => poePlayerBasicAttack(null, pt),
      giveGem: poeGiveGem, giveItem: poeGiveTestItem, equipItem: poeEquipItemDirect,
      socketGemIntoEquip: (gemKind, id, eqKey, tIdx) => {
        const a = poeAcquireGem(gemKind, id);
        if (!a.ok) return a;
        const key = eqKey || poeFindFreeSocketItem("auto");
        if (!key) return { ok: false, msg: "没有带空孔的装备" };
        return poeEmbedGem(a.gem, "equip", key, tIdx);
      },
      talentLitCount: (p) => poeTalentLitCount(p || player)
    },`);
}