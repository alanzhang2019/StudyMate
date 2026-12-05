#!/usr/bin/env node
'use strict';
/**
 * WN495 反证：五处关键接线逐一变异，正证必须咬住。
 * 全部在内存里变异 + base64 注入子进程，不改工作区文件。
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = process.env.WN_ROOT ? path.resolve(process.env.WN_ROOT) : path.resolve(__dirname, '..');
const R = fs.readFileSync(path.join(ROOT, 'src/components/markdown-renderer.tsx'), 'utf8');
const P = fs.readFileSync(path.join(ROOT, 'src/lib/ai/prompts.ts'), 'utf8');

const MUTS = [
  {
    name: 'N1 ★★★ 拆掉「已有公式占位保护」⇒ 又变嵌套定界符',
    expect: 'B1 ★ 真库原题',
    target: 'renderer',
    from: String.raw`    s = s.replace(/\$\$[\s\S]+?\$\$|\$(?!\s)[^$\n]+?(?<!\s)\$/g, (m) => hold(m));`,
    to: '    // [mut] 占位保护被拆掉',
  },
  {
    name: 'N2 ★★ 环境正则不再吃 \\left\\{ 前缀',
    expect: 'A2 环境块正则连同',
    target: 'renderer',
    from: String.raw`(?:\\left\\?\{?\s*)?`,
    to: '',
  },
  {
    name: 'N3 ★★ 环境正则不再吃 \\right. 后缀',
    expect: 'B3 裸',
    target: 'renderer',
    from: String.raw`(?:\s*\\right(?:\\?\}|\.|\|))?`,
    to: '',
  },
  {
    name: 'N4 ★★ 裸环境不再整体包公式',
    expect: 'B3 裸',
    target: 'renderer',
    from: String.raw`(m) => hold('$$' + m + '$$')`,
    to: '(m) => m',
  },
  {
    name: 'N5 ★ 生成提示词不再禁止裸 LaTeX 源码',
    expect: 'A5 生成提示词禁止',
    target: 'prompts',
    from: '裸源码',
    to: '普通文本',
  },
];

function run(renderer, prompts) {
  try {
    const out = execFileSync(process.execPath, [path.join(__dirname, 'check-math-render-495.cjs')], {
      cwd: ROOT,
      env: Object.assign({}, process.env, {
        WN_MATHRENDER_B64: Buffer.from(renderer).toString('base64'),
        WN_PROMPTS_B64: Buffer.from(prompts).toString('base64'),
      }),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status == null ? -1 : e.status, out: String(e.stdout || '') + String(e.stderr || '') };
  }
}

const base = run(R, P);
console.log('基线自检：exit=' + base.code + ' / ' + (base.out.match(/通过 \d+ 项，失败 \d+ 项/) || [''])[0]);
if (base.code !== 0) { console.error(base.out); process.exit(1); }

let allBite = true;
const missed = [];
for (const m of MUTS) {
  const src = m.target === 'renderer' ? R : P;
  const hits = src.split(m.from).length - 1;
  if (hits !== 1) {
    console.log('  !! 锚点命中 ' + hits + ' 次（应为 1）：' + m.name);
    allBite = false; missed.push(m.name); continue;
  }
  const mutated = src.replace(m.from, m.to);
  const r = run(m.target === 'renderer' ? mutated : R, m.target === 'prompts' ? mutated : P);
  const bit = r.code !== 0 && r.out.includes(m.expect) && /✗/.test(r.out);
  console.log((bit ? '  ✓ 会红' : '  ✗ 没红') + '  ' + m.name + ' → 期望 [' + m.expect + '] exit=' + r.code);
  if (!bit) { allBite = false; missed.push(m.name); }
}

const after = run(R, P);
console.log('还原后：exit=' + after.code + ' / ' + (after.out.match(/通过 \d+ 项，失败 \d+ 项/) || [''])[0]);
if (after.code !== 0 || !allBite) {
  missed.forEach((x) => console.error('  MISS ' + x));
  process.exit(1);
}
console.log('\n批次WN495 反证：' + MUTS.length + '/' + MUTS.length + ' 全部咬住');
