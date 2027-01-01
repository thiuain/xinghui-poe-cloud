/* =========================================================================
   星辉秘境 · 程序像素美术（手工调色板矩阵 + 自动描边 + 预烘焙帧）
   2D 渲染档（lp-2d.js）专用：所有精灵在启动时一次性绘制为离屏 Canvas，运行时仅做整数倍像素贴图
   ========================================================================= */
const PIX_OUTLINE = "#120e18";
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function _canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}
export function makePix(rows, pal, opt = {}) {
  const w = Math.max(...rows.map(r => r.length));
  const h = rows.length;
  const base = _canvas(w, h);
  const bctx = base.getContext("2d");
  for (let y = 0; y < h; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === "." || ch === " " || !pal[ch]) continue;
      bctx.fillStyle = pal[ch];
      bctx.fillRect(x, y, 1, 1);
    }
  }
  // 自动 8 邻域 1px 深色描边（带 1px 外扩边距）
  const pad = opt.noPad ? 0 : 1;
  const out = _canvas(w + pad * 2, h + pad * 2);
  const octx = out.getContext("2d");
  const data = bctx.getImageData(0, 0, w, h).data;
  const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] > 0;
  octx.fillStyle = opt.outline || PIX_OUTLINE;
  for (let y = -1; y <= h; y++) {
    for (let x = -1; x <= w; x++) {
      if (solid(x, y)) continue;
      if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1) ||
          (!opt.thinOutline && (solid(x - 1, y - 1) || solid(x + 1, y - 1) || solid(x - 1, y + 1) || solid(x + 1, y + 1)))) {
        octx.fillRect(x + pad, y + pad, 1, 1);
      }
    }
  }
  octx.drawImage(base, pad, pad);
  return out;
}
export function flipPix(src) {
  const c = _canvas(src.width, src.height);
  const x = c.getContext("2d");
  x.translate(src.width, 0); x.scale(-1, 1);
  x.drawImage(src, 0, 0);
  return c;
}
export function tintPix(src, rgb, amt) {
  const c = _canvas(src.width, src.height);
  const x = c.getContext("2d");
  x.drawImage(src, 0, 0);
  const im = x.getImageData(0, 0, c.width, c.height);
  const d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    // 跳过深黑描边像素，避免描边变白/变浅
    if (d[i] < 40 && d[i + 1] < 40 && d[i + 2] < 48) continue;
    d[i] = Math.round(d[i] * (1 - amt) + rgb[0] * amt);
    d[i + 1] = Math.round(d[i + 1] * (1 - amt) + rgb[1] * amt);
    d[i + 2] = Math.round(d[i + 2] * (1 - amt) + rgb[2] * amt);
  }
  x.putImageData(im, 0, 0);
  return c;
}
// 人形四帧步态动画：下半身左右腿交替抬步 + 身体起伏，保留真实结构位移
function humanoidFrames(baseCanvas) {
  const w = baseCanvas.width, h = baseCanvas.height;
  const legTop = Math.floor(h * 0.68);
  const frames = [];
  for (let f = 0; f < 4; f++) {
    const c = _canvas(w, h + 1);
    const x = c.getContext("2d");
    if (f === 0 || f === 2) {
      x.drawImage(baseCanvas, 0, f === 2 ? 1 : 0);
    } else {
      // 下半身按中线拆左右两半错位抬腿
      const left = _canvas(w, h), lx = left.getContext("2d");
      const right = _canvas(w, h), rx = right.getContext("2d");
      x.drawImage(baseCanvas, 0, 1);
      // 清掉下方腿区重绘抬腿版本
      x.clearRect(0, legTop, w, h - legTop);
      lx.drawImage(baseCanvas, 0, 0, Math.ceil(w / 2), h, 0, 0, Math.ceil(w / 2), h);
      rx.drawImage(baseCanvas, Math.floor(w / 2), 0, w - Math.floor(w / 2), h, Math.floor(w / 2), 0, w - Math.floor(w / 2), h);
      if (f === 1) {
        x.drawImage(left, 0, legTop - 1, Math.ceil(w / 2), h - legTop, 0, legTop - 1, Math.ceil(w / 2), h - legTop);
        x.drawImage(right, Math.floor(w / 2), legTop, w - Math.floor(w / 2), h - legTop, Math.floor(w / 2), legTop, w - Math.floor(w / 2), h - legTop);
      } else {
        x.drawImage(right, Math.floor(w / 2), legTop - 1, w - Math.floor(w / 2), h - legTop, Math.floor(w / 2), legTop - 1, w - Math.floor(w / 2), h - legTop);
        x.drawImage(left, 0, legTop, Math.ceil(w / 2), h - legTop, 0, legTop, Math.ceil(w / 2), h - legTop);
      }
    }
    frames.push({ n: c, w: tintPix(c, [255, 128, 92], 0.34), i: tintPix(c, [90, 210, 255], 0.56) });
  }
  return frames;
}
function quadFrames(baseCanvas, legTopRatio = 0.62) {
  // 四足/多足生物：前半身与后半身腿区交替抬落
  const w = baseCanvas.width, h = baseCanvas.height;
  const legTop = Math.floor(h * legTopRatio);
  const frames = [];
  for (let f = 0; f < 4; f++) {
    const c = _canvas(w, h + 1);
    const x = c.getContext("2d");
    if (f === 0 || f === 2) x.drawImage(baseCanvas, 0, 0);
    else {
      x.drawImage(baseCanvas, 0, f === 1 ? -1 : 0);
      x.clearRect(0, legTop, w, h);
      x.fillStyle = "rgba(0,0,0,0)";
      const cols = [[0, Math.floor(w * 0.35)], [Math.floor(w * 0.65), w - Math.floor(w * 0.65)]];
      const oddCols = [[Math.floor(w * 0.35), Math.floor(w * 0.3)], [0, 0]];
      x.drawImage(baseCanvas, 0, legTop, Math.floor(w * 0.35), h - legTop, 0, legTop - (f === 1 ? 1 : 0), Math.floor(w * 0.35), h - legTop);
      x.drawImage(baseCanvas, Math.floor(w * 0.65), legTop, w - Math.floor(w * 0.65), h - legTop, Math.floor(w * 0.65), legTop - (f === 3 ? 1 : 0), w - Math.floor(w * 0.65), h - legTop);
      x.drawImage(baseCanvas, Math.floor(w * 0.35), legTop, Math.floor(w * 0.3), h - legTop, Math.floor(w * 0.35), legTop - (f === 3 ? 1 : 0), Math.floor(w * 0.3), h - legTop);
      void cols; void oddCols;
    }
    frames.push({ n: c, w: tintPix(c, [255, 128, 92], 0.34), i: tintPix(c, [90, 210, 255], 0.56) });
  }
  return frames;
}

