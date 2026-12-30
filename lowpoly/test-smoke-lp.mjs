// 低模 3D 版冒烟 + 方向/模型/特效/粒子池健康度验证（第二轮）
import fs from "node:fs";
import path from "node:path";
import { launchLP } from "./lp-harness.mjs";

const ROOT = "D:\\AI\\Workspace\\Sandbox\\星辉秘境";
const html = path.join(ROOT, "versions", "星辉秘境-3D低模移动版.html");
const outDir = path.join(ROOT, "lowpoly", "test-out", "smoke");
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const g = await launchLP({ html, outDir, width: 1600, height: 900, dpr: 1, mobile: false, headless: false });
const R = { errors: [], checks: {} };
try {
  await g.waitFor("window.D && D.gameState==='title' && D.lpStats().loaded && D.vfxStats().uMapOk", 25000);
  await sleep(600);
  await g.screenshot("00-title-lp.png");

  await g.evalJs(`(()=>{
    D.startPlay(); D.closeAllPanels(); D.setCamYaw(Math.PI/4);
    D.player.slots.forEach((s,i)=>{ if(s) s.on=false; });
  })()`);
  await sleep(500);
  R.checks.vfxEarly = await g.evalJs("D.vfxStats()");

  const spot = await g.evalJs(`(()=>{
    const px0=D.player.x, py0=D.player.y;
    for(const rad of [0,1,2,3,4])for(let y=Math.floor(py0)-rad;y<=Math.floor(py0)+rad;y++)for(let x=Math.floor(px0)-rad;x<=Math.floor(px0)+rad;x++){
      let ok=true;for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)if(!D.walkable(x+dx,y+dy))ok=false;
      if(ok){D.player.x=x+0.5;D.player.y=y+0.5;return {x:D.player.x,y:D.player.y};}
    }
    return {x:D.player.x,y:D.player.y};
  })()`);
  R.checks.spot = spot;

  // 清场函数（移除怪与召唤物、保持场景干净拍照）
  const clearMobs = `(()=>{
    D.monsters.forEach(m=>{ if(m.rig && m.mesh.userData.rig) {} if(m.mesh && m.mesh.parent) m.mesh.parent.remove(m.mesh); });
    D.monsters.length=0;
    D.projectiles.forEach(p=>{ if(p.mesh&&p.mesh.parent) p.mesh.parent.remove(p.mesh); });
    D.projectiles.length=0;
  })()`;
  await g.evalJs(clearMobs);
  await sleep(450);
  await g.screenshot("01-iso45-idle.png");

  // 四方向按键盘位移与屏幕方向投影验证
  const dirs = [["KeyD", "EastRight", 1, 0], ["KeyS", "SouthDown", 0, 1], ["KeyA", "WestLeft", -1, 0], ["KeyW", "NorthUp", 0, -1]];
  R.checks.move = {};
  for (const [code, name, sx, sy] of dirs) {
    await g.evalJs(`D.player.x=${spot.x};D.player.y=${spot.y};D.player.moveTarget=null;D.path=[];D.player.hp=D.player.maxhp;`);
    await sleep(100);
    await g.keyDown(code);
    await sleep(320);
    await g.screenshot(`03-run-${name}.png`);
    R.checks.move[code] = await g.evalJs(`(()=>{
      const dx=D.player.x-${spot.x}, dy=D.player.y-${spot.y};
      const p0=D.worldToScreen(${spot.x},${spot.y},0), p1=D.worldToScreen(D.player.x,D.player.y,0);
      const sdx=p1.x-p0.x, sdy=p1.y-p0.y;
      return {wx:+dx.toFixed(2),wy:+dy.toFixed(2),screenDx:+sdx.toFixed(1),screenDy:+sdy.toFixed(1),expectScreen:[${sx},${sy}],faceDeg:+(D.player.face*180/Math.PI).toFixed(1)};
    })()`);
    await g.keyUp(code);
  }

  // 4 职业模型孤立特写（面向镜头展示正脸武器）
  await g.evalJs("D.player.mana=99999;D.player.maxhp=99999;D.player.hp=99999;");
  for (const cid of ["slayer", "marauder", "witch", "ranger"]) {
    await g.evalJs(`(()=>{ D.switchPlayerClass('${cid}'); D.player.mana=99999; D.player.maxhp=99999; D.player.hp=99999; D.player.face=Math.PI/2-D.camYaw; D.path=[]; D.player.moveTarget=null; })()`);
    await sleep(240);
    await g.evalJs(`D.player.face=Math.PI/2-D.camYaw`);
    await sleep(60);
    await g.screenshot(`02-hero-${cid}.png`);
  }
  await g.evalJs(`D.switchPlayerClass('slayer')`);

  // 四类奇幻怪全家福（在屏幕四角方向找可行走格刷出并定身 Idle）
  const placeLineup = `(()=>{
    const targets=[
      {t:'skel', ox:-3.2, oy:0.2, e:true, b:false, dx:-0.85, dy:0.4},
      {t:'mage', ox:3.2, oy:-0.4, e:false, b:false, dx:0.85, dy:0.4},
      {t:'crawler', ox:-1.6, oy:-2.6, e:false, b:false, dx:-0.5, dy:-0.8},
      {t:'boss', ox:2.2, oy:-2.8, e:false, b:true, dx:0.5, dy:-0.8}
    ];
    D.monsters.slice().forEach(m=>{if(m.mesh) m.mesh.visible=false; m.dead=true;});
    D.monsters.length=0;
    const out=[];
    for(const q of targets){
      let px=D.player.x+q.ox, py=D.player.y+q.oy;
      outer:for(let r=0;r<=4;r++){
        for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
          if(D.walkable(Math.floor(px+dx*0.5),Math.floor(py+dy*0.5))){px=px+dx*0.5;py=py+dy*0.5;break outer;}
        }
      }
      const m=D.spawnTypedMob(q.t,px,py,q.e,q.b);
      if(m){
        m.aggro=false;m.moving=false;m.atkT=99;m.freezeT=99;m.spd=0;m.dmg=0;m.kx=0;m.ky=0;
        m.maxhp=99999;m.hp=99999;m.x=m.x;m.y=m.y;
        // face 角度语义：世界方向 (cos face, sin face)
        const face=Math.atan2(0.72,0.68); // 面向镜头（+x,+z 方向）
        m.face=face;
        if(m.mesh){m.mesh.position.set(D.wx(m.x),0,D.wz(m.y));m.mesh.rotation.y=Math.atan2(Math.cos(m.face),Math.sin(m.face));}
        out.push({t:q.t,x:+m.x.toFixed(1),y:+m.y.toFixed(1)});
      }
    }
    return out;
  })()`;
  R.checks.placedLineup = await g.evalJs(placeLineup);
  await sleep(220);
  await g.evalJs(placeLineup);
  await sleep(40);
  await g.screenshot("04-monsters-lineup.png");
  R.checks.mobRigs = await g.evalJs("D.monsters.map(m=>({type:m.type,mk:m.mesh&&m.mesh.userData.rig&&m.mesh.userData.rig.modelKey,cur:m.mesh&&m.mesh.userData.rig&&m.mesh.userData.rig.cur}))");

  // 旋风斩 + 蓝电刀光连发（连续 4 发抓密集刀光）
  await g.evalJs(`(()=>{
    D.applyPresetBuild('p_whirl'); D.player.mana=99999; D.player.maxhp=99999; D.player.hp=99999;
    D.grantSkillToSlotBuild(0,'whirlwind');
    for(const m of D.monsters){m.maxhp=99999;m.hp=99999;}
  })()`);
  await sleep(120);
  await g.evalJs(`(()=>{
    for(let i=0;i<4;i++) D.LP_VFX.slash(D.player.x,D.player.y,-0.4+i*0.5,0xffcf6a,true);
    D.LP_VFX.spin(D.player.x,D.player.y);
    D.LP_VFX.burst(D.player.x-1.2,D.player.y-1,0xffa040,40,4);
    D.castSlot(0,{tx:D.player.x+3,ty:D.player.y});
  })()`);
  await sleep(55);
  await g.screenshot("05-fx-whirlwind-peak.png");
  R.checks.vfxWhirl = await g.evalJs("D.vfxStats()");

  // 连环闪电（真实技能链 castSlot('arc')）+ 强化闪电链构图
  await g.evalJs(`(()=>{
    D.grantSkillToSlotBuild(1,'arc');
    D.player.mana=99999;
    D.castSlot(1,{tx:D.player.x-3.6,ty:D.player.y-1.2});
    const V=D.LP_VFX;
    V.lightning(D.player.x,D.player.y,D.player.x-3.6,D.player.y-1.2,0x5ee8ff,0.45);
    V.lightning(D.player.x-3.6,D.player.y-1.2,D.player.x-1.8,D.player.y-3.8,0x5ee8ff,0.45);
    V.lightning(D.player.x-1.8,D.player.y-3.8,D.player.x+1.8,D.player.y-4.4,0x5ee8ff,0.45);
  })()`);
  await sleep(60);
  await g.screenshot("06-fx-arc-chainlightning.png");
  R.checks.vfxArc = await g.evalJs("D.vfxStats()");

  // 冰霜新星 + 毒雾区域（在主角左前方空地中央展示，不压底部 UI）
  await g.evalJs(`(()=>{
    const V=D.LP_VFX,p=D.player;
    V.ring(p.x-1.8,p.y+0.4,0x7ae8ff,3.2,0.8);
    V.burst(p.x-1.8,p.y+0.4,0x8ae8ff,60,3.5,{y:0.6});
  })()`);
  await sleep(80);
  await g.screenshot("07-fx-frost-ring.png");

  // 陨石：按真实模拟进度抓帧（避免墙钟与 hitStop 错位）——预警下落（m.t∈[0.54,0.68]）→ 峰值爆发（刚落地 <90ms）→ 余烬火海
  await g.evalJs(`(()=>{ D.grantSkillToSlotBuild(2,'meteor'); D.player.mana=99999; })()`);
  const castM = await g.evalJs("D.castSlot(2,{tx:D.player.x-1.3,ty:D.player.y+0.2})");
  R.checks.meteorCast = castM;
  await g.evalJs(`window.__qaPause=false;`);
  const tFall = Date.now();
  while (Date.now() - tFall < 4000) {
    const mInfo = await g.evalJs(`(()=>{const m=D.delayedMeteors&&D.delayedMeteors[D.delayedMeteors.length-1];return m?{t:m.t,y:m.rock?m.rock.position.y:-1,n:D.delayedMeteors.length}:null;})()`);
    if (!mInfo) { await sleep(16); continue; }
    if (mInfo.t >= 0.632) {
      await g.evalJs(`window.__qaPause=true;`);
      break;
    }
    await sleep(12);
  }
  R.checks.meteorFrozen = await g.evalJs(`(()=>{const m=(D.delayedMeteors||[])[0];return m?{t:+m.t.toFixed(3),y:+m.rock.position.y.toFixed(2),paused:!!window.__qaPause}:null;})()`);
  await g.screenshot("08-fx-meteor-warn-falling.png");
  await g.evalJs(`window.__qaPause=false;`);
  const tImp = Date.now();
  while (Date.now() - tImp < 4000) {
    const rem = await g.evalJs(`(D.delayedMeteors||[]).length`);
    if (rem === 0) { await g.evalJs(`window.__qaPause=true;`); break; }
    await sleep(12);
  }
  await g.screenshot("09-fx-meteor-impact.png");
  await g.evalJs(`window.__qaPause=false;`);
  await sleep(700);
  await g.screenshot("09b-fx-meteor-aftermath.png");
  R.checks.vfxFinal = await g.evalJs("D.vfxStats()");
  R.checks.clipDur = await g.evalJs("D.rigDurations('slayer')");
} catch (e) {
  R.errors.push(String(e && e.stack || e));
} finally {
  R.pageErrors = g.pageErrors;
  R.consoleErrors = g.consoleErrors;
  try { await g.close(); } catch (_) {}
}
fs.writeFileSync(path.join(outDir, "smoke-result.json"), JSON.stringify(R, null, 2), "utf8");
console.log(JSON.stringify({
  errors: R.errors, pageErrors: R.pageErrors.slice(0, 4), consoleErrors: R.consoleErrors.slice(0, 4),
  checks: { vfxEarly: R.checks.vfxEarly, move: R.checks.move, mobRigs: R.checks.mobRigs, vfxWhirl: R.checks.vfxWhirl, vfxArc: R.checks.vfxArc, vfxFinal: R.checks.vfxFinal, meteorCast: R.checks.meteorCast }
}, null, 2));
