'use strict';
/**
 * 批次436 反证：逐处拆掉「先批卷 + 错题答案/视频」接线，正证必须当场红。
 * 每个变异都作用在临时副本（WN_ROOT），不碰工作区源码；最后还原副本再跑一次全绿。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const SRC = __dirname + '/..';
const TMP = path.join(SRC, '..', '.workbuddy', 'wn-paper', '_mut436_' + Date.now());
const CHECK = path.join(__dirname, 'check-paper-grade.cjs');

fs.mkdirSync(TMP, { recursive: true });
fs.cpSync(path.join(SRC, 'src'), path.join(TMP, 'src'), { recursive: true });
fs.cpSync(path.join(SRC, 'prisma'), path.join(TMP, 'prisma'), { recursive: true });
fs.copyFileSync(path.join(SRC, 'package.json'), path.join(TMP, 'package.json'));

const MUT = [
    ['① 判对题也进错题本（拆收录闸）', 'src/lib/ai/paper-rules.mjs',
        'if (!d.file) return null;', 'if (false) return null;', 'A. '],
    ['② 批改结果也带答案（拆 grading 白名单）', 'src/lib/ai/paper-rules.mjs',
        '        studentAnswer: clip(raw.studentAnswer, 600),\n        status: d.status,',
        '        studentAnswer: clip(raw.studentAnswer, 600),\n        correctAnswer: clip(raw.correctAnswer, MAX_ANSWER),\n        status: d.status,', 'A. '],
    ['③ items 白名单丢掉 correctAnswer', 'src/lib/ai/paper-rules.mjs',
        "    'correctAnswer', 'analysis',", "    'wrongKind',", 'A. '],
    ['④ 答案不截断（600 字上限拆掉）', 'src/lib/ai/paper-rules.mjs',
        'const MAX_ANSWER = 600;', 'const MAX_ANSWER = 2000;', 'A. '],
    ['④b 批改结果不用错题判定回填（老师红叉显示成答对）', 'src/lib/ai/paper-rules.mjs',
        'if (g) { g.status = it.verdict; g.evidence = it.evidence; }',
        'if (g) { g.evidence = it.evidence; }', 'A. '],
    ['⑤ 保存接口不写答案（回退旧口径）', 'src/app/api/paper-scans/route.ts',
        'answerText: textOf(it?.correctAnswer, 600),', 'answerText: null,', 'B. '],
    ['⑥ 拍卷页不展示批改结果区', 'src/app/notebooks/[id]/paper/page.tsx',
        'data-paper-grade="1" ', '', 'B. '],
    ['⑦ 保存时不带错题答案', 'src/app/notebooks/[id]/paper/page.tsx',
        'correctAnswer: p.correctAnswer || "",', '', 'B. '],
    ['⑧ 详情页又把视频讲解关掉', 'src/app/error-items/[id]/page.tsx',
        '<VideoExplain errorItemId={item.id} questionText={item.questionText} />',
        '{fromPaperScan ? null : <VideoExplain errorItemId={item.id} questionText={item.questionText} />}', 'B. '],
    ['⑨ 提示词不再要求整页批改', 'src/lib/ai/prompts.ts',
        'grading 必须包含这一页', 'grading 可以省略', 'B. '],
    // ★ WN440：版本串改为 1.9.2-papergrade436-multiimg440，历史标记必须保留。
    //   这里只摘标记本身，不锚整串（否则追加新批次就会让反证自己失效）。
    ['⑩ 版本标记摘掉', 'package.json',
        'papergrade436', '', 'B. '],
    ['⑪ 中文批改文案删掉', 'src/lib/translations.ts',
        'gradeTitle: "批改结果",', '', 'B. '],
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
    else console.log(`  ✗ ${name} → 正证没有当场红（exit=${r.status}）\n${out.slice(-500)}`);
    fs.writeFileSync(p, pristine);
}

const final = spawnSync(process.execPath, [CHECK], {
    env: { ...process.env, WN_ROOT: TMP }, encoding: 'utf8', cwd: SRC,
});
const green = final.status === 0;
console.log(`\n批次436 反证：${teeth}/${MUT.length} 有牙齿；还原后${green ? '全绿' : '仍红（需修正）'}`);
console.log('临时副本：' + TMP);
process.exit(teeth === MUT.length && green ? 0 : 1);
