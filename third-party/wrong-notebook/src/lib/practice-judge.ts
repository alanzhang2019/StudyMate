/**
 * 举一反三「AI 复核」的纯逻辑（拼提示词 / 解析模型回包 / 合并判分）。
 *
 * ★★ 2026-11-01 用户报障：「举一反三的答案 AI 判题不准确啊」。
 *   查下来真相是——**根本没有 AI 在判**。判分是前端拿学生输入和参考答案做字符串比对
 *   （`answer-match.ts`）。参考答案写成「260-130=130」而学生填「130元」，
 *   字符串对不上就判错，学生明明做对了。
 *
 *   两条一起改：
 *     ① 规则层放宽（数值结果集 / 单位可省 / 算式只填结果）—— 见 answer-match.ts；
 *     ② 规则仍判错时，让模型**复核**一遍。复核只用来「把错改对」，
 *        模型说错一律不采纳（宁可维持原判，也不让模型冤枉学生或放水）。
 *
 * ★ 为什么只升不降：规则判对的时候模型可能是错的（比如它没看懂学生写法），
 *   让模型有机会把「对」改成「错」等于把裁判权交给一个更不确定的东西。
 *   规则判错 → 模型说对 ⇒ 采纳（学生受益，且这正是报障场景）；
 *   规则判错 → 模型说错 ⇒ 维持（和现在一样，不会更糟）。
 */

export interface JudgeBlank {
    /** 学生填的（原样） */
    user: string;
    /** 参考答案（已按空拆好的那一段） */
    correct: string;
}

/** 单个空的作答/答案长度上限，防止把整篇题解塞进提示词。 */
const MAX_FIELD = 300;
const MAX_BLANKS = 8;

function clip(s: string, n = MAX_FIELD): string {
    const t = String(s == null ? '' : s).trim();
    return t.length > n ? t.slice(0, n) + '…' : t;
}

/**
 * 拼复核提示词。
 * ★ 用「第 n 空」编号而不是 JSON 输入：模型对编号列表的对应关系最稳，
 *   塞 JSON 进去反而容易错位。
 *
 * ★★ 2026-11-01 调参记录（这条提示词是**实测**调出来的，别凭感觉改）：
 *   第一版只写了"看意思是否一致"，实测把「3日高4日低」判成错 —— 模型在拿
 *   「标准答案写了多少」当尺子，而不是「题目问的是什么」。参考答案里顺带写的
 *   「是260元」成了扣分理由，学生明明答对了。
 *   加了第 4/5/6 条口径 + 两条 few-shot 之后才稳定。
 */
