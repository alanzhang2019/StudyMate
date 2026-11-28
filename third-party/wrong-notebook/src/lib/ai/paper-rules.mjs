/**
 * 「拍整张卷子」的纯规则层（不依赖框架、不依赖模型）
 * ============================================================
 * 为什么单独抽一个 .mjs 而不是写在 provider 里：
 *   这条链路最要命的是「**判对的题不能把答案漏出去**」。
 *   提示词只能"请求"模型照做，真正兜底的是这里的**白名单重建** ——
 *   模型返回什么字段都无所谓，我们只按名字挑出允许的字段重新拼对象。
 *   把它抽成纯函数，就能在 scripts/check-paper-scan.cjs 里直接喂脏数据做断言。
 *
 * ★★★ 批次436 产品口径反转（用户拍板）：
 *   旧版「只收题、一个答案都不给」改成「**先批卷、给批改结果；错题可看答案+视频讲解**」。
 *   但边界没变：**判对的题、以及 grading（批改结果）区，永远不许出现答案字段**；
 *   答案只允许出现在 wrong/blank 的 items 里（它们才会进错题本）。
 *   这样学生拍一张卷子能看到自己哪些对哪些错，却不能靠「拍自己的卷子」抄正确答案。
 */

/** 错因只许这 7 个词。任何一个不在表里的字符串都会被压成「其他」—— */
/** 这也是防泄漏的一道结构闸：模型想写「应为 x=8」，落库时会变成「其他」。 */
export const ERROR_TAGS = ['计算错误', '概念不清', '审题不清', '方法不会', '格式单位', '未作答', '其他'];

/**
 * 可出现在**收录题（items）**里的字段。answer/analysis 是批次436 新加的：
 * 只有 wrong/blank 才有机会走到这里，判对题在 buildPaperItem 就被丢掉。
 */
export const PAPER_ITEM_FIELDS = [
    'no', 'section', 'questionText', 'options', 'studentAnswer',
    'verdict', 'evidence', 'errorTag', 'knowledgePoints', 'pageNo',
    'correctAnswer', 'analysis',
];

/**
 * 可出现在**批改结果（grading）**里的字段。
 * ★★★ 这里故意没有 correctAnswer / analysis / answerText / solution ——
 *    批改结果只包含「第几题、写的什么、对/错/空、谁判的」，答案只能从错题详情拿。
 */
export const PAPER_GRADE_FIELDS = [
    'no', 'section', 'questionText', 'studentAnswer', 'status', 'evidence', 'pageNo',
];

const MAX_Q = 4000;      // 题干上限：防模型把整页文字塞进一道题
const MAX_GRADE_Q = 300; // 批改列表只展示少量题干上下文
const MAX_OPT = 8;
const MAX_OPT_LEN = 300;
const MAX_TAGS = 3;
const MAX_TAG_LEN = 24;
const MAX_ANSWER = 600;
const MAX_ANALYSIS = 1200;

function str(v) {
    return typeof v === 'string' ? v.trim() : (v == null ? '' : String(v).trim());
}

function clip(s, n) {
    const t = str(s);
    return t.length > n ? t.slice(0, n) : t;
}

/**
 * 判定这道题的状态与是否收录。
 *
 * 顺序就是用户拍板的口径（老师优先、空白必收）：
 *   1. 学生完全没作答 → blank，必收
 *   2. 老师批了错 → wrong，收（就算模型觉得写对了也收）
 *   3. 老师批了对 → right，不收
 *   4. 卷面没批改痕迹 → 按模型判断：wrong/blank 收，right 不收
 *
 * @returns {{status:'right'|'wrong'|'blank', evidence:'teacher'|'blank'|'model', file:boolean}}
 */
export function decideStatus(raw) {
    const studentAnswer = str(raw && raw.studentAnswer);
    const teacherMark = str(raw && raw.teacherMark).toLowerCase();
    const modelVerdict = str(raw && raw.modelVerdict).toLowerCase();

    if (!studentAnswer) return { status: 'blank', evidence: 'blank', file: true };
    if (teacherMark === 'wrong') return { status: 'wrong', evidence: 'teacher', file: true };
    if (teacherMark === 'right') return { status: 'right', evidence: 'teacher', file: false };
    if (modelVerdict === 'wrong') return { status: 'wrong', evidence: 'model', file: true };
    if (modelVerdict === 'blank') return { status: 'blank', evidence: 'model', file: true };
    return { status: 'right', evidence: 'model', file: false };
}

