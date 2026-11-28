'use strict';
/**
 * 批次 WN440：错题本「添加错题 / 首页拍照」多页上传验收判据。
 *
 * 用户口径：「一个题目不止一页」——一次可选多张，按顺序逐页裁剪，
 *           合成一次 AI 识别；保存后详情页 / 打印页能看到全部页。
 *
 * 守的是接线，不是字面：
 *   · 上传区真 multiple、不再只取 acceptedFiles[0]；
 *   · 两处上传页都把整批图压缩后放进 imageBase64s，且用同一套保存口径；
 *   · /api/analyze 与 provider 真把额外页塞进**同一条** user message；
 *   · 单页历史数据逐字兼容（仍存 data URL 字符串，不是 JSON 数组）；
 *   · 详情页 / 打印页 / 变式题都经同一个 parseOriginalImages。
 *
 * 用法：node scripts/check-multi-image.cjs
 *       WN_ROOT=/tmp/mut node scripts/check-multi-image.cjs   # 反证用
 */
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = process.env.WN_ROOT || path.join(__dirname, '..');
const stripComments = (s) => {
    if (typeof s !== 'string') return '';
    // ★ 不能无脑 s.replace(/\/\*[\s\S]*?\*\//g,'')：upload-zone 里 accept 的
    //   "image/*" 会被当成注释开头，一路吃到 JSX 的 {/* ... */}，把后面的断言
    //   全删掉（判据自己假红）。这里只删整行注释。
    return s.replace(/\r\n/g, '\n').split('\n').map((l) => {
        const t = l.trim();
        if (t.startsWith('//') || t.startsWith('*')) return '';
        if (t.startsWith('{/*') && t.endsWith('*/}')) return '';
        return l;
    }).join('\n');
};
const read = (rel) => {
    const p = path.join(ROOT, rel);
    if (!fs.existsSync(p)) return null;
    return stripComments(fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n'));
};
const countOf = (s, sub) => (s || '').split(sub).length - 1;
const has = (s, sub) => typeof s === 'string' && s.includes(sub);

const F = {
    zone: read('src/components/upload-zone.tsx'),
    add: read('src/app/notebooks/[id]/add/page.tsx'),
    home: read('src/app/page.tsx'),
    route: read('src/app/api/analyze/route.ts'),
    provider: read('src/lib/ai/openai-provider.ts'),
    detail: read('src/app/error-items/[id]/page.tsx'),
    print: read('src/app/print-preview/page.tsx'),
    practice: read('src/app/api/practice/generate/route.ts'),
    translations: read('src/lib/translations.ts'),
    pkg: read('package.json'),
};

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
    if (cond) { pass++; console.log(`  ✓ ${name}`); }
    else { fail++; console.log(`  ✗ ${name}` + (extra === undefined ? '' : `  → ${typeof extra === 'string' ? extra : JSON.stringify(extra)}`)); }
};

console.log('\nA. 上传区真多图（不是把第 0 张喂给旧链路）');
ok('A1 dropzone multiple=true，且没有 maxFiles:1',
    /multiple:\s*true/.test(F.zone || '') && !/maxFiles:\s*1\b/.test(F.zone || ''));
ok('A2 回调拿整批 File[]，不再叫 onImageSelect(File)',
    /onImagesSelect:\s*\(files:\s*File\[\]\)/.test(F.zone || '') && !/onImageSelect:\s*\(file:\s*File\)/.test(F.zone || ''));
