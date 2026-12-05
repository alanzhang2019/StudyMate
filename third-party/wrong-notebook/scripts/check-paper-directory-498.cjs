'use strict';
/** 批次498 正证：学科下按卷子标题分级目录，拍卷错题按扫描 id 归集。 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const DIR = process.env.B498_PAPER_DIR || path.join(ROOT, 'src/lib/paper-directory.mjs');

let pass = 0, fail = 0;
function ok(name, fn) {
  try { fn(); console.log('  ✓ ' + name); pass++; }
  catch (e) { console.error('  ✗ ' + name + ' — ' + e.message); fail++; }
}

(async () => {
  const d = await import(pathToFileURL(DIR).href);
  console.log('=== 批次498 卷子目录正证 ===');

  ok('A1 拍卷题按扫描 id 归集，单题落入 __ungrouped__', () => {
    assert.strictEqual(d.paperKeyOf({ paperScanId: 'scan-A' }), 'scan-A');
    assert.strictEqual(d.paperKeyOf({ paperScanId: '  scan-B  ' }), 'scan-B');
    assert.strictEqual(d.paperKeyOf({}), d.UNGROUPED_PAPER_KEY);
    assert.strictEqual(d.paperKeyOf({ paperScanId: '' }), d.UNGROUPED_PAPER_KEY);
  });

  ok('A2 目录名优先用卷子标题，空标题用日期兜底', () => {
    assert.strictEqual(d.paperTitleOf({ title: '第四单元测评' }), '第四单元测评');
    assert.strictEqual(d.paperTitleOf({ title: '  期末卷（二）  ' }), '期末卷（二）');
    assert.strictEqual(d.paperTitleOf({ title: '   ', createdAt: '2026-12-05T10:00:00.000Z' }), '未命名卷子（12/5）');
    assert.strictEqual(d.paperTitleOf({}), '未命名卷子');
  });

  ok('A3 目录按扫描 id 生成且单题目录垫底', () => {
    const groups = d.buildPaperDirectory(
      [{ id: 'scan-A', title: '第四单元测评' }, { id: 'scan-B', title: null }],
      { 'scan-A': 3, 'scan-B': 2 },
      5
    );
    assert.strictEqual(groups.length, 3);
    assert.deepStrictEqual(groups.map(g => g.key), ['scan-A', 'scan-B', '__ungrouped__']);
    assert.strictEqual(groups[0].title, '第四单元测评');
    assert.strictEqual(groups[0].count, 3);
    assert.strictEqual(groups[2].title, '单题录入');
    assert.strictEqual(groups[2].count, 5);
  });

  ok('A4 筛选只认自己的卷子，不能把别的卷子错题带进来', () => {
    assert.strictEqual(d.matchesPaperFilter({ paperScanId: 'scan-A' }, 'all'), true);
    assert.strictEqual(d.matchesPaperFilter({ paperScanId: 'scan-A' }, 'scan-A'), true);
    assert.strictEqual(d.matchesPaperFilter({ paperScanId: 'scan-A' }, 'scan-B'), false);
    assert.strictEqual(d.matchesPaperFilter({}, '__ungrouped__'), true);
    assert.strictEqual(d.matchesPaperFilter({ paperScanId: 'scan-A' }, '__ungrouped__'), false);
  });

  const list = read('src/app/api/error-items/list/route.ts');
  ok('B1 列表接口支持 paperScanId 筛选并返回目录', () => {
    assert(list.includes('buildPaperDirectory, UNGROUPED_PAPER_KEY'));
    assert(list.includes('const paperScanId = searchParams.get("paperScanId")'));
    assert(list.includes('whereClause.paperScanId = paperScanId;'));
    assert(list.includes('whereClause.paperScanId = null;'));
    assert(list.includes('const paperGroups = buildPaperDirectory(scans, scanCounts, ungroupedCount);'));
    assert(list.includes('paperGroups,'));
    assert(list.includes('ungroupedCount,'));
    const iFilter = list.indexOf('const paperScanId = searchParams.get("paperScanId")');
    const iCount = list.indexOf('prisma.errorItem.count(');
    assert(iFilter > -1 && iCount > -1 && iFilter < iCount, '筛选必须进入 count 之前的 where');
  });

  const notebooks = read('src/app/api/notebooks/route.ts');
  ok('B2 学科接口给每个本子挂卷子目录', () => {
    assert(notebooks.includes('buildPaperDirectory'));
    assert(notebooks.includes('const withDirectories = notebooks.map((nb) => ({'));
    assert(notebooks.includes('scans.filter((s) => s.subjectId === nb.id)'));
    assert(notebooks.includes('paperGroups: buildPaperDirectory('));
    assert(notebooks.includes('NextResponse.json(withDirectories)'));
  });

  const errorList = read('src/components/error-list.tsx');
  ok('B3 错题列表渲染卷子目录并按选择请求', () => {
    assert(errorList.includes('const [paperGroups, setPaperGroups] = useState<PaperGroup[]>([]);'));
    assert(errorList.includes('const [paperFilter, setPaperFilter] = useState("all");'));
    assert(errorList.includes('new URLSearchParams(window.location.search).get("paper")'));
    assert.strictEqual((errorList.match(/params\.append\("paperScanId", paperFilter\);/g) || []).length, 2);
    assert(errorList.includes('setPaperGroups(response.paperGroups || []);'));
    assert(errorList.includes('t.notebook?.paperDirectory'));
    assert(errorList.includes('{g.title} {g.count}'));
  });

  const notebooksPage = read('src/app/notebooks/page.tsx');
  ok('B4 学科卡片下面显示卷子二级目录', () => {
    assert(notebooksPage.includes('const folders = (notebook.paperGroups || []).filter'));
    assert(notebooksPage.includes('`/notebooks/${notebook.id}?paper=${encodeURIComponent(g.key)}`'));
    assert(notebooksPage.includes('{g.title}'));
    assert(notebooksPage.includes('{g.count}'));
  });

  const tr = read('src/lib/translations.ts');
  ok('B5 中英两份文案齐备', () => {
    assert.strictEqual((tr.match(/paperDirectory:/g) || []).length, 2);
    assert.strictEqual((tr.match(/paperFolders:/g) || []).length, 2);
    assert(tr.includes('paperDirectory: "卷子目录"'));
    assert(tr.includes('paperDirectory: "Paper folders"'));
  });

  ok('B6 版本标记已追加', () => {
    assert(read('package.json').includes('-paperdir498'));
  });

  console.log(`正证：${pass}/${pass + fail}`);
  process.exit(fail ? 1 : 0);
})();
