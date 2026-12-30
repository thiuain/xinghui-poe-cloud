// PoE 构筑系统功能冒烟测试（云主机低画质 headless 可跑）
import { launchLP } from "./lp-harness.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const html = process.argv[2] || path.join(HERE, "..", "versions", "星辉秘境-3D低模移动版.html");
const outDir = path.join(HERE, "test-out", "smoke");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const h = await launchLP({ html, query: "?quality=low", outDir, width: 1280, height: 720, dpr: 0.6, headless: true, mobile: false });
let pass = 0, fail = 0;
function rt(id, name, ok, detail) {
  if (ok) pass++; else fail++;
  console.log(`${ok ? "PASS" : "FAIL"} [${id}] ${name}${ok ? "" : " -> " + JSON.stringify(detail)}`);
}
try {
  await h.waitFor("window.__gameReady===true && !!window.D", 90000, "__gameReady");
  // 开局
  await h.evalJs(`document.getElementById('btnNew').click()`);
  await sleep(600);
  const r1 = await h.evalJs(`(()=>{
    const P=D.player;
    return {
      slots: P.slots.map(s=>s.skill),
      binds: P.binds,
      weapon: P.equip.weapon && {name:P.equip.weapon.name, wtype:P.equip.weapon.wtype, sockets:P.equip.weapon.sockets},
      inv: P.inv.map(x=>x.name),
      tnodes: D.TALENT_NODES.length,
      startTalents: P.talents.slice(),
      startEff: D.calcSkillSpec ? null : null
    };
  })()`);
  rt("P01", "新开局 0 主动技能且只有移动/药水键位", r1.slots.every(x => !x) && r1.binds.MouseLeft === "move" && r1.binds.KeyQ === "potion" && Object.keys(r1.binds).length === 2, r1.binds);
  rt("P02", "初始武器带 2 个空孔 + 背包有技能石/辅助石", r1.weapon && r1.weapon.sockets.length === 2 && r1.weapon.sockets.every(x => !x) && r1.inv.length === 4, { w: r1.weapon, inv: r1.inv });
  rt("P03", "共享星盘共 64 节点", r1.tnodes === 64, r1.tnodes);

  // 吃鸡装备台打开与渲染
  const hub = await h.evalJs(`(()=>{
    document.getElementById('btnInv').click();
    const p=document.getElementById('invPanel');
    const html=p.innerHTML;
    return { disp:p.style.display, grid:html.includes('poeHubGrid'), doll:html.includes('poeDoll'), bag:html.includes('poeBagGrid'), detail:html.includes('poeDetailCard'), len:html.length, btnClose: !!p.querySelector('.poeCloseX') };
  })()`);
  rt("P04", "装备台渲染：左侧装备栏 + 背包格 + 详情卡", hub.disp === "block" && hub.grid && hub.doll && hub.bag && hub.detail && hub.len > 3000, hub);
  await h.screenshot("smoke-inv-hub.png");

  // 点装备栏槽位选中武器
  const sel = await h.evalJs(`(()=>{
    const el=document.querySelector('#invPanel [data-poe-hub="selEquip:weapon"]');
    if(!el) return { has:false };
    el.click();
    const p=document.getElementById('invPanel').innerHTML;
    return { has:true, sel: D.poe.hub.selWhere+':'+D.poe.hub.selKey, hasSock: p.includes('poeSocketChain'), hasEmbed: p.includes('embedbag:') };
  })()`);
  rt("P05", "点选武器后详情卡显示孔位与背包宝石镶嵌按钮", sel.has && sel.sel === "equip:weapon" && sel.hasSock && sel.hasEmbed, sel);

  // 把旋风斩技能石镶进武器孔 → 学会技能并自动绑键
  const emb = await h.evalJs(`(()=>{
    const r=D.poe.socketGemIntoEquip('skill','whirlwind','weapon');
    const P=D.player;
    return { ok:r.ok, msg:r.msg, slots:P.slots.map(s=>s.skill), binds:{...P.binds}, sockets:P.equip.weapon.sockets, inv:P.inv.map(x=>x.name) };
  })()`);
  rt("P06", "技能石镶进装备孔 → 槽位学会技能并自动绑定快捷键（不抢左键）", emb.ok && emb.slots[0] === "whirlwind" && emb.binds.MouseLeft === "move" && Object.values(emb.binds).includes(0) && emb.sockets[0] && emb.sockets[0].skillId === "whirlwind" && !emb.inv.some(x => x.includes("旋风斩")), emb);

  // 辅助石镶入同一件装备 → 自动连给主动技能
  const sup = await h.evalJs(`(()=>{
    const r=D.poe.socketGemIntoEquip('sup','splash','weapon');
    const P=D.player;
    return { ok:r.ok, msg:r.msg, sup:P.slots[0].sup, sockets:P.equip.weapon.sockets };
  })()`);
  rt("P07", "辅助石镶入装备 → 自动连携给主动技能", sup.ok && sup.sup.includes("splash"), sup);

  // 辅助石不兼容（给无主动技能的胸甲镶辅助 → 拒绝）
  const supBad = await h.evalJs(`(()=>{
    const it=D.poe.giveItem('chest',1,null,2);
    D.poe.equipItem(it.uid);
    const r=D.poe.socketGemIntoEquip('sup','splash','chest');
    return { ok:r.ok, msg:r.msg };
  })()`);
  rt("P08", "无匹配主动技能的装备拒绝镶嵌辅助石", !supBad.ok, supBad);

  // 武器类型限制：把武器换成弓 → 旋风斩(需剑系)不可释放，持弓远程普攻可发射
  const wt = await h.evalJs(`(()=>{
    const bow=D.poe.giveItem('weapon',2,'bow',2);
    D.poe.equipItem(bow.uid);
    // 把旋风斩（剑/斧/锤/法杖）镶进弓孔：能学会但持弓放不出来
    const er=D.poe.socketGemIntoEquip('skill','whirlwind','weapon');
    const P=D.player;
    const wt1=D.poe.activeWeaponType();
    P.cds=[0,0,0,0,0,0,0,0]; P.atkT=0; P.mp=999;
    const slot0 = P.slots[0].skill;
    const castOk=D.castSlot(0,{});
    const projBefore=D.projectiles.length;
    D.poe.basicAttack({x:P.x+3,y:P.y});
    return { wt:wt1, castOk, bow: P.equip.weapon.wtype, slot0, er:er.ok, projAfter: D.projectiles.length, before: projBefore };
  })()`);
  rt("P09", "持弓时剑系技能被拒（武器不符），且持弓普攻发射远程投射物", wt.wt === "bow" && wt.slot0 === "whirlwind" && wt.castOk === false && wt.projAfter > wt.before, wt);

  // 换回剑：技能又能放
  const back = await h.evalJs(`(()=>{
    const P=D.player;
    const sw=D.poe.giveItem('weapon',1,'sword',2);
    D.poe.equipItem(sw.uid);
    // 剑自带空孔，需重新镶嵌旋风斩
    const r=D.poe.socketGemIntoEquip('skill','whirlwind','weapon');
    P.cds=[0,0,0,0,0,0,0,0]; P.atkT=0; P.mp=999;
    const ok=D.castSlot(0,{});
    return { r:r.ok, wt:D.poe.activeWeaponType(), ok, slot0: P.slots[0].skill };
  })()`);
  rt("P10", "换回剑并镶回技能后旋风斩可正常释放", back.r && back.wt === "sword" && back.ok === true && back.slot0 === "whirlwind", back);

  // 属性需求：给一件高需求装备 → _reqFail，卸下或满足后生效
  const req = await h.evalJs(`(()=>{
    const P=D.player;
    const it=D.poe.giveItem('chest',2,null,1);
    it.req={str:999,dex:0,int:0};
    D.poe.equipItem(it.uid);
    const s1=D.stats();
    const fail=!!P.equip.chest._reqFail;
    P.str=1000; D.recalc(true);
    const s2=D.stats();
    const fail2=!!P.equip.chest._reqFail;
    return { fail, fail2, armor1:s1.armor, armor2:s2.armor, reqOk: s2.armor > s1.armor };
  })()`);
  rt("P11", "装备属性需求不达标时失效，补足属性后恢复生效", req.fail && !req.fail2 && req.reqOk, req);

  // 星盘：跨区必须绕路（本职业近、跨区远）+ 分配起点生效
  const tal = await h.evalJs(`(()=>{
    D.switchPlayerClass('slayer', false);
    const P=D.player; P.talents=[]; P.talentPoints=50; D.recalc(true);
    const s0=D.stats();
    const own=D.canAllocTalent('b1', P);
    const far=D.canAllocTalent('w5', P);
    const TM={}; for(const t of D.TALENT_NODES) TM[t.id]=t;
    const farCost=D.poe.DATA.talentCostToReach('w5', P, TM);
    const farKsCost=D.poe.DATA.talentCostToReach('ks', P, TM);
    const alloc=D.allocTalentBuild('b1');
    return { own:own.ok, far:far.ok, farCost, farKsCost, allocOk: alloc && alloc.ok !== false, lit:D.poe.talentLitCount(P), talArr:P.talents.slice(), str0:s0.str, str1:D.stats().str, tnodes:D.TALENT_NODES.length };
  })()`);
  rt("P12", "星盘出发点免费生效、本区可点、跨区未连不能点且需绕路", tal.own && !tal.far && tal.farCost && tal.farCost.cost >= 3 && tal.farKsCost && tal.farKsCost.cost >= 5 && tal.talArr.includes("b1"), tal);

  // 预设流派兼容
  const pre = await h.evalJs(`(()=>{
    const out={};
    for(const id of ['p_coc','p_barrage','p_minion','p_eb','p_brut','p_classic']){
      const r=D.applyPresetBuild(id);
      D.recalc(true);
      const P=D.player;
      const s=D.stats();
      const slotsOK=P.slots.filter(x=>x.skill).length>=6;
      const bindsOK=Object.values(P.binds).includes('move');
      const weaponOK=P.equip.weapon && (!P.equip.weapon._reqFail) && D.poe.activeWeaponType();
      const allLit=P.talents.every(t=>D.TALENT_NODES.find(n=>n.id===t));
      // 首个主动技能能否通过武器检查
      let castable=false;
      for(let i=0;i<8;i++) if(P.slots[i].skill){ const sk=D.SKILL_DEFS.find(x=>x.id===P.slots[i].skill); if(sk && D.poe.DATA.canSkillUseWeapon(sk, weaponOK)) { castable=true; break; } }
      out[id]={ok:r.ok, slotsOK, bindsOK, weaponOK:!!weaponOK, allLit, castable, st: P.talents.length};
    }
    return out;
  })()`);
  const preAllOk = Object.values(pre).every(x => x.ok && x.slotsOK && x.bindsOK && x.weaponOK && x.allLit && x.castable);
  rt("P13", "六套一键预设全部可装载且武器能释放技能", preAllOk, pre);

  // 掉落：击杀怪掉技能石/辅助石（直接调用 killMonster 检查掉落池）
  const drop = await h.evalJs(`(()=>{
    let badItem=null;
    for(let i=0;i<40;i++){
      const it=D.genItem(3,1);
      if(!it.sockets || !it.maxSockets || !it.req) { badItem=it; break; }
    }
    const generated=40;
    // 反复生成怪物并击杀，统计宝石掉落（找空地坐标避免 walkable 失败）
    let kills=0, gemDrops=0;
    for(let i=0;i<160;i++){
      const base=D.monsters.length;
      D.spawnMonster(D.player.x+1+Math.random(), D.player.y, 1);
      const m=D.monsters[D.monsters.length-1];
      if(!m || D.monsters.length===base) continue;
      m.hp=1; m.dead=false; D.killMonster(m); kills++;
    }
    for(const d of D.drops){ if(d.kind==='item' && d.item && d.item.isGem) gemDrops++; }
    return { badItem, generated, kills, gemDrops, dropsTotal: D.drops.length, sample: D.drops.slice(-3).map(d=>d.kind+':'+(d.item?d.item.name:'')) };
  })()`);
  rt("P14", "怪物掉落中包含技能石/辅助石（isGem）", drop.gemDrops >= 1, drop);

  // 技能页
  const skillPage = await h.evalJs(`(()=>{
    D.applyPresetBuild('p_coc'); D.openBuildPanel('skills', true);
    const el=document.getElementById('bpPage_skills'); const t=el.innerText;
    return { len:t.length, hasGem: t.includes('技能石'), hasSup: t.includes('辅助'), hasBind: t.includes('快捷键') || t.includes('改绑') || el.querySelectorAll('[data-act]').length>10, wchip: t.includes('武器') };
  })()`);
  rt("P15", "技能页：技能石库/辅助石/快捷键绑定/武器需求", skillPage.len > 300 && skillPage.hasGem && skillPage.hasSup && skillPage.hasBind && skillPage.wchip, skillPage);
  await h.screenshot("smoke-skill-page.png");
  await h.evalJs(`window.__ta0=0; (()=>{const bp=document.getElementById('buildPanel'); if(bp) bp.style.display='none';})()`);

  // 星盘 SVG 渲染
  const star = await h.evalJs(`(()=>{
    D.openBuildPanel('class', true);
    const svg=document.getElementById('talentSvg');
    const nodes=svg?svg.querySelectorAll('[data-tal]').length:0;
    const starts=svg?svg.querySelectorAll('.tStart, [data-start]').length:0;
    return { nodes, starts, has: !!svg };
  })()`);
  rt("P16", "共享星盘 SVG 渲染出全部 64 个星点", star.has && star.nodes === 64, star);
  await h.screenshot("smoke-starmap.png");

  const errs = h.pageErrors.concat(h.consoleErrors || []);
  rt("P17", "全程零未捕获异常 / 零 console.error", errs.length === 0, errs.slice(0, 5));
} catch (e) {
  console.log("SMOKE EXCEPTION:", e.stack || e);
  fail++;
} finally {
  await h.close();
}
console.log(`\n===== PoE 冒烟结果: ${pass} 通过 / ${fail} 失败 =====`);
process.exit(fail ? 1 : 0);