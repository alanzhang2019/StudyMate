'use strict';
/** 批次497 反证：把有序数对判分/复核锁逐条弄坏，正证必须变红。 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const NODE = process.execPath;
const CHECK = path.join(__dirname, 'check-ordered-pair-497.cjs');
const GUARD = path.join(ROOT, 'src/lib/ordered-pair-guard.mjs');
const MUTANT = path.join(ROOT, 'src/lib/_b497_mutant.mjs');

let pass = 0, fail = 0;
function bites(name, fn) {
  try { fn(); console.log('  ✓ ' + name + ' — 咬住'); pass++; }
  catch (e) { console.error('  ✗ ' + name + ' — 漏网：' + e.message); fail++; }
}
function runJudge(envExtra) {
  return spawnSync(NODE, [CHECK], { cwd: ROOT, env: { ...process.env, ...(envExtra || {}) }, encoding: 'utf8' });
}
function mutateAndRun(file, from, to, envExtra) {
  const before = fs.readFileSync(file);
  const text = before.toString('utf8');
  assert(text.includes(from), '变异锚点不存在：' + from.slice(0, 80));
  try {
    fs.writeFileSync(file, text.replace(from, to));
    return runJudge(envExtra);
  } finally {
    fs.writeFileSync(file, before);
  }
}

console.log('=== 批次497 有序数对反证 ===');
const base = runJudge();
assert.strictEqual(base.status, 0, '基线自检必须全绿：' + base.stdout + base.stderr);
console.log('  基线自检：exit=0');

const guardSrc = fs.readFileSync(GUARD, 'utf8');
for (const [name, from, to] of [
  ['坐标顺序比较改成恒真', 'return Math.abs(u.x - c.x) < 1e-9 && Math.abs(u.y - c.y) < 1e-9;', 'return true;'],
  ['单边数对不再拦截', 'if (!u || !c) return false;', 'if (!u || !c) return null;'],
]) {
  bites(name, () => {
    assert(guardSrc.includes(from));
    try {
      fs.writeFileSync(MUTANT, guardSrc.replace(from, to));
      const r = runJudge({ B497_PAIR_GUARD: MUTANT });
      assert.notStrictEqual(r.status, 0, '正证竟然全绿，变异漏网');
    } finally {
      if (fs.existsSync(MUTANT)) fs.unlinkSync(MUTANT);
    }
  });
}

const mutations = [
  ['src/lib/answer-match.ts', '拆掉数对优先分支', 'if (pair !== null) return pair;', ''],
  ['src/lib/practice-judge.ts', '拆掉复核提示词坐标规则', '11. ★★ 有序数对/点坐标必须按位置比较', '11. 略'],
  ['src/app/api/practice/judge/route.ts', '拆掉判卷路由确定性锁定', 'if (pairLocked.some(Boolean)) {', 'if (false) {'],
  ['src/app/api/practice/judge/route.ts', '拆掉复核后二次锁', '.map((v, i) => (pairLocked[i] ? false : v));', '.map((v) => v);'],
  ['package.json', '拆掉版本标记', 'orderedpair497', 'orderedpair49X'],
];
for (const [rel, name, from, to] of mutations) {
  bites(name, () => {
    const r = mutateAndRun(path.join(ROOT, rel), from, to);
    assert.notStrictEqual(r.status, 0, '正证竟然全绿，变异漏网');
  });
}

console.log(`反证：${pass}/${pass + fail} 全部咬住`);
process.exit(fail ? 1 : 0);
