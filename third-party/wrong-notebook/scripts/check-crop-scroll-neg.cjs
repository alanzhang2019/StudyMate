#!/usr/bin/env node
'use strict';
/**
 * WN494 反证：五个关键接线逐一变异，正证必须咬住。
 * 全部在内存里变异 + base64 注入子进程，不改工作区文件。
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'src/components/image-cropper.tsx'), 'utf8');

const MUTS = [
  {
    name: 'N1 ★★★ 裁剪层又吞掉触摸（手机上滑又变成拖框）',
    expect: '2× 分支的裁剪层在平移模式下',
    from: 'pointerEvents: panMode ? "none" : undefined',
    to: 'pointerEvents: undefined',
  },
  {
    name: 'N2 ★★ 放大不再自动进平移模式',
    expect: '放大进平移、回到 1× 退出平移',
    from: 'setPanMode(z > 1);',
    to: 'setPanMode(false);',
  },
  {
    name: 'N3 ★★ 1× 退回 min-h-full（百分比 maxHeight 又失效）',
    expect: '1× 内层 flex-1 min-h-0 有确定高度',
    from: 'flex-1 min-h-0 w-full flex items-center justify-center',
    to: 'min-h-full w-full flex items-center justify-center',
  },
  {
    name: 'N4 ★ 去掉「全选」一键复位',
    expect: 'header 有「全选」按钮',
    from: '                            全选\n',
    to: '',
  },
  {
    name: 'N5 ★ 移动/裁剪切换按钮失效',
    expect: '切换按钮把 panMode 取反',
    from: 'setPanMode((v) => !v)',
    to: 'setPanMode(false)',
  },
];

function run(src) {
  try {
    const out = execFileSync(process.execPath, [path.join(__dirname, 'check-crop-scroll.cjs')], {
      cwd: ROOT,
      env: Object.assign({}, process.env, { WN_CROPPER_B64: Buffer.from(src).toString('base64') }),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status == null ? -1 : e.status, out: String(e.stdout || '') + String(e.stderr || '') };
  }
}

const base = run(SRC);
console.log('基线自检：exit=' + base.code + ' / ' + (base.out.match(/通过 \d+ 项，失败 \d+ 项/) || [''])[0]);
if (base.code !== 0) { process.exit(1); }

let allBite = true;
const missed = [];
for (const m of MUTS) {
  const hits = SRC.split(m.from).length - 1;
  if (hits < 1) {
    console.log('  !! 锚点没找到（' + hits + '）：' + m.name);
    allBite = false; missed.push(m.name); continue;
  }
  const mutated = SRC.split(m.from).join(m.to);
  const r = run(mutated);
  const bit = r.code !== 0 && r.out.includes(m.expect) && /✗/.test(r.out);
  console.log((bit ? '  ✓ 会红' : '  ✗ 没红') + '  ' + m.name + ' → 期望 [' + m.expect + '] exit=' + r.code);
  if (!bit) { allBite = false; missed.push(m.name); }
}

const after = run(SRC);
console.log('还原后：exit=' + after.code + ' / ' + (after.out.match(/通过 \d+ 项，失败 \d+ 项/) || [''])[0]);
if (after.code !== 0 || !allBite) {
  missed.forEach((x) => console.error('  MISS ' + x));
  process.exit(1);
}
console.log('\n批次WN494 反证：' + MUTS.length + '/' + MUTS.length + ' 全部咬住');
