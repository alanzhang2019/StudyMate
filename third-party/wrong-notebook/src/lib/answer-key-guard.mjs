/**
 * 批次496：错题本生成答案键自洽闸（纯函数、零依赖、ESM）。
 *
 * 提示词只能降低模型算错的概率，挡不住它真诚地把「2×2+6=10」写成不成立，
 * 或写出「正确。……故说法不正确」这种自相矛盾的答案。坏答案一旦进 answerText，
 * 规则判卷与 AI 复核都会把它当标准，学生照抄反而被判对。
 *
 * 这里只做窄口径确定性检查：纯数字等式验算 + 明确的前后结论反转。
 * 宁可漏判，不可误伤变量题/文字题。
 */

export function normalizeAnswerText(s) {
  let t = String(s == null ? '' : s);
  t = t.replace(/[\uFF10-\uFF19]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  t = t.replace(/[\uFF0B\uFF0D\uFF0A\uFF0F\uFF05]/g, c =>
    ({ '＋': '+', '－': '-', '＊': '*', '／': '/', '％': '%' })[c] || c);
  t = t.replace(/[×✕✖]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-');
  t = t.replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/[。]/g, '.');
  return t;
}

/** 递归下降，不用 eval；只认数字与 + - * / % ( )，其余一律返回 null。 */
export function evalNumeric(expr) {
  const t = String(expr || '').replace(/\s+/g, '');
  if (!t || !/^[0-9.+\-*/%()]+$/.test(t)) return null;
  let i = 0;
  const primary = () => {
    if (t[i] === '(') {
      i++;
      const v = sum();
      if (v == null || t[i] !== ')') return null;
      i++;
      return v;
    }
    const m = /^(?:\d+\.?\d*|\.\d+)/.exec(t.slice(i));
    if (!m) return null;
    i += m[0].length;
    const v = Number(m[0]);
    return Number.isFinite(v) ? v : null;
  };
  const unary = () => {
    if (t[i] === '+' || t[i] === '-') {
      const op = t[i++];
      const v = unary();
      return v == null ? null : (op === '-' ? -v : v);
    }
    return primary();
  };
  const product = () => {
    let v = unary();
    if (v == null) return null;
    while (i < t.length && (t[i] === '*' || t[i] === '/' || t[i] === '%')) {
      const op = t[i++];
      const r = unary();
      if (r == null) return null;
      if ((op === '/' || op === '%') && r === 0) return null;
      v = op === '*' ? v * r : op === '/' ? v / r : v % r;
    }
    return v;
  };
  function sum() {
    let v = product();
    if (v == null) return null;
    while (i < t.length && (t[i] === '+' || t[i] === '-')) {
      const op = t[i++];
      const r = product();
      if (r == null) return null;
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }
  const out = sum();
  if (out == null || i !== t.length) return null;
  return Math.abs(out - Math.round(out)) < 1e-9 ? Math.round(out) : out;
}

// ★ 左侧必须是独立纯数字算式：`MAX-1=7`、`2(x-1)-(x+2)=6` 不许截成 `1=7`/`2=6`。
const NUM_EQ_RE = /(?<![A-Za-z0-9_()+\-*/=√^])([0-9][0-9.+\-*/()%]*)=([0-9][0-9.+\-*/()%]*)(?![A-Za-z0-9_.*\/+\-=…])/g;
const ASSERT_TRUE = /^(成立|正确|对)$/;
const ASSERT_FALSE = /^(不成立|不正确|不对)$/;

function scanArithmeticClaims(text) {
  const reasons = [];
  const s = normalizeAnswerText(text);
  NUM_EQ_RE.lastIndex = 0;
  let m;
  while ((m = NUM_EQ_RE.exec(s)) !== null) {
    const tail = s.slice(m.index + m[0].length, m.index + m[0].length + 12);
    const vm = /^\s*(不成立|不正确|不对|成立|正确|对)/.exec(tail);
    const verdict = vm ? vm[1] : '';
    const left = evalNumeric(m[1]);
    const right = evalNumeric(m[2]);
    if (left == null || right == null) continue;
    const equal = Math.abs(left - right) < 1e-9;
    if (ASSERT_TRUE.test(verdict) && !equal) reasons.push(`算式 ${m[0]} 不成立，却写成「${verdict}」`);
    else if (ASSERT_FALSE.test(verdict) && equal) reasons.push(`算式 ${m[0]} 成立，却写成「${verdict}」`);
    else if (!verdict && !equal) reasons.push(`答案键里出现不成立的等式 ${m[0]}`);
  }
  return reasons;
}

function verdictSegments(text) {
  const raw = String(text || '');
  const parts = raw.split(/(?:^|[\n；;])\s*(?:[（(]\d+[）).]|第\s*\d+\s*[空小问])[:：]?\s*/).map(s => s.trim()).filter(Boolean);
  const marked = /[（(]\d+[）).]|第\s*\d+\s*[空小问]/.test(raw);
  return marked && parts.length ? parts : [raw];
}

function scanVerdictContradiction(text) {
  for (const part of verdictSegments(text)) {
    const s = part.replace(/\s+/g, '');
    if (/^(正确|对|是的|同意)[。！!，,；;][\s\S]{0,220}?(?:故|所以|因此)[^。；;\n]{0,24}?(?:说法|想法|判断|结论)?(?:不正确|不对|错误|不同意|不成立)/.test(s)) {
      return ['答案键先说「正确」，后面又用「故/所以/因此」判「不正确」'];
    }
    if (/^(不正确|不对|错误|不同意)[。！!，,；;][\s\S]{0,220}?(?:故|所以|因此)[^。；;\n]{0,24}?(?:说法|想法|判断|结论)?(?<![不没非])(?:正确|对|同意|成立)/.test(s)) {
      return ['答案键先说「不正确」，后面又用「故/所以/因此」判「正确」'];
    }
  }
  return [];
}

export function checkAnswerKey(input) {
  const answer = String((input && input.answer) || '');
  const reasons = [];
  for (const r of scanArithmeticClaims(answer)) if (!reasons.includes(r)) reasons.push(r);
  for (const r of scanVerdictContradiction(answer)) if (!reasons.includes(r)) reasons.push(r);
  return { ok: reasons.length === 0, reasons };
}

export function hasReferenceError(text) {
  return !checkAnswerKey({ answer: text }).ok;
}
