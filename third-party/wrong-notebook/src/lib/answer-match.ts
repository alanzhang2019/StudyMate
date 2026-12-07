/**
 * 举一反三（变式题）的答案拆分与比对 —— 纯函数，便于单测。
 *
 * ★ 为什么需要这个文件（2026-10-29 用户报障）：
 *   截图里学生把四个空都填对了（60 60 1 0.5），页面却判「答案有误」。
 *   原因是旧实现拿**整串**和参考答案做字符串包含比较：
 *     参考答案 "(1) 60; (2) 60; (3) 1; (4) 0.5"
 *     学生输入 "60 60 1 0.5"
 *   `correct.includes(user)` 为假 ⇒ 判错。**多空题必然判错**，不是偶发。
 *
 * ★ 同时解决"对应不到答案"：把参考答案按 `(1) (2) …` 拆成数组，
 *   前端就能一个空一个输入框、逐空判、逐空显示对错。
 *
 * ★ 口径：**宽进严出** —— 拆分失败就退回"整题一个框"的老路径，
 *   宁可少拆，也不能把一个答案拆错导致冤枉学生。
 */

import { compareOrderedPair } from '@/lib/ordered-pair-guard.mjs';

/**
 * 归一化（只用于比对，不用于显示）。
 * ★ 开头的空号标签只认「带括号」或「数字+点+空白」两种写法：
 *   写成 `/^\d{1,2}[.]?/` 会把 "0.5" 的 "0." 吃掉，变成 "5" —— 这个坑很隐蔽。
 */
export function normalizeAnswer(input: string): string {
    let s = String(input == null ? '' : input);
    s = s
        .replace(/（/g, '(').replace(/）/g, ')')
        .replace(/，/g, ',').replace(/；/g, ';').replace(/：/g, ':')
        .replace(/．/g, '.').replace(/。/g, '.')
        // ★ 2026-11-01：全角等号也要认，否则「260－130＝130」取不到结果集
        .replace(/＝/g, '=').replace(/－/g, '-')
        .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
        .replace(/\$/g, '')
        .replace(/\\\(/g, '').replace(/\\\)/g, '');
    s = s.replace(/\s+/g, '').toLowerCase();
    s = s.replace(/^\(\d{1,2}\)[.:、]?/, '');              // "(1) "
    s = s.replace(/^\d{1,2}[.、．](?=$)/, '');              // 只剩 "1." 这种
    s = s.replace(/[;,.]+$/, '');                          // 结尾标点
    return s.trim();
}

/** "0.5" / ".50" / "1/2" 这类能直接比数的转成数字；不能转的返回 null。 */
function asNumber(s: string): number | null {
    if (!s) return null;
    if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
    const f = /^(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/.exec(s);
    if (f) {
        const d = Number(f[2]);
        if (d !== 0) return Number(f[1]) / d;
    }
    return null;
}

/**
 * 单位词表。★ 只在「整个字符串 = 一个数 + 一个单位」时才剥，
 *   不能无脑 replace —— 「3日高4日低」里的「日」是日期不是单位，
 *   剥掉就变成「3高4低」，反而更难比。
 */
const UNIT_WORDS = '元|块钱|块|角|分|个|只|条|本|支|张|件|箱|盒|包|瓶|人|名|位|岁|天|日|周|月|小时|分钟|秒|米|厘米|分米|毫米|千米|公里|千克|公斤|克|吨|平方米|平方厘米|立方米|立方厘米|度|升|毫升|斤|两|倍';

/** "130元" ⇒ "130"；"130" ⇒ "130"；"3日高4日低" ⇒ 原样（不是"数+单位"形态）。 */
function stripUnit(s: string): string {
    const m = new RegExp('^(-?\\d+(?:\\.\\d+)?)\\s*(?:' + UNIT_WORDS + ')$').exec(s);
    return m ? m[1] : s;
}

/** 抽出字符串里的所有数值（含小数、负数）。 */
function extractNumbers(s: string): number[] {
    const out: number[] = [];
    const re = /-?\d+(?:\.\d+)?/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s)) !== null) out.push(Number(m[0]));
    return out;
}

