// 《星辉秘境》低模秘境版 —— 分层 WebAudio 合成音效（沿用游戏 master/verb/noiseBuf，支持静音与混响）
// 纯程序化合成，零外部音频文件体积；全局限流 + 同类节流 + 活跃声部上限，CoC 高频触发不炸耳、不卡顿。

export const LP_AUDIO = {
  ctxRef: null,
  activeVoices: 0,
  maxVoices: 44,
  lastByKey: {},
  lastSkillT: 0,
  enabled: true,

  attach(ref) { this.ctxRef = ref; },

  _ctx() {
    if (!this.enabled || !this.ctxRef) return null;
    const ac = this.ctxRef.ensureAC ? this.ctxRef.ensureAC() : null;
    if (!ac || ac.state !== "running") return null;
    return ac;
  },

  _ok(key, minGapMs, baseVol = 1) {
    const now = performance.now();
    const last = this.lastByKey[key] || -1e9;
    if (now - last < minGapMs || this.activeVoices >= this.maxVoices) return null;
    this.lastByKey[key] = now;
    return { vol: baseVol };
  },

  _out(ac, wetAmt = 0.35) {
    const master = this.ctxRef.getMaster();
    const verb = this.ctxRef.getVerb();
    const out = ac.createGain();
    out.connect(master);
    if (verb && wetAmt > 0) {
      const w = ac.createGain(); w.gain.value = wetAmt;
      out.connect(w); w.connect(verb);
    }
    return out;
  },

  _noise(ac, out, t, dur, type, f0, f1, q, vol) {
    const buf = this.ctxRef.getNoise();
    if (!buf) return;
    const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
    const flt = ac.createBiquadFilter(); flt.type = type; flt.Q.value = q || 1;
    flt.frequency.setValueAtTime(Math.max(20, f0), t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.015, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt); flt.connect(g); g.connect(out);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
    this.activeVoices++;
    src.onended = () => { this.activeVoices = Math.max(0, this.activeVoices - 1); try { src.disconnect(); flt.disconnect(); g.disconnect(); } catch (e) {} };
  },

  _tone(ac, out, t, dur, type, f0, f1, vol, curve = "exp") {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, f0), t);
    if (curve === "exp") o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    else o.frequency.linearRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.012, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out);
    o.start(t); o.stop(t + dur + 0.02);
    this.activeVoices++;
    o.onended = () => { this.activeVoices = Math.max(0, this.activeVoices - 1); try { o.disconnect(); g.disconnect(); } catch (e) {} };
  },

  // FM 钟声音色（玻璃冰晶 / 金属剑鸣）
  _bell(ac, out, t, dur, f, modRatio, vol) {
    const c = ac.createOscillator(), m = ac.createOscillator(), mg = ac.createGain(), g = ac.createGain();
    c.frequency.value = f; m.frequency.value = f * modRatio;
    mg.gain.setValueAtTime(f * 1.6, t);
    mg.gain.exponentialRampToValueAtTime(1, t + dur);
    m.connect(mg); mg.connect(c.frequency);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    c.connect(g); g.connect(out);
    c.start(t); m.start(t); c.stop(t + dur + 0.03); m.stop(t + dur + 0.03);
    this.activeVoices++;
    c.onended = () => { this.activeVoices = Math.max(0, this.activeVoices - 1); try { c.disconnect(); m.disconnect(); mg.disconnect(); g.disconnect(); } catch (e) {} };
  },

  meleeHeavy(v = 1) {
    if (!this._ok("melee", 65)) return;
    const ac = this._ctx(); if (!ac) return;
    const t = ac.currentTime, out = this._out(ac, 0.25);
    this._noise(ac, out, t, 0.2, "bandpass", 1800, 260, 3.2, 0.28 * v);
    this._noise(ac, out, t, 0.15, "highpass", 2400, 1200, 1.2, 0.1 * v);
    this._tone(ac, out, t, 0.18, "triangle", 110, 36, 0.32 * v);
    this._bell(ac, out, t + 0.01, 0.22, 1180, 2.7, 0.04 * v);
  },

  fire(v = 1, big = false) {
    if (!this._ok(big ? "fexpl" : "fire", big ? 85 : 70)) return;
    const ac = this._ctx(); if (!ac) return;
    const t = ac.currentTime, out = this._out(ac, big ? 0.5 : 0.3);
    const dur = big ? 0.6 : 0.34;
    this._tone(ac, out, t, dur, "sine", big ? 92 : 125, big ? 24 : 42, (big ? 0.55 : 0.32) * v);
    this._noise(ac, out, t, dur, "lowpass", big ? 1300 : 1050, 90, 0.9, (big ? 0.44 : 0.26) * v);
    // 火星噼啪颗粒
    for (let i = 0; i < (big ? 6 : 3); i++) {
      const dt = 0.03 + i * (big ? 0.065 : 0.07) + Math.random() * 0.03;
      this._noise(ac, out, t + dt, 0.035, "bandpass", 3200 + Math.random() * 1800, 1600, 2.5, 0.1 * v);
    }
  },

  ice(v = 1, nova = false) {
    if (!this._ok("ice", 75)) return;
    const ac = this._ctx(); if (!ac) return;
    const t = ac.currentTime, out = this._out(ac, 0.48);
    const notes = nova ? [784, 1046.5, 1318.5, 1568] : [1174.7, 1568];
    notes.forEach((f, i) => this._bell(ac, out, t + i * 0.028, nova ? 0.65 : 0.38, f, 2.41, 0.12 * v));
    this._noise(ac, out, t, nova ? 0.5 : 0.26, "highpass", 4800, 2600, 1.1, 0.12 * v);
    this._tone(ac, out, t, 0.24, "sine", 2600, 900, 0.08 * v);
    if (nova) this._noise(ac, out, t + 0.04, 0.3, "bandpass", 3600, 1100, 4, 0.2 * v);
  },

  lightning(v = 1) {
    if (!this._ok("light", 65)) return;
    const ac = this._ctx(); if (!ac) return;
    const t = ac.currentTime, out = this._out(ac, 0.28);
    // 初始雷击劈裂瞬态
    this._noise(ac, out, t, 0.055, "highpass", 4200, 1800, 1.4, 0.38 * v);
    this._tone(ac, out, t, 0.08, "square", 220, 60, 0.14 * v);
    // 电弧噼啪（连续短脉冲）
    for (let i = 0; i < 6; i++) {
      const st = t + 0.02 + i * 0.028 + Math.random() * 0.012;
      this._noise(ac, out, st, 0.022, "bandpass", 2400 + Math.random() * 1600, 1900, 3.5, (0.24 - i * 0.03) * v);
    }
    this._noise(ac, out, t + 0.02, 0.22, "bandpass", 5200, 3200, 2.2, 0.1 * v);
    // 低频雷震尾巴
    this._tone(ac, out, t + 0.03, 0.32, "sine", 68, 30, 0.24 * v);
  },

  poison(v = 1) {
    if (!this._ok("poison", 110)) return;
    const ac = this._ctx(); if (!ac) return;
    const t = ac.currentTime, out = this._out(ac, 0.3);
    for (let i = 0; i < 4; i++) {
      const st = t + i * 0.045;
      this._tone(ac, out, st, 0.075, "sine", 320 - i * 35 + Math.random() * 60, 105, 0.2 * v, "lin");
    }
    this._noise(ac, out, t, 0.3, "bandpass", 680, 210, 7, 0.22 * v);
  },

  summon(v = 1) {
    if (!this._ok("summon", 240)) return;
    const ac = this._ctx(); if (!ac) return;
    const t = ac.currentTime, out = this._out(ac, 0.65);
    // 暗色三音合唱（小调根三五 98/116.5/146.8Hz），低通滤波开合像亡灵吟唱
    for (const [f, det] of [[98, -4], [116.54, 4], [146.83, -3]]) {
      const o = ac.createOscillator(), flt = ac.createBiquadFilter(), g = ac.createGain();
      o.type = "sawtooth"; o.frequency.value = f; o.detune.value = det;
      flt.type = "lowpass"; flt.Q.value = 4;
      flt.frequency.setValueAtTime(240, t);
      flt.frequency.exponentialRampToValueAtTime(880, t + 0.22);
      flt.frequency.exponentialRampToValueAtTime(200, t + 0.85);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.09 * v, t + 0.15);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      o.connect(flt); flt.connect(g); g.connect(out);
      o.start(t); o.stop(t + 0.95);
      this.activeVoices++;
      o.onended = () => { this.activeVoices = Math.max(0, this.activeVoices - 1); try { o.disconnect(); flt.disconnect(); g.disconnect(); } catch (e) {} };
    }
    this._tone(ac, out, t, 0.8, "sine", 62, 32, 0.32 * v);
    this._bell(ac, out, t + 0.12, 0.85, 587.33, 1.414, 0.05 * v);
  },

  whirlwind(v = 1) {
    if (!this._ok("whirl", 150)) return;
    const ac = this._ctx(); if (!ac) return;
    const t = ac.currentTime, out = this._out(ac, 0.35);
    this._noise(ac, out, t, 0.42, "bandpass", 650, 1650, 4.2, 0.28 * v);
    this._noise(ac, out, t + 0.12, 0.3, "bandpass", 1800, 520, 3.5, 0.22 * v);
    this._bell(ac, out, t + 0.05, 0.3, 987.77, 3.1, 0.045 * v);
  },

  meteorFall(v = 1) {
    if (!this._ok("mfall", 110)) return;
    const ac = this._ctx(); if (!ac) return;
    const t = ac.currentTime, out = this._out(ac, 0.3);
    this._noise(ac, out, t, 0.62, "bandpass", 1900, 260, 6, 0.28 * v);
    this._tone(ac, out, t, 0.62, "sawtooth", 420, 85, 0.05 * v);
  },

  aura(on = true) {
    if (!this._ok(on ? "auraOn" : "auraOff", 200)) return;
    const ac = this._ctx(); if (!ac) return;
    const t = ac.currentTime, out = this._out(ac, 0.5);
    const fs = on ? [220, 330, 440, 554.37] : [330, 247, 196];
    fs.forEach((f, i) => this._tone(ac, out, t + i * 0.04, 0.55, "triangle", on ? f * 0.92 : f * 1.06, f, 0.075 * (on ? 1 : 0.7)));
  },

  legendDrop() {
    if (!this._ok("leg", 400)) return;
    const ac = this._ctx(); if (!ac) return;
    const t = ac.currentTime, out = this._out(ac, 0.6);
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => this._bell(ac, out, t + i * 0.065, 0.7, f, 2.0, 0.11));
  },

  // 在技能 executeSkillEffect 入口按 skill.id 与元素标签分发音色（纯表现，不碰数值）
  skill(id, tags = [], projCount = 1, isTriggered = false) {
    const v = isTriggered ? 0.72 : 1.0;
    if (id.startsWith("summon") || id.includes("summon") || id.includes("minion") || tags.includes("minion")) { this.summon(v); return; }
    if (id.startsWith("aura_") || tags.includes("aura")) { this.aura(true); return; }
    if (id === "whirlwind") { this.whirlwind(v); return; }
    if (id === "cleave" || id === "lacerate") {
      this.meleeHeavy(v);
      if (tags.includes("lightning") || id === "lacerate") this.lightning(0.7 * v);
      return;
    }
    if (id === "arc" || tags.includes("lightning")) { this.lightning(v); return; }
    if (tags.includes("cold") || id === "icespear" || id === "frostnova") { this.ice(v, id === "frostnova"); return; }
    if (tags.includes("fire") || id === "fireball" || id === "meteor") { this.fire(v, id === "meteor"); return; }
    if (tags.includes("chaos") || tags.includes("poison")) { this.poison(v); return; }
    this.meleeHeavy(0.7 * v);
  }
};
