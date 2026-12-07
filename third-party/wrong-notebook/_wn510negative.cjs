'use strict';
/** 批次510 反证：逐处拆关键锚点，确认判据会变红。 */
const { read, verify, SRC } = require('./_wn510check.cjs');

function mutate(rel, from, to) {
  const src = read(rel);
  if (!src.includes(from)) throw new Error('锚点未命中: ' + rel + ' :: ' + from.slice(0, 80));
  return { [rel]: src.replace(from, to) };
}

const mutations = [
  ['① 抹掉 matchOne 里的英文候选接线', () => mutate(SRC.answer,
    'if (matchEnglishAlternative(userInput, correct)) return true;', '')],
  ['② 把候选长度门槛抬到不可能命中', () => mutate(SRC.answer,
    'return alt.length >= 5 && (u === alt || u.includes(alt));',
    'return alt.length >= 99 && (u === alt || u.includes(alt));')],
  ['③ 只认斜杠，不认 or', () => mutate(SRC.answer,
    'raw.split(/\\s*(?:[／/]|\\bor\\b|或者)\\s*/i)',
    'raw.split(/\\s*(?:[／/])\\s*/i)')],
  ['④ 拆掉坐标顺序闸', () => mutate(SRC.answer,
    'if (pair !== null) return pair;',
    'if (false && pair !== null) return pair;')],
  ['⑤ 抹掉提示词第12条', () => mutate(SRC.judge,
    '12. ★★ 标准答案用 / 或 or 列出多个可选英文短语时，学生写成完整句、或把几个候选都写进一句，只要包含其中任一个候选要点就算对，不要求逐字等于斜杠前后的短语。\n', '')],
  ['⑥ 抹掉完整句示例', () => mutate(SRC.judge,
    '【示例七】标准答案：In a flat / In a city. 学生作答：Amy lives in a flat in a city. ⇒ 对（完整句包含候选地点；斜杠列的是可选/并列要点，不要求逐字照抄）\n', '')],
  ['⑦ 抹掉版本串', () => mutate(SRC.pkg, '-englishequiv510', '')],
];

let pass = 0;
for (const [name, make] of mutations) {
  const rows = verify(make());
  const bad = rows.filter(r => !r.ok);
  const ok = bad.length > 0;
  if (ok) pass++;
  console.log((ok ? '✓ ' : '✗ ') + name + ' → ' + bad.map(r => r.name).join('；'));
}
console.log('反证 ' + pass + '/' + mutations.length + ' 咬住');
process.exit(pass === mutations.length ? 0 : 1);