/**
 * 参考答案里「等号右边的结果」。
 *
 * ★ 2026-11-01 报障：参考答案写成「260-130=130」，学生只填「130元」被判错。
 *   这类答案的"真正要填的东西"是等号右边，左边是算式。
 *   一条答案里可能有多个等号（"大约…=800；实际…=790"），全部收进来。
 */
export function resultNumbers(correct: string): number[] {
    const s = normalizeAnswer(correct);
    const out: number[] = [];
    const re = /=\s*(-?\d+(?:\.\d+)?)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s)) !== null) out.push(Number(m[1]));
    return out;
}

/**
 * 批次510：英文「斜杠可选答案」的确定性等价。
 * ★ 用户报障：标准答案 `In a house / In a small town`，学生写
 *   `live in a house in a small town`；标准答案 `In a flat / In a city.`，
 *   学生写 `Amy lives in a flat in a city.` —— 语义完全对，旧规则判错，
 *   模型复核也没兜住。这里在规则层直接认这类英文地点短语。
 * ★ 只认「带英文字母、用 / 或 or 列出候选、候选不含数字」的窄口径，
 *   避开 1/2 这类分数、日期、URL；候选太短（如 `in a`）不认，防止
 *   `inacity` 误命中 `in a`。只往「判对」方向放宽。
 */
function matchEnglishAlternative(userInput: string, correct: string): boolean {
    const raw = String(correct == null ? '' : correct);
    if (!/[A-Za-z]{2}/.test(raw)) return false;
    if (!/[／/]/.test(raw) && !/\bor\b/i.test(raw) && !/或者/.test(raw)) return false;
    const parts = raw.split(/\s*(?:[／/]|\bor\b|或者)\s*/i).map(p => p.trim()).filter(Boolean);
    if (parts.length < 2) return false;
    const u = normalizeAnswer(userInput);
    if (!u || !/[a-z]{2}/.test(u)) return false;
    return parts.some(p => {
        if (!/[A-Za-z]{2}/.test(p) || /\d/.test(p)) return false;
        const alt = normalizeAnswer(p);
        return alt.length >= 5 && (u === alt || u.includes(alt));
    });
}

/**
 * 单个空比对。宽进：数值等价、单位可省、算式只填结果、包含关系都算对。
 * ★ 保留旧实现的两条宽容规则（选择题只填字母 / 答案里含学生输入），
 *   因为它们在单空题上是有效的，去掉会让原本判对的变成判错。
 */
