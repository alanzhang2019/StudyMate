'use strict';
/**
 * 批次436 判据：拍整张卷子 = 先批卷 + 错题可看答案/视频讲解
 * ============================================================
 * 用户新口径：「错题应该也可以生成视频讲解……也应该先批卷，展示批改结果（包括正确的，错误的）」。
 *
 * 边界没有一起放宽：**判对题和 grading（批改结果）区永远不许带答案**。
 *   A 段功能级：直接 import paper-rules.mjs，喂脏数据，看白名单是否真的挡住；
 *   B/C 段接线：保存接口、出关、提示词、详情页解题器；
 *   D 段入口层级：拍卷子仍在「我的错题本」这一层。
 *
 * 用法：
 *   node scripts/check-paper-scan.cjs
 *   WN_ROOT=/tmp/mut node scripts/check-paper-scan.cjs      # 反证用（指向被变异的副本）
 */
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = process.env.WN_ROOT || path.join(__dirname, '..');

/** ★ 判据先剥注释再断言：注释里写着历史口径，不剥会整批红，逼人删说明来修绿。 */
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

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
    if (cond) { pass++; console.log(`  ✓ ${name}`); }
    else { fail++; console.log(`  ✗ ${name}` + (extra === undefined ? '' : `  → ${typeof extra === 'string' ? extra : JSON.stringify(extra)}`)); }
};

const ANSWER_KEYS = ['correctAnswer', 'analysis', 'answerText', 'answer', 'solution', 'steps', 'explanation', 'reason'];
const hasAnswerKey = (o) => ANSWER_KEYS.some((k) => k in o);

