#!/usr/bin/env node
'use strict';
/**
 * WN495 正证：题干里的方程组 LaTeX 不能再被渲染器二次包裹成红色源码。
 * 既做源码静态断言，也从真实 markdown-renderer.tsx 抠出 normalizeMath + 处理管线真跑。
 * 支持 WN_MATHRENDER_B64 / WN_PROMPTS_B64 注入变异源码（反证用），不落盘。
 */
const fs = require('fs');
const path = require('path');

const ROOT = process.env.WN_ROOT ? path.resolve(process.env.WN_ROOT) : path.resolve(__dirname, '..');
const read = (p, b64) => b64 ? Buffer.from(b64, 'base64').toString('utf8') : (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '');
const C = read(path.join(ROOT, 'src/components/markdown-renderer.tsx'), process.env.WN_MATHRENDER_B64);
const P = read(path.join(ROOT, 'src/lib/ai/prompts.ts'), process.env.WN_PROMPTS_B64);

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? '  | ' + extra : '')); }
}

function extractFn(text) {
  const start = text.indexOf('function normalizeMath(');
  const end = text.indexOf('\n}\n\n/**', start);
  if (start < 0 || end < 0) throw new Error('normalizeMath 抽取失败');
  return text.slice(start, end + 2)
    .replace('src: string): string {', 'src) {')
    .replace('const keep: string[]', 'const keep')
    .replace('(x: string)', '(x)')
    .replace('(m, off: number)', '(m, off)');
}
function extractChain(text) {
  const start = text.indexOf('const processedContent =');
  const end = text.indexOf('\n\n    return (', start);
  if (start < 0 || end < 0) throw new Error('processedContent 抽取失败');
  return text.slice(start, end + 1).replace(/^\s*const processedContent =/, 'return');
}
function pipelineOf(text) {
  const factory = new Function(
    'repairInlineTables',
    extractFn(text) + '\nfunction proc(content) {\n' + extractChain(text) + '\n}\nreturn { normalizeMath: normalizeMath, proc: proc };'
  );
  return factory((x) => x);
}

console.log('=== A 静态接线 ===');
ok('A1 已有公式的占位保护排在环境块处理之前',
  C.indexOf('const keep: string[]') > -1 && C.indexOf('const keep: string[]') < C.indexOf(String.raw`(?:\\left\\?`) ,
  'protect=' + C.indexOf('const keep: string[]') + ' env=' + C.indexOf(String.raw`(?:\\left\\?`));
ok('A2 环境块正则连同 \\left\\{ 前缀整体匹配', C.includes(String.raw`(?:\\left\\?\{?\s*)?\\begin`));
ok('A3 环境块正则连同 \\right. / \\right\\} 后缀整体匹配', C.includes(String.raw`(?:\s*\\right(?:\\?\}|\.|\|))?`));
ok('A4 WN495 根因注释仍在（防止有人悄悄改回旧顺序）', C.includes('WN495'));
ok('A5 生成提示词禁止裸 LaTeX 环境源码', P.includes(String.raw`\\begin{aligned}`) && P.includes('裸源码'));

console.log('=== B 真跑渲染管线 ===');
const { normalizeMath, proc } = pipelineOf(C);

const RAW_Q = String.raw`已知一次函数 y=3x-1 与 y=2x 的图象交于点（1，2），则方程组 $\left\{\begin{aligned}3x-y&=1,\\ y&=2x\end{aligned}\right.$ 的解是 ＿＿＿；`;
const RAW_SIM = String.raw`(2) 直接写出关于 x,y 的二元一次方程组 $\left\{\begin{aligned}3x-y&=-b,\\ y&=mx+n\end{aligned}\right.$ 的解；`;
const RAW_BARE = String.raw`方程组 \left\{\begin{aligned}3x-y&=1,\\ y&=2x\end{aligned}\right. 的解`;
const RAW_CASES = String.raw`方程组 $\begin{cases}3x-y=1\\ y=2x\end{cases}$ 的解`;
const RAW_INLINE = String.raw`一次函数 $y=kx+b$ 的图象经过点 $A(0,3)$。`;
const RAW_BLOCK = String.raw`已知 \[y=kx+b\] 经过原点。`;
const RAW_CMD = String.raw`面积是 $\text{平方厘米}$，角度 $\angle A=60^\circ$。`;

const o1 = proc(RAW_Q);
ok('B1 ★ 真库原题：带 $ 的 aligned 保持一个完整公式，不再嵌套 $$',
  o1 === RAW_Q && !o1.includes('$$') && (o1.match(/\$/g) || []).length === 2, o1);

const o2 = proc(RAW_SIM);
ok('B2 ★ 截图变式题：方程组不再吐红色源码',
  o2 === RAW_SIM && !o2.includes('$$') && (o2.match(/\$/g) || []).length === 2, o2);

const o3 = proc(RAW_BARE);
ok('B3 裸 \\left\\{…\\right. 连同环境整体包成一个块级公式',
  o3 === String.raw`方程组 $$\left\{\begin{aligned}3x-y&=1,\\ y&=2x\end{aligned}\right.$$ 的解`, o3);

const o4 = proc(RAW_CASES);
ok('B4 带 $ 的 cases 环境不被二次包裹', o4 === RAW_CASES && !o4.includes('$$'), o4);

const o5 = proc(RAW_BLOCK);
ok('B5 \\[...\\] 仍归一成 $$...$$（旧行为无回归）', o5 === String.raw`已知 $$y=kx+b$$ 经过原点。`, o5);

const o6 = proc(RAW_INLINE);
ok('B6 普通行内公式仍可解析（4 个 $，无源码）',
  (o6.match(/\$/g) || []).length === 4 && o6.includes('$y=kx+b'), o6);

const o7 = proc(RAW_CMD);
const o7tight = o7.replace(/\s+\$/g, '$').replace(/\$\s+/g, '$');
ok('B7 裸命令兜底未回归（\\angle / \\text 仍被包成公式）',
  o7tight.includes(String.raw`$\angle A=60^\circ$`) && o7tight.includes(String.raw`$\text{平方厘米}`), o7);

ok('B8 占位符全部还原，不漏 \\u0000',
  ![o1, o2, o3, o4, o5, o6, o7].some((x) => x.indexOf('\u0000') >= 0));

console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
