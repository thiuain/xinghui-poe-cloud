// 通用 CDP 测试底座：独立 spawn Chrome、GPU WebGL、防后台节流、真实键鼠输入、只清理自身进程与临时目录。
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { pathToFileURL } from "node:url";

export const CHROME_EXE = process.env.CHROME_EXE || (process.platform === "linux" ? (fs.existsSync("/usr/local/bin/chromium") ? "/usr/local/bin/chromium" : "/usr/bin/chromium") : "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe");

async function getFreePort(lo = 9410, hi = 9499) {
  for (let p = lo; p <= hi; p++) {
    const ok = await new Promise(res => {
      const s = net.createServer();
      s.once("error", () => res(false));
      s.listen(p, "127.0.0.1", () => s.close(() => res(true)));
    });
    if (ok) return p;
  }
  throw new Error("无可用调试端口 " + lo + "-" + hi);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function launchGame(opts = {}) {
  const htmlPath = opts.html;
  if (!htmlPath || !fs.existsSync(htmlPath)) throw new Error("找不到游戏 HTML: " + htmlPath);
  const port = opts.port || await getFreePort();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "xh-v12-prof-"));
  const outDir = opts.outDir || path.resolve("v12-test");
  fs.mkdirSync(outDir, { recursive: true });

  const width = opts.width || 1920, height = opts.height || 1080;
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${tmpDir}`,
    "--no-first-run", "--no-default-browser-check", "--no-sandbox",
    "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling",
    "--disable-features=IntensiveWakeUpThrottling,CalculateNativeWinOcclusion", "--disable-ipc-flooding-protection",
    "--disable-dev-shm-usage", "--autoplay-policy=no-user-gesture-required",
    (process.platform === "win32" ? "--use-angle=d3d11" : "--use-angle=swiftshader"), "--enable-unsafe-swiftshader", "--enable-gpu", "--ignore-gpu-blocklist",
    `--window-size=${width},${height}`, "--window-position=30,30",
    "--lang=zh-CN", "--mute-audio"
  ];
  if (opts.headless !== false) {
    args.push("--headless=new");
    args.push(`--window-size=${width},${height}`);
  } else {
    args.push(`--window-size=${width},${height + 120}`);
  }
  args.push(pathToFileURL(htmlPath).href + (opts.query || ""));

  const proc = spawn(CHROME_EXE, args, { stdio: "ignore", detached: process.platform !== "win32" });
  let wsUrl = null;
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json`);
      const list = await r.json();
      const page = list.find(t => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) { wsUrl = page.webSocketDebuggerUrl; break; }
    } catch {}
    await sleep(150);
  }
  if (!wsUrl) { try { if (process.platform === "win32") execSync(`taskkill /PID ${proc.pid} /T /F`, { stdio: "ignore" }); else { try { process.kill(-proc.pid, "SIGKILL"); } catch {} try { proc.kill("SIGKILL"); } catch {} }; } catch {} throw new Error("Chrome CDP 连接超时"); }

  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let seq = 0;
  const pending = new Map();
  const consoleErrors = [], consoleWarnings = [], pageErrors = [], logs = [];
  const listeners = new Map();

  ws.onmessage = ev => {
    let msg;
    try { msg = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data)); } catch { return; }
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id); pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message + " " + (msg.error.data || ""))); else res(msg.result);
      return;
    }
    if (msg.method === "Runtime.consoleAPICalled") {
      const text = (msg.params.args || []).map(a => a.value !== undefined ? String(a.value) : (a.description || "")).join(" ");
      logs.push({ type: msg.params.type, text, t: Date.now() });
      if (msg.params.type === "error") consoleErrors.push(text);
      if (msg.params.type === "warning") consoleWarnings.push(text);
    } else if (msg.method === "Runtime.exceptionThrown") {
      const d = msg.params.exceptionDetails || {};
      const desc = (d.exception && (d.exception.description || d.exception.value)) || d.text || String(d);
      pageErrors.push(String(desc));
    } else if (msg.method === "Log.entryAdded") {
      const e = msg.params.entry;
      if (e.level === "error" && e.source !== "network") logs.push({ type: "log-error", text: e.text });
    }
    const arr = listeners.get(msg.method);
    if (arr) for (const fn of arr) fn(msg.params);
  };

  function send(method, params = {}) {
    const id = ++seq;
    return new Promise((res, rej) => {
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error("CDP 超时: " + method)); } }, 45000);
    });
  }

  await send("Runtime.enable");
  await send("Page.enable");
  await send("Log.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: opts.dpr || 1, mobile: !!opts.mobile });
  try { await send("Page.bringToFront"); } catch {}
  try { await send("Emulation.setFocusEmulationEnabled", { enabled: true }); } catch {}

  async function evalJs(expression) {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error("页面内执行异常: " + ((d.exception && d.exception.description) || d.text) + "\n表达式: " + expression.slice(0, 200));
    }
    return r.result.value;
  }

  async function waitFor(expr, timeoutMs = 30000, label = expr) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      try { if (await evalJs(expr)) return true; } catch {}
      await sleep(150);
    }
    throw new Error("等待超时: " + label);
  }

  async function rafCount(ms = 500) {
    return await evalJs(`new Promise(res=>{let n=0;const t0=performance.now();function f(){n++;if(performance.now()-t0<${ms})requestAnimationFrame(f);else res(n);}requestAnimationFrame(f);})`);
  }

  async function assertRafAlive() {
    const n = await rafCount(500);
    if (n < 12) throw new Error(`rAF 心跳过低（0.5s 仅 ${n} 帧），渲染循环停摆或窗口被遮挡节流，先熔断避免误报！`);
    return n;
  }

  async function key(keyName, code, opts = {}) {
    const k = keyName, c = code || keyName;
    const vk = opts.vk || guessVk(k);
    const downType = opts.rawDown ? "rawKeyDown" : "keyDown";
    await send("Input.dispatchKeyEvent", { type: downType, key: k, code: c, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    if (opts.holdMs) await sleep(opts.holdMs);
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: c, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }

  async function keyDown(k, code) {
    const vk = guessVk(k);
    await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code: code || k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }
  async function keyUp(k, code) {
    const vk = guessVk(k);
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: code || k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }

  async function mouse(type, x, y, button = "left", extra = {}) {
    await send("Input.dispatchMouseEvent", { type, x: Math.round(x), y: Math.round(y), button, buttons: buttonsMask(button, type), ...extra });
  }

  async function click(x, y, button = "left", clickCount = 1) {
    await mouse("mouseMoved", x, y, "none");
    await mouse("mousePressed", x, y, button, { clickCount });
    await sleep(25);
    await mouse("mouseReleased", x, y, button, { clickCount });
  }

  async function clickSelector(sel, button = "left") {
    const r = await evalJs(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const b=e.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2,w:b.width,h:b.height,vis:b.width>0&&b.height>0};})()`);
    if (!r || !r.vis) throw new Error("选择器不可见或不存在: " + sel);
    await click(r.x, r.y, button, 1);
    return r;
  }

  async function screenshot(name) {
    const fp = path.join(outDir, name);
    const r = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
    fs.writeFileSync(fp, Buffer.from(r.data, "base64"));
    return fp;
  }

  async function close() {
    try { ws.close(); } catch {}
    try { if (process.platform === "win32") execSync(`taskkill /PID ${proc.pid} /T /F`, { stdio: "ignore" }); else { try { process.kill(-proc.pid, "SIGKILL"); } catch {} try { proc.kill("SIGKILL"); } catch {} }; } catch {}
    await sleep(400);
    for (let i = 0; i < 4; i++) {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); break; } catch { await sleep(300); }
    }
  }

  return { send, evalJs, waitFor, key, keyDown, keyUp, mouse, click, clickSelector, screenshot, rafCount, assertRafAlive, close,
    consoleErrors, consoleWarnings, pageErrors, logs, outDir, port, pid: proc.pid,
    clearErrors() { consoleErrors.length = 0; consoleWarnings.length = 0; pageErrors.length = 0; }
  };
}

function buttonsMask(button, type) {
  if (type === "mouseReleased" || type === "mouseMoved") return 0;
  if (button === "left") return 1;
  if (button === "right") return 2;
  if (button === "middle") return 4;
  return 0;
}

function guessVk(k) {
  if (!k) return 0;
  if (k.length === 1) {
    const u = k.toUpperCase();
    if (u >= "A" && u <= "Z") return u.charCodeAt(0);
    if (u >= "0" && u <= "9") return u.charCodeAt(0);
    if (u === " ") return 32;
  }
  const map = { " ": 32, "Space": 32, "Escape": 27, "Tab": 9, "Shift": 16, "ShiftLeft": 16, "ShiftRight": 16, "Control": 17, "ControlLeft": 17, "Enter": 13, "ArrowUp": 38, "ArrowDown": 40, "ArrowLeft": 37, "ArrowRight": 39 };
  return map[k] || 0;
}