/* ---------------- 6 职业调色板 ---------------- */
const HERO_PALS = {
  slayer: { P: "#e8404c", p: "#a82232", s: "#e4ebf6", m: "#aab8ce", d: "#6b7894", D: "#3d4660", G: "#ffd86a", g: "#c49438", b: "#6e5222", l: "#73482c", E: "#5ef2ff", r: "#8e2434" },
  marauder: { P: "#e8e2d2", p: "#b8b0a0", s: "#d4d8e0", m: "#9aa2b2", d: "#5c6474", D: "#343a48", G: "#e8b84c", g: "#b08030", b: "#5c4218", l: "#8a5230", E: "#ffd25a", r: "#a82828", S: "#d89868", T: "#a86e46", F: "#6e4a2c" },
  ranger: { P: "#6fe39a", p: "#3d8f5c", s: "#4aa868", m: "#348050", d: "#23583a", D: "#173c28", G: "#e8c868", g: "#b8943c", b: "#6e5222", l: "#7a5234", E: "#d8ffd0", r: "#6b4228", S: "#ecc09a", T: "#c08e66", F: "#5c3c26" },
  witch: { P: "#b48cff", p: "#7a56d8", s: "#8c68e8", m: "#6848b8", d: "#462e82", D: "#2c1c56", G: "#ffe08a", g: "#cfa44c", b: "#6e5222", l: "#5c3e2e", E: "#8ef8ff", r: "#3e2872", S: "#ecd4e8", T: "#c4a4bc", F: "#4e3a5c" },
  templar: { P: "#ffe08a", p: "#d4a844", s: "#f6f2e2", m: "#d8ceb0", d: "#9a906c", D: "#5c5438", G: "#ffd052", g: "#c89830", b: "#6e5018", l: "#785438", E: "#7ce8ff", r: "#f2ecd8", S: "#f2cca4", T: "#c89e74", F: "#5e4630" },
  assassin: { P: "#d17aff", p: "#8e46b8", s: "#4e4666", m: "#38304e", d: "#262036", D: "#171224", G: "#d17aff", g: "#9a52c8", b: "#542e78", l: "#3c304e", E: "#e88aff", r: "#5c2c7a", S: "#d8c2b8", T: "#b09488", F: "#241c30" }
};

