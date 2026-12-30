// 低模版测试专用启动包装：防止 Chrome 新 profile 的 newtab 抢占 /json 第一个 target
import { pathToFileURL } from "node:url";
import { launchGame } from "../render-qa/cdp-harness.mjs";

export async function launchLP(opts = {}) {
  const g = await launchGame(opts);
  const want = pathToFileURL(opts.html).href + (opts.query || "");
  const cur = await g.evalJs("location.href").catch(() => "");
  if (!cur.startsWith(want.split("?")[0])) {
    await g.send("Page.navigate", { url: want });
    await new Promise(r => setTimeout(r, 600));
  }
  return g;
}
