'use strict';
/**
 * 批次498：学科下的「卷子目录」纯函数。
 *
 * 拍整张卷子进来的错题带 paperScanId，卷子标题在 PaperScan.title。
 * 目录按 paperScanId 归集（不是按数字/题干猜），单题录入的错题落到「单题录入」。
 * 零依赖，判据可以直接 import 验证，不依赖数据库和 Next.js。
 */

/** 非拍卷错题的统一分组键。前端约定这个值时向接口传 paperScanId=__ungrouped__。 */
export const UNGROUPED_PAPER_KEY = '__ungrouped__';

/** 一条错题属于哪个目录：拍卷题=扫描 id，其它=单题录入。 */
export function paperKeyOf(item) {
  const id = item && typeof item.paperScanId === 'string' ? item.paperScanId.trim() : '';
  return id || UNGROUPED_PAPER_KEY;
}

/** 卷子显示名：优先 AI 识别出的卷面标题；没有标题时用建档日期兜底，绝不显示空白目录。 */
export function paperTitleOf(scan) {
  const raw = scan && typeof scan.title === 'string' ? scan.title.trim() : '';
  if (raw) return raw.slice(0, 80);
  const t = scan && scan.createdAt ? new Date(scan.createdAt) : null;
  const stamp = t && !Number.isNaN(t.getTime()) ? `${t.getMonth() + 1}/${t.getDate()}` : '';
  return stamp ? `未命名卷子（${stamp}）` : '未命名卷子';
}

/**
 * 生成目录数据。scans 由调用方按创建时间倒序排好；counts 是 paperScanId -> 条目数。
 * 最后一项永远是「单题录入」，避免老数据/拍照单题突然从目录里消失。
 */
export function buildPaperDirectory(scans, counts, ungroupedCount) {
  const groups = [];
  for (const s of Array.isArray(scans) ? scans : []) {
    const id = s && s.id ? String(s.id) : '';
    if (!id) continue;
    groups.push({
      key: id,
      id,
      title: paperTitleOf(s),
      count: Number(counts && counts[id]) || 0,
    });
  }
  groups.push({
    key: UNGROUPED_PAPER_KEY,
    id: UNGROUPED_PAPER_KEY,
    title: '单题录入',
    count: Number(ungroupedCount) || 0,
  });
  return groups;
}

/** 列表筛选：all 不过滤；__ungrouped__ 只要非拍卷题； otherwise 精确匹配扫描 id。 */
export function matchesPaperFilter(item, filter) {
  if (!filter || filter === 'all') return true;
  return paperKeyOf(item) === filter;
}