const HERO_MATS = {
  slayer: {
    front: [
      "........PPP.........",
      ".......PPPPP........",
      ".......Pppp.........",
      ".....ssssssss.......",
      "....smsssssmms......",
      "....mGGGGGGGGm......",
      "....mDDDDDDDDm......",
      "....mDEEDDDEEm......",
      "....dDDDDDDDDd......",
      "...gGGGGGGGGGGg.....",
      "..ssmmmmmmmmmmss.kkk",
      ".sSSmmdmmmmmdmmSs.k.s",
      ".smmmddGGGGddmms..ks",
      "..dlmdGmmmmGdld...ds",
      "..dDmsmmmmmmmsd...ss",
      "..dDdmmsGGsmmdd...s.",
      "..dDDlmmggmmlD...s..",
      "...llmmDDDDmmll..k..",
      "....mdm....mdm...k..",
      "....mdm....mdm...k..",
      "....mdm....mdm...k..",
      "....dDm....mDd...k..",
      "....DDD....DDD...k..",
      "...DDDD....DDDD....."
    ],
    side: [
      ".......PPPP.........",
      "......PPPPPP........",
      "......PPppp.........",
      ".....ssssssss.......",
      "....smssssssss......",
      "....mGGGGGGGGG......",
      "....mDDDDDDDDd......",
      "....mDDDDDEEEm......",
      "....dDDDDDDDd.......",
      "...gGGGGGGGGG.......",
      "..smmmmmmmmmss..kkk.",
      ".smmmmmmmmmmms..ks..",
      ".smmmmmmGGmmms.kds..",
      ".ddmmmmmmmmmd..ds...",
      ".ddmmmmmmmmmd..ss...",
      ".ddmmmmmmmmmd..s....",
      "..dmmmmmmmmmd.s.....",
      "..lmDDmmmmDDm.k.....",
      "...mdm..mdm......k..",
      "...mdm..mdm......k..",
      "...mDm...mDm.....k..",
      "...dDm...mDd.....k..",
      "...DDD...DDD.....k..",
      "..DDDD..DDDD........"
    ],
    back: [
      "........PPP.........",
      ".......PPPPP........",
      ".......Pppp.........",
      ".....ssssssss.......",
      "....smmmmmmmms......",
      "....mggggggggm......",
      "....dGGGGGGGGd......",
      "....dmmmmmmmmmd.....",
      "...gsmmmmmmmmsg.....",
      "..ssmmGGGGmmss.s....",
      ".sSSmmmmmmmmSSs.s...",
      ".smmmmGGGGmmmms.s...",
      "..dmmmgGGgmmmd..s...",
      "..dmmmlgglmmmmd.s...",
      "..dmmlmmmmmlmd..s...",
      "...lmmmmmmmmml...s..",
      "...llmDDDDmmll..s...",
      "....mdm....mdm......",
      "....mdm....mdm......",
      "....mdm....mdm......",
      "....dDm....mDd......",
      "....DDD....DDD......",
      "...DDDD....DDDD....."
    ]
  },
  marauder: {
    front: [
      "....pp........pp....",
      "...pPPp......pPPp...",
      "...pPPpkkkkkkpPPp...",
      "....pkdddddddkp.....",
      "....dkkkkkkkkdd.....",
      "....dkEkkkkEkd......",
      "....dkkkkkkkkd......",
      ".....dTTTTTTd.......",
      "......dTTTTd........",
      "..FFFFFFFFFFFF..sss.",
      ".fFFSSSSSSSSFFf.ssss",
      ".fFFSSTTTTTSFffss...",
      ".sSSSTTTTTTTSSssb...",
      ".sSTTTTTTTTTTTsdb...",
      ".stTTTTgggTTTtsd....",
      "..slllGGGGlllsd.....",
      "...lrrllllrrl.......",
      "....STT....TTS......",
      "....STT....TTS......",
      "....STT....TTS......",
      "....ddd....ddd......",
      "....DDD....DDD......",
      "...dDDD....DDDd....."
    ],
    side: [
      ".....ppp......pp....",
      "....pPPp.....pPPp...",
      "....pPPpkkkkkkPPp...",
      ".....pkdddddddkp....",
      ".....dkkkkkkkkd.....",
      ".....dkkkkkEkd......",
      ".....dkkkkkkkd......",
      "......dTTTTTd.......",
      ".......dTTTd........",
      "...FFFSSSSSSFF..sss.",
      "..fFFSSSSSSFFf.ssss.",
      "..fFFSTTTTSFffss....",
      "..sSSTTTTTTTSSsb....",
      "..sSTTTTTTTTTsd.....",
      "..stTTTggTTTts......",
      "...lllGGGGllld......",
      "....lrrllrrl........",
      "....STT..TTS........",
      "....STT...TTS.......",
      "....STT...TTS.......",
      "....ddd...ddd.......",
      "....DDD...DDD.......",
      "...dDDD..dDDD......."
    ],
    back: [
      "....pp........pp....",
      "...pPPp......pPPp...",
      "...pPPpkkkkkkpPPp...",
      "....pkdddddddkp.....",
      "....dkkkkkkkkdd.....",
      "....dkkkkkkkkd......",
      ".....dkkkkkkkd......",
      ".....dFFFFFFd.......",
      "....FFFFFFFFFF......",
      "..FSSSSSSSSSSSSF....",
      ".fFSTTTTTTTTTTSFf...",
      ".fFSTTTTTTTTTTSFf...",
      ".sSTTTTTTTTTTTTSs...",
      ".sTTTTTrrrTTTTTTs...",
      ".stTTTrrrrrTTTts....",
      "..slllGGGGlllsd.....",
      "...lrrrrrrrrl.......",
      "....STT....TTS......",
      "....STT....TTS......",
      "....STT....TTS......",
      "....ddd....ddd......",
      "....DDD....DDD......",
      "...dDDD....DDDd....."
    ]
  },
  ranger: {
    front: [
      ".......ss...........",
      ".....ssmmss.........",
      "....smmmmss.........",
      "....smssms..........",
      "....dmmmmmmd........",
      "...dmdddddmdd...k...",
      "..smSSSSSSmms..kck..",
      "..smSESSSESmms.kcck.",
      "...dSSSSSSSmd..kcck.",
      "...mGGGGGGGm...kck..",
      "..dsmmmmmmmsd...k...",
      ".dsmmmmmmmmmsd..k...",
      ".ddmrmmmmrmmd...kk..",
      "..dmmrrrrmmmd...s...",
      "..dmmmmmmmmdd...s...",
      "...dmgggggmdd..ss...",
      "....dmmmmmmmd..s....",
      "....mdm..mdm...k....",
      "....mdm..mdm...k....",
      "....mdm..mdm...k....",
      "....lld..dlll.......",
      "...llll..llll......."
    ],
    side: [
      "......sss...........",
      ".....smmms..........",
      "....smmsms..........",
      "....smmmmms.........",
      "....dmdddddd........",
      "...dmdddddmd...k....",
      "..dmSSSSSSmm..kck...",
      "..dmSESSSSmm.kcck...",
      "...mSSSSSSmd.kcck...",
      "...mGGGGGGmd..kck...",
      "..dmrrrrrrmd...k....",
      ".dsmmmmmmmmsd..k....",
      ".dmmmmrrrrmmd..kk...",
      "..dmmrrrrrmmd...s...",
      "...mmmmmmmmd....s...",
      "...dmgggggmd....s...",
      "....dmmmmmd.....s...",
      "....mdm.mdm....k....",
      "....mDm..mDm...k....",
      "....dDm...mDd..k....",
      "....lld...lll.......",
      "...llll..llll......."
    ],
    back: [
      ".......ss...........",
      ".....ssmmss.........",
      "....smmmmms.........",
      "....smmmmms.........",
      "...dsmmmmmsd........",
      "..dmmmmmmddmd.......",
      ".dmmmmmmmmmmmd..k...",
      ".dmmmmmmmmmmmd.kck..",
      ".dmgggggggggmd.kcck.",
      "..dmmmmmmmmmmmdkck..",
      "..dmmmmmmmmmmmdk....",
      ".dmrrmmmmmmrmmmdk...",
      ".dmmrrmmmmrmmmdkk...",
      "..dmmrrrrrrmmd.s....",
      "...dmmmmmmmmd..s....",
      "....dmggggmd..ss....",
      "....dmmmmmmmd.s.....",
      "....mdm..mdm........",
      "....mdm..mdm........",
      "....mdm..mdm........",
      "....lld..dll........",
      "...llll..llll......."
    ]
  },
  witch: {
    front: [
      ".........ss.........",
      "........ssss........",
      ".......ssssss.......",
      ".......pssss........",
      "......smmmmmms......",
      ".....smmmmmmmms.....",
      "....smmmmmmmmmmssss.",
      "...smmmmmmmmmmmmmmm.",
      "....mGGGGGGGGGGm..E.",
      "....mSSSSSSSSm....E.",
      "....mSESSSSSEm...mE.",
      "....dmmmmmmmmmd...E.",
      "...dmrmmmmmmrmd...m.",
      "..dmrrrmmmmrrrmd..m.",
      "..sSSSmmGGmmmmSss.m.",
      ".smmmmmmggmmmmmmms..",
      ".mmmmmmmmmGmmmmmmm..",
      "..mmmmmmmmmmmmmmm...",
      "...mrrmmmmmmmrrm....",
      "...mmmmmmmmmmmmmm...",
      "..mmmmmmmmmmmmmmmm..",
      "..mmmdmmmmmmmmdmmm..",
      "..dGGddGGdGGddGGd...",
      "....DD..DD..DD......"
    ],
    side: [
      ".........ss.........",
      "........ssss........",
      "........ssss........",
      "........ssss........",
      ".......smmmmss......",
      "......smmmmmmms.....",
      "....ssmmmmmmmmsssss.",
      "..smmmmmmmmmmmmmmmm.",
      "....mGGGGGGGGGGm.E..",
      "....mSSSSSSSSm...E..",
      "....mSSSSSSEEm...Em.",
      "....dmmmmmmmmmd...m.",
      "...dmmmmmmmmmd....m.",
      "..dmmmmmrrmmmmmd..m.",
      "..smmmmmmGmmmmms..m.",
      ".smmmmmmmmmmmmms..m.",
      ".mmmmmmmmmGmmmmmm...",
      "..mmmmmmmmmmmmmmm...",
      "...mrrmmmmmmmrrm....",
      "...mmmmmmmmmmmmmm...",
      "..mmmmmmmmmmmmmmmm..",
      "..mmmdmmmmmmmmdmmm..",
      "..dGGddGGdGGddGGd...",
      "....DD..DD..DD......"
    ],
    back: [
      ".........ss.........",
      "........ssss........",
      "........ssss........",
      "........ssss........",
      ".......smmmmss......",
      "......smmmmmmms.....",
      "....ssmmmmmmmmsssss.",
      "..smmmmmmmmmmmmmmmm.",
      "....mggggggggggm....",
      "....mmmmmmmmmmmm....",
      "....mmmmmmmmmmmm....",
      "....dmmmmmmmmmd.....",
      "...dmmmmmmmmmmmd....",
      "..dmmmrmmmmrmmmmd...",
      "..dmmmrmmmmrmmmmd...",
      ".dmmmmmrmmrmmmmmd...",
      ".mmmmmmmrmmmmmmmm...",
      "..mmmmmmmmmmmmmmm...",
      "...mrrmmmmmmmrrm....",
      "...mmmmmmmmmmmmmm...",
      "..mmmmmmmmmmmmmmmm..",
      "..mmmdmmmmmmmmdmmm..",
      "..dGGddGGdGGddGGd...",
      "....DD..DD..DD......"
    ]
  },
  templar: {
    front: [
      "........GG..........",
      ".......gGGg.........",
      ".....ssssssss.......",
      "....ssSSSSssss......",
      "....mGGGGGGGGm......",
      "....mDDDDDDDDm......",
      "....mDEDDDDEDm......",
      "....dDDDDDDDDd......",
      "...GGGGGGGGGGGG.....",
      "..sSSmmGGGGmmSSs....",
      ".sSSmmmmmmmmmSSs.gg.",
      ".smmmmmmGGmmmmms.gg.",
      ".smmmmgGGGgmmsmm.gg.",
      ".smrmmmmGmmmmrm.gg..",
      ".dDmmmmGGGmmmmddgg..",
      ".dDmmmmmmmmmmldg....",
      "..dmmlgggglmmdg.....",
      "...llmmmmmmll.g.....",
      "....mdm..mdm........",
      "....mdm..mdm........",
      "....mdm..mdm........",
      "....dDm..mDd........",
      "....DDD..DDD........",
      "...DDDD..DDDD......."
    ],
    side: [
      ".......GG...........",
      "......gGGg..........",
      ".....ssssssss.......",
      "....smssssssss......",
      "....mGGGGGGGGG......",
      "....mDDDDDDDDD......",
      "....mDDDDDEDEm......",
      "....dDDDDDDDd.......",
      "...GGGGGGGGGGG......",
      "..sSSmmmmmmmmss.gg..",
      ".sSSmmmmmmmmmmssgg..",
      ".smmmmmmGGmmmmms.gg.",
      ".smmmmmgGgmmsmm.gg..",
      ".dmmmmmmGmmmmdd.gg..",
      ".dmmmmmmmmmmlld.g...",
      "..dmmlgggglmmd.g....",
      "...lmmmmmmmmll.g....",
      "....mdm..mdm........",
      "....mdm..mdm........",
      "....mdm..mdm........",
      "....dDm...mDd.......",
      "....DDD...DDD.......",
      "...DDDD..DDDD......."
    ],
    back: [
      "........GG..........",
      ".......gGGg.........",
      ".....ssssssss.......",
      "....smmmmmmmms......",
      "....mggggggggm......",
      "....dmmmmmmmmmd.....",
      "...dgmmmmmmmmgd.....",
      "..sgmrrrrrrrrmgs....",
      ".sSSmrrrrrrrrmSSs...",
      ".smmmmmmmmmmmmmmms..",
      ".smmmmggggmmmmmmms..",
      "..dmmmmggmmmmmmmd...",
      "..dmmmmmggmmmmdmd...",
      "..dmmlmmmmmmmmlmd...",
      "...lmmmmmmmmmmml....",
      "...llmmmmmmmmll.....",
      "....mdm....mdm......",
      "....mdm....mdm......",
      "....mdm....mdm......",
      "....dDm....mDd......",
      "....DDD....DDD......",
      "...DDDD....DDDD....."
    ]
  },
  assassin: {
    front: [
      ".......mmm..........",
      ".....mmmmmm.........",
      "....mmddddmm........",
      "....mdkkkkdm........",
      "....mkEkEkkm........",
      "....dkkkkkkd........",
      ".....llllll.........",
      "....dmmllmmd...kk...",
      "...smmmmmmmmss..kk..",
      "..smmdmmmmmdmmsskk..",
      ".smmmddGGddmmmkskk..",
      ".smmmdllllmmmkskG...",
      "..dmmdllllmmmk...G..",
      "..dmmdGGGGdmmk...k..",
      "...llmmmmlllk....k..",
      "....mdm..mdm....k...",
      "....mdm..mdm...k....",
      "....mdm..mdm...k....",
      "....dmm..mmd..k.....",
      "....DDM..DDM.......",
      "...DDD...DDD........"
    ],
    side: [
      "......mmmm..........",
      ".....mmmmmm.........",
      "....mmddddmm........",
      "....mdkkkkdm........",
      "....mkkkEEkm........",
      "....dkkkkkkd........",
      ".....llllll.........",
      "....dmmllmms...kk...",
      "...smmmmmmms...kk...",
      "..smmddmmmdms..kk...",
      ".smmmddGGdmmss.kk...",
      ".smmmdllllmmmkskk...",
      "..dmmdllllmmmk..G...",
      "..dmmdGGGGdmmk..k...",
      "...llmmmmlllk...k...",
      "....mdm..mdm...k....",
      "....mdm...mdm..k....",
      "....mdm...mdm..k....",
      "....dmm...mmd..k....",
      "....DDM...DDM.......",
      "...DDD...DDD........"
    ],
    back: [
      ".......mmm..........",
      ".....mmmmmm.........",
      "....mmmmmmmm........",
      "....mmmmmmmm........",
      "....mmmmmmmm........",
      "....dmmggmmmd.......",
      ".....dmmmmmd........",
      "....dmmllmmmd.......",
      "...smmmmmmmmss......",
      "..smmdmmmmmdmmss....",
      ".smmmdlGGlmmmmms....",
      ".smmmdlGGlmmmmms....",
      "..dmmdllllmmmmms....",
      "..dmmdGGGGdmmmmd....",
      "...llmmmmlllll......",
      "....mdm..mdm........",
      "....mdm..mdm........",
      "....mdm..mdm........",
      "....dmm..mmd........",
      "....DDM..DDM........",
      "...DDD...DDD........"
    ]
  }
};

