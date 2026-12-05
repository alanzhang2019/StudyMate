'use strict';
/** 批次496 正证：错题本答案键总闸 + 判卷「参考答案有误」护栏。 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const GUARD = process.env.B496_WN_GUARD || path.join(ROOT, 'src/lib/answer-key-guard.mjs');

let pass = 0, fail = 0;
function ok(name, fn) {
  try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.error('  ✗ ' + name + ' — ' + e.message); fail++; }
}

(async () => {
  const guard = await import('file://' + GUARD);
  console.log('=== 批次496 错题本正证 ===');
  ok('A1 算式成立却写不成立 → 拦下', () => {
    const r = guard.checkAnswerKey({ answer: '不同意，因为 2×2+6=10 不成立' });
    assert.strictEqual(r.ok, false);
    assert(r.reasons.some(x => x.includes('2*2+6=10')));
  });
  ok('A2 编号段「正确…故说法不正确」→ 拦下', () => {
    const r = guard.checkAnswerKey({ answer: '（3）正确。化简结果为 -5ab²，故说法不正确' });
    assert.strictEqual(r.ok, false);
  });
  ok('A3 正常答案不误伤', () => {
    for (const s of [
      '（1）-5ab²\n（2）20\n（3）不正确。化简结果含 a，随 a 变化',
      '85×3+100=355（元）',
      '（1）（2，4）\n（2）同意，因为两个方程都满足',
    ]) assert.strictEqual(guard.checkAnswerKey({ answer: s }).ok, true, s);
  });
  ok('A4 递归下降求值不误判', () => {
    assert.strictEqual(guard.evalNumeric('85*3+100'), 355);
    assert.strictEqual(guard.evalNumeric('330+85'), 415);
    assert.strictEqual(guard.evalNumeric('x+2'), null);
  });
  ok('A5 hasReferenceError 布尔版一致', () => {
    assert.strictEqual(guard.hasReferenceError('2×2+6=10 不成立'), true);
    assert.strictEqual(guard.hasReferenceError('2+2=4，成立'), false);
  });

  const route = read('src/app/api/practice/generate/route.ts');
  ok('B1 出题重试纳入答案键检查', () => {
    assert(route.includes("import { checkAnswerKey } from \"@/lib/answer-key-guard.mjs\""));
    assert(route.includes('const keyCheck = checkAnswerKey'));
    assert(route.includes('answerKeyIssue: !keyCheck.ok'));
  });
  ok('B2 纯文字兜底后仍挡坏答案', () => {
    assert(route.includes("e.code = 'BAD_ANSWER_KEY'"));
  });
  ok('B3 出题 prompt 要求逐条验算', () => {
    assert(read('src/lib/ai/prompts.ts').includes('输出前逐条验算'));
  });

  const judge = read('src/lib/practice-judge.ts');
  ok('B4 判官 prompt 有 reference_error 出口', () => {
    assert(judge.includes('标准答案本身也可能有错'));
    assert(judge.includes('"reference_error":false'));
  });
  ok('B5 发现参考答案有误时禁止升级', () => {
    assert(judge.includes('export function parseJudgeReferenceError'));
    const i = judge.indexOf('export function mergeJudge');
    assert(judge.slice(i, i + 420).includes('if (referenceError) return rule.slice();'));
  });
  const jroute = read('src/app/api/practice/judge/route.ts');
  ok('B6 判卷路由确定性挡坏标准答案', () => {
    assert(jroute.includes('hasReferenceError(questionText)'));
    assert(jroute.includes('reference_error: true'));
    assert(jroute.includes('mergeJudge(rule, ai, referenceError)'));
  });
  ok('B7 版本串含 answerkeyguard496', () => {
    assert(JSON.parse(read('package.json')).version.includes('answerkeyguard496'));
  });

  console.log(`通过 ${pass} 项，失败 ${fail} 项`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