ok('A3 超上限截断且如实提示，不静默丢页',
    /slice\(0,\s*MAX_PAGES\)/.test(F.zone || '') && /tooManyPages/.test(F.zone || '') && /replace\('\{max\}'/.test(F.zone || ''));
ok('A4 已选页数会显示出来（学生知道自己在传第几页）',
    /selectedCount/.test(F.zone || '') && /pagesSelected/.test(F.zone || ''));

console.log('\nB. 两处上传页：逐页裁剪 → 一起识别 → 一起保存');
for (const [tag, src] of [['add', F.add], ['home', F.home]]) {
    ok(`B-${tag}① 有逐页队列与页码标签`,
        /cropQueueRef/.test(src || '') && /cropActiveRef/.test(src || '') && /pageLabel=\{cropPageLabel\}/.test(src || ''));
    ok(`B-${tag}② 裁剪完成只入队，队列空了才发起一次识别`,
        /handleCropComplete\s*=\s*async/.test(src || '') && /cropNext\(\)/.test(src || '')
        && /if \(done\.length\) handleAnalyze\(done\)/.test(src || ''));
    ok(`B-${tag}③ 整批压缩后同时发 imageBase64 与 imageBase64s`,
        /handleAnalyze\s*=\s*async\s*\(files:\s*File\[\]\)/.test(src || '')
        && /Promise\.all\(files\.map\(processImageFile\)\)/.test(src || '')
        && /imageBase64s:\s*base64Images/.test(src || ''));
    ok(`B-${tag}④ 保存走 serializeOriginalImages（单页不破坏历史）`,
        /originalImageUrl:\s*serializeOriginalImages\(currentImages\)/.test(src || ''));
    ok(`B-${tag}⑤ 文字输入路径也清成数组（没有遗留 setCurrentImage 编译红）`,
        !/setCurrentImage\(/.test(src || '') && /setCurrentImages\(\[\]\)/.test(src || ''));
}

console.log('\nC. 服务端：所有页进同一条 user message');
ok('C1 /api/analyze 归一化多页数组，并传给 provider 第七参',
    /normalizeAnalyzeImages\(imageBase64s,\s*imageBase64\)/.test(F.route || '')
    && /userGradeSemester,\s*additionalImages\)/.test(F.route || ''));
const analyzeBody = (() => {
    const s = F.provider || '';
    const i = s.indexOf('async analyzeImage(');
    const j = s.indexOf('async analyzePaperPage(', i);
    return j > i ? s.slice(i, j) : s.slice(i);
})();
ok('C2 provider 构造 imageParts（额外页是 image_url，不是另发请求）',
    /const imageParts/.test(analyzeBody) && /morePages\.map/.test(analyzeBody)
    && /type:\s*['"]image_url['"]/.test(analyzeBody));
ok('C3 提示模型「同一道题的多页，不要当多题」',
    /同一道题按顺序拍摄/.test(analyzeBody) && /不要当成多道题/.test(analyzeBody));
ok('C4 ★ 单页时不插页提示（历史请求逐字不变）',
    /\.\.\.\(morePages\.length \? \[.*pageHint.*\] : \[\]\)/s.test(analyzeBody));
ok('C5 OpenAI SDK 与 LongCat 两条路都使用 imageParts',
    countOf(analyzeBody, 'content: imageParts') >= 2);
ok('C6 关思考兜底仍走 baseParams（多页没有绕开 WNCHECK 的提速/兜底）',
    /create\(baseParams\)/.test(analyzeBody) && /enable_thinking:\s*false/.test(analyzeBody));

console.log('\nD. 存储与展示：单页零迁移，多页全可见');
ok('D1 首页/添加页都从 original-images 引入同一套口径',
    countOf((F.add || '') + (F.home || ''), 'from "@/lib/original-images.mjs"') === 2);
ok('D2 详情页用 parseOriginalImages，缩略图与大图弹层都逐页渲染',
    /parseOriginalImages\(item\?\.originalImageUrl\)/.test(F.detail || '')
    && countOf(F.detail, 'questionImages.map(') >= 2);
ok('D3 打印预览逐页渲染',
    /parseOriginalImages\(item\.originalImageUrl\)\.map/.test(F.print || ''));
ok('D4 变式题取第 1 页（旧行为不回退成 422）',
    /parseOriginalImages\(errorItemWithSubject\.originalImageUrl/.test(F.practice || ''));
ok('D5 中英文案都告诉学生可多选',
    (F.translations || '').includes('多页（最多 {max} 页）')
    && (F.translations || '').includes('Select several pages at once (max {max})'));
ok('D6 版本标记已更新', (F.pkg || '').includes('1.9.2-papergrade436-multiimg440'));

console.log('\nE. 纯函数功能判据（真跑 helper，不靠 grep）');
(async () => {
    const helper = await import(pathToFileURL(path.join(ROOT, 'src/lib/original-images.mjs')).href);
    const legacy = 'data:image/jpeg;base64,AAAA';
    const multi = JSON.stringify([legacy, 'data:image/png;base64,BBBB']);
    ok('E1 历史单图字符串原样读出', helper.parseOriginalImages(legacy).length === 1 && helper.parseOriginalImages(legacy)[0] === legacy);
    ok('E2 多页 JSON 读出两页', helper.parseOriginalImages(multi).length === 2);
    ok('E3 单页写回仍是原字符串（不加 JSON 外套）', helper.serializeOriginalImages([legacy]) === legacy);
    ok('E4 多页写回 JSON，空值被丢掉', helper.serializeOriginalImages([legacy, '', 'data:image/png;base64,BBBB']) === multi);
    ok('E5 超过 6 页被截断', helper.parseOriginalImages(JSON.stringify(Array(9).fill(legacy))).length === helper.MAX_PAGES);
    const norm = helper.normalizeAnalyzeImages([legacy, 'data:image/png;base64,BBBB'], undefined);
    ok('E6 Data URL 拆成 base64+mimeType，页序不变',
        norm.length === 2 && norm[0].mimeType === 'image/jpeg' && norm[0].base64 === 'AAAA'
        && norm[1].mimeType === 'image/png' && norm[1].base64 === 'BBBB');
    ok('E7 没有数组时回落到单页参数（老客户端逐字兼容）',
        helper.normalizeAnalyzeImages(undefined, legacy).length === 1);

    console.log(`\n通过 ${pass} 项，失败 ${fail} 项`);
    process.exit(fail === 0 ? 0 : 1);
})().catch((e) => {
    console.error(e);
    console.log(`\n通过 ${pass} 项，失败 ${fail + 1} 项`);
    process.exit(1);
});