/** 老接口保留：只回答"要不要收录"，新代码一律走 decideStatus。 */
export function decideFiling(raw) {
    const d = decideStatus(raw);
    return d.file ? { verdict: d.status === 'right' ? 'wrong' : d.status, evidence: d.evidence } : null;
}

/**
 * 批改结果里的一行。★★★ 绝不搬运 correctAnswer/analysis —— 判对题的答案不能出现在这里。
 */
export function buildGrade(raw, pageNo) {
    if (!raw || typeof raw !== 'object') return null;
    const d = decideStatus(raw);
    const no = clip(raw.no, 24);
    const questionText = clip(raw.questionText, MAX_GRADE_Q);
    if (!no && !questionText) return null;
    return {
        no: no || '?',
        section: clip(raw.section, 40),
        questionText,
        studentAnswer: clip(raw.studentAnswer, 600),
        status: d.status,
        evidence: d.evidence,
        pageNo: Number.isFinite(Number(pageNo)) ? Number(pageNo) : 1,
    };
}

/**
 * 把模型返回的一条**错题/空题**重建成只有白名单字段的对象。
 * ★ 判对题在这里返回 null —— 它不会进错题本，也不会带答案出关。
 */
export function buildPaperItem(raw, pageNo) {
    if (!raw || typeof raw !== 'object') return null;
    const d = decideStatus(raw);
    if (!d.file) return null;

    const questionText = clip(raw.questionText || raw.q, MAX_Q);
    if (!questionText) return null; // 没题干就没法复习，宁可漏收

    const options = Array.isArray(raw.options)
        ? raw.options.map((o) => clip(o, MAX_OPT_LEN)).filter(Boolean).slice(0, MAX_OPT)
        : [];

    const tagRaw = str(raw.errorTag);
    const errorTag = ERROR_TAGS.includes(tagRaw)
        ? tagRaw
        : (d.status === 'blank' ? '未作答' : '其他');

    const kps = Array.isArray(raw.knowledgePoints)
        ? raw.knowledgePoints.map((k) => clip(k, MAX_TAG_LEN)).filter(Boolean).slice(0, MAX_TAGS)
        : [];

    return {
        no: clip(raw.no, 24) || '?',
        section: clip(raw.section, 40),
        questionText,
        options,
        studentAnswer: clip(raw.studentAnswer, 600),
        verdict: d.status,
        evidence: d.evidence,
        errorTag,
        knowledgePoints: kps,
        pageNo: Number.isFinite(Number(pageNo)) ? Number(pageNo) : 1,
        correctAnswer: clip(raw.correctAnswer, MAX_ANSWER),
        analysis: clip(raw.analysis, MAX_ANALYSIS),
    };
}

/** 模型可能回 "A" / "a卷" / "B卷提高" —— 统一成 a/b/other，认不出就留空让库里回落默认值。 */
function normPaperLevel(v) {
    const s = str(v).toLowerCase();
    if (!s) return '';
    if (s.includes('b')) return 'b';
    if (s.includes('a')) return 'a';
    return 'other';
}

