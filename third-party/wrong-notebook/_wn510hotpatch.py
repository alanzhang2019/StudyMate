from pathlib import Path

ROOT = Path(r'D:/AItrade/ai-math-mistake-machine/third-party/wrong-notebook')
NL = chr(10)


def patch(path, pairs):
    data = (ROOT / path).read_text(encoding='utf-8')
    for old, new, count in pairs:
        hit = data.count(old)
        if hit != count:
            raise SystemExit(f'{path}: anchor hit {hit}, expected {count}: {old[:90]!r}')
        data = data.replace(old, new)
    out = ROOT / path.replace('.js', '.wn510.js')
    out.write_text(data, encoding='utf-8')
    print(path, '->', out.name, len(data))


def helper(norm):
    return (
        'function __wn510EnglishAlt(user,correct){'
        'let raw=String(correct==null?"":correct);'
        'if(!/[A-Za-z]{2}/.test(raw))return!1;'
        'if(!/[／/]/.test(raw)&&!/\\bor\\b/i.test(raw)&&!/或者/.test(raw))return!1;'
        'let parts=raw.split(/\\s*(?:[／/]|\\bor\\b|或者)\\s*/i).map(p=>p.trim()).filter(Boolean);'
        'if(parts.length<2)return!1;'
        f'let nu={norm}(user);'
        'if(!nu||!/[a-z]{2}/.test(nu))return!1;'
        'return parts.some(p=>{'
        'if(!/[A-Za-z]{2}/.test(p)||/\\d/.test(p))return!1;'
        f'let alt={norm}(p);'
        'return alt.length>=5&&(nu===alt||nu.includes(alt))'
        '})}'
    )


# SSR 编译块：matchOne = y(a,b)，normalizeAnswer = u
patch('_tmp_practice_ssr.js', [
    (
        'function y(a,b){let c=u(a),d=u(b);if(!c)return!1;if(c===d)return!0;',
        helper('u') + 'function y(a,b){let c=u(a),d=u(b);if(!c)return!1;if(c===d)return!0;if(__wn510EnglishAlt(a,b))return!0;',
        1,
    ),
])

# 客户端编译块：matchOne = C(e,t)，normalizeAnswer = v
patch('_tmp_practice_client.js', [
    (
        'function C(e,t){let r=v(e),n=v(t);if(!r)return!1;if(r===n)return!0;',
        helper('v') + 'function C(e,t){let r=v(e),n=v(t);if(!r)return!1;if(r===n)return!0;if(__wn510EnglishAlt(e,t))return!0;',
        1,
    ),
])

# AI 复核提示词编译块
rule11 = '11. ★★ 有序数对/点坐标必须按位置比较：P(4,2) 与 (4,2) 意思相同；但 (4,2) 与 (2,4) 是不同点，绝不能因为两个数字都出现过就判对。'
rule12 = '12. ★★ 标准答案用 / 或 or 列出多个可选英文短语时，学生写成完整句、或把几个候选都写进一句，只要包含其中任一个候选要点就算对，不要求逐字等于斜杠前后的短语。'
example6 = '【示例六】标准答案：(2,4) 学生作答：P(4,2) ⇒ 错（坐标顺序不同，不是同一个点）'
example7 = '【示例七】标准答案：In a flat / In a city. 学生作答：Amy lives in a flat in a city. ⇒ 对（完整句包含候选地点；斜杠列的是可选/并列要点，不要求逐字照抄）'
patch('_tmp_judge_chunk.js', [
    (
        rule11 + NL + NL + '参考示例（照此口径判）：',
        rule11 + NL + rule12 + NL + NL + '参考示例（照此口径判）：',
        1,
    ),
    (
        example6 + NL + NL + '题目：',
        example6 + NL + example7 + NL + NL + '题目：',
        1,
    ),
    (
        'if(globalThis.__wnAnswerKeyGuard496(r)||a.some(e=>globalThis.__wnAnswerKeyGuard496(e.correct)))',
        'if(!globalThis.__wnAnswerKeyGuard496(r)||a.some(e=>!globalThis.__wnAnswerKeyGuard496(e.correct)))',
        1,
    ),
])
