'use strict';
/** 批次510：英文斜杠可选答案判分的正证/反证（在容器内用 TS 编译器直接跑真源码）。 */
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = process.env.WN_ROOT || '/app';
const SRC = {
  answer: 'src/lib/answer-match.ts',
  judge: 'src/lib/practice-judge.ts',
  pair: 'src/lib/ordered-pair-guard.mjs',
  pkg: 'package.json',
};

function read(rel, over) {
  return Object.prototype.hasOwnProperty.call(over || {}, rel)
    ? over[rel]
    : fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function transpile(src, filename) {
  const ts = require('/app/node_modules/typescript');
  return ts.transpileModule(src, {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
}

function evalModule(src, filename, aliases) {
  const m = new Module(filename, module);
  m.filename = filename;
  m.paths = Module._nodeModulePaths(path.dirname(filename));
  const orig = Module._load;
  Module._load = function (request) {
    if (aliases && Object.prototype.hasOwnProperty.call(aliases, request)) return aliases[request];
    return orig.apply(this, arguments);
  };
  try { m._compile(transpile(src, filename), filename); }
  finally { Module._load = orig; }
  return m.exports;
}

function golden(over) {
  const pairSrc = read(SRC.pair, over);
  const pair = evalModule(pairSrc, path.join(ROOT, SRC.pair), {});
  const answerSrc = read(SRC.answer, over);
  const am = evalModule(answerSrc, path.join(ROOT, SRC.answer), {
    '@/lib/ordered-pair-guard.mjs': pair,
  });
  const cases = [
    ['live in a house in a small town', 'In a house / In a small town', true, '截图第1空'],
    ['Amy lives in a flat in a city.', 'In a flat / In a city.', true, '截图第2空'],
    ['She lives in a flat.', 'In a flat or In a city', true, 'or 候选'],
    ['in a city', 'In a flat / In a city', true, '单个候选'],
    ['in a boat', 'In a flat / In a city', false, '错误地点'],
    ['in a big city', 'In a flat / In a city', false, 'big city 不等于候选'],
    ['on a farm', 'In a house / In a small town', false, '地点不沾边'],
    ['2', '1/2', false, '分数不误判'],
    ['(4,2)', '(2,4)', false, '坐标顺序仍锁'],
    ['4', '(4,2)', false, '单边数对不能代替坐标'],
    ['P(4,2)', '(4,2)', true, '坐标等价仍放行'],
    ['0.5', '1/2', true, '数值等价未回退'],
    ['130元', '260-130=130', true, '算式结果未回退'],
  ];
  return cases.map(([u, c, want, name]) => {
    const got = am.matchOne(u, c);
    return { name, ok: got === want, got, want };
  });
}

function statics(over) {
  const answer = read(SRC.answer, over);
  const judge = read(SRC.judge, over);
  const pkg = read(SRC.pkg, over);
  return [
    ['源码有英文候选函数', /function matchEnglishAlternative\(/.test(answer)],
    ['matchOne 真接线', /if \(matchEnglishAlternative\(userInput, correct\)\) return true;/.test(answer)],
    ['候选按 / 或 or 拆分', /\[／\/\]/.test(answer) && /\\bor\\b/i.test(answer)],
    ['候选不许含数字', /if \(!\/\[A-Za-z\]\{2\}\/\.test\(p\) \|\| \/\\d\/\.test\(p\)\) return false;/.test(answer)],
    ['短候选不误命中', /alt\.length >= 5/.test(answer)],
    ['提示词有第12条', /12\. ★★ 标准答案用 \/ 或 or 列出多个可选英文短语/.test(judge)],
    ['提示词有完整句示例', /【示例七】标准答案：In a flat \/ In a city\./.test(judge)],
    ['版本串带 englishequiv510', /englishequiv510/.test(pkg)],
  ].map(([name, ok]) => ({ name, ok, want: true, got: ok }));
}

function verify(over) {
  return statics(over).concat(golden(over));
}

function print(title, rows) {
  const bad = rows.filter(r => !r.ok);
  console.log('== ' + title + ' ==');
  rows.forEach(r => console.log((r.ok ? '✓ ' : '✗ ') + r.name
    + (r.ok ? '' : '  got=' + JSON.stringify(r.got) + ' want=' + JSON.stringify(r.want))));
  console.log(bad.length ? 'FAIL ' + bad.length + '/' + rows.length : 'PASS ' + rows.length + '/' + rows.length);
  return bad.length === 0;
}

if (require.main === module) {
  const ok = print('批次510 正证', verify({}));
  process.exit(ok ? 0 : 1);
}

module.exports = { read, verify, print, golden, statics, SRC };