/** 批量重建 + 统计。grading 含全部题；items 只含要收的错题/空题。 */
export function buildPaperResult(raw, pageNo) {
    const source = raw && typeof raw === 'object' ? raw : {};
    // 兼容旧模型：没给 grading 时把 items 当批改结果，保证不会白屏
    const rawGrade = Array.isArray(source.grading) ? source.grading
        : (Array.isArray(source.items) ? source.items : []);
    const rawItems = Array.isArray(source.items) ? source.items : [];

    const grading = [];
    for (const r of rawGrade) {
        const g = buildGrade(r, pageNo);
        if (g) grading.push(g);
    }
    const items = [];
    for (const r of rawItems) {
        const it = buildPaperItem(r, pageNo);
        if (it) items.push(it);
    }

    // ★★★ 模型在 grading 区常常只写 status，不带 teacherMark/modelVerdict；
    //   决定收录的 items 才带完整依据。这里以 items 的判定回填批改区，
    //   否则老师批了红叉的题会在「批改结果」里被显示成「答对了」。
    const gradeKey = (g) => `${g.no}|${g.section}|${g.pageNo}`;
    const gradeByKey = new Map(grading.map((g) => [gradeKey(g), g]));
    for (const it of items) {
        const g = gradeByKey.get(gradeKey(it)) ||
            grading.find((x) => x.no === it.no && x.pageNo === it.pageNo);
        if (g) { g.status = it.verdict; g.evidence = it.evidence; }
    }

    const right = grading.filter((g) => g.status === 'right').length;
    const wrong = grading.filter((g) => g.status === 'wrong').length;
    const blank = grading.filter((g) => g.status === 'blank').length;
    const reported = Number(source.total);
    const total = Number.isFinite(reported) && reported > 0
        ? Math.max(reported, grading.length)
        : grading.length || items.length;

    return {
        subject: clip(source.subject, 20),
        title: clip(source.title, 60),
        gradeSemester: clip(source.gradeSemester, 20),
        paperLevel: normPaperLevel(source.paperLevel),
        pageNo: Number(pageNo) || 1,
        grading,
        items,
        stats: {
            total,
            right,
            wrong,
            blank,
            skipped: Math.max(0, total - grading.length),
        },
        empty: grading.length === 0 && (source.empty === true || rawGrade.length === 0),
    };
}

/**
 * 最后一道出关口：把整页结果按字段白名单再拼一遍（接口层用）。
 * ★ 不重新做判定 —— 判对题在 buildPaperResult 那一步已经丢了，
 *   这里绝不能"重新判一次"（那会因为缺 teacherMark/modelVerdict 把全部题误杀）。
 */
export function pickPaperResult(result) {
    const r = result && typeof result === 'object' ? result : {};
    const pickFields = (list, fields) => (Array.isArray(list) ? list : []).map((one) => {
        const out = {};
        for (const k of fields) out[k] = one ? one[k] : undefined;
        return out;
    });
    const st = r.stats && typeof r.stats === 'object' ? r.stats : {};
    return {
        subject: str(r.subject),
        title: str(r.title),
        gradeSemester: str(r.gradeSemester),
        paperLevel: str(r.paperLevel),
        pageNo: Number(r.pageNo) || 1,
        grading: pickFields(r.grading, PAPER_GRADE_FIELDS),
        items: pickFields(r.items, PAPER_ITEM_FIELDS),
        stats: {
            total: Number(st.total) || 0,
            right: Number(st.right) || 0,
            wrong: Number(st.wrong) || 0,
            blank: Number(st.blank) || 0,
            skipped: Number(st.skipped) || 0,
        },
        empty: r.empty === true,
    };
}

/**
 * 从模型输出里抠 JSON。模型时不时会包 ```json 或加一句前言 —— 这里容错，
 * 但**不做任何"修复式补全"**：解析不出来就抛，让上层报 AI_RESPONSE_ERROR，
 * 绝不猜一个空结果冒充"这页没有错题"。
 */
export function parseJsonLoose(text) {
    const s = String(text || '').trim();
    if (!s) throw new Error('AI_RESPONSE_ERROR: empty response');
    const tryParse = (t) => {
        try { return JSON.parse(t); } catch { return undefined; }
    };
    let v = tryParse(s);
    if (v && typeof v === 'object') return v;
    // 去 code fence
    const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) {
        v = tryParse(fence[1].trim());
        if (v && typeof v === 'object') return v;
    }
    // 取第一个 { 到最后一个 }
    const a = s.indexOf('{');
    const b = s.lastIndexOf('}');
    if (a >= 0 && b > a) {
        v = tryParse(s.slice(a, b + 1));
        if (v && typeof v === 'object') return v;
    }
    throw new Error('AI_RESPONSE_ERROR: not a JSON object');
}
