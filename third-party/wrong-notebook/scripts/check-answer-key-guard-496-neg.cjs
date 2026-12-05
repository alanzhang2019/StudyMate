'use strict';
/** 批次496 反证：把错题本答案键总闸/判卷护栏逐条弄坏，正证必须变红。 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const NODE = process.execPath;
const CHECK = path.join(__dirname, 'check-answer-key-guard-496.cjs');
const GUARD = path.join(ROOT, 'src/lib/answer-key-guard.mjs');
const MUTANT = path.join(ROOT, 'src/lib/_b496_mutant.mjs');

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
  assert(text.includes(from), '变异锚点不存在：' + from.slice(0, 60));
  try {
    fs.writeFileSync(file, text.replace(from, to));
    return runJudge(envExtra);
  } finally {
    fs.writeFileSync(file, before);
  }
}

console.log('=== 批次496 错题本反证 ===');
const base = runJudge();
assert.strictEqual(base.status, 0, '基线自检必须全绿：' + base.stdout + base.stderr);
console.log('  基线自检：exit=0');

const guardSrc = fs.readFileSync(GUARD, 'utf8');
for (const [name, from, to] of [
  ['拆掉算式验算', 'for (const r of scanArithmeticClaims(answer)) if (!reasons.includes(r)) reasons.push(r);', ''],
  ['拆掉结论矛盾检测', 'for (const r of scanVerdictContradiction(answer)) if (!reasons.includes(r)) reasons.push(r);', ''],
  ['hasReferenceError 永远返回 false', 'return !checkAnswerKey({ answer: text }).ok;', 'return false;'],
]) {
  bites(name, () => {
    assert(guardSrc.includes(from));
    try {
      fs.writeFileSync(MUTANT, guardSrc.replace(from, to));
      const r = runJudge({ B496_WN_GUARD: MUTANT });
      assert.notStrictEqual(r.status, 0, '正证竟然全绿，变异漏网');
    } finally {
      if (fs.existsSync(MUTANT)) fs.unlinkSync(MUTANT);
    }
  });
}

const mutations = [
  ['src/app/api/practice/generate/route.ts', '拆掉出题答案键检查', 'const keyCheck = checkAnswerKey({ answer: similarQuestion?.answerText });', 'const keyCheck = { ok: true };'],
  ['src/app/api/practice/generate/route.ts', '拆掉兜底坏答案拦截', "e.code = 'BAD_ANSWER_KEY';", "e.code = 'NOOP';"],
  ['src/lib/ai/prompts.ts', '拆掉 prompt 验算要求', '输出前逐条验算', '输出前注意核对'],
  ['src/lib/practice-judge.ts', '拆掉判官 reference_error 出口', '"reference_error":false', '"irrelevant":false'],
  ['src/lib/practice-judge.ts', '拆掉禁止升级', 'if (referenceError) return rule.slice();', ''],
  ['src/app/api/practice/judge/route.ts', '拆掉确定性标准答案检查', 'hasReferenceError(questionText)', 'false'],
  ['package.json', '拆掉版本标记', 'answerkeyguard496', 'answerkeyguard49X'],
];
for (const [rel, name, from, to] of mutations) {
  bites(name, () => {
    const r = mutateAndRun(path.join(ROOT, rel), from, to);
    assert.notStrictEqual(r.status, 0, '正证竟然全绿，变异漏网');
  });
}

console.log(`反证：${pass}/${pass + fail} 全部咬住`);
process.exit(fail ? 1 : 0);
