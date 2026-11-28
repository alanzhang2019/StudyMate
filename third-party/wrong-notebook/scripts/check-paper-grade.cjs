'use strict';
/**
 * 批次436 正证：先批卷 + 错题答案/视频讲解
 * 用法：node scripts/check-paper-grade.cjs
 *       WN_ROOT=/tmp/mut436 node scripts/check-paper-grade.cjs   # 反证用
 */
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = process.env.WN_ROOT || path.join(__dirname, '..');
const strip = (s) => {
    if (typeof s !== 'string') return '';
    let out = s.replace(/\/\*[\s\S]*?\*\//g, '');
    out = out.split('\n').map((l) => {
        const t = l.trim();
        return (t.startsWith('//') || t.startsWith('*')) ? '' : l;
    }).join('\n');
    return out;
};
const read = (rel) => {
    const p = path.join(ROOT, rel);
    return fs.existsSync(p) ? strip(fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n')) : '';
};
let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
    if (cond) { pass++; console.log(`  ✓ ${name}`); }
    else { fail++; console.log(`  ✗ ${name}` + (extra === undefined ? '' : ` → ${typeof extra === 'string' ? extra : JSON.stringify(extra)}`)); }
};
const ANSWER_KEYS = ['correctAnswer', 'analysis', 'answerText', 'answer', 'solution', 'steps', 'explanation', 'reason'];

(async () => {
    console.log('\nA. 功能级：批改状态与答案分流');
    const R = await import(pathToFileURL(path.join(ROOT, 'src/lib/ai/paper-rules.mjs')).href + '?v=' + Date.now());

    ok('老师批对压过模型判错（不收、状态 right）',
        R.decideStatus({ studentAnswer: '6', teacherMark: 'right', modelVerdict: 'wrong' }).status === 'right' &&
        R.buildPaperItem({ no: '1', questionText: '3+3=', studentAnswer: '6', teacherMark: 'right', modelVerdict: 'wrong' }, 1) === null);
    ok('空白优先于老师批错（blank 必收）',
        R.decideStatus({ studentAnswer: '', teacherMark: 'wrong', modelVerdict: 'wrong' }).status === 'blank' &&
        R.decideStatus({ studentAnswer: '', teacherMark: 'wrong' }).file === true);
    ok('老师批错优先于模型判对',
        R.decideStatus({ studentAnswer: 'x=1', teacherMark: 'wrong', modelVerdict: 'right' }).status === 'wrong');

    // ★ 真 e2e 抓到的坑：模型在 grading 行只写 status:right，不带老师红叉 ⇒
    //   服务端重算会把老师批错的题显示成「答对了」。以 items 的判定回填。
    const conflict = R.buildPaperResult({
        total: 2,
        grading: [
            { no: '1', section: '', questionText: '3+3=', studentAnswer: '6', status: 'right' },
            { no: '2', section: '', questionText: '3/4+1/4=', studentAnswer: '4/8', status: 'right' },
        ],
        items: [
            { no: '2', section: '', questionText: '3/4+1/4=', studentAnswer: '4/8',
                teacherMark: 'wrong', modelVerdict: 'right', correctAnswer: '1' },
        ],
    }, 1);
    ok('★★ 批改区以错题判定为准：老师批错题不显示成答对',
        conflict.grading.find((g) => g.no === '2')?.status === 'wrong' &&
        conflict.grading.find((g) => g.no === '2')?.evidence === 'teacher' &&
        conflict.stats.right === 1 && conflict.stats.wrong === 1,
        { grading: conflict.grading, stats: conflict.stats });

    const g = R.buildGrade({ no: '2', questionText: '3+3=', studentAnswer: '6', status: 'right',
        correctAnswer: 'SECRET', analysis: 'SECRET_STEPS' }, 2);
    ok('★ 批改行结构上就没有答案字段', ANSWER_KEYS.every((k) => !(k in g)) && !JSON.stringify(g).includes('SECRET'), g);

    const long = '甲'.repeat(1400);
    const item = R.buildPaperItem({ no: '3', questionText: '解答题', studentAnswer: '乙',
        teacherMark: 'wrong', correctAnswer: long, analysis: long }, 1);
    ok('错题答案最多 600 字、解析最多 1200 字',
        item.correctAnswer.length === 600 && item.analysis.length === 1200,
        [item.correctAnswer.length, item.analysis.length]);

    // 老模型没给 grading 时，用 items 兜底出批改结果（不会白屏），但判对题仍不收
    const legacy = R.buildPaperResult({ total: 3, items: [
        { no: '1', questionText: 'A', studentAnswer: '1', teacherMark: 'wrong', correctAnswer: '2' },
        { no: '2', questionText: 'B', studentAnswer: '2', teacherMark: 'right', correctAnswer: '2' },
    ] }, 1);
    ok('老响应兜底：grading 至少不空，items 仍只收错题',
        legacy.grading.length === 2 && legacy.items.length === 1 && legacy.items[0].no === '1', legacy.stats);
    ok('模型报的总数比实际多时如实记 skipped',
        R.buildPaperResult({ total: 9, items: [] }, 1).stats.skipped === 9);
    const picked = R.pickPaperResult(R.buildPaperResult({ total: 4, grading: [
        { no: '1', studentAnswer: '1', status: 'right' },
        { no: '2', studentAnswer: '', status: 'blank' },
    ], items: [{ no: '2', questionText: 'B', studentAnswer: '', teacherMark: 'none', modelVerdict: 'blank', correctAnswer: '4' }] }, 1));
    ok('★ pickPaperResult 保留 right 统计且不把答案带进 grading',
        picked.stats.right === 1 && picked.stats.blank === 1 && ANSWER_KEYS.every((k) => !(k in picked.grading[0])) &&
        picked.items[0].correctAnswer === '4', picked.stats);

    console.log('\nB. 接线：前端展示 / 保存 / 版本标记');
    const pkg = read('package.json');
    const saveRoute = read('src/app/api/paper-scans/route.ts');
    const page = read('src/app/notebooks/[id]/paper/page.tsx');
    const detail = read('src/app/error-items/[id]/page.tsx');
    const prompts = read('src/lib/ai/prompts.ts');
    const trans = read('src/lib/translations.ts');

    ok('版本串带 papergrade436', /papergrade436/.test(pkg));
    ok('★ 入库接口把答案/解析写进错题条目',
        /answerText:\s*textOf\(it\?\.correctAnswer/.test(saveRoute) &&
        /analysis:\s*textOf\(it\?\.analysis/.test(saveRoute));
    ok('★ 拍卷页有独立批改结果区（含做对题）', /data-paper-grade="1"/.test(page) && /allGrades\.length > 0/.test(page));
    ok('批改汇总展示对/错/空三种数量',
        /gradeRight/.test(page) && /gradeWrong/.test(page) && /gradeBlank/.test(page));
    const gradeStart = page.indexOf('data-paper-grade="1"');
    const gradeEnd = page.indexOf('<div className="flex items-center justify-between text-sm">', gradeStart);
    const gradeBlock = page.slice(gradeStart, gradeEnd > gradeStart ? gradeEnd : gradeStart + 4000);
    ok('★★★ 批改结果区里不渲染 correctAnswer / analysis',
        !/correctAnswer|analysis/.test(gradeBlock), gradeBlock.length);
    ok('错题条目展示参考答案与解析', /referenceAnswer/.test(page) && /analysisLabel/.test(page));
    ok('★ 保存时把答案与解析带给入库接口',
        /correctAnswer:\s*p\.correctAnswer \|\| ""/.test(page) && /analysis:\s*p\.analysis \|\| ""/.test(page));
    ok('提示词要求整页批改且答案只进 items',
        /grading 必须包含这一页/.test(prompts) && /只有 items 里的错题\/空题才允许写/.test(prompts));
    ok('★ 详情页无条件挂载 VideoExplain',
        /<VideoExplain errorItemId=\{item\.id\}/.test(detail) &&
        !/fromPaperScan\s*\?\s*(solverLockedNotice|null)\s*:\s*<VideoExplain/.test(detail));
    ok('小老师与 GeoGebra 仍对拍卷题关闭',
        /!fromPaperScan && \(\s*<TutorChat/.test(detail) && /fromPaperScan \? null : item\.geogebraCommands/.test(detail));
    ok('中英文都补了批改结果文案',
        (trans.match(/gradeTitle:/g) || []).length === 2 &&
        (trans.match(/analysisLabel:/g) || []).length === 2);

    console.log(`\n批次436 正证：通过 ${pass} 项，失败 ${fail} 项`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
