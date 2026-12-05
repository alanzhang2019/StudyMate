'use strict';
/** 批次497 正证：有序数对/坐标判分 + 复核出口确定性锁定。 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const GUARD = process.env.B497_PAIR_GUARD || path.join(ROOT, 'src/lib/ordered-pair-guard.mjs');

let pass = 0, fail = 0;
function ok(name, fn) {
  try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.error('  ✗ ' + name + ' — ' + e.message); fail++; }
}

(async () => {
  const guard = await import(pathToFileURL(GUARD).href);
  console.log('=== 批次497 有序数对正证 ===');

  ok('A1 坐标互换必须判错', () => {
    assert.strictEqual(guard.compareOrderedPair('P(4,2)', '(2,4)'), false);
    assert.strictEqual(guard.hasOrderedPairMismatch('P(4,2)', '(2,4)'), true);
  });
  ok('A2 同坐标不同写法必须判对', () => {
    assert.strictEqual(guard.compareOrderedPair('P(4,2)', '(4,2)'), true);
    assert.strictEqual(guard.compareOrderedPair('P(-1,3)', '（-1，3）'), true);
    assert.strictEqual(guard.compareOrderedPair('(1/2,3)', '(0.5,3)'), true);
  });
  ok('A3 只给一个数不能冒充坐标', () => {
    assert.strictEqual(guard.compareOrderedPair('4', '(2,4)'), false);
    assert.strictEqual(guard.compareOrderedPair('60', '(2,4)'), false);
  });
  ok('A4 非数对题返回 null 交给旧规则', () => {
    assert.strictEqual(guard.compareOrderedPair('60', '60'), null);
    assert.strictEqual(guard.compareOrderedPair('3日高4日低', '3日的营业额最高，4日最低'), null);
    assert.strictEqual(guard.hasOrderedPairMismatch('60', '60'), false);
  });
  ok('A5 三个数不是有序数对', () => {
    assert.strictEqual(guard.parseOrderedPair('(1,2,3)'), null);
    assert.strictEqual(guard.compareOrderedPair('(1,2,3)', '(3,2,1)'), null);
    // 一边是数对、一边不是时仍要拦住，避免"只写一个数"被旧规则放水
    assert.strictEqual(guard.compareOrderedPair('(1,2,3)', '(1,2)'), false);
  });

  const match = read('src/lib/answer-match.ts');
  ok('B1 matchOne 在数字宽松匹配之前按位置比', () => {
    assert(match.includes("import { compareOrderedPair } from '@/lib/ordered-pair-guard.mjs'"));
    assert(match.includes('const pair = compareOrderedPair(userInput, correct);'));
    assert(match.includes('if (pair !== null) return pair;'));
    const iPair = match.indexOf('const pair = compareOrderedPair(userInput, correct);');
    const iLoose = match.indexOf('const rn = resultNumbers(c);');
    assert(iPair > -1 && iLoose > -1 && iPair < iLoose, '数对分支必须在数字集合匹配之前');
  });

  const judge = read('src/lib/practice-judge.ts');
  ok('B2 复核提示词明确坐标顺序', () => {
    assert(judge.includes('有序数对/点坐标必须按位置比较'));
    assert(judge.includes('(4,2) 与 (2,4) 是不同点'));
    assert(judge.includes('标准答案：(2,4) 学生作答：P(4,2) ⇒ 错'));
  });

  const route = read('src/app/api/practice/judge/route.ts');
  ok('B3 判卷路由确定性锁定坐标顺序', () => {
    assert(route.includes('import { hasOrderedPairMismatch } from "@/lib/ordered-pair-guard.mjs";'));
    assert(route.includes('const pairLocked = blanks.map((b) => hasOrderedPairMismatch(b.user, b.correct));'));
    assert(route.includes('ordered_pair_locked: true'));
    assert(route.includes('.map((v, i) => (pairLocked[i] ? false : v));'));
  });
  ok('B4 坐标锁定先于「规则全对就短路」', () => {
    const iLock = route.indexOf('if (pairLocked.some(Boolean))');
    const iShort = route.indexOf('if (rule.every(Boolean))');
    assert(iLock > -1 && iShort > -1 && iLock < iShort, '必须先锁坐标再短路');
  });
  ok('B5 版本串含 orderedpair497', () => {
    assert(JSON.parse(read('package.json')).version.includes('orderedpair497'));
  });

  console.log(`通过 ${pass} 项，失败 ${fail} 项`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