/* ---------------- 纯地面怪物像素模板（无飞行单位） ---------------- */
const MOB_PALS = {
  skeleton: { w: "#ebe6d8", m: "#c4bdaa", d: "#8a8474", D: "#524d44", E: "#ff3c3c", r: "#7a4a32", s: "#b8b2a4", k: "#141018" },
  hound: { r: "#b83434", R: "#7a1e26", d: "#4e1220", D: "#2c0a14", E: "#ffb43c", W: "#f4eee2", C: "#d89a34", k: "#141018" },
  cultist: { r: "#8c2434", R: "#5c1424", d: "#380c18", D: "#220810", E: "#6ef4ff", g: "#c8a44c", w: "#5e4632", p: "#b478ff", k: "#141018" },
  golem: { s: "#8e9298", m: "#6e7278", d: "#4e5258", D: "#33363c", g: "#5e8a4c", G: "#3f6334", E: "#ffb43a", k: "#141018" },
  spider: { p: "#5e3278", P: "#8c4cb8", d: "#3a1c52", D: "#221030", E: "#ff4848", g: "#78d838", G: "#b8ff5a", k: "#141018" },
  knight: { s: "#6c7484", m: "#4c5260", d: "#323844", D: "#1e222c", E: "#ff2c3c", r: "#a81e2c", R: "#68101c", G: "#b8943c", k: "#141018" },
  archer: { w: "#e4dfd0", m: "#bdb6a4", d: "#837d6e", D: "#4e4a40", E: "#9dff5a", g: "#4a6840", G: "#2e4428", b: "#6e482c", k: "#141018" },
  boss: { p: "#6e3cb8", P: "#9e68e8", d: "#48207c", D: "#2a104c", G: "#ffd86a", g: "#c4963a", E: "#6dff9a", W: "#f0ece0", w: "#c8c0a8", S: "#58ff9a", k: "#141018" }
};
const MOB_MATS = {
  skeleton: {
    front: [
      "....wwwwww......",
      "...wwwwwwww.....",
      "...wkkwkkww.....",
      "...wEwkwEww.....",
      "....wkkwkw......",
      ".....dkdk.......",
      "..wwwmmmmww.....",
      ".wkwmwwmwwkw....",
      ".wkwmwmmwkwk....",
      ".wk.mmmmmw.kk...",
      "....wmmw....w...",
      "....wwww....w...",
      "....m..m....w...",
      "....m..m....w...",
      "....m..m....w...",
      "....w..w....w...",
      "...ww..ww......."
    ],
    side: [
      "....wwwwww......",
      "...wwwwwwww.....",
      "...wwwwwwwk.....",
      "...wwwwwEwE.....",
      "....wwwwkk......",
      ".....dkdk.......",
      "..wwwmmmmw......",
      "..kwmmwmmw......",
      "..kwmmwmmw......",
      "..k.mmmmw....kk.",
      "...wwww......wk.",
      "...wwww.......w.",
      "...m..m.......w.",
      "...m..m.......w.",
      "...m..m.......w.",
      "...w..w.......w.",
      "..ww..ww........"
    ],
    back: [
      "....wwwwww......",
      "...wwwwwwww.....",
      "...wwwwwwww.....",
      "...wwwwwwww.....",
      "....wwwwww......",
      ".....dddd.......",
      "..wwwwwwwwww....",
      ".wkwmmmmmmwkw...",
      ".wkwmmmmmmwkw...",
      ".wk.mmmmmm.kk...",
      "....wmmw....w...",
      "....wwww....w...",
      "....m..m........",
      "....m..m........",
      "....m..m........",
      "....w..w........",
      "...ww..ww......."
    ]
  },
  hound: [
    "...k........k...........",
    "..krk......krk..........",
    ".krrrrkkkkrrrrkkkkkk....",
    "krrrrrrrrrrrrrrrrrrrk...",
    "krrRrrrRRRRrrrrrrrrrRk..",
    "krrrrrrRRRRRRrrrrrrRRrrk",
    ".krrrrrRRRRRRrrrrrrrEEkW",
    "..krrrrrrrrrrrrrrrrkkWWW",
    "...kRRRRRRRRRRRRRkkkkkk.",
    "...kCCCCCCCCCCCCCCk.....",
    "....kddk....kddk..k.....",
    "....kddk....kddk........",
    "....kddk....kddk........",
    "...kDDDk...kDDDk........"
  ],
  cultist: {
    front: [
      "......rrrr......",
      "....rrrrrrrr....",
      "....rrkkkkrr....",
      "....rkEkkEkr....",
      "....rkkkkkkr....",
      "...rrrrrrrrrr...",
      "..rRRrrrrrrRRr..",
      "..rrrrrgggrrrr.w",
      ".rRRrrggggrrRRrw",
      ".rrrrrrgggrrrrrw",
      ".rrrrrgggggrrrrw",
      "..rrrrrrrrrrrrwp",
      "...rrrrrrrrrrwpp",
      "..rRRrrrrrrRRrw.",
      "..rRRRrrrrRRRr..",
      ".rRRRRRrrRRRRRr.",
      ".rrrrrrrrrrrrrr."
    ],
    side: [
      "......rrrr......",
      "....rrrrrrrr....",
      "....rrkkkkrr....",
      "....rrkkkEkr....",
      "....rkkkkkkr....",
      "....rrrrrrrr....",
      "...rRRrrrrrrr...",
      "..rRRrrrrrrrr.w.",
      "..rRRrrrgggrrrw.",
      "..rrrrrrgggrrrw.",
      "..rrrrrgggggrrw.",
      "..rrrrrrrrrrrwpp",
      "...rrrrrrrrrrwpp",
      "...rRRrrrrrRRrw.",
      "...rRRRRrrRRRr..",
      "..rRRRRRRRRRRr..",
      "..rrrrrrrrrrrr.."
    ],
    back: [
      "......rrrr......",
      "....rrrrrrrr....",
      "....rrrrrrrr....",
      "....rrrrrrrr....",
      "....rrrrrrrr....",
      "...rrrrrrrrrr...",
      "..rRRrrrrrrRRr..",
      "..rRRrrgggrRRr..",
      ".rRRrrgggggrRRr.",
      ".rrrrrrgggrrrrr.",
      ".rrrrrrrrrrrrrr.",
      "..rrrrrrrrrrrrw.",
      "...rrrrrrrrrrw..",
      "..rRRrrrrrrRRrw.",
      "..rRRRRrrRRRRr..",
      ".rRRRRRRRRRRRRr.",
      ".rrrrrrrrrrrrrr."
    ]
  },
  golem: [
    "......sssssss......gg....",
    "....gsssssssssg..gggg...",
    "...gssmsssssmsssssss....",
    "..gssmmmmssssmmmmss.....",
    ".ssmmmmmmmmmmmmmmss.....",
    ".smmmdmmmmmmmmmdmmss....",
    "smmmmEEmmmmmmEEmmmmss...",
    "smmmmmmDDDDDDmmmmmmms...",
    "ssmmmmDDEEEEEDmmmmmms...",
    "ssssmmDEEEEEEEmmmmmms...",
    "smmssmmDEEEEEEDmmssmmm..",
    "smmmssmDDDDDDDmms.smmm..",
    "smmmssmmmmmmmmmmss.mmm..",
    ".mmms.smmmmmmmmms..mmm..",
    ".mmm..smmddmmmms...mmm..",
    ".mmm..smmmmmmmms...mmm..",
    ".DDDs..dmmssmmmd...DDDs.",
    ".DDDD..DDDD.DDDD...DDDD.",
    "DDDDD..DDDD.DDDD..DDDDD."
  ],
  spider: [
    "..kk...............kk...",
    ".kppk.............kppk..",
    ".kpppk...........kpppk..",
    "..kpppk.........kpppk...",
    "...kpppk.......kpppk....",
    ".kk.kpppk.....kpppk.kk..",
    "kppkkppppkkkkkppppkkppk.",
    "kPPpPPPggPPPPPPgPPPpPPpk",
    ".kppPPgggGPPPPGgGPPpPPk.",
    "..kppPPgPPPPPPPPPPpPPk..",
    ".kkppPPPPPPPPPPPPPPppkk.",
    "kpppkkppEEppppEEpkkpPPk.",
    ".kk...kppppkkkppppk.kk..",
    ".....kppk...kpppk.......",
    ".....kkk.....kkkk......."
  ],
  knight: {
    front: [
      "......dddd......",
      ".....dssssds....",
      "....dsmmmmmsd...",
      "....dmEEEEEm....",
      "....dmDDDDDm....",
      "...ddmmmmmmmdd..",
      "..rrsmmmmmmmsrr.",
      ".rRRsmGGGGmmsRR.",
      ".rRRsmmmmmmmsRR.",
      ".rrrsmMMMMmsrrr.",
      ".rrrmmGGGGmmrrr.",
      "..rrmmmmmmdrrr..",
      "..dmmmmmmmmmd...",
      "...mdm...mdm....",
      "...mdm...mdm....",
      "...ddd...ddd....",
      "...DDD...DDD...."
    ],
    side: [
      "......dddd......",
      ".....dssssds....",
      "....dsmmmmmsd...",
      "....dmEEEEmm....",
      "....dmDDDDmm....",
      "...rmmmmmmmmd...",
      "..rrsmmmmmmms...",
      ".rRRsmGGGGmms...",
      ".rRRsmmmmmmms...",
      ".rRRsmmmmmsds...",
      "..rrmmGGGGmmd...",
      "..rmmmmmmmmd....",
      "...dmmmmmmmd....",
      "...mdm..mdm.....",
      "...mdm..mdm.....",
      "...ddd...ddd....",
      "...DDD..DDD....."
    ],
    back: [
      "......dddd......",
      ".....dssssds....",
      "....dsmmmmmsd...",
      "....dmmmmmmm....",
      "....dmmmmmmmd...",
      "..rrmmmmmmmmrr..",
      ".rRRmmmmmmmmRRr.",
      ".rRRmmggggmmRRr.",
      ".rRRmmggggmmRRr.",
      ".rrrmmmmmmmmrrr.",
      ".rrrmmmmmmmmrrr.",
      "..rrmmmmmmmmrr..",
      "...mmmmmmmmm....",
      "...mdm...mdm....",
      "...mdm...mdm....",
      "...ddd...ddd....",
      "...DDD...DDD...."
    ]
  },
  archer: {
    front: [
      ".....ggggg......",
      "...ggggggggg....",
      "...ggwwwwwgg....",
      "...gwkwkwwgg....",
      "....wkkwkwg.....",
      ".....dddgg......",
      "..gwwmmmmww..kk.",
      ".ggwmwmmwmg.kbb.",
      ".gg.mmmmm.kkbbbk",
      ".....www...bbk..",
      "....gggg...bk...",
      "....g.gg...bk...",
      "....m..m...b....",
      "....m..m...b....",
      "...ww..ww..b...."
    ],
    side: [
      ".....ggggg......",
      "...ggggggggg....",
      "...ggwwwwgg.....",
      "...ggwwwEwg.....",
      "....ggwkkkg.....",
      ".....dddgg......",
      "...wwmmmmgg..kk.",
      "..gwmmwmmmk.kbb.",
      "..gwmmmmmkbbkbbk",
      "....wwww...bbk..",
      "....gggg...bk...",
      "....g.gg...bk...",
      "....m..m...b....",
      "....m..m...b....",
      "...ww..ww..b...."
    ],
    back: [
      ".....ggggg......",
      "...ggggggggg....",
      "...ggggggggg....",
      "...ggggggggg....",
      "....ggggggg.....",
      ".....gggg.......",
      "..ggmmmmmmgg.kk.",
      ".ggwmmmmmmwkkb..",
      ".ggwmmmmmmwkkb..",
      "....wwww...bbk..",
      "....gggg...bk...",
      "....g.gg...bk...",
      "....m..m...b....",
      "....m..m...b....",
      "...ww..ww..b...."
    ]
  },
  boss: [
    "....G..G....G..G....",
    "....GGGGGGGGGGG.....",
    "....ggggggggggg.....",
    "....WWWWWWWWWWW.....",
    "....WkkWWWWWkkW.....",
    "....WEkWWWWWkEW.....",
    "....WWkkkkkkkWW.....",
    ".....wkkkkkkw......",
    "..WWWwppppppwWWW....",
    ".WWWWpPPPPPPpWWWW...",
    "WWWWwpPPPppPPpwWWW..",
    "wwwwppPPSSPPppwwww..",
    "ww.ppPPSSSSPPpp.p...",
    "w..ppPSSSSPPpp..p...",
    "...pPPPPSSPPPPp.p...",
    "...pPPPPPpPPPPp.p...",
    "..ppdPPPPPPPppdp....",
    "..pdpppPPPPpppdp.p..",
    ".pppppppppppppppp...",
    ".ppDDppppppppDDpp...",
    ".ppppDDppppDDpppp...",
    "ppppp.pppppp.ppppp..",
    "pppp...pppp...pppp..",
    "dddd...dddd...dddd.."
  ]
};

