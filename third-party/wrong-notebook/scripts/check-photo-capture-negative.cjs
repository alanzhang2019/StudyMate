'use strict';
/**
 * 批次522 反证：把「内嵌 iframe 进度提示降成顶部轻量条」的接线拆掉，
 * 主判据必须变红；用来证明 G 段不是恒绿摆设。
 *
 * 跑法：node scripts/check-photo-capture-negative.cjs
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wn522neg-'));
// 服务器 Node 还是 fs.cpSync 出现前的版本，手写递归拷贝保持兼容。
function copyDir(from, to) {
    fs.mkdirSync(to, { recursive: true });
    for (const ent of fs.readdirSync(from, { withFileTypes: true })) {
        const a = path.join(from, ent.name), b = path.join(to, ent.name);
        if (ent.isDirectory()) copyDir(a, b);
        else fs.copyFileSync(a, b);
    }
}
copyDir(path.join(ROOT, 'src'), path.join(tmp, 'src'));

const feedbackPath = path.join(tmp, 'src/components/ui/progress-feedback.tsx');
let s = fs.readFileSync(feedbackPath, 'utf8').replace(/\r\n/g, '\n');
const anchors = [
    /    const embedded =[^\n]*\n/,
    /            embedded \? "wn-progress-overlay pointer-events-none" : "",\n/,
];
for (const re of anchors) {
    if (!re.test(s)) {
        console.error('反证变异失败：找不到锚点 ' + re);
        process.exit(2);
    }
    s = s.replace(re, '');
}
fs.writeFileSync(feedbackPath, s.replace(/\n/g, '\r\n'));

let failed = false;
try {
    const out = execFileSync(process.execPath, [path.join(ROOT, 'scripts/check-photo-capture.cjs')], {
        env: { ...process.env, WN_ROOT: tmp },
        encoding: 'utf8',
    });
    console.log(out);
    console.error('反证失败：拆掉内嵌标记后主判据竟然全绿');
    failed = true;
} catch (e) {
    const out = String(e.stdout || '');
    console.log(out);
    const mustFail = ['进度组件识别 iframe 内嵌', '内嵌时打 wn-progress-overlay 标记', '内嵌时加 pointer-events-none'];
    for (const name of mustFail) {
        if (!out.includes('✗ ' + name)) {
            console.error('反证不完整：没有看到预期失败项 ' + name);
            failed = true;
        }
    }
}
console.log('反证临时副本：' + tmp);
process.exit(failed ? 1 : 0);
