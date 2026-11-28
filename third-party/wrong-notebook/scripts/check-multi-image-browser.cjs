'use strict';
/**
 * 批次 WN440 真浏览器判据：线上错题本页面 + 真文件选择 + 真裁剪器。
 * AI 与保存接口用请求拦截（判据不花钱、不污染真库），但页面 JS / React 流程全是真的。
 *
 *   NODE_PATH=<managed-node-modules> node scripts/check-multi-image-browser.cjs
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = process.env.WN_BASE || 'https://aijiangti.cn/wrong-notebook';
const FIXTURE = path.join(__dirname, '..', 'e2e', 'fixtures', 'math_test.png');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wn440-'));
const PAGE2 = path.join(TMP, 'page-2.png');
fs.copyFileSync(FIXTURE, PAGE2);

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
    if (cond) { pass++; console.log(`  ✓ ${name}`); }
    else { fail++; console.log(`  ✗ ${name}${extra === undefined ? '' : ' → ' + JSON.stringify(extra)}`); }
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function waitFor(pred, label, ms = 12000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        if (await pred()) return true;
        await sleep(120);
    }
    console.log('  (等待超时: ' + label + ')');
    return false;
}
function loadPuppeteer() {
    try { return require('puppeteer'); }
    catch (e) { return require(process.env.PUPPETEER_PATH || 'puppeteer'); }
}

(async () => {
    const puppeteer = loadPuppeteer();
    const browser = await puppeteer.launch({
        headless: 'new',
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--ignore-certificate-errors'],
    });
    const calls = { analyze: [], save: [] };
    try {
        const page = await browser.newPage();
        await page.setViewport({ width: 1280, height: 900 });

        // 中间件在服务端就把未登录用户弹去 /login，光在客户端伪造 session 没用。
        // 用线上已有的测试管理员真登录一次（只建会话，不写题）；真正会花钱/落库的
        // analyze 与 error-items 在下面拦截，判据不污染数据。
        await page.goto(BASE + '/login', { waitUntil: 'networkidle2', timeout: 60000 });
        const loginInputs = await page.$$('input[type="email"], input[type="password"]');
        if (loginInputs.length < 2) throw new Error('登录页没有邮箱/密码输入框');
        await loginInputs[0].type(process.env.WN_TEST_EMAIL || 'admin@localhost');
        await loginInputs[1].type(process.env.WN_TEST_PASSWORD || '123456');
        await page.evaluate(() => {
            const btn = Array.from(document.querySelectorAll('button')).find(b => /登录|Login/.test(b.innerText || ''));
            if (btn) btn.click();
        });
        await waitFor(async () => !page.url().includes('/login'), '真登录完成', 20000);

        await page.setRequestInterception(true);
        page.on('request', (req) => {
            const url = req.url();
            const method = req.method();
            const respond = (status, body) => req.respond({
                status, contentType: 'application/json',
                headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body),
            });
            if (url.includes('/api/notebooks/nb440')) return respond(200, { id: 'nb440', name: '数学' });
            if (url.includes('/api/notebooks')) return respond(200, [{ id: 'nb440', name: '数学' }]);
            if (url.includes('/api/settings')) return respond(200, { timeouts: { analyze: 300000 } });
            if (url.includes('/api/analyze') && method === 'POST') {
                try { calls.analyze.push(JSON.parse(req.postData() || '{}')); } catch (e) { calls.analyze.push({ parseError: true }); }
                return respond(200, {
                    questionText: '跨页题：1+1=?', answerText: '2', analysis: '两页合成一道题',
                    knowledgePoints: ['加法'], subject: '数学', requiresImage: false,
                });
            }
            if (url.includes('/api/error-items') && method === 'POST') {
                try { calls.save.push(JSON.parse(req.postData() || '{}')); } catch (e) { calls.save.push({ parseError: true }); }
                return respond(201, { id: 'wn440-item' });
            }
            return req.continue();
        });

        await page.goto(BASE + '/notebooks/nb440/add', { waitUntil: 'networkidle2', timeout: 60000 });
        const bodyText = () => page.evaluate(() => document.body.innerText);
        ok('B0 上传页显示「可一次选多页」提示', (await bodyText()).includes('可一次选多页'));

        const input = await page.waitForSelector('input[type="file"]', { timeout: 20000 });
        ok('B1 文件输入框带 multiple', await page.evaluate(el => el.multiple === true, input));

        await input.uploadFile(FIXTURE, PAGE2);
        ok('B2 选择两页后显示页码 1 / 2', await waitFor(async () => (await bodyText()).includes('1 / 2'), '第一页裁剪'));

        const clickByText = async (pattern) => page.evaluate((src) => {
            const re = new RegExp(src);
            const btn = Array.from(document.querySelectorAll('button')).find(b => re.test(b.innerText || ''));
            if (!btn) return false;
            btn.click();
            return true;
        }, pattern);

        ok('B3 第一页确认后进入第二页裁剪',
            (await clickByText('确认|Confirm'))
            && await waitFor(async () => (await bodyText()).includes('2 / 2'), '第二页裁剪'));
        ok('B4 第二页确认后只调用一次识别接口',
            (await clickByText('确认|Confirm'))
            && await waitFor(() => calls.analyze.length === 1, 'AI 请求'));
        const a = calls.analyze[0] || {};
        ok('B5 ★ 一次请求带两页，且页序保留',
            Array.isArray(a.imageBase64s) && a.imageBase64s.length === 2
            && /^data:image\//.test(a.imageBase64s[0]) && /^data:image\//.test(a.imageBase64s[1]));
        ok('B6 第一张仍走旧字段 imageBase64（老服务端不炸）',
            typeof a.imageBase64 === 'string' && a.imageBase64.length > 100);

        ok('B7 识别结果进入校对页', await waitFor(async () => (await bodyText()).includes('校对'), '校对页'));
        ok('B8 点保存后拿到请求体',
            (await clickByText('保存|Save')) && await waitFor(() => calls.save.length === 1, '保存请求'));
        const raw = calls.save[0]?.originalImageUrl;
        let saved;
        try { saved = JSON.parse(raw); } catch (e) { saved = null; }
        ok('B9 ★ 多页以 JSON 数组入库（不是只存第一页）',
            Array.isArray(saved) && saved.length === 2 && saved.every(s => /^data:image\//.test(s)), saved);
    } finally {
        await browser.close();
    }
    console.log(`\n浏览器判据：通过 ${pass} 项，失败 ${fail} 项`);
    process.exit(fail === 0 ? 0 : 1);
})().catch((e) => {
    console.error(e);
    console.log(`\n浏览器判据异常：通过 ${pass} 项，失败 ${fail + 1} 项`);
    process.exit(1);
});
