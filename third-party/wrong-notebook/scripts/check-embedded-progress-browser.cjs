'use strict';
/**
 * 批次522 真浏览器判据：线上错题本页面加载补丁后的 CSS，注入一个同样 class 的
 * 进度提示节点，检查它已不是全屏 fixed 遮罩，且命中测试会穿透到下层（手势可滑）。
 *
 * 跑法：
 *   NODE_PATH="C:/Users/Administrator/.workbuddy/binaries/node/workspace/node_modules" \
 *     node scripts/check-embedded-progress-browser.cjs
 */
const fs = require('fs');
const path = require('path');

let chromium;
try { chromium = require('playwright-core').chromium; }
catch (e) { console.error('✗ 需要 playwright-core（设 NODE_PATH）'); process.exit(1); }

const CHROME = process.env.CHROME || (() => {
  const root = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  let best = null, n = -1;
  try {
    for (const d of fs.readdirSync(root)) {
      const m = /^chromium-(\d+)$/.exec(d);
      if (!m) continue;
      const exe = path.join(root, d, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(exe) && Number(m[1]) > n) { n = Number(m[1]); best = exe; }
    }
  } catch (e) {}
  return best;
})();
if (!CHROME || !fs.existsSync(CHROME)) { console.error('✗ 找不到 Chromium：' + CHROME); process.exit(1); }

const URL = process.env.WN_URL || 'https://aijiangti.cn/wrong-notebook';
let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra === undefined ? '' : ' → ' + JSON.stringify(extra))); }
};

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  try {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const page = await ctx.newPage();
    await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });

    const probe = await page.evaluate(() => {
      document.body.style.minHeight = '2400px';
      const el = document.createElement('div');
      el.className = 'wn-progress-overlay';
      el.dataset.b522probe = '1';
      el.innerHTML = '<div><div class="flex flex-col items-center justify-center space-y-4 text-center">' +
        '<h3 class="text-lg font-semibold tracking-tight">AI 正在分析...</h3>' +
        '<div class="h-2 w-full"></div><p class="text-sm text-muted-foreground">60% · 12s</p></div></div>';
      document.body.insertBefore(el, document.body.firstChild);
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(Math.max(1, r.left + 8), Math.max(1, r.top + 8));
      return {
        position: cs.position,
        pointerEvents: cs.pointerEvents,
        backdropFilter: cs.backdropFilter || cs.webkitBackdropFilter,
        height: r.height,
        viewport: window.innerHeight,
        hitIsProbe: !!(hit && (hit === el || el.contains(hit))),
        hitTag: hit ? hit.tagName + '.' + String(hit.className || '').slice(0, 60) : null,
      };
    });

    console.log('\n批次522 内嵌进度提示真浏览器验收（390×844 touch）');
    ok('线上 CSS 已把 fixed 全屏遮罩改成 sticky', probe.position === 'sticky', probe.position);
    ok('命中测试穿透（不会吃掉滑动手势）', probe.pointerEvents === 'none' && !probe.hitIsProbe, probe);
    ok('不再铺满视口', probe.height < probe.viewport * 0.35, { height: probe.height, viewport: probe.viewport });
    ok('背景模糊已关闭', !probe.backdropFilter || probe.backdropFilter === 'none', probe.backdropFilter);
  } finally {
    await browser.close();
  }
  console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
