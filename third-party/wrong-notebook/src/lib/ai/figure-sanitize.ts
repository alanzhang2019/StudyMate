/**
 * 举一反三配图的安全过滤（2026-10-19）
 *
 * 背景：user 报障「举一反三的题目并没有图片」。原题依赖图形（几何/函数图像/电路图/
 * 统计图）时，变式题只给文字学生根本做不了。修法是让模型连图一起生成，**用内联 SVG**
 * —— 可随题目一起落库、前端直渲、无外链失效与版权问题。
 *
 * ★★ 但模型输出不可信，而且这段字符串将来还会从数据库读回来重新渲染
 *    （历史数据可能来自任何入口），所以必须做**白名单过滤**，不能直接
 *    `dangerouslySetInnerHTML`。这里做第一道，前端渲染时再做一道。
 *
 * 白名单原则：
 *   - 只允许纯矢量绘图元素；`<script>` / `<foreignObject>` / `<image>` / `<use>`
 *     一律删掉（`<use href>` 能引用外部资源、`<foreignObject>` 能塞 HTML）。
 *   - 只允许安全的几何/样式属性；所有 `on*` 事件属性删掉。
 *   - `href` / `xlink:href` / `style` 里的 `url(` 一律不认（能引外部请求）。
 *   - 不允许外链图片、base64 图片、markdown 图片语法。
 *
 * 与 hl-platform 的"画图=结构化 JSON + 原生 SVG"同一条纪律：图是数据，不是位图。
 */

export interface QuestionFigure {
    type: 'svg';
    content: string;
    caption?: string;
}

/** 允许出现的 SVG 元素 */
const ALLOWED_TAGS = new Set([
    'svg', 'g', 'path', 'line', 'polyline', 'polygon', 'rect', 'circle', 'ellipse',
    'text', 'tspan', 'defs', 'marker', 'title', 'desc',
]);

/** 允许出现的属性（不含任何 on* 事件属性） */
const ALLOWED_ATTRS = new Set([
    'viewBox', 'xmlns', 'xmlns:xlink', 'id', 'class',
    'd', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry',
    'width', 'height', 'points', 'transform',
    'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap',
    'stroke-linejoin', 'opacity', 'fill-opacity', 'stroke-opacity',
    'font-size', 'font-family', 'font-weight', 'text-anchor', 'dominant-baseline',
    'marker-end', 'marker-start', 'markerWidth', 'markerHeight', 'markerUnits',
    'refX', 'refY', 'orient', 'preserveAspectRatio',
]);

/** 危险属性名（即便在白名单里也要额外挡） */
const DENY_ATTR_RE = /^(on|href$|xlink:href$)/i;

function parseAttrs(raw: string): string {
    const out: string[] = [];
    const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("[^"]*"|'[^']*')/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(raw))) {
        const name = m[1];
        const rawVal = m[2];
        const val = rawVal.slice(1, -1);

        if (DENY_ATTR_RE.test(name)) continue;
        if (!ALLOWED_ATTRS.has(name)) continue;
        // 任何 url(...) / javascript: / data: 引用都不认（能触发外部请求或脚本）
        if (/url\s*\(/i.test(val)) continue;
        if (/^\s*javascript:/i.test(val)) continue;
        if (/^\s*data:/i.test(val)) continue;

        out.push(`${name}="${val.replace(/"/g, '&quot;')}"`);
    }
    return out.length ? ' ' + out.join(' ') : '';
}

/**
 * 把模型返回的 `<figure>` 内容过滤成一个安全的 SVG 字符串。
 * 返回 null 表示"没有可用的图"（空、不是 SVG、或过滤后什么都不剩）。
 */
export function sanitizeFigure(raw: string | null | undefined): QuestionFigure | undefined {
    if (!raw) return undefined;
    const text = String(raw).trim();
    if (!text) return undefined;

    // 先把可能的 markdown 图片语法 / 外链图片整体拒掉
    if (/!\[[^\]]*\]\([^)]*\)/.test(text)) return undefined;

    const svgStart = text.indexOf('<svg');
    const svgEnd = text.lastIndexOf('</svg>');
    if (svgStart === -1 || svgEnd === -1 || svgEnd <= svgStart) return undefined;

    const svg = text.slice(svgStart, svgEnd + '</svg>'.length);

    // 整体拒掉最危险的几个构造
    if (/<script\b/i.test(svg) || /<foreignObject\b/i.test(svg) || /<image\b/i.test(svg)) return undefined;

    // 逐标签过滤：只保留白名单元素与白名单属性，其余开/闭标签一并删掉
    const filtered = svg.replace(/<\/?([a-zA-Z][-a-zA-Z0-9:]*)([^>]*)>/g, (full, tagName: string, attrs: string) => {
        const name = String(tagName);
        // 保留大小写敏感的 SVG 驼峰标签（viewBox 在属性里，标签名基本小写）
        const lower = name.toLowerCase();
        if (!ALLOWED_TAGS.has(name) && !ALLOWED_TAGS.has(lower)) return '';

        const isClose = full.startsWith('</');
        const selfClose = /\/>\s*$/.test(full);
        if (isClose) return `</${name}>`;
        const cleanAttrs = parseAttrs(attrs.replace(/\/>\s*$/, ''));
        return `<${name}${cleanAttrs}${selfClose ? ' />' : '>'}`;
    });

    if (!/<svg\b/i.test(filtered)) return undefined;

    // 必须能画东西：只有空壳 <svg></svg> 就当没有
    if (!/<(path|line|polyline|polygon|rect|circle|ellipse|text)\b/i.test(filtered)) return undefined;

    return { type: 'svg', content: withReadableDefaults(filtered), caption: '' };
}

/**
 * ★ WN474：模型偶尔省略 fill —— SVG 默认是黑色实心，于是「展开图」变成六个黑块、
 *   黑字也一起被吞掉（2026-12-02 赵芮锋真库截图）。这里只给**没写 fill** 的
 *   矩形补白底、文字补深色；模型显式给的颜色一律不动。
 */
export function withReadableDefaults(svg: string): string {
    const add = (tag: string, fill: string) => svg.replace(
        new RegExp(`<${tag}\\b(?![^>]*\\bfill\\s*=)([^>]*)>`, 'gi'),
        full => full.replace(new RegExp(`<${tag}\\b`, 'i'), `<${tag} fill="${fill}"`)
    );
    const withFill = add('text', '#111111').replace(
        /<rect\b(?![^>]*\bfill\s*=)([^>]*)>/gi,
        full => full.replace(/<rect\b/i, '<rect fill="#ffffff"')
    );
    // 同理：模型偶尔不写 stroke ⇒ 六个格子没有边框，只剩散落的字母。
    return withFill.replace(
        /<rect\b(?![^>]*\bstroke\s*=)([^>]*)>/gi,
        full => full.replace(/<rect\b/i, '<rect stroke="#333333" stroke-width="1.5"')
    );
}
