'use strict';
/** 批次510：热补丁编译块判据（正证 + 反证：把守卫条件改回反向必须变红）。 */
const fs = require('fs');
const path = require('path');

const ROOT = process.env.WN_ROOT || __dirname;
const F = {
  ssr: '_tmp_practice_ssr.wn510.js',
  client: '_tmp_practice_client.wn510.js',
  judge: '_tmp_judge_chunk.wn510.js',
};
const FIXED = 'if(!globalThis.__wnAnswerKeyGuard496(r)||a.some(e=>!globalThis.__wnAnswerKeyGuard496(e.correct)))';
const BROKEN = 'if(globalThis.__wnAnswerKeyGuard496(r)||a.some(e=>globalThis.__wnAnswerKeyGuard496(e.correct)))';

function check(over) {
  const get = k => Object.prototype.hasOwnProperty.call(over || {}, k) ? over[k] : fs.readFileSync(path.join(ROOT, F[k]), 'utf8');
  const ssr = get('ssr'), client = get('client'), judge = get('judge');
  return [
    ['SSR 判分接线', ssr.includes('__wn510EnglishAlt(a,b)')],
    ['客户端判分接线', client.includes('__wn510EnglishAlt(e,t)')],
    ['提示词第12条', judge.includes('12. ★★ 标准答案用 / 或 or')],
    ['提示词完整句示例', judge.includes('【示例七】标准答案：In a flat')],
    ['答案键闸方向正确（OK=true 要取反）', judge.includes(FIXED) && !judge.includes(BROKEN)],
  ].map(([name, ok]) => ({ name, ok }));
}

const rows = check({});
rows.forEach(r => console.log((r.ok ? '✓ ' : '✗ ') + r.name));
if (rows.some(r => !r.ok)) process.exit(1);

const judge = fs.readFileSync(path.join(ROOT, F.judge), 'utf8');
const brokenCheck = check({ judge: judge.replace(FIXED, BROKEN) });
const caught = brokenCheck.some(r => !r.ok);
console.log((caught ? '✓ ' : '✗ ') + '反证：把守卫改回反向会被咬住');
process.exit(caught ? 0 : 1);
