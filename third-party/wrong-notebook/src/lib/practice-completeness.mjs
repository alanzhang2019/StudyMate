/**
 * 批次 WN448：举一反三「不完整题」的唯一口径。
 * ============================================================
 * 真库反例：hl 侧把一道解答题误标「⚠️ 选项未识别完整，请对照原图核对。」，
 * 这句被原样喂给出题模型，模型照抄进变式题；同时原题没有图片 ⇒
 * requiresImage=false ⇒ 模型又不画图，学生拿到「如图…⚠ 选项未识别完整」
 * 这种既没图又没选项的残题。
 *
 * 三件事都做成纯函数，判据可直接 require：
 *   ① 喂模型前剥掉 OCR 警示 / 「第 N 小问」占位行（不写回错题本库）；
 *   ② 题干点名图却没图（或模型仍带警示）⇒ 判为不完整，重新生成一次；
 *   ③ 是否要图由**题面语义**决定，不再被「有没有原图」绑架 —— 没原图时
 *      提示词会要求模型按题干描述自己画一张内联 SVG，自动补全。
 */

/** 警示行（hl 批次359 加的，可能带 emoji 变体） */
const WARN_LINE_G = /⚠️?\s*选项未识别完整[^\n]*/g;
const WARN_TEST = /⚠️?\s*选项未识别完整/;
/** OCR 占位行：「（1）第 1 小问」这种不是真小问，留着只会诱导模型照抄 */
const PLACEHOLDER_LINE_G = /^[（(]\s*\d+\s*[)）]\s*第\s*\d+\s*小问\s*$/gm;
const PLACEHOLDER_TEST = /第\s*\d+\s*小问/;
/** 题面点名图（含「展开图 / 示意图 / 图中」） */
const FIG_REF = /(如图|下图|上图|图中|展开图|示意图|图像|图形|坐标系|统计图)/;

/** 喂模型前的题干清洗：只删噪声，不改题意；学生看到的错题本原文不动。 */
export function cleanQuestionForGeneration(v) {
  return String(v == null ? '' : v)
    .replace(WARN_LINE_G, '')
    .replace(PLACEHOLDER_LINE_G, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 一道变式题是否仍然不完整（需要重出） */
export function isIncompleteSimilarQuestion(q) {
  const t = String((q && q.questionText) || '');
  if (!t.trim()) return true;
  if (WARN_TEST.test(t) || PLACEHOLDER_TEST.test(t)) return true;
  const fig = String((q && q.figure && q.figure.content) || '').trim();
  if (q && q.requiresImage === true && !fig) return true;
  if (FIG_REF.test(t) && !fig) return true;
  return false;
}

/** 出完题后剥掉模型照抄的警示（即使它已经「勉强可用」也不该把噪声留给学生） */
export function stripIncompleteMarkers(q) {
  if (!q || typeof q !== 'object') return q;
  q.questionText = cleanQuestionForGeneration(q.questionText);
  return q;
}

/** 题面是否依赖图形 —— 与「有没有原图」无关，缺原图时更要让模型补画 */
export function needsFigureFromQuestion(v) {
  return FIG_REF.test(String(v == null ? '' : v));
}