export const ART = { heroes: {}, mobs: {}, props: {}, icons: {}, skillUrl: {}, supUrl: {}, mobUrl: {} };

function buildHeroArt(clsId) {
  const pal = HERO_PALS[clsId];
  const mats = HERO_MATS[clsId];
  const frontB = makePix(mats.front, pal);
  const sideB = makePix(mats.side, pal);
  const backB = makePix(mats.back || mats.front, pal);
  const fF = humanoidFrames(frontB), fS = humanoidFrames(sideB), fB = humanoidFrames(backB);
  const fSideFlip = fS.map(f => ({ n: flipPix(f.n), w: flipPix(f.w), i: flipPix(f.i) }));
  return {
    front: fF, side: fS, sideL: fSideFlip, back: fB,
    w: fF[0].n.width, h: fF[0].n.height,
    portrait: (() => {
      const c = _canvas(fF[0].n.width * 3, fF[0].n.height * 3);
      const x = c.getContext("2d"); x.imageSmoothingEnabled = false;
      x.drawImage(fF[0].n, 0, 0, c.width, c.height);
      return c.toDataURL();
    })()
  };
}
function buildMobArt(type) {
  const pal = MOB_PALS[type] || MOB_PALS.skeleton;
  const mats = MOB_MATS[type];
  if (Array.isArray(mats)) {
    const b = makePix(mats, pal);
    const f = quadFrames(b);
    const fl = f.map(o => ({ n: flipPix(o.n), w: flipPix(o.w), i: flipPix(o.i) }));
    return { quad: true, side: f, sideL: fl, front: f, back: f, w: b.width, h: b.height + 1 };
  }
  const fB = makePix(mats.front, pal), sB = makePix(mats.side || mats.front, pal), bB = makePix(mats.back || mats.front, pal);
  const fF = humanoidFrames(fB), fS = humanoidFrames(sB), fBk = humanoidFrames(bB);
  const fSL = fS.map(o => ({ n: flipPix(o.n), w: flipPix(o.w), i: flipPix(o.i) }));
  const obj = { quad: false, front: fF, side: fS, sideL: fSL, back: fBk, w: fB.width, h: fB.height + 1 };
  // 精英光晕/幽魂变体按需直接叠加光环圆环，无需复制整套
  return obj;
}