export function matchOne(userInput: string, correct: string): boolean {
    const u = normalizeAnswer(userInput);
    const c = normalizeAnswer(correct);
    if (!u) return false;
    if (u === c) return true;

    // ★★ 批次510：英文斜杠可选答案 + 完整句作答，先按确定性短语包含判对。
    //   放在坐标闸之前：本函数只吃「纯英文字母候选」，不会碰数字坐标/分数。
    if (matchEnglishAlternative(userInput, correct)) return true;

    // ★★ 批次497：有序数对/点坐标必须先按位置比。
    //   P(4,2) 与 (2,4) 的数字集合相同，但坐标顺序不同，绝不能走下面的数字宽松匹配。
    const pair = compareOrderedPair(userInput, correct);
    if (pair !== null) return pair;

    // ★★ 2026-11-01：先剥单位再比。「800元」对「800(元)」/「800」都算对。
    const uBare = stripUnit(u);
    const cBare = stripUnit(c);
    if (uBare !== u && (uBare === c || uBare === cBare)) return true;

    const un = asNumber(uBare);
    const cn = asNumber(cBare);
    if (un != null && cn != null) return Math.abs(un - cn) < 1e-9;
    // 千分位逗号：旧实现是把 `,` 全删掉再比，这里按数值比 —— 不丢这个兼容
    const un2 = asNumber(uBare.replace(/,/g, ''));
    const cn2 = asNumber(cBare.replace(/,/g, ''));
    if (un2 != null && cn2 != null) return Math.abs(un2 - cn2) < 1e-9;

    // ★★★ 2026-11-01 报障核心：答案写成「算式 = 结果」时，学生只填结果必须判对。
    //   参考答案「260-130=130」+ 学生「130元」⇒ 旧实现判错。
    //   规则：学生答案里的数**全部**落在「等号右边的结果集」里就算对。
    //   ★ 反过来不能放宽到"答案里出现过就算对"：那样「5×8=40」学生填「5」也会判对。
    const rn = resultNumbers(c);
    const uv = extractNumbers(uBare);
    if (rn.length && uv.length && uv.length <= rn.length
        && uv.every(n => rn.some(r => Math.abs(r - n) < 1e-9))) return true;

    // ★ 答案里没有等号（纯文字 / 纯数值）时退一步：学生给的数都在答案里出现过。
    //   ★ 只在学生答案很短（≤ 6 字）时启用 —— 一整句话里随便一个数字都能命中，那就成放水了。
    if (!rn.length && uv.length && uBare.length <= 6) {
        const cv = extractNumbers(c);
        if (uv.every(n => cv.some(r => Math.abs(r - n) < 1e-9))) return true;
    }

    if (/^[a-d]$/.test(u) && c.startsWith(u)) return true;   // 选择题只填字母

    // ★ 包含关系只在「答案不是一个算式」时启用。
    //   否则「260-130=130」这种答案里，学生填「260」（中间量）会因为 c.includes('260') 判对。
    //   而 "5个" 含 "5" 这类老的宽容规则仍然保留 —— 它们本来就不带运算符。
    if (!/[=+\-*/×÷]/.test(c)) {
        if (u.length > 1 && c.includes(u)) return true;          // "5个" 含 "5"
        if (c.length > 1 && u.includes(c)) return true;
    }
    return false;
}


/** 去掉残留的空号前缀与包裹标点。★ 必须先 trim 再剥结尾标点，否则 " 60; " 剥不掉。 */
function cleanPart(s: string): string {
    return String(s)
        .trim()
        .replace(/^[(（]\s*\d{1,2}\s*[)）]\s*/, '')
        // ★ "1. 60" 这种点号空号：点后面必须是**非数字**，否则 "0.5" 会被吃成 "5"
        .replace(/^\d{1,2}\s*[.、．](?=\D|$)/, '')
        .replace(/^[;；,，:：]+/, '')
        .replace(/[;；,，]+$/, '')
        .trim();
}

/**
 * 找出所有 "(1)" 这类标签的起点与结束位置。
 * ★★ 2026-11-01：旧实现只返回 ends，然后用 `indexOf('(', ends[i])` 找下一段的终点 ——
 *   那是**任意左括号**，不是"下一个空号标签"。答案里只要出现「（元）」「（约）」
 *   这类括注，段落就会被从中间截断（实测「260 - 130 = 130（元），…」被截成
 *   「260 - 130 = 130」，看着"正好对"，其实是撞对了；换成「（约）800元」就错位）。
 *   这里改成同时返回 start，按真正的标签边界切。
 */
function labelSpans(s: string): Array<{ start: number; end: number }> {
    const spans: Array<{ start: number; end: number }> = [];
    const re = /\((\d{1,2})\)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s)) !== null) spans.push({ start: m.index, end: m.index + m[0].length });
    return spans;
}

/**
 * 把参考答案拆成按顺序的空。
 * 认三种写法（按优先级）：
 *   ① 空号标签：`(1) 60; (2) 60; (3) 1; (4) 0.5`（含全角括号）
 *   ② 分号 / 换行分隔：`60; 60; 1; 0.5`
 *   ③ 拆不出来 ⇒ 返回 []（调用方退回整题一个框）
 *
 * ★ 只在**至少两段**时才返回数组：单空题拆成一段没有意义，
 *   还会让界面从"一个框"变成"第 1 空"，属于无谓改动。
 */