export function buildJudgePrompt(questionText: string, blanks: JudgeBlank[]): string {
    const list = blanks.slice(0, MAX_BLANKS).map((b, i) => [
        `第${i + 1}空`,
        `标准答案：${clip(b.correct)}`,
        `学生作答：${clip(b.user) || '（空着没填）'}`,
    ].join('\n')).join('\n\n');

    return `你是判卷老师。判断学生每个空的作答在**意思上**是否与标准答案一致。

判定口径（按顺序看）：
1. 只看意思对不对，不要求措辞、语序、标点、单位一致。
2. 数值题：数字对就算对；多写或少写单位都不影响（除非题目本身在考单位）。
3. 标准答案写成算式时（260-130=130），学生只填**结果**（130元）算对；填算式左边的中间量（260）算错。
4. 标准答案里超出题目所问的补充内容（顺带写的数值、解释），学生没写**不算错**。依据是「题目问什么」，不是「标准答案写了多少」。
5. 学生答得比标准答案简略，但题目问到的要点都答到了，算对。
6. 一个小问里问了多个值、却只给一个空时，学生答出其中任一个即算对。
7. 只有答非所问、数值算错、答反、或漏掉题目**明确问到**的要点，才算错。
8. 语言类（英语/语文）填空题：题干若没有给出能唯一确定答案的原文关键句、首字母、中文提示或固定搭配，标准答案就只是若干通顺词里的一个；学生填入其它语法正确、语义通顺、符合主题的词也算对。例如「I live in a ___」的 city / flat / house 都算对；「It is nice and ___」的 big / clean / good 都算对。只有题目明确给出原文线索或固定搭配时，才按标准答案判。
9. 题干写「根据课文内容」但自身没有给出对应原文，且题干情境/人物与原题不一致时，不得把标准答案当成唯一课文原词；按第 8 条宽判。
10. ★★ 标准答案本身也可能有错：若题干或标准答案里的算式不成立（例如把「2×2+6=10」说成不成立）、或前后结论矛盾（先说正确又说不正确），该空输出 false，并把 reference_error 设为 true；不要因为学生照抄了错误标准答案就判对。
11. ★★ 有序数对/点坐标必须按位置比较：P(4,2) 与 (4,2) 意思相同；但 (4,2) 与 (2,4) 是不同点，绝不能因为两个数字都出现过就判对。只写一个数（如 4）也不能代表一个坐标。
12. ★★ 标准答案用 / 或 or 列出多个可选英文短语时，学生写成完整句、或把几个候选都写进一句，只要包含其中任一个候选要点就算对，不要求逐字等于斜杠前后的短语。

参考示例（照此口径判）：
【示例一】标准答案：3日的营业额最高，是260元；4日的营业额最低，是130元。 学生作答：3日高4日低 ⇒ 对（题目只问哪天最高/最低，学生都答到了；附带金额不是题目要求的）
【示例二】标准答案：260-130=130 学生作答：260 ⇒ 错（题目问的是「多多少」，260 是算式左边的被减数，不是答案）
【示例三】题目：Hello. My name is Tom. I live in a ___. 标准答案：flat 学生作答：city ⇒ 对（题干没给原文/首字母，city 语法语义都成立）
【示例四】题目：It is nice and ___. 标准答案：big 学生作答：good ⇒ 对（都是积极形容词，未限定唯一搭配）
【示例五】题目：It is nice and ___. 标准答案：big 学生作答：zebra ⇒ 错（不是形容词，语义不通）
【示例六】标准答案：(2,4) 学生作答：P(4,2) ⇒ 错（坐标顺序不同，不是同一个点）
【示例七】标准答案：In a flat / In a city. 学生作答：Amy lives in a flat in a city. ⇒ 对（完整句包含候选地点；斜杠列的是可选/并列要点，不要求逐字照抄）

题目：
${clip(questionText, 800)}

${list}

只输出 JSON，不要任何解释、不要代码块：
{"ok":[true,false],"reference_error":false}
数组长度必须等于 ${blanks.length}，顺序与上面各空一致。`;
}

/**
 * 解析模型回包里的 `{"ok":[...]}`。
 * ★ 返回 `(boolean|null)[]`：解析不出来的位置给 null（调用方保持原判）。
 *   绝不把"没看懂"当成"错" —— 那正是冤枉学生的老毛病。
 */
export function parseJudgeResponse(text: string, n: number): (boolean | null)[] {
    const out: (boolean | null)[] = new Array(n).fill(null);
    const raw = String(text || '');
    if (!raw) return out;

    // ① 优先找 `{"ok": [...]}`（模型偶尔会套 ```json 代码块或加前后缀）
    let arr: any = null;
    const m = /"ok"\s*:\s*\[([^\]]*)\]/.exec(raw);
    if (m) {
        arr = m[1].split(',').map(s => s.trim());
    } else {
        // ② 兜底：整个回包就是个数组 [true,false]
        const m2 = /\[([^\[\]]*)\]/.exec(raw);
        if (m2) arr = m2[1].split(',').map(s => s.trim());
    }
    if (!arr) return out;

    for (let i = 0; i < Math.min(n, arr.length); i++) {
        const v = String(arr[i]).toLowerCase().replace(/["'\s]/g, '');
        if (v === 'true' || v === '1' || v === '对' || v === 'yes') out[i] = true;
        else if (v === 'false' || v === '0' || v === '错' || v === 'no') out[i] = false;
    }
    return out;
}

/** 模型是否报「标准答案本身有误」。解析不出来一律当 false，不改变旧行为。 */
export function parseJudgeReferenceError(text: string): boolean {
    const raw = String(text || '');
    return /"reference_error"\s*:\s*true/i.test(raw);
}

/**
 * 合并：规则结果 + 模型复核结果。
 * ★★ 只升不降 —— 模型说 true 才改，说 false / null 一律保留规则结论。
 * ★★ 496：发现标准答案自身有误时，禁止任何 false→true 升级；
 *   宁可维持原判，也不能让学生因为照抄坏答案被判对并回写「已掌握」。
 */
export function mergeJudge(rule: boolean[], ai: (boolean | null)[], referenceError = false): boolean[] {
    if (referenceError) return rule.slice();
    return rule.map((r, i) => (r ? true : ai[i] === true));
}

/** 哪些空真的被"改判"了（用于给前端提示"刚才那空其实是对的"）。 */
export function upgradedIndexes(before: boolean[], after: boolean[]): number[] {
    const out: number[] = [];
    for (let i = 0; i < before.length; i++) if (!before[i] && after[i]) out.push(i);
    return out;
}
