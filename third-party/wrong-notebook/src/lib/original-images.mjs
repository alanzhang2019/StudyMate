/**
 * 「一道题不止一页」的纯规则层（批次 WN440）。
 *
 * 为什么单独抽 .mjs：
 *   ① 前端（上传页 / 详情页 / 打印页）和脚本判据必须共用同一套解析口径，
 *      否则「存进去是 2 页、详情页只显示 1 页」这种半截功能很难被发现；
 *   ② 历史数据必须逐字兼容：单页一直存的是 data URL 字符串，
 *      多页才存 JSON 数组字符串。旧错题一张都不迁、不改。
 */
export const MAX_PAGES = 6;

/** 把历史单图字符串 / 新 JSON 数组都读成图片数组。 */
export function parseOriginalImages(raw) {
    if (typeof raw !== 'string') return [];
    const s = raw.trim();
    if (!s) return [];
    if (s.startsWith('[')) {
        try {
            const arr = JSON.parse(s);
            if (Array.isArray(arr)) {
                return arr.filter(x => typeof x === 'string' && x.trim()).slice(0, MAX_PAGES);
            }
        } catch (e) {
            // 老数据里真出现以 '[' 开头的奇怪字符串时按单图处理，绝不丢题。
        }
    }
    return [s];
}

/** 单页仍写回原来的字符串；只有 >1 页才写 JSON 数组（老记录零影响）。 */
export function serializeOriginalImages(images) {
    const list = (Array.isArray(images) ? images : [images])
        .filter(x => typeof x === 'string' && x.trim())
        .slice(0, MAX_PAGES);
    if (list.length > 1) return JSON.stringify(list);
    return list[0] || '';
}

/**
 * 把 /api/analyze 收到的图片（Data URL 或裸 base64）统一成 provider 要的形状。
 * 第一张走老参数，其余走 additionalImages；没有数组时与改之前逐字等价。
 */
export function normalizeAnalyzeImages(list, fallback) {
    const raw = Array.isArray(list) && list.length ? list : (fallback ? [fallback] : []);
    return raw.slice(0, MAX_PAGES).map((item) => {
        if (typeof item === 'string') {
            const m = item.match(/^data:([^;]+);base64,(.+)$/);
            return { mimeType: m ? m[1] : '', base64: m ? m[2] : item };
        }
        const b64 = String((item && item.base64) || '');
        const m = b64.match(/^data:([^;]+);base64,(.+)$/);
        return {
            mimeType: String((item && item.mimeType) || (m ? m[1] : '')),
            base64: m ? m[2] : b64,
        };
    }).filter(x => !!x.base64);
}
