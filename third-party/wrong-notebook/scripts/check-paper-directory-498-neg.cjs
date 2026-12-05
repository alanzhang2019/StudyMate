'use strict';
/** 批次498 反证：把卷子目录归集/筛选/展示逐条弄坏，正证必须变红。 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const NODE = process.execPath;
const CHECK = path.join(__dirname, 'check-paper-directory-498.cjs');
const DIR = path.join(ROOT, 'src/lib/paper-directory.mjs');
const MUTANT = path.join(ROOT, 'src/lib/_b498_mutant.mjs');

let pass = 0, fail = 0;
function bites(name, fn) {
  try { fn(); console.log('  ✓ ' + name + ' — 咬住'); pass++; }
  catch (e) { console.error('  ✗ ' + name + ' — 漏网：' + e.message); fail++; }
}
function runJudge(envExtra) {
  return spawnSync(NODE, [CHECK], { cwd: ROOT, env: { ...process.env, ...(envExtra || {}) }, encoding: 'utf8' });
}
function mutateAndRun(rel, from, to) {
  const file = path.join(ROOT, rel);
  const before = fs.readFileSync(file);
  const text = before.toString('utf8');
  assert(text.includes(from), '变异锚点不存在：' + from.slice(0, 80));
  try {
    fs.writeFileSync(file, text.replace(from, to));
    return runJudge();
  } finally {
    fs.writeFileSync(file, before);
  }
}

console.log('=== 批次498 卷子目录反证 ===');
const base = runJudge();
assert.strictEqual(base.status, 0, '基线自检必须全绿：' + base.stdout + base.stderr);
console.log('  基线自检：exit=0');

const dirSrc = fs.readFileSync(DIR, 'utf8');
for (const [name, from, to] of [
  ['筛选变成恒真', 'return paperKeyOf(item) === filter;', 'return true;'],
  ['拍卷题也塞进单题目录', 'return id || UNGROUPED_PAPER_KEY;', 'return UNGROUPED_PAPER_KEY;'],
]) {
  bites(name, () => {
    assert(dirSrc.includes(from));
    try {
      fs.writeFileSync(MUTANT, dirSrc.replace(from, to));
      const r = runJudge({ B498_PAPER_DIR: MUTANT });
      assert.notStrictEqual(r.status, 0, '正证竟然全绿，变异漏网');
    } finally {
      if (fs.existsSync(MUTANT)) fs.unlinkSync(MUTANT);
    }
  });
}

const mutations = [
  ['src/app/api/error-items/list/route.ts', '拆掉列表接口筛选', 'const paperScanId = searchParams.get("paperScanId")', 'const paperScanId = null'],
  ['src/app/api/error-items/list/route.ts', '拆掉接口返回的目录', 'paperGroups,\r\n            ungroupedCount,', 'paperGroups: [],\r\n            ungroupedCount,'],
  ['src/app/api/notebooks/route.ts', '拆掉学科卡片挂目录', 'paperGroups: buildPaperDirectory(', 'paperGroups: null || buildPaperDirectoryX('],
  ['src/components/error-list.tsx', '拆掉按目录请求', 'params.append("paperScanId", paperFilter);', ''],
  ['src/app/notebooks/page.tsx', '拆掉二级目录链接', '?paper=${encodeURIComponent(g.key)}', '?paper='],
  ['package.json', '拆掉版本标记', '-paperdir498', '-paperdir49X'],
];
for (const [rel, name, from, to] of mutations) {
  bites(name, () => {
    const r = mutateAndRun(rel, from, to);
    assert.notStrictEqual(r.status, 0, '正证竟然全绿，变异漏网');
  });
}

console.log(`反证：${pass}/${pass + fail} 全部咬住`);
process.exit(fail ? 1 : 0);
