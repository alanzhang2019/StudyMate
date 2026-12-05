import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { repairInlineTables } from '@/lib/markdown-utils';

interface MarkdownRendererProps {
    content: string;
    className?: string;
}

/**
 * 把公式定界符与裸命令归一成 `$...$` / `$$...$$`。
 *
 * ★★ 2026-10-22 用户报障：「小老师对话过程中会出现用户看不懂的公式格式」——
 *   截图里是 `\(`、`\angle`、`\text` 这些反斜杠命令**原样印在屏上**。
 *
 * 根因：`remark-math` 只认 `$...$` / `$$...$$` 两种定界符，而模型几乎不写 `$`。
 *   hl-platform 侧（`public/js/render.js` 的 `inline()`）早就是「四种定界符都认 +
 *   裸命令兜底」，注释里写着实测依据：**158 条助手回复里 0 条用 `$`，最常用的是
 *   `\(...\)`**。错题本这条链路没跟上，于是同一句回答在两边一边正常、一边露反斜杠。
 *
 * 三步，顺序不能换：
 *   ① `\[...\]` → `$$...$$`、`\(...\)` → `$...$`（先归一到 remark-math 认的写法）
 *   ② 已有的公式**整体占位保护**，后面只洗正文
 *   ③ 正文里剩下的 `\cmd`（含紧跟的参数组）逐个包成行内公式 ——
 *      宁可排版朴素，也绝不能把命令名印给学生（hl 侧 2e 红线同一条）
 *
 * ⚠️ 必须排在任何 `\n` / 反斜杠处理**之前**：先做别的替换会把 `\(`、`\angle`
 *   这类序列打散，之后再也匹配不到。
 */
function normalizeMath(src: string): string {
    let s = String(src || '');
    if (s.indexOf('\\') < 0) return s;   // 没有反斜杠就没什么可归一

    // ① 两种「LaTeX 原生」定界符
    s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_m, c) => '$$' + c + '$$');
    s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_m, c) => '$' + c + '$');

    // ② 占位保护已有公式（`$$...$$` 与 `$...$` 都要护住）。
    //    ★★ WN495：这一步必须在环境块处理**之前**。旧实现先给 `\begin…\end`
    //    无脑套 `$$`，而原题/变式题本来就写成 `$\left\{\begin{aligned}…
    //    \end{aligned}\right.$`，结果变成 `$\left\{$$\begin…\end…$$$\right.$`
    //    —— 嵌套定界符让 remark-math 解析失败，KaTeX 按红色源码原样吐给学生
    //    （2026-12-05 截图「二元一次方程组 \left\{\begin{aligned}…」）。
    const keep: string[] = [];
    const hold = (x: string) => {
        keep.push(x);
        return '\u0000' + (keep.length - 1) + '\u0000';
    };
    s = s.replace(/\$\$[\s\S]+?\$\$|\$(?!\s)[^$\n]+?(?<!\s)\$/g, (m) => hold(m));

    // ②b 正文里剩下的裸环境块（`\begin{cases}…\end{cases}` / aligned 等）。
    //    必须**连同**紧挨着的 `\left\{` 前缀和 `\right.` / `\right\}` 后缀
    //    一起包成一个块级公式：只包 begin…end 的话，③ 会把落单的 \left、
    //    \right 各包成 `$\left$` 这种半截公式，仍然是红色源码。
    //    已带 `$` 的环境在 ② 里被占位保护，这里不会碰，KaTeX 原本就能正确渲染。
    s = s.replace(
      /(?:\\left\\?\{?\s*)?\\begin\{([a-zA-Z*]+)\}[\s\S]*?\\end\{\1\}(?:\s*\\right(?:\\?\}|\.|\|))?/g,
      (m) => hold('$$' + m + '$$')
    );

    // ③ 正文里剩下的裸命令：把「含反斜杠命令的那一整段数学片段」包成行内公式。
    //    ★ 不能只包命令本身：`\angle A = 60^\circ` 只包出 `$\angle$`，
    //      剩下 `60^` 因为 `^` 后面没东西会让 KaTeX 报错，反而露出**红色原文**
    //      —— 比不修还难看。所以命令后面要接着吃「数学尾巴」（字母数字、
    //      `^ _ = + - * / < >`、以及**后面的命令**，这样 `60^\circ` 能连成一片）。
    //    ★ 花括号里允许汉字：`\text{且}`、`\text{平方厘米}` 在这个产品里极常见，
    //      按"遇到汉字就断"会切出 `$\text{$` 这种半个环境 ⇒ KaTeX 直接报错。
    //    ★ 只认**全小写、≥2 个字母**：`\n` 这种字面换行（AI 回复里很常见）只有一个
    //      字母，包成公式就变成 `$n$`，比露反斜杠更离谱。
    const CMD = '\\\\[a-z]{2,}(?:\\{(?:[^{}]|\\{[^{}]*\\})*\\})*';
    const MATH_RUN = new RegExp(CMD + '(?:[ \\t]*[\\^_=+\\-*/<>]?[ \\t]*(?:[A-Za-z0-9.]+|' + CMD + '))*', 'g');
    s = s.replace(MATH_RUN, (m, off: number) => {
      const core = m.replace(/^[ \t]+/, '').replace(/[ \t]+$/, '');
      if (!core) return m;
      // Windows 路径（`C:\Users\zhang`）不是公式 —— 前面已经是「盘符 + 反斜杠」就原样留着
      if (/[A-Za-z]:\\[^\s]*$/.test(s.slice(0, off + (m.length - m.replace(/^[ \t]+/, '').length)))) return m;
      return hold('$' + core + '$');
    });

    return s.replace(/\u0000(\d+)\u0000/g, (_m, i) => keep[Number(i)] || '');
}