(async () => {
    // ─────────────────────────── A. 功能级：答案有没有走错门 ───────────────────────────
    console.log('\nA. 批改结果与错题答案分流（喂脏数据，看白名单）');
    const rules = await import(pathToFileURL(path.join(ROOT, 'src/lib/ai/paper-rules.mjs')).href);

    const dirty = {
        subject: '数学',
        title: '第四单元测评',
        paperLevel: 'A卷',
        total: 5,
        items: [
            {   // 老师批错 + 模型顺手给了完整解法（这是**该给答案**的题）
                no: '1', questionText: '解方程 2x+1=5', studentAnswer: 'x=1',
                teacherMark: 'wrong', modelVerdict: 'wrong', errorTag: '计算错误',
                knowledgePoints: ['一元一次方程'],
                correctAnswer: 'x=2', analysis: '移项得 2x=4，故 x=2',
                solution: '2x+1=5 => 2x=4 => x=2', steps: ['移项', '合并'], reason: '应为 x=2',
            },
            {   // 空白题：必收，答案也要留下（学生才能补上）
                no: '2', questionText: '计算 3/4 + 1/4', studentAnswer: '',
                teacherMark: 'none', modelVerdict: 'blank', errorTag: '未作答',
                knowledgePoints: ['分数加法'], correctAnswer: '1', analysis: '同分母相加',
            },
            {   // 老师批对：判对题的任何答案都不能漏
                no: '3', questionText: '3+3=', studentAnswer: '6',
                teacherMark: 'right', modelVerdict: 'right',
                correctAnswer: 'RIGHT_SECRET_6', analysis: 'RIGHT_SECRET_STEPS',
            },
            {   // 没批过 + 模型判对：同样不许漏
                no: '4', questionText: '4+4=', studentAnswer: '8',
                teacherMark: 'none', modelVerdict: 'right',
                correctAnswer: 'RIGHT_SECRET_8',
            },
            {   // 没批过 + 模型判错：收，错因夹带答案要被压成枚举词
                no: '5', questionText: '5+5=', studentAnswer: '11',
                teacherMark: 'none', modelVerdict: 'wrong', errorTag: '应为 10',
                knowledgePoints: ['加法', '进位', '口算', '第四个标签'],
                correctAnswer: '10',
            },
        ],
    };

    const res = rules.buildPaperResult(dirty, 3);

    ok('批改结果覆盖全部题（含判对的）', res.grading.length === 5,
        res.grading.map((g) => g.no + ':' + g.status).join(' | '));
    ok('批改结果状态：wrong,blank,right,right,wrong',
        res.grading.map((g) => g.status).join(',') === 'wrong,blank,right,right,wrong',
        res.grading.map((g) => g.status));
    ok('★★★ grading 区任何一行都不许有答案字段',
        res.grading.every((g) => !hasAnswerKey(g)),
        res.grading.filter(hasAnswerKey).map((g) => g.no));
    ok('★★★ 判对题的答案字面不能出现在整页结果里',
        !JSON.stringify(res).includes('RIGHT_SECRET'), JSON.stringify(res).slice(0, 240));
    ok('错题/空题才进错题本（1、2、5）',
        res.items.map((i) => i.no).join(',') === '1,2,5', res.items.map((i) => i.no));
    ok('★ 错题带参考答案与解析（不是只给对错）',
        (res.items.find((i) => i.no === '1') || {}).correctAnswer === 'x=2' &&
        ((res.items.find((i) => i.no === '1') || {}).analysis || '').includes('移项'),
        res.items.find((i) => i.no === '1'));
    ok('★ 空题也带答案，错因压成「未作答」',
        (res.items.find((i) => i.no === '2') || {}).correctAnswer === '1' &&
        (res.items.find((i) => i.no === '2') || {}).errorTag === '未作答');
    ok('老师批错优先：evidence=teacher', res.items.find((i) => i.no === '1')?.evidence === 'teacher');
    ok('没批改痕迹 + 模型判错：evidence=model', res.items.find((i) => i.no === '5')?.evidence === 'model');
    ok('错因不在 7 个枚举词里 ⇒ 压成「其他」',
        (res.items.find((i) => i.no === '5') || {}).errorTag === '其他');
    ok('知识点最多留 3 个', (res.items.find((i) => i.no === '5') || {}).knowledgePoints?.length === 3);
    ok('统计：total/right/wrong/blank 自洽',
        res.stats.total === 5 && res.stats.right === 2 && res.stats.wrong === 2 && res.stats.blank === 1, res.stats);
    ok('paperLevel 归一（"A卷" → a）', res.paperLevel === 'a', res.paperLevel);

    const picked = rules.pickPaperResult(res);
    ok('★ pickPaperResult 只搬键、不重新判定（grading/items 一条不少）',
        picked.grading.length === res.grading.length && picked.items.length === res.items.length,
        `${picked.grading.length}/${picked.items.length}`);
    ok('★ 出关后 grading 仍然没有答案字段', picked.grading.every((g) => !hasAnswerKey(g)));
    ok('★ 出关后错题答案仍在', picked.items.some((i) => i.correctAnswer === 'x=2'));
    ok('出关后判对题答案仍不外泄', !JSON.stringify(picked).includes('RIGHT_SECRET'));

    ok('能从 ```json 代码块里抠出对象',
        rules.parseJsonLoose('```json\n{"items":[]}\n```').items instanceof Array);
    let threw = false;
    try { rules.parseJsonLoose('模型今天不想输出 JSON'); } catch { threw = true; }
    ok('★ 解析不出来要抛错，不许静默返回空', threw);

    // ─────────────────────────── B. 接线 ───────────────────────────
    console.log('\nB. 接线（保存接口 / 出关 / 提示词 / 详情页）');
    const save = read('src/app/api/paper-scans/route.ts');
    const analyzeRoute = read('src/app/api/analyze-paper/route.ts');
    const provider = read('src/lib/ai/openai-provider.ts');
    const prompts = read('src/lib/ai/prompts.ts');
    const detail = read('src/app/error-items/[id]/page.tsx');
    const schema = read('prisma/schema.prisma');
    const migration = read('prisma/migrations/20261112120000_add_paper_scan/migration.sql');

    ok('★ 保存接口：错题答案写进 answerText（不再恒 null）',
        /answerText:\s*textOf\(it\?\.correctAnswer/.test(save || ''));
    ok('★ 保存接口：解析写进 analysis（不再恒 null）',
        /analysis:\s*textOf\(it\?\.analysis/.test(save || ''));
    ok('保存接口：错因只存枚举词', /mistakeAnalysis:\s*textOf\(it\?\.errorTag/.test(save || ''));
    ok('保存接口：不读请求体里的 answerText/analysis（防前端手滑塞答案）',
        !/const\s*\{[^}]*\banswerText\b[^}]*\}\s*=\s*body/.test(save || '') &&
        !/it\?\.answerText/.test(save || ''));
    ok('保存接口：source=paper_scan + paperScanId + paperPageNo',
        /source:\s*'paper_scan'/.test(save || '') && /paperScanId:/.test(save || '') && /paperPageNo:/.test(save || ''));
    ok('识别路由：返回前过 pickPaperResult 出关', /pickPaperResult\(/.test(analyzeRoute || ''));
    ok('识别路由：provider 没实现时明确报错', /typeof\s+aiService\.analyzePaperPage/.test(analyzeRoute || ''));
    ok('provider：走 buildPaperResult 白名单重建', /buildPaperResult\(/.test(provider || ''));
    ok('provider：整卷识别关思考链', /enable_thinking:\s*false/.test(provider || ''));

    ok('★ 提示词：整页所有题都要批改（grading 含判对题）',
        /grading/.test(prompts || '') && /所有题目/.test(prompts || ''));
    ok('★★★ 提示词：判对题与 grading 区不许写答案',
        /判对了的题，任何字段都不许出现答案/.test(prompts || '') && /grading（批改结果）里/.test(prompts || ''));
    ok('★ 提示词：只有错题/空题的 items 才写答案',
        /只有 items 里的错题\/空题才允许写 correctAnswer 和 analysis/.test(prompts || ''));
    ok('提示词：错因限定 7 个枚举词', /计算错误 \/ 概念不清 \/ 审题不清 \/ 方法不会 \/ 格式单位 \/ 未作答 \/ 其他/.test(prompts || ''));
    ok('提示词：老师批改痕迹优先于模型自判', /以老师为准/.test(prompts || ''));
    ok('提示词：空题必须进 items', /空题必须同时出现在 grading 和 items 里/.test(prompts || ''));
    ok('★ 提示词不许被线上配置覆盖', !/generatePaperPrompt[\s\S]{0,600}customTemplate/.test(prompts || ''));

    ok('★ 详情页：拍卷错题挂载视频讲解（批次436）', /<VideoExplain errorItemId=\{item\.id\}/.test(detail || ''));
    ok('详情页：老扫描没答案仍在答案卡显示锁定说明',
        /paperScanId && !item\.answerText/.test(detail || '') && /paperLockedNotice/.test(detail || ''));
    ok('详情页：老扫描没解析仍在解析卡显示锁定说明', /paperScanId && !item\.analysis/.test(detail || ''));
    ok('详情页：可以回看原卷那一页', /togglePaperPage/.test(detail || ''));
    ok('schema：PaperPage 对 (scanId,pageNo) 唯一', /@@unique\(\[scanId, pageNo\]\)/.test(schema || ''));
    ok('schema：ErrorItem 的 paperScanId/paperPageNo 仍是可空列、不建外键',
        /paperScanId\s+String\?/.test(schema || '') && /paperPageNo\s+Int\?/.test(schema || ''));
    ok('迁移：两条 ADD COLUMN 且无 DROP/RENAME',
        /ALTER TABLE "ErrorItem" ADD COLUMN "paperScanId" TEXT;/.test(migration || '') &&
        /ALTER TABLE "ErrorItem" ADD COLUMN "paperPageNo" INTEGER;/.test(migration || '') &&
        !/DROP TABLE/i.test(migration || '') && !/RENAME TO/i.test(migration || ''));

    // ─────────────────────────── C. 其余解题器闸门 ───────────────────────────
    console.log('\nC. 解题器闸门（小老师 / GeoGebra / 老扫描判分）');
    const practice = read('src/app/practice/page.tsx');

    ok('详情页：fromPaperScan 判据仍是 paperScanId', /const fromPaperScan = !!item\.paperScanId/.test(detail || ''));
    ok('★ 详情页：「问小老师」对拍卷题仍不渲染', /!fromPaperScan && \(\s*<Button[^>]*onClick=\{openTutor\}/.test(detail || ''));
    ok('★ 详情页：TutorChat 整块不挂载（藏也会被 postMessage 唤起）', /!fromPaperScan && \(\s*<TutorChat/.test(detail || ''));
    ok('★ 详情页：GeoGebra 对拍卷题仍不挂载', /fromPaperScan \? null : item\.geogebraCommands/.test(detail || ''));
    ok('详情页：拍卷题在视频上方有说明（视频开、小老师/GeoGebra 关）',
        /fromPaperScan && solverLockedNotice/.test(detail || ''));

    ok('练习页：认出"这道题没有标准答案"（老扫描兜底）', /const hasKeyAnswer = !!\(question\?\.answerText \|\| ""\)\.trim\(\)/.test(practice || ''));
    ok('★ 练习页：没答案就不比对、不判分、不亮答案卡',
        /if \(!hasKeyAnswer\) \{[\s\S]{0,240}setShowAnswer\(false\)[\s\S]{0,240}return;/.test(practice || ''));
    ok('练习页：答案区挂 hasKeyAnswer', /\{showAnswer && hasKeyAnswer && \(/.test(practice || ''));
    ok('练习页：没答案时不给"答案有误"的红叉', /!hasKeyAnswer \? "border-dashed/.test(practice || ''));

    // ─────────────────────────── D. 入口层级 ───────────────────────────
    console.log('\nD. 入口在错题本首页这一层，且新用户不会卡住');
    const home = read('src/app/notebooks/page.tsx') || '';
    const startDlg = read('src/components/paper-scan-start-dialog.tsx') || '';

    ok('★ 首页（我的错题本）就挂了「拍整张卷子」入口',
        /PaperScanStartDialog/.test(home) && /setPaperDialogOpen\(true\)/.test(home));
    ok('入口是整块可点的卡片', /<button[\s\S]{0,500}setPaperDialogOpen\(true\)/.test(home) && /entryDesc/.test(home));
    ok('★ 入口在「有没有本子」分支之外',
        home.indexOf('setPaperDialogOpen(true)') > 0 &&
        home.indexOf('notebooks.length === 0 ?') > 0 &&
        home.indexOf('setPaperDialogOpen(true)') < home.indexOf('notebooks.length === 0 ?'));
    ok('★ 一个本子都没有时弹窗直接进新建态', /setAdding\(notebooks\.length === 0\)/.test(startDlg));
    ok('现场建完立刻跳拍卷页', /goScan\(created\.id\)/.test(startDlg));
    ok('只有一个本子时默认选中', /setSelectedId\(notebooks\.length === 1 \? notebooks\[0\]\.id : ""\)/.test(startDlg));
    ok('新建失败要说话', /catch[\s\S]{0,300}createNotebookFailed/.test(startDlg));

    console.log(`\n通过 ${pass} 项，失败 ${fail} 项`);
    process.exit(fail === 0 ? 0 : 1);
})().catch((e) => {
    console.error('FATAL', e);
    process.exit(1);
});