export function splitAnswerParts(answerText: string): string[] {
    const raw = String(answerText == null ? '' : answerText).trim();
    if (!raw) return [];

    // ① 空号标签（全角括号先换成半角 —— 一字符换一字符，索引不变）
    const ascii = raw.replace(/（/g, '(').replace(/）/g, ')');
    const spans = labelSpans(ascii);
    if (spans.length >= 2) {
        const parts: string[] = [];
        for (let i = 0; i < spans.length; i++) {
            const segEnd = i + 1 < spans.length ? spans[i + 1].start : ascii.length;
            const v = cleanPart(ascii.slice(spans[i].end, segEnd));
            if (v) parts.push(v);
        }
        if (parts.length >= 2) return parts;
    }

    // ② 分号 / 换行
    const bySep = raw.split(/[;；\n]+/).map((s) => cleanPart(s)).filter(Boolean);
    if (bySep.length >= 2) return bySep;

    return [];
}

/** 题干里的空：两格以上的下划线（半角 / 全角）。 */
const BLANK_RE = /(_{2,}|＿{2,})/g;

export interface StemSegments {
    /** 按顺序的文本段：长度 = 空数 + 1 */
    segs: string[];
    /** 空的数量 */
    blanks: number;
}

/** 把题干按空切开。没有空 ⇒ segs=[原文], blanks=0。 */
export function splitStemByBlanks(stem: string): StemSegments {
    const s = String(stem == null ? '' : stem);
    const parts = s.split(BLANK_RE);
    if (parts.length < 3) return { segs: [s], blanks: 0 };   // 没空，或只有 1 段
    const segs = parts.filter((_, i) => i % 2 === 0);
    return { segs, blanks: (parts.length - 1) / 2 };
}

/**
 * 题干能不能"直接在题上作答"（把空换成输入框）。
 *
 * ★ 只放行**纯文本**题干：含公式（`$` / 反斜杠）、代码（反引号）、表格（`|`）、
 *   强调（`**`）时一律不放行 —— 那些必须走 Markdown 渲染，
 *   而 Markdown 渲染出来是块级元素，输入框塞进去会断行、排版会散。
 *   这种情况退回"题下按空编号作答"，一样能对上答案。
 */
export function canAnswerInline(stem: string): boolean {
    const s = String(stem == null ? '' : stem);
    if (!s) return false;
    if (/[$\\`|]/.test(s)) return false;
    if (/\*\*/.test(s)) return false;
    if (/^#{1,6}\s/m.test(s)) return false;
    if (/\n\s*\n/.test(s)) return false;          // 多个空行 = 有段落结构
    return true;
}

/**
 * 整题一个框时的比对（老路径，但修好了多空题）。
 * ★ 这一步是本次报障的**直接修复**：`60 60 1 0.5` 对
 *   `(1) 60; (2) 60; (3) 1; (4) 0.5` 必须判对。
 */
export function matchWholeText(userText: string, answerText: string): boolean {
    const parts = splitAnswerParts(answerText);
    if (parts.length < 2) return matchOne(userText, answerText);

    // 学生按顺序把每个空写出来（空格 / 逗号 / 分号 / 顿号分隔）
    const tokens = String(userText == null ? '' : userText)
        .split(/[\s,;，；、]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    if (tokens.length === parts.length) {
        return tokens.every((tok, i) => matchOne(tok, parts[i]));
    }

    // 学生连写（"606010.5"）或整串与答案同形 —— 再兜两种
    if (matchOne(userText, answerText)) return true;
    const userJoined = tokens.join('');
    return !!userJoined && matchOne(userJoined, parts.join(''));
}

/** 逐空比对：返回每一空对不对。 */
export function matchParts(userInputs: string[], correctParts: string[]): boolean[] {
    return correctParts.map((c, i) => matchOne(userInputs[i] || '', c));
}
