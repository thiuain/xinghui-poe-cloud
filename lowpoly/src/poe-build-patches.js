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

  rep('import {loadLPAssets, LP_ASSETS, MODEL_CFG, CLASS_MODEL_MAP, makeLPInstance, disposeLPInstance, lpPlay, lpTickRig, getPropGeo} from "./lp-assets.js";',
`import {loadLPAssets, LP_ASSETS, MODEL_CFG, CLASS_MODEL_MAP, makeLPInstance, disposeLPInstance, lpPlay, lpTickRig, getPropGeo, syncHeroWeaponVisual, heroIdleSemanticForWeapon, renderHeroPortrait} from "./lp-assets.js";`);

  /* 手持武器外观随当前装备武器类型同步 + 武器匹配动作 */
  rep(`  wrap.userData.isLP=true;`,
`  wrap.userData.isLP=true;
  wrap.userData._wtypeCache=activeWeaponType();
  syncHeroWeaponVisual(wrap, wrap.userData._wtypeCache, { clsId, shadow: LP_MOBILE.qualityMode==="high" });`);

  rep(`    playerMesh.position.set(wx(player.x),0,wz(player.y));`,
`    playerMesh.position.set(wx(player.x),0,wz(player.y));
    if(playerMesh.userData.rig){const _cwt=activeWeaponType();if(playerMesh.userData._wtypeCache!==_cwt){playerMesh.userData._wtypeCache=_cwt;syncHeroWeaponVisual(playerMesh,_cwt,{clsId:player.cls,shadow:LP_MOBILE.qualityMode==="high"});}}`);

  rep(`  player.atkT = 1 / s.atkSpd; player.atkAnim = 1;
  player.face = Math.atan2(m.y - player.y, m.x - player.x);`,
`  player.atkT = 1 / s.atkSpd; player.atkAnim = 1; player._castKind = "slash";
  player.face = Math.atan2(m.y - player.y, m.x - player.x);`);

  rep(`    const ck0=player._castKind||((player.cls==="ranger")?"bow":(player.cls==="witch"?"cast":"slash"));
    let clipName=null;
    if(ck0==="bow")clipName="1H_Ranged_Shoot";
    else if(ck0==="raise")clipName="Spellcast_Raise";
    else if(ck0==="slash"){
      if(player.cls==="assassin")clipName="Dualwield_Melee_Attack_Slice";
      else if(player.cls==="slayer"||player.cls==="marauder"){
        PR.swingAlt=!PR.swingAlt;clipName=PR.swingAlt?"2H_Melee_Attack_Slice":"2H_Melee_Attack_Chop";
      }else clipName="1H_Melee_Attack_Slice_Diagonal";
    }else clipName="Spellcast_Shoot";
    const act=clipName&&PR.actions[clipName];
    const dur=act?act.getClip().duration:0.9;
    const targetDur=ck0==="bow"?0.32:ck0==="raise"?0.52:0.36;
    const ts=clamp(dur/targetDur,0.9,3.2);
    lpPlay(playerMesh,ck0,0.07,true,ts,{clipKey:clipName||undefined,lockRatio:0.86});
  }else if(player.atkAnim<=0.12)PR.atkLatch=false;
  if(PR.lockT<=0)lpPlay(playerMesh,player.moving?"Run":"Idle",0.16,false,player.moving?1.28:1);`,
`    const _wt=(typeof activeWeaponType==="function")?activeWeaponType():null;
    const ck0=player._castKind||(_wt==="bow"?"bow":(_wt==="wand"||_wt==="staff"||player.cls==="witch"?"cast":"slash"));
    let clipName=null, animTag=ck0;
    if(ck0==="whirl")clipName="2H_Melee_Attack_Spinning";
    else if(ck0==="bow"||_wt==="bow"&&ck0!=="cast"&&ck0!=="raise"){clipName="1H_Ranged_Shoot";animTag="bow";}
    else if(ck0==="raise")clipName="Spellcast_Raise";
    else if(_wt==="wand"||_wt==="staff"||ck0==="cast"){clipName="Spellcast_Shoot";animTag="cast";}
    else if(_wt==="dagger"){clipName="Dualwield_Melee_Attack_Slice";animTag="slash";}
    else if(_wt==="axe"||_wt==="mace"){
      PR.swingAlt=!PR.swingAlt;clipName=PR.swingAlt?"2H_Melee_Attack_Slice":"2H_Melee_Attack_Chop";animTag="slash";
    }else if(_wt==="sword"){clipName="1H_Melee_Attack_Slice_Diagonal";animTag="slash";}
    else {
      if(player.cls==="assassin")clipName="Dualwield_Melee_Attack_Slice";
      else if(player.cls==="slayer"||player.cls==="marauder"){PR.swingAlt=!PR.swingAlt;clipName=PR.swingAlt?"2H_Melee_Attack_Slice":"2H_Melee_Attack_Chop";}
      else clipName="1H_Melee_Attack_Slice_Diagonal";
    }
    const act=clipName&&PR.actions[clipName];
    const dur=act?act.getClip().duration:0.9;
    const targetDur=animTag==="bow"?0.32:animTag==="raise"?0.5:(_wt==="axe"||_wt==="mace"?0.4:0.35);
    const ts=clamp(dur/targetDur,0.9,3.2);
    lpPlay(playerMesh,animTag,0.07,true,ts,{clipKey:clipName||undefined,lockRatio:0.86});
  }else if(player.atkAnim<=0.12)PR.atkLatch=false;
  if(PR.lockT<=0){
    const _iwt=(typeof activeWeaponType==="function")?activeWeaponType():null;
    const _isem=player.moving?"Run":(typeof heroIdleSemanticForWeapon==="function"?heroIdleSemanticForWeapon(_iwt):"Idle");
    lpPlay(playerMesh,_isem,0.16,false,player.moving?1.28:1);
  }`);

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
      talentLitCount: (p) => poeTalentLitCount(p || player),
      renderPortrait: (cls, wt) => renderHeroPortrait(cls || (player && player.cls), wt !== undefined ? wt : activeWeaponType())
    },`);

  /* ============ 19. 移动端自动化、手动共鸣加成、星盘触控、HUD 简化与统一金铜风 ============ */
  rep('import * as POE_UI from "./lp-poe-ui.js";',
`import * as POE_UI from "./lp-poe-ui.js";
import * as POE_AUTO from "./lp-poe-auto.js";`);

  rep(`    basicAttack:(pt)=>poePlayerBasicAttack(null,pt),`,
`    basicAttack:(pt)=>poePlayerBasicAttack(null,pt),
    canUseSkill:(skId)=>POE_DATA.canSkillUseWeapon(skId, activeWeaponType()),`);

  // 手动精准施法加成 & 标签共鸣加成注入 calcSkillSpec（对相同 opts 与相同 tags 是共同乘子，不改比值类测试契约）
  rep(`  const rawPerHit = s.dmg * (sk.dmgMul || 0) * supDmgMul * typeMul * elemTagMul * condMul * projPen;
  const aoeR = (sk.aoe || sk.range || 2.4) * areaMul * s.aoeMul;
  const castRange = sk.tags.includes("melee") ? Math.max(2, sk.range * areaMul) : (sk.range || 10);`,
`  const rawPerHitBase = s.dmg * (sk.dmgMul || 0) * supDmgMul * typeMul * elemTagMul * condMul * projPen;
  let _castBonus = { dmgMul: 1, critAdd: 0, areaMul: 1 };
  try {
    if (!isAura && typeof POE_AUTO !== "undefined") {
      const _res = POE_AUTO.computeTagResonance(player, SKILL_MAP, SUPPORT_MAP, TALENT_MAP);
      _castBonus = POE_AUTO.computeCastBonuses(opts, sk.tags, _res);
    }
  } catch (_e) {}
  const rawPerHit = rawPerHitBase * _castBonus.dmgMul;
  const areaMulEff = areaMul * (_castBonus.areaMul || 1);
  critChance = Math.min(95, Math.max(0, critChance + (_castBonus.critAdd || 0)));
  const aoeR = (sk.aoe || sk.range || 2.4) * areaMulEff * s.aoeMul;
  const castRange = sk.tags.includes("melee") ? Math.max(2, sk.range * areaMulEff) : (sk.range || 10);`);
  rep(`    aoeR, areaMul, castRange, critChance, critMult, addFire, addCold, echoCount, splash,`,
      `    aoeR, areaMul: areaMulEff, castRange, critChance, critMult, addFire, addCold, echoCount, splash,`);

  // 主循环：原生追击/普攻之前驱动自动战斗
  rep(`  const s=stats();
  if(player.target){`,
`  const s=stats();
  if (typeof poeAutoTick === "function") poeAutoTick(dt);
  if(player.target){`);

  // renderBuildPanel 同步给当前页容器加 .on 类（移动端/外部断言一致）
  rep(`    if (pg) pg.style.display = (t === buildPanelTab) ? "block" : "none";`,
      `    if (pg) { pg.style.display = (t === buildPanelTab) ? "block" : "none"; pg.classList.toggle("on", t === buildPanelTab); }`);

  // 选中辅助连携孔时，下方宝石库自动切到辅助石列表
  rep(`  if (socketBtn) {
    buildSelectedSlot = +socketBtn.dataset.slot; buildSupportSocket = +socketBtn.dataset.socketpick; buildToastText = "";`,
`  if (socketBtn) {
    buildSelectedSlot = +socketBtn.dataset.slot; buildSupportSocket = +socketBtn.dataset.socketpick; buildToastText = "";
    POE_SKILL_LIB_TAB = "sup"; POE_HUB.skillLibTab = "sup";`);

  // 触屏禁用悬浮 tooltip（防止手指按住星点/宝石时弹出 tooltip 挡住半屏）
  rep(`  document.addEventListener("pointerover", e => {
    const t = e.target && e.target.closest ? e.target.closest("[data-tal]") : null;`,
`  document.addEventListener("pointerover", e => {
    if (e.pointerType === "touch") return;
    const t = e.target && e.target.closest ? e.target.closest("[data-tal]") : null;`);

  // 星盘点击：桌面单击直接点亮（保持原行为）；移动端两段式（首点看详情，再点一次同星点或点「点亮」按钮确认）
  rep(`    if (t && $("buildPanel").style.display === "block") {
      const id = t.dataset.tal;
      const r = allocTalentBuild(id);`,
`    if (t && $("buildPanel").style.display === "block") {
      const id = t.dataset.tal;
      if (document.body.classList.contains("lp-mobile")) {
        if (POE_HUB.talSel === id && !POE_DATA.isTalentLit(id, player) && canAllocTalent(id, player).ok) {
          const rr = allocTalentBuild(id);
          if (rr && rr.ok) { setBuildToast("✦ 点亮星点【" + TALENT_MAP[id].name + "】", false); sfx("buff", 0.4); POE_HUB.talSel = id; }
        } else {
          POE_HUB.talSel = id;
          hideBuildTip();
        }
        renderBuildPanel();
        return;
      }
      const r = allocTalentBuild(id);`);

  // 页签名称精简（保留 data-bptab 属性不变）
  rep('<button class="bpTab" data-bptab="skills">技能与辅助</button>', '<button class="bpTab" data-bptab="skills">技能构筑</button>');
  rep('<button class="bpTab" data-bptab="binds">键位绑定</button>', '<button class="bpTab" data-bptab="binds">改键</button>');
  rep('<button class="bpTab" data-bptab="class">职业 · 流派 · 星盘</button>', '<button class="bpTab" data-bptab="class">星盘职业</button>');

  // 职业/星盘页替换为星盘优先紧凑版（预设/职业精简，传奇试穿折叠）
  repRange("function renderClassPageHtml() {", "function renderTalentSvgHtml() {",
`function renderClassPageHtml() {
  return renderPoeClassPageCompact();
}

`, "renderClassPageHtmlCompact");

  // 键位页冗长说明收敛为简短一行，保留所有改绑控件与方案按钮
  rep(`<div class="bpSectionTitle" style="margin-top:0">一键键位方案</div>`,
      `<div class="bpSectionTitle" style="margin-top:0">一键键位方案 <span class="bpMiniNote">点任意槽位再按新键即可改绑；WASD / 系统键保留不占用。移动端推摇杆/按技能钮时自动战斗会让位。</span></div>`);

  // 测试/调试钩子扩展
  rep(`      renderPortrait: (cls, wt) => renderHeroPortrait(cls || (player && player.cls), wt !== undefined ? wt : activeWeaponType())`,
`      renderPortrait: (cls, wt) => renderHeroPortrait(cls || (player && player.cls), wt !== undefined ? wt : activeWeaponType()),
      autoRun: (kind) => poeRunOneKey(kind),
      autoTick: (dt) => poeAutoTick(dt),
      autoCfg: (patch) => { if (patch) { POE_AUTO_CFG = POE_AUTO.normalizeAutoCfg(Object.assign({}, POE_AUTO_CFG, patch)); poeSaveAutoCfg(); } poeAutoSyncDom(); return Object.assign({}, POE_AUTO_CFG); },
      execAutoEquip: poeExecAutoEquip, execAutoSkills: poeExecAutoSkills, execAutoTalents: poeExecAutoTalents, execAutoStats: poeExecAutoStats,
      magnetLoot: poeMagnetLoot, openAutoSheet: (open) => poeSetAutoSheet(open !== false)`);



  /* ---- 20. 画质链路：硬件检测 + 五档（2D/性能/流畅/标准/高清）实时切换 + 软渲染降载 ---- */
  // 2D 档 = 真 Canvas 2D 像素渲染器（lp-2d.js），与 3D 共用玩法/UI/存档；切换带像素溶解过渡
  rep(`import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';`,
`import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {LP_2D} from "./lp-2d.js";`);

  rep(`  renderer.info.autoReset=false;
  renderer.setPixelRatio(LP_MOBILE.qualityMode==="low"?Math.min(1.1,window.devicePixelRatio||1):Math.min(1.6,window.devicePixelRatio||1));`,
`  renderer.info.autoReset=false;
  try{
    const _gl=renderer.getContext(),_dbg=_gl.getExtension("WEBGL_debug_renderer_info");
    const _rname=String(_dbg?_gl.getParameter(_dbg.UNMASKED_RENDERER_WEBGL):"");
    window.__glRendererName=_rname;
    const _rl=_rname.toLowerCase();
    window.__softGL=/swiftshader|llvmpipe|software|basic render|llvm/i.test(_rname);
    window.__gpuClass=window.__softGL?"soft":(/nvidia|geforce|rtx|radeon|apple m[0-9]/.test(_rl)?"discrete":/intel|uhd|iris|arc|adreno|mali|powervr|apple gpu/.test(_rl)?"igp":"unknown");
  }catch(_e){window.__softGL=false;window.__gpuClass="unknown";}
  LP_MOBILE.resolveQuality();
  // 各档像素比。2D 档不渲染 WebGL，只保留小缓冲；其余档按设备像素比分档
  window.lpEffectivePixelRatio=function(mode){
    mode=LP_MOBILE.TIERS[mode]?mode:"low";
    const _pxq=+(QS.get("pxratio")||0);
    if(_pxq>0.2&&_pxq<=2)return _pxq;
    const dpr=window.devicePixelRatio||1;
    if(window.__softGL)return {pixel:0.34,perf:0.4,low:0.5,standard:0.6,high:0.7}[mode];
    if(mode==="pixel")return 0.5;
    if(mode==="high")return Math.min(1.6,Math.max(1.5,dpr)); // 低 dpr 显示器上做 1.5× 超采样，和标准档拉开差距
    if(mode==="standard")return Math.min(1.0,Math.max(0.75,dpr));
    if(mode==="perf")return Math.min(0.6,Math.max(0.4,dpr*0.5));
    return Math.min(1.0,Math.max(0.8,Math.min(1.1,dpr)));
  };
  // 统一绘制路径：有任何启用的后处理就走 composer，否则直连渲染省开销（FX 面板手动开关后也会同步）
  window.lpSyncDrawPath=function(){
    renderer.__directDraw=!FX.bloom&&!FX.ao;
  };
  // 后处理开关 + 2D 渲染器切换，全部按档位配置表驱动（运行时切换走像素溶解过渡，遮住首帧重建）
  window.lpApplyLowPostFx=function(mode){
    const t=LP_MOBILE.tier(mode);
    FX.bloom=!!t.bloom;if(fxState.bloomPass)fxState.bloomPass.enabled=FX.bloom;
    FX.ao=!!t.ao&&!LP_MOBILE.isMobile;if(fxState.aoPass)fxState.aoPass.enabled=FX.ao;
    window.lpSyncDrawPath();
    LP_2D.setActive(!!t.pixel,{animate:true});
  };
  renderer.setPixelRatio(window.lpEffectivePixelRatio(LP_MOBILE.qualityMode));`)

  rep(`window.addEventListener("resize",()=>{
  VW=window.innerWidth;VH=window.innerHeight;
  camera.aspect=VW/VH;camera.updateProjectionMatrix();
  renderer.setSize(VW,VH);composer.setSize(VW,VH);
});`,
`window.addEventListener("resize",()=>{
  VW=window.innerWidth;VH=window.innerHeight;
  camera.aspect=VW/VH;camera.updateProjectionMatrix();
  if(window.lpEffectivePixelRatio){const pr=window.lpEffectivePixelRatio(LP_MOBILE.qualityMode);renderer.setPixelRatio(pr);if(composer.setPixelRatio)composer.setPixelRatio(pr);}
  renderer.setSize(VW,VH);composer.setSize(VW,VH);
  if(LP_2D.active)LP_2D.resize();
});`);

  rep(`  if(fxState.aoPass)fxState.aoPass.enabled=FX.ao;
  if(fxState.bloomPass)fxState.bloomPass.enabled=FX.bloom;`,
`  if(fxState.aoPass)fxState.aoPass.enabled=FX.ao;
  if(fxState.bloomPass)fxState.bloomPass.enabled=FX.bloom;
  if(window.lpSyncDrawPath)window.lpSyncDrawPath();`);

  rep(`function applyLPQuality(mode){
  const hi=mode==="high";
  renderer.setPixelRatio(hi?Math.min(1.6,window.devicePixelRatio||1):Math.min(1.1,window.devicePixelRatio||1));
  renderer.setSize(VW,VH);composer.setSize(VW,VH);
  renderer.shadowMap.enabled=hi;dirLight.castShadow=hi;
  setFX("ao",hi&&!LP_MOBILE.isMobile);
  LP_VFX.setQualityScale(hi?1.0:0.68);
  scene.traverse(o=>{if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(mm=>{mm.needsUpdate=true;});});
  if(playerMesh)playerMesh.traverse(o=>{if(o.isMesh)o.castShadow=hi;});
  for(const m of monsters)if(m.mesh)m.mesh.traverse(o=>{if(o.isMesh)o.castShadow=hi;});
}`,
`function applyLPQuality(mode){
  const t=LP_MOBILE.tier(mode),pr=window.lpEffectivePixelRatio?window.lpEffectivePixelRatio(mode):1;
  renderer.setPixelRatio(pr);renderer.setSize(VW,VH);
  if(composer.setPixelRatio)composer.setPixelRatio(pr);composer.setSize(VW,VH);
  renderer.shadowMap.enabled=!!t.shadow;dirLight.castShadow=!!t.shadow;
  setFX("ao",!!t.ao&&!LP_MOBILE.isMobile);
  if(window.lpApplyLowPostFx)window.lpApplyLowPostFx(mode);
  LP_VFX.setQualityScale(t.vfx);
  scene.traverse(o=>{if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(mm=>{mm.needsUpdate=true;});});
  if(playerMesh)playerMesh.traverse(o=>{if(o.isMesh)o.castShadow=!!t.shadow;});
  for(const m of monsters)if(m.mesh)m.mesh.traverse(o=>{if(o.isMesh)o.castShadow=!!t.shadow;});
}`)

  rep(`  if(LP_MOBILE.qualityMode==="low"){FX.ao=false;if(fxState.aoPass)fxState.aoPass.enabled=false;}`,
`  if(window.lpApplyLowPostFx)window.lpApplyLowPostFx(LP_MOBILE.qualityMode);
  else if(LP_MOBILE.qualityMode==="low"){FX.ao=false;if(fxState.aoPass)fxState.aoPass.enabled=false;}`)

  rep(`  renderer.info.reset();composer.render();window.__frameDrawStats={calls:renderer.info.render.calls,tris:renderer.info.render.triangles};`,
`  renderer.info.reset();
  if(renderer.__directDraw)renderer.render(scene,camera);else composer.render();
  window.__frameDrawStats={calls:renderer.info.render.calls,tris:renderer.info.render.triangles};`)

  // 测试钩子：暴露 composer（校验后处理缓冲与画布像素比一致）
  rep(`get renderer(){return renderer},get camera(){return camera},`,
      `get renderer(){return renderer},get camera(){return camera},get composer(){return composer},`)

  /* ---- 21. 真 2D 渲染器接线：renderFrame / pickWorld / 摇杆方向 / 装饰暴露 / 初始化 ---- */
  // 主渲染：2D 档直接交给 Canvas 2D 渲染器，跳过 3D 场景更新（WebGL 不出帧、零 GPU 占用）
  rep(`function renderFrame(dt,time){
  frameGuardTick();`,
`function renderFrame(dt,time){
  frameGuardTick();
  if(LP_2D.active){shake=Math.max(0,shake-dt*1.4);updateParticles(dt);updateEmbers(dt,time);updateFX(dt);LP_2D.render(dt,time,shake);return;}`);
  // 输入拾取：2D 档按像素相机换算
  rep(`function pickWorld(e){
  const r=cv.getBoundingClientRect();`,
`function pickWorld(e){
  if(LP_2D.active)return LP_2D.pickWorld(e);
  const r=cv.getBoundingClientRect();`);
  // 摇杆 / 方向：2D 档屏幕方向即世界方向
  rep(`    screenToWorldDir:(dx,dy)=>{
      const e=camera.matrixWorld.elements;`,
`    screenToWorldDir:(dx,dy)=>{
      if(LP_2D.active)return{x:dx,y:dy};
      const e=camera.matrixWorld.elements;`);
  rep(`    screenToWorldDir:(dx,dy)=>{const e=camera.matrixWorld.elements;`,
      `    screenToWorldDir:(dx,dy)=>{if(LP_2D.active)return{x:dx,y:dy};const e=camera.matrixWorld.elements;`);
  // 摇杆直控移动：2D 档屏幕方向即世界方向（不再按等距相机矩阵换算）
  rep(`      const e=camera.matrixWorld.elements;
      let rx=e[0],rz=e[2];const rl=Math.hypot(rx,rz)||1;rx/=rl;rz/=rl;
      let fx=-e[8],fz=-e[10];const fl=Math.hypot(fx,fz)||1;fx/=fl;fz/=fl;
      const nxr=(rx*joy.dx-fx*joy.dy)/len,nzr=(rz*joy.dx-fz*joy.dy)/len;`,
`      let nxr,nzr;
      if(LP_2D.active){nxr=joy.dx/len;nzr=joy.dy/len;}
      else{
        const e=camera.matrixWorld.elements;
        let rx=e[0],rz=e[2];const rl=Math.hypot(rx,rz)||1;rx/=rl;rz/=rl;
        let fx=-e[8],fz=-e[10];const fl=Math.hypot(fx,fz)||1;fx/=fl;fz/=fl;
        nxr=(rx*joy.dx-fx*joy.dy)/len;nzr=(rz*joy.dx-fz*joy.dy)/len;
      }`);
  // 键盘 WASD：2D 档屏幕方向即世界方向（W = 上 = -y）
  rep(`  const wxv=rx*ix+fx*iy,wzv=rz*ix+fz*iy,l=Math.hypot(wxv,wzv)||1;
  return{x:wxv/l,y:wzv/l};`,
`  if(LP_2D.active)return{x:ix/(Math.hypot(ix,iy)||1),y:-iy/(Math.hypot(ix,iy)||1)};
  const wxv=rx*ix+fx*iy,wzv=rz*ix+fz*iy,l=Math.hypot(wxv,wzv)||1;
  return{x:wxv/l,y:wzv/l};`);
  // 场景装饰（桶/木箱/宝箱/碎石/金币堆）位置暴露给 2D 渲染器
  rep(`  placePropGroup("coin_stack_medium",coins,false,0xffd24a);
}`,
`  placePropGroup("coin_stack_medium",coins,false,0xffd24a);
  window.__lpDecor={barrels,crates,chests,rubble,coins};
}`);
  // 初始化：WebGL 画布就位后挂 2D 渲染器，再按当前档位决定是否启用
  rep(`  if(window.lpApplyLowPostFx)window.lpApplyLowPostFx(LP_MOBILE.qualityMode);
  else if(LP_MOBILE.qualityMode==="low")`,
`  LP_2D.init({cv3d:cv,state:()=>({player,monsters,minions,drops,projectiles,floaters,corpses,grounds,delayedFalls,grid,explored,MW,MH,stairs,bossAlive,torchLights,props,RARITY,gameState})});
  window.LP_2D=LP_2D;
  if(window.lpApplyLowPostFx)window.lpApplyLowPostFx(LP_MOBILE.qualityMode);
  else if(LP_MOBILE.qualityMode==="low")`);
  // 测试钩子
  rep(`    get projectiles(){return projectiles},get gameState(){return gameState},`,
      `    get projectiles(){return projectiles},get gameState(){return gameState},twoD:()=>LP_2D,`)





}