/* ---------------- 技能 / 辅助 16×16 像素图标 ---------------- */
function shadeHex(hex, f) {
  const n = (typeof hex === "string" ? parseInt(hex.replace("#", ""), 16) : hex) & 0xffffff;
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  r = clamp(Math.round(r * f), 0, 255); g = clamp(Math.round(g * f), 0, 255); b = clamp(Math.round(b * f), 0, 255);
  return `rgb(${r},${g},${b})`;
}
const ICON_SHAPES = {
  whirlwind: [
    "................", "....bbbbbb......", "..bb....bb......", ".b..wwww..b.....",
    ".b..w..w...b....", "b..w....w..b....", "b..w....w..b....", "b..w....w...b...",
    "b...w...w...b...", "b....w...w..b...", "b.....wwwwwb....", ".b.............b",
    "..b..........b..", "...bbbbbbbbbb...", "................", "................"
  ],
  cleave: [
    ".......a........", ".......aa.......", "......aaa.......", "..b...aaa...b...",
    "...bb.aaa.bb....", "....bbaaabb.....", ".....aaaaa......", ".aaaaaaaaaaaaa..",
    "....aaaaaaaa....", "...bbaaaaaab....", "..bb..aaa..bb...", ".b....aaa....b..",
    ".....aaaa.......", ".....aa.aa......", "....aa...aa.....", "................"
  ],
  bolt: [
    "........bbbb....", ".......bbbaa....", "......bbbaa.....", ".....bbbaa......",
    "....bbbaa.......", "...bbbaaaaaa....", "..bbbbbaaaa.....", ".....bbaa.......", ".....bbaa.......", "....bbaa........",
    "....bbaa........", "...bbaa.........", "...baa..........", "..baa...........", "..ba............", "................"
  ],
  flame: [
    ".......b........", "......bb........", "......bb...b....", ".....bb...bb....",
    ".....bbb..bb....", "....babb.bba....", "....baaaabaa....", "...baaaaaaaa....",
    "...baaccaaaab...", "..baaccccaaab...", "..baacccccacb...", "..baacccccb.....", "...bccccccb.....", "...baaaaab......", "....bbbbb.......", "................"
  ],
  crystal: [
    ".......aa.......", "......acca......", ".....aaccc......", "....aacccc......",
    "....accccc......", "...aaccccccc....", "..baaccccccab...", "..bacccccccab...",
    "...bacccccab....", "....bacccab.....", ".....baccb......", "......bab.......",
    ".......b........", "................", "................", "................"
  ],
  star: [
    ".......aa.......", ".......aa.......", "......aaaa......", "......aaaa......",
    "..aa..aaaa..aa..", "...aaaaaaaaaa...", "....aaaaaaaa....", ".....aaaaaa.....",
    "......aaaa......", ".....aaaaaa.....", "....aaa..aaa....", "...aa......aa...", "................", "................", "................", "................"
  ],
  snow: [
    "..a....aa....a..", "...a...aa...a...", "....aa.aa.aa....", ".....aaaaaa.....",
    "..aaaabbbbaaa...", "....abbbbbba....", ".aaaaabbbbaaaaa.", "....abbbbbba....",
    "..aaaabbbbaaa...", ".....aaaaaa.....", "....aa.aa.aa....", "...a...aa...a...", "..a....aa....a..", "................", "................", "................"
  ],
  meteor: [
    "..aaaa..........", "...aaaaa........", "....aaaaaa......", ".....ccccbb.....",
    "......ccbbbb....", "......bbbbbb....", ".....bbbdbbbb...", ".....bbbdbbbb...",
    "....bbbbbbdbb...", "....bbdbbbbbb...", "....bbbbbbbbb...", ".....bbbbbbb....", "......bbbbb.....", ".......bbb......", "................", "................"
  ],
  skull: [
    "................", ".....bbbbbb.....", "....bbbbbbbb....", "...bbbbbbbbbb...",
    "...bb..bb..bb...", "...bb..bb..bb...", "...bbbbbbbbbb...", "....bbbbbbbb....",
    "....bb.bb.bb....", "....bbbbbbbb....", ".....bbbbbb.....", "....b.b..b.b....",
    "................", "................", "................", "................"
  ],
  swirl: [
    ".....bbbbbb.....", "...bb......bb...", "..b...aaaa...b..", ".b...aaaaaa...b.",
    ".b..aa....aa..b.", "b..aa......aa..b", "b..a...aa..aa..b", "b..a...aa..aa..b",
    "b..aa......aa..b", ".b..aa....aa..b.", ".b...aaaaaa..b..", "..b...aaaa..bb..", "...bb......bb...", ".....bbbbbb.....", "................", "................"
  ],
  shield: [
    "....bbbbbbbb....", "...baaaaaaaaa...", "...baaccaaaa...", "...baaacaaaa...", "...baaaaacaa...",
    "...baaaacaaa...", "...baaaacaaa...", "...baaaacaaa...", "....baaaaab.....", "....baaaaa.....", ".....baaaa......", "......baa.......", ".......b........", "................", "................", "................"
  ],
  heart: [
    "..aaa....aaa....", ".aaaaa..aaaaa...", "aaaaaaaaaaaaaaa.", "aaaaaaaaaaaaaaa.", "aaaaaaaaaaaaaaa.", ".aaaaaaaaaaaaa..", "..aaaaaaaaaaa...",
    "...aaaaaaaaa....", "....aaaaaaa.....", ".....aaaaa......", "......aaa.......", ".......a........", "................", "................", "................", "................"
  ],
  dash: [
    "............aa..", "...........aaa..", "..aa......aaaa..", "...aaa...aaaaa..",
    "....aaa.aaaaaa..", ".....aaaaaaaaa..", "................", "..aa..........aa", "...aaa......aaa.", "....aaa...aaaaa.", "......aaaaaaaaaa", "........aaaaaa..", "..........aaa...", "...........a....", "................", "................"
  ],
  burst: [
    ".......aa.......", "...a...aa...a...", "....aa.aa.aa....", ".....aaaaaa.....", "...aaaaaaaaaa...",
    "....aaccccaa....", "....aaccccaa....", "...aaaaaaaaaa...", ".....aaaaaa.....", "....aa.aa.aa....", "...a...aa...a...", ".......aa.......", "................", "................", "................", "................"
  ]
};
function renderShapeIcon(shapeKey, hexColor) {
  const rows = ICON_SHAPES[shapeKey] || ICON_SHAPES.star;
  const pal = {
    a: hexCss(hexColor), b: shadeHex(hexColor, 0.45), c: "#fff6d8", d: shadeHex(hexColor, 0.72)
  };
  const inner = _canvas(16, 16);
  const ictx = inner.getContext("2d");
  for (let y = 0; y < 16; y++) {
    const r = rows[y] || "";
    for (let x = 0; x < r.length && x < 16; x++) {
      if (pal[r[x]]) { ictx.fillStyle = pal[r[x]]; ictx.fillRect(x, y, 1, 1); }
    }
  }
  const c = _canvas(18, 18);
  const x = c.getContext("2d");
  x.fillStyle = "#120e18";
  const im = ictx.getImageData(0, 0, 16, 16).data;
  const sol = (px, py) => px >= 0 && py >= 0 && px < 16 && py < 16 && im[(py * 16 + px) * 4 + 3] > 0;
  for (let y = -1; y <= 16; y++) for (let px = -1; px <= 16; px++) {
    if (!sol(px, y) && (sol(px - 1, y) || sol(px + 1, y) || sol(px, y - 1) || sol(px, y + 1))) x.fillRect(px + 1, y + 1, 1, 1);
  }
  x.drawImage(inner, 1, 1);
  return c.toDataURL();
}
function renderSupportIcon(spId, hexColor) {
  const c = _canvas(16, 16), x = c.getContext("2d");
  const col = hexCss(hexColor), dark = shadeHex(hexColor, 0.4), bright = "#eaffef";
  // 菱形切面宝石底
  x.fillStyle = "#101810";
  for (let i = 0; i < 8; i++) { x.fillRect(7 - i, i, 2 + i * 2, 1); x.fillRect(1 + i, 15 - i, 14 - i * 2, 1); }
  x.fillStyle = col;
  for (let i = 0; i < 7; i++) { x.fillRect(8 - i - 1, 1 + i, 2 + i * 2, 1); }
  x.fillStyle = dark;
  for (let i = 0; i < 7; i++) x.fillRect(1 + i, 15 - i, 14 - i * 2, 1);
  x.fillStyle = bright;
  // 符号
  const rect = (px, py, w, h) => x.fillRect(px, py, w, h);
  switch (spId) {
    case "gmp": rect(7, 3, 2, 10); rect(4, 5, 8, 2); rect(3, 3, 2, 2); rect(11, 3, 2, 2); break;
    case "pierce": rect(7, 3, 2, 10); rect(5, 3, 6, 2); rect(6, 2, 4, 1); break;
    case "chain": rect(4, 4, 4, 3); rect(8, 8, 4, 3); rect(7, 7, 2, 2); break;
    case "conc": rect(3, 7, 10, 2); rect(7, 3, 2, 10); break;
    case "incao": rect(4, 4, 8, 8); x.clearRect(6, 6, 4, 4); break;
    case "brut": rect(5, 4, 6, 8); rect(4, 6, 2, 4); break;
    case "critdmg": rect(7, 3, 2, 10); rect(3, 7, 10, 2); break;
    case "echo": rect(5, 4, 6, 7); rect(4, 10, 8, 2); rect(7, 12, 2, 2); break;
    case "splash": rect(3, 5, 10, 2); rect(4, 9, 8, 2); break;
    case "minion": rect(4, 5, 2, 6); rect(7, 3, 2, 8); rect(10, 5, 2, 6); rect(4, 10, 8, 2); break;
    case "coc": rect(4, 4, 8, 8); rect(6, 2, 4, 12); rect(2, 6, 12, 4); break;
    default: rect(7, 4, 2, 8); rect(4, 7, 8, 2); break;
  }
  return c.toDataURL();
}

