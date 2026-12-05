/**
 * 有序数对 / 点坐标判分护栏（批次497）
 *
 * 背景：学生答 P(4,2)，参考答案 (2,4)，旧规则抽数字得到 [4,2] 与 [2,4]，
 * “学生数字都在答案里出现过”成立 ⇒ 判对。坐标是有序对象，不能按集合比。
 *
 * 口径：
 * - 两边都像有序数对时，按 x、y 位置逐一比较；P(4,2) 与 (4,2) 等价。
 * - 只有一边像有序数对时，不再走通用数字宽松匹配（防止只写一个数被放水）。
 * - 两边都不像数对时返回 null，交给原有规则处理，避免误伤普通数值题。
 */

const NUM = '-?(?:\\d+(?:\\.\\d+)?|\\d+/\\d+)';
const PAIR_RE = new RegExp('^(?:点)?[a-z]?\\(?\\s*(' + NUM + ')\\s*,\\s*(' + NUM + ')\\s*\\)?$', 'i');

function normalize(input) {
    let s = String(input == null ? '' : input);
    s = s
        .replace(/（/g, '(').replace(/）/g, ')')
        .replace(/，/g, ',').replace(/；/g, ';').replace(/：/g, ':')
        .replace(/．/g, '.').replace(/。/g, '.')
        .replace(/＝/g, '=').replace(/－/g, '-')
        .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
        .replace(/\$/g, '')
        .replace(/\\\(/g, '').replace(/\\\)/g, '');
    s = s.replace(/\s+/g, '').toLowerCase();
    s = s.replace(/^\(\d{1,2}\)[.:、]?/, '');
    s = s.replace(/^\d{1,2}[.、．](?=$)/, '');
    s = s.replace(/[;,.]+$/, '');
    return s.trim();
}

function toNumber(token) {
    const t = String(token || '');
    if (/^-?\d+(?:\.\d+)?$/.test(t)) return Number(t);
    const f = /^(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/.exec(t);
    if (!f) return null;
    const d = Number(f[2]);
    if (!d) return null;
    return Number(f[1]) / d;
}

/**
 * 解析有序数对；不是有序数对返回 null。
 * @param {string} input
 * @returns {{x: number, y: number} | null}
 */
export function parseOrderedPair(input) {
    const s = normalize(input);
    const m = PAIR_RE.exec(s);
    if (!m) return null;
    const x = toNumber(m[1]);
    const y = toNumber(m[2]);
    if (x == null || y == null || !isFinite(x) || !isFinite(y)) return null;
    return { x, y };
}

/**
 * 有序数对比较。
 * @returns {boolean|null} true/false = 可按数对判；null = 不是数对，调用方走旧逻辑。
 */
export function compareOrderedPair(userInput, correct) {
    const u = parseOrderedPair(userInput);
    const c = parseOrderedPair(correct);
    if (!u && !c) return null;
    if (!u || !c) return false;
    return Math.abs(u.x - c.x) < 1e-9 && Math.abs(u.y - c.y) < 1e-9;
}

/** 确定性发现坐标顺序错误：复核模型也不许把这种空升成“对”。 */
export function hasOrderedPairMismatch(userInput, correct) {
    return compareOrderedPair(userInput, correct) === false;
}
