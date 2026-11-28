'use strict';
/**
 * 批次 WN440 反证：逐处拆掉「多页上传 → 多页识别 → 多页保存/展示」，正证必须当场红。
 * 每个变异只作用在临时副本（WN_ROOT），工作区源码不动；全部还原后再跑一次全绿。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const SRC = path.join(__dirname, '..');
const TMP = path.join(SRC, '..', '.workbuddy', 'wn-multi', '_mut440_' + Date.now());
const CHECK = path.join(__dirname, 'check-multi-image.cjs');

fs.mkdirSync(TMP, { recursive: true });
fs.cpSync(path.join(SRC, 'src'), path.join(TMP, 'src'), { recursive: true });
fs.copyFileSync(path.join(SRC, 'package.json'), path.join(TMP, 'package.json'));

const MUT = [
    ['① 上传框退回单张', 'src/components/upload-zone.tsx', '        multiple: true,', '        multiple: false,', 'A1 '],
    ['② 只取第一页（静默丢页）', 'src/components/upload-zone.tsx',
        'const taken = acceptedFiles.slice(0, MAX_PAGES);', 'const taken = acceptedFiles.slice(0, 1);', 'A3 '],
    ['③ 添加页只发一张图', 'src/app/notebooks/[id]/add/page.tsx',
        '                imageBase64s: base64Images,\n', '', 'B-add③'],
    ['④ 首页保存退回单图字段', 'src/app/page.tsx',
        'originalImageUrl: serializeOriginalImages(currentImages),', 'originalImageUrl: currentImages[0] || "",', 'B-home④'],
    ['⑤ 路由不再传额外页给模型', 'src/app/api/analyze/route.ts',
        'userGradeSemester, additionalImages)', 'userGradeSemester)', 'C1 '],
    ['⑥ SDK 那条路丢掉多页消息', 'src/lib/ai/openai-provider.ts',
        '                        content: imageParts,', '                        content: [],', 'C5 '],
    ['⑦ 多页序列化退回单图', 'src/lib/original-images.mjs',
        '    if (list.length > 1) return JSON.stringify(list);', '    if (list.length > 1) return list[0];', 'E4 '],
    ['⑧ 详情页只显示第 1 页', 'src/app/error-items/[id]/page.tsx',
        '                                        {questionImages.map((src, i) => (\n                                            <div key={i}>',
        '                                        {[questionImages[0]].map((src, i) => (\n                                            <div key={i}>', 'D2 '],
    ['⑨ 版本标记摘掉', 'package.json', '"version": "1.9.2-papergrade436-multiimg440",', '"version": "1.9.2",', 'D6 '],
];

let teeth = 0;
for (const [name, rel, from, to, wantPrefix] of MUT) {
    const p = path.join(TMP, rel);
    const pristine = fs.readFileSync(p, 'utf8');
    const n = pristine.split(from).length - 1;
    if (n !== 1) {
        console.log(`  ✗ ${name} → 锚点命中 ${n} 次（应为 1），变异无效`);
        continue;
    }
    fs.writeFileSync(p, pristine.replace(from, to));
    const r = spawnSync(process.execPath, [CHECK], {
        env: { ...process.env, WN_ROOT: TMP }, encoding: 'utf8', cwd: SRC,
    });
    const out = r.stdout || '';
    const failed = r.status === 1 && out.includes(wantPrefix);
    if (failed) { teeth++; console.log(`  ✓ ${name}`); }
    else console.log(`  ✗ ${name} → 正证没有当场红（exit=${r.status}）\n${out.slice(-600)}`);
    fs.writeFileSync(p, pristine);
}

const final = spawnSync(process.execPath, [CHECK], {
    env: { ...process.env, WN_ROOT: TMP }, encoding: 'utf8', cwd: SRC,
});
const green = final.status === 0;
console.log(`\n批次WN440 反证：${teeth}/${MUT.length} 有牙齿；还原后${green ? '全绿' : '仍红（需修正）'}`);
console.log('临时副本：' + TMP);
process.exit(teeth === MUT.length && green ? 0 : 1);
