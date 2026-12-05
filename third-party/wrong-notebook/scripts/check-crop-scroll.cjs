'use strict';
/**
 * 错题本手机裁剪「无法下滑」判据（WN494）
 *
 * 用户原话：「错题本手机版拍照那里裁剪无法下滑，不好用」。
 * 成因不是 overflow 没写，而是 ReactCrop 的裁剪框带 touch-action:none，
 * 初始框 96% 又几乎盖满整图 —— 手指落在图上就被组件吃掉用来拖框，
 * 外层滚动容器收不到手势，2× 放大后看不到图片下半部分。
 *
 * 本判据守的是三条真实接线：
 *   ① 平移模式下裁剪层 pointer-events:none（触摸穿透到滚动容器）；
 *   ② 放大即进平移模式、可一键切回裁剪；
 *   ③ 1× 图片区给确定高度（flex-1 min-h-0），并用「全选」一键复位选区。
 *
 * ⚠️ 先剥注释再断言：组件注释里逐字写着旧写法 / 修复说明，不剥会恒红。
 * 用法：node scripts/check-crop-scroll.cjs [WN_ROOT=/tmp/mut]
 * 末行输出 `通过 N 项，失败 M 项`，有失败 exit 1。
 */
const fs = require('fs');
const path = require('path');

const ROOT = process.env.WN_ROOT || path.join(__dirname, '..');
const stripComments = (s) => {
    if (typeof s !== 'string') return '';
    let out = s.replace(/\/\*[\s\S]*?\*\//g, '');
    out = out.split('\n').map((l) => {
        const t = l.trim();
        if (t.startsWith('//') || t.startsWith('*')) return '';
        return l;
    }).join('\n');
    return out;
};
const read = (rel) => {
    const p = path.join(ROOT, rel);
    if (!fs.existsSync(p)) return null;
    return stripComments(fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n'));
};
/** 反证用：环境变量直接注入变异后的组件源码，不落盘、不污染工作区。 */
const C = process.env.WN_CROPPER_B64
    ? stripComments(Buffer.from(process.env.WN_CROPPER_B64, 'base64').toString('utf8'))
    : (read('src/components/image-cropper.tsx') || '');
const has = (s, needle) => String(s).includes(needle);

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
    if (cond) { pass++; console.log(`  ✓ ${name}`); }
    else { fail++; console.log(`  ✗ ${name}` + (extra === undefined ? '' : `  → ${typeof extra === 'string' ? extra : JSON.stringify(extra)}`)); }
};

console.log('A. 平移模式让触摸穿透到滚动容器（否则手机上下滑只会拖裁剪框）');
ok('存在 panMode 状态（默认可裁剪态）', /panMode\s*,\s*setPanMode\]\s*=\s*useState\(false\)/.test(C));
ok('2× 分支的裁剪层在平移模式下 pointer-events:none',
    /pointerEvents:\s*panMode\s*\?\s*"none"\s*:\s*undefined/.test(C));
ok('1× / 2× 两档都保留 overflow-auto（极端长图仍可滚）',
    /className=\{[^}]*overflow-auto/.test(C));
ok('滚动容器 overscroll-behavior:contain（不把滚动穿透给弹窗外的页面）',
    /overscrollBehavior:\s*"contain"/.test(C));
ok('切换按钮把 panMode 取反（移动图片 ⇄ 调整选区）',
    /setPanMode\(\(v\)\s*=>\s*!v\)/.test(C));

console.log('\nB. 放大即进平移模式（手机上第一下滑动就是「下滑」，不是拖框）');
ok('存在 changeZoom 统一切缩放', /function\s+changeZoom\s*\(z:\s*number\)/.test(C));
ok('放大进平移、回到 1× 退出平移', /setPanMode\(z\s*>\s*1\)/.test(C));
ok('1× 按钮走 changeZoom(1)', /onClick=\{\(\)\s*=>\s*changeZoom\(1\)\}/.test(C));
ok('2× 按钮走 changeZoom(2)', /onClick=\{\(\)\s*=>\s*changeZoom\(2\)\}/.test(C));
ok('打开/换图时复位 1× 且复位裁剪态',
    /setZoom\(1\)/.test(C) && /setPanMode\(false\)/.test(C));

console.log('\nC. 1× 图片区给确定高度（maxHeight:100% 原来参照 min-height，长竖图撑破容器）');
ok('1× 外层是 flex column', /zoom\s*>\s*1\s*\?\s*""\s*:\s*"flex flex-col"/.test(C));
ok('1× 内层 flex-1 min-h-0 有确定高度', has(C, 'flex-1 min-h-0 w-full flex items-center justify-center'));
ok('不再用 min-h-full 当高度参照（百分比 maxHeight 会失效）', !/min-h-full/.test(C));
ok('图片仍有 maxHeight:100%（整图一次适配可视区）', /maxHeight:\s*"100%"/.test(C));

console.log('\nD. 全选一键复位（缩过框不必手动拉回四角）');
ok('存在 resetCrop 函数', /function\s+resetCrop\s*\(\)/.test(C));
ok('resetCrop 复位到 2%/96%（与首次载入同一口径）',
    (C.match(/unit:\s*"%",\s*x:\s*2,\s*y:\s*2,\s*width:\s*96,\s*height:\s*96/g) || []).length >= 2);
ok('header 有「全选」按钮并调用 resetCrop',
    />\s*全选\s*</.test(C) && /onClick=\{resetCrop\}/.test(C));

console.log('\nE. 手机上能看懂怎么操作');
ok('有「移动图片」/「调整选区」双态文案', has(C, '"调整选区"') && has(C, '"移动图片"'));
ok('平移态提示明确说上下滑动', has(C, '上下滑动查看图片'));
ok('没把切换按钮关进 zoom>1 条件里（1× 长图也能平移）',
    !/\{\s*zoom\s*>\s*1\s*&&\s*\(\s*<Button[\s\S]{0,400}setPanMode/.test(C));

console.log('\nF. 原有裁剪能力没被这次改动破坏');
ok('仍是全屏弹窗 100dvh', has(C, '100dvh'));
ok('仍是百分比裁剪坐标', /c\.x\s*\/\s*100/.test(C) && /c\.width\s*\/\s*100/.test(C));
ok('仍没有拿 completedCrop 渲染像素去裁剪', !/completedCrop\.(width|height|x|y)/.test(C));
ok('仍未 drift 回 transform:scale 放大', !/transform:\s*["'`]?scale/.test(C));

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail === 0 ? 0 : 1);