const SKILL_SHAPE_MAP = {
  whirlwind: "whirlwind", cleave: "cleave", lacerate: "bolt", fireball: "flame", icespear: "crystal",
  spark: "star", arc: "bolt", frostnova: "snow", meteor: "meteor", caustic: "skull",
  summon: "skull", flamedash: "dash", bloodrage: "heart", aura_anger: "flame", aura_haste: "swirl", aura_purity: "shield"
};

export function buildAllArt() {
  // 当前游戏 6 个职业 id（与 CLASS_MODEL_MAP 一致）
  for (const k of ["slayer", "marauder", "ranger", "witch", "templar", "assassin"]) ART.heroes[k] = buildHeroArt(k);
  for (const t of Object.keys(MOB_PALS)) ART.mobs[t] = buildMobArt(t);
  ART.mobs.minion = buildMobArt("skeleton");
  // 幽魂卫士蓝化
  for (const dir of ["front", "side", "sideL", "back"]) {
    ART.mobs.minion[dir] = ART.mobs.minion[dir].map(o => {
      const gn = tintPix(o.n, [90, 210, 255], 0.68);
      return { n: gn, w: tintPix(gn, [150, 240, 255], 0.4), i: gn };
    });
  }
  // 道具像素图标（药水/装备部位/金币）
  const potPal = { r: "#e83848", R: "#ff7888", d: "#9e1828", s: "#dce8f4", l: "#9a6c38" };
  ART.potionUrl = makePix([
    ".....llll.....", ".....llll.....", "....ssssss....", ".....ssss.....", "....srrrrs....",
    "...srrRRrrs...", "..srrrRRrrrs..", "..srrrrrrrrs..", "..sdrrrrrrds..", "..sdddddddds..", "...ssssssss...",
    "................"
  ], potPal).toDataURL();
  const goldPal = { G: "#ffd84c", g: "#c89628", d: "#7a5414", w: "#fff8c8" };
  ART.goldUrl = makePix([
    "...GGGG...", "..GGwwGG..", ".GGwwgggG.", ".GgwgggGG.", ".GggggggG.", "..GggggG..", "...GGGG..."
  ], goldPal).toDataURL();
  const slotShapes = {
    weapon: ["......www.", ".....wwws.", "....wwss..", "...wwss...", "....ws....", "..ggg.....", ".lg.......",
      "lg........", "l........."],
    helm: ["...ssss...", "..sSSSSs..", ".sSSSSSSs.", ".sGGGGGGs.", ".sDEEEEs..", ".sDDDDDDs.", "..ssssss.."],
    chest: ["ss....ss", "sSSssSSs", "sSSSSSSs", "sSmGGmSs", ".smmmmms", ".smmmmms", ".sssssss"],
    gloves: ["..sss...", ".sSSss..", ".sSSSSs.", ".sSSSSs.", ".ssSSSs.", "..ssss..", "........"],
    boots: ["ss....ss", "sSs...sS", "sSs...sS", "sSs...sS", "ssss.sss", "ssssssss", "DDDDDDDD"],
    ring: ["..GGGG..", ".GG..GG.", "GG.ww.GG", "GG....GG", ".GG..GG.", "..GGGG..", "........"],
    amulet: ["g......g", ".g....g.", "..g..g..", "...gg...", "..gGGg..", ".gGwwGg.", "..gggg.."]
  };
  ART.slotUrls = {};
  const slotPal = { s: "#aab8ce", S: "#eef4ff", m: "#6c7892", D: "#3d4660", E: "#5ef2ff", G: "#ffd84c", g: "#c49438", w: "#fff6c8", l: "#7a4c2c" };
  for (const k of Object.keys(slotShapes)) ART.slotUrls[k] = makePix(slotShapes[k], slotPal).toDataURL();
  // 地面道具/装饰像素精灵
  ART.props.pillar = makePix([
    "...ssssssssss...", "..sSSSSSSSSSSs..", ".sSSSSmmmmmmmms.", ".smmmmmmmmmmmms.", "..mmmmmmmmmmm..",
    "..mSmmmmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..",
    "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..",
    "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", ".smmmmmmmmmmmms.", "smssssssssssssms",
    "ssSSSSSSSSSSSSss", ".dddddddddddddd."
  ], { s: "#7c8494", S: "#b8c2d2", m: "#5e6674", d: "#3e4452" }).canvas || makePix([
    "...ssssssssss...", "..sSSSSSSSSSSs..", ".sSSSSmmmmmmmms.", ".smmmmmmmmmmmms.", "..mmmmmmmmmmm..",
    "..mSmmmmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..",
    "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..",
    "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", "..mSmmsmmmmdms..", ".smmmmmmmmmmmms.", "smssssssssssssms",
    "ssSSSSSSSSSSSSss", ".dddddddddddddd."
  ], { s: "#7c8494", S: "#b8c2d2", m: "#5e6674", d: "#3e4452" });
  ART.props.chestClosed = makePix([
    "..gggggggggggg..", ".gGGGGGGGGGGGGg.", ".glgglgglgglg.g.", ".gGGGGGGGGGGGGg.", ".brrrrrrrrrrrrb.",
    ".brrrrgGGgerrb..".slice(0, 16), ".brrrrgGGgrrrrb.", ".brrrrggggrrrrb.", ".brrrrrrrrrrrrb.", ".lllllllllllll..", "..dd......dd...."
  ].map(r => r.padEnd(16, ".").slice(0, 16)), { g: "#ffd86a", G: "#fff0a8", l: "#b88424", b: "#5e3c20", r: "#8a542c", d: "#2e1c10", e: "#5ef2ff" });
  ART.props.chestOpen = makePix([
    "................", "..gggggggggggg..", ".gGGGGGGGGGGGGg.", ".brrrrrrrrrrrrb.", "................",
    ".brrrrrrrrrrrrb.", ".bggGGGGGGGGggb.", ".bgyyYyyYyyYyyb.", ".bggggggggggggb.", ".lllllllllllll..", "..dd......dd...."
  ].map(r => r.padEnd(16, ".").slice(0, 16)), { g: "#ffd86a", G: "#fff0a8", y: "#ffd84c", Y: "#fff8c8", b: "#5e3c20", r: "#8a542c", l: "#b88424", d: "#2e1c10" });
  // 陨石暗色玄武岩（带熔岩裂纹，绝非橙色色块）
  ART.meteorRock = makePix([
    ".....kkkkkk.....", "...kkDDDDDDkk...", "..kDDdmdddmDDk..", "..kDmmorrmmmdk..",
    ".kDmmoorrmmdddk.", ".kDmrooorrmmddk.", ".kDmmrorrmmmddk.", ".kDmmmmrmmmdddk.",
    ".kDmmmorrmmdddk.", "..kDmmoorrmmDk..", "..kDmmmmrmmDDk..", "...kkDDDDDDkk...",
    ".....kkkkkk.....", "................"
  ], { k: "#1c161c", D: "#4a4046", d: "#332c32", m: "#5e5258", r: "#ff5a1c", o: "#ffc83c" });
}

