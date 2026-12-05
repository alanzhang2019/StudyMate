/**
 * WN493：变式题配图兜底的唯一口径。
 * 4 次带图重出仍不合格时，宁可改写成纯文字题，也不把「如图却没图」的残题交给学生。
 */
import { isIncompleteSimilarQuestion, needsFigureFromQuestion } from './practice-completeness.mjs';

/** 追加到出题输入里的强指令：强制改成不依赖图形的纯文字题。 */
export function textOnlyFallbackInstruction() {
  return [
    '★★ 前几次生成的题面点名了图形却没有生成可用配图，学生看不到图就无法作答。',
    '这一次必须改写成**完全不依赖图形的纯文字题**：把原本只能从图里看出的已知条件全部用文字写清楚。',
    '题面禁止出现「如图」「下图」「上图」「图中」「展开图」「示意图」「图像」「图形」「坐标系」「统计图」。',
    '题型、难度、知识点保持不变；答案与解析必须和新题完全一致。'
  ].join('');
}

/** 纯文字兜底后仍不合格：只要有指图措辞或原警示行，就不许放行。 */
export function isUnusableAfterTextFallback(q) {
  return isIncompleteSimilarQuestion(q) || needsFigureFromQuestion(q && q.questionText);
}