/**
 * `rehype-katex` 的选项。
 *
 * ★ 2026-10-22：它默认 `throwOnError: true` —— 模型写出一个 KaTeX 不认识的命令
 *   （`\varnothing`、`\xlongequal` 之类）时，整条消息会直接抛错、白屏，
 *   学生连前面正常的部分都看不到。改成「渲染成红色原文、其余照排」：
 *   难看但不会丢内容。`strict: 'ignore'` 同理 —— 中文标点混在公式里、
 *   用 `\\` 换行，这些在中文教材里很常见，KaTeX 默认会警告甚至报错。
 */
const KATEX_OPTS = { throwOnError: false, strict: 'ignore' as const, errorColor: '#c0392b' };

export function MarkdownRenderer({ content, className = '' }: MarkdownRendererProps) {
    // Preprocess content to ensure proper paragraph breaks and LaTeX rendering
    // Convert single line breaks to double line breaks for better readability
    // ★★ 2026-11-01：先把「被压成一行的表格」拆回多行，再走公式归一。
    //   顺序不能反 —— normalizeMath 会把公式换成占位符，虽然不影响竖线，
    //   但表格修复只插换行、更安全，放最前面代价最低。
    const processedContent = normalizeMath(repairInlineTables(content))
        // First, convert literal \n sequences to actual newlines (fix for AI responses)
        // ★ 2026-10-22：加了 `(?![a-zA-Z])` —— 原来的 `/\\n/g` 会把 `\neq`、`\notin`
        //   这类命令的 `\n` 也当成换行符切开（`\neq` → 换行 + `eq`），公式直接碎掉。
        .replace(/\\n(?![a-zA-Z])/g, '\n')
        // Preserve existing double line breaks with a unique marker
        .replace(/\n\n/g, '\n\n###PRESERVE_BREAK###\n\n')
        // Convert patterns that should be new paragraphs
        .replace(/([。！？；])\n(?!\n)/g, '$1\n\n')  // Chinese punctuation followed by single newline
        .replace(/([.!?;])\s*\n(?!\n)/g, '$1\n\n')   // English punctuation followed by single newline
        .replace(/(\d+\))\s*\n(?!\n)/g, '$1\n\n')    // Numbered items like (1), (2)
        .replace(/([\u2460-\u2473])\s*\n(?!\n)/g, '$1\n\n')  // Circled numbers ①②③
        // Fix: Remove indentation for lines starting with circled numbers or (n) to prevent code block rendering
        .replace(/\n\s+([\u2460-\u2473])/g, '\n$1')
        .replace(/\n\s+(\d+\))/g, '\n$1')
        // Fix LaTeX formulas: Ensure proper spacing around $ delimiters
        // This handles cases where $ might be directly adjacent to text
        .replace(/([^\s$])(\$[^$]+\$)([^\s$])/g, '$1 $2 $3')
        // Restore preserved double line breaks (use flexible whitespace matching)
        .replace(/\s*###PRESERVE_BREAK###\s*/g, '\n\n');

    return (
        <div className={`markdown-content overflow-x-auto min-w-0 ${className}`}>
            <ReactMarkdown
                remarkPlugins={[remarkMath, remarkGfm]}
                rehypePlugins={[[rehypeKatex, KATEX_OPTS]]}
                components={{
                    // 自定义样式
                    h1: ({ node, ...props }) => <h1 className="text-2xl font-bold mt-6 mb-4" {...props} />,
                    h2: ({ node, ...props }) => <h2 className="text-xl font-bold mt-5 mb-3" {...props} />,
                    h3: ({ node, ...props }) => <h3 className="text-lg font-bold mt-4 mb-2" {...props} />,
                    p: ({ node, ...props }) => <p className="mb-3 leading-relaxed" {...props} />,
                    ul: ({ node, ...props }) => <ul className="list-disc list-inside mb-3 space-y-1" {...props} />,
                    ol: ({ node, ...props }) => <ol className="list-decimal list-inside mb-3 space-y-1" {...props} />,
                    li: ({ node, ...props }) => <li className="ml-4" {...props} />,
                    blockquote: ({ node, ...props }) => (
                        <blockquote className="border-l-4 border-primary pl-4 italic my-4 text-muted-foreground" {...props} />
                    ),
                    code: ({ node, inline, className, children, ...props }: any) => {
                        if (inline) {
                            return <code className="bg-muted px-1.5 py-0.5 rounded text-sm font-mono text-foreground" {...props}>{children}</code>;
                        }
                        return (
                            <code className="block bg-muted p-4 rounded-lg overflow-x-auto my-3 font-mono text-sm" {...props}>
                                {children}
                            </code>
                        );
                    },
                    table: ({ node, ...props }) => (
                        <div className="overflow-x-auto my-4">
                            <table className="min-w-full border-collapse border border-border" {...props} />
                        </div>
                    ),
                    th: ({ node, ...props }) => (
                        <th className="border border-border px-4 py-2 bg-muted font-semibold text-left" {...props} />
                    ),
                    td: ({ node, ...props }) => (
                        <td className="border border-border px-4 py-2" {...props} />
                    ),
                    strong: ({ node, ...props }) => <strong className="font-bold text-foreground" {...props} />,
                    em: ({ node, ...props }) => <em className="italic" {...props} />,
                }}
            >
                {processedContent}
            </ReactMarkdown>
        </div>
    );
}