export function getMobSprite(kind, isMinion) {
  if (isMinion) return ART.mobs.minion;
  return ART.mobs[kind] || ART.mobs.skeleton;
}
export function pickSpriteFrame(sprSet, face, moving, animT, isQuad) {
  let dirKey = "front", flip = false;
  if (isQuad) {
    const cosF = Math.cos(face);
    if (cosF < -0.2) flip = true;
    // 纯侧面移动方向选左右翻转，向上向下用正面偏斜
    const useBack = Math.sin(face) < -0.75;
    const frames = flip ? (sprSet.sideL || sprSet.side) : sprSet.side;
    const fi = moving ? (Math.floor(animT) % 4) : 0;
    return { img: frames[fi] || frames[0], useBack, w: sprSet.w, h: frames[0].n.height };
  }
  const sx = Math.sin(face), cx = Math.cos(face);
  if (sx < -0.55) dirKey = "back";
  else if (sx > 0.55) dirKey = "front";
  else { dirKey = "side"; flip = cx < 0; }
  const arr = dirKey === "side" && flip ? sprSet.sideL : sprSet[dirKey];
  const fi = moving ? (Math.floor(animT) % 4) : (Math.floor(animT * 0.35) % 2) * 2;
  return { img: arr[fi] || arr[0], w: sprSet.w, h: arr[0].n.height };
}
