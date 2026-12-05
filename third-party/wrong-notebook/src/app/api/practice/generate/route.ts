import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authOptions } from "@/lib/auth";
import { getServerSession } from "next-auth";
import { getAIService } from "@/lib/ai";
import { notFound, internalError, unauthorized } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { parseOriginalImages } from "@/lib/original-images.mjs";
import { cleanQuestionForGeneration, isIncompleteSimilarQuestion, stripIncompleteMarkers, needsFigureFromQuestion } from "@/lib/practice-completeness.mjs";
import { textOnlyFallbackInstruction, isUnusableAfterTextFallback } from "@/lib/practice-figure-guard.mjs";
import { checkAnswerKey } from "@/lib/answer-key-guard.mjs";
import { slotKey, takeSlot, putSlot, hasSlot } from "@/lib/practice-slots";

const logger = createLogger('api:practice:generate');

// ★ 原题图片随请求喂给模型的上限（2026-10-19）。
//   错题原始图是手机拍的整页，动辄 2~5MB base64；网关/模型大多有 10MB 级上限，
//   超了会直接 413 或超时。这里只放行 6MB 以内的，更大的就当"没有图"，
//   退回纯文字生成 —— 有图更好，但**不能因为图太大导致举一反三整个失败**。
const MAX_IMAGE_BASE64_CHARS = 6 * 1024 * 1024;

const VALID_SUBJECTS = ["数学", "物理", "化学", "生物", "英语", "语文", "历史", "地理", "政治", "其他"] as const;

interface GenCtx {
    questionText: string;
    tags: string[];
    language: 'zh' | 'en';
    difficulty: 'easy' | 'medium' | 'hard' | 'harder';
    gradeSemester: string | null;
    subjectName: string;
    usableImage: boolean;
    rawImage: string;
    requiresImage: boolean;
    itemId: string;
}

/** 真正的一次出题。抽出来是为了让「预生成」和「现生成」走同一条路径。 */
async function generateOne(c: GenCtx) {
    const aiService = getAIService();
    // ★ WN448：喂模型前先剥掉「⚠️ 选项未识别完整」「（1）第 1 小问」这类 OCR 噪声，
    //   否则模型会照抄进变式题；错题本里存的原文不动，只改这一次出题的输入。
    const cleanText = cleanQuestionForGeneration(c.questionText);
    let similarQuestion: any = null;
    // ★ WN475：线上实测仍有约 1/5 的变式题整段漏掉 <figure>（题面写着「如图」，学生做不了）。
    //   原来最多重出 2 次不够，这里提到 4 次；WN493 起仍不合格不再放行残题，走纯文字兜底或报错重试。
    for (let attempt = 0; attempt < 4; attempt++) {
        similarQuestion = await aiService.generateSimilarQuestion(
            cleanText,
            c.tags,
            c.language,
            c.difficulty,
            c.gradeSemester,
            { imageBase64: c.usableImage ? c.rawImage : undefined, requiresImage: c.requiresImage }
        );
        // ★ WN448：题干点名图却没图（或仍带警示）⇒ 重出。
        // ★★ 496：答案键算错/前后矛盾也重出 —— 提示词只能降概率，这里才是硬闸。
        const keyCheck = checkAnswerKey({ answer: similarQuestion?.answerText });
        if (!isIncompleteSimilarQuestion(similarQuestion) && keyCheck.ok) break;
        logger.info({ itemId: c.itemId, attempt: attempt + 1, answerKeyIssue: !keyCheck.ok }, 'Bad similar question, regenerating');
    }
    // ★ WN493：4 次带图重出仍不合格，绝不能把「如图却没图」的残题放行。
    //   最后改走纯文字题：题目自己把图上条件写全，学生不需要图也能做。
    //   连纯文字改写都失败 ⇒ 直接报错让前端重试，不再把残题交给学生。
    if (isIncompleteSimilarQuestion(similarQuestion)) {
        logger.info({ itemId: c.itemId }, 'Figure generation failed, falling back to text-only question');
        similarQuestion = await aiService.generateSimilarQuestion(
            cleanText + '\n\n' + textOnlyFallbackInstruction(),
            c.tags,
            c.language,
            c.difficulty,
            c.gradeSemester,
            { imageBase64: undefined, requiresImage: false }
        );
        if (isUnusableAfterTextFallback(similarQuestion)) {
            const e: any = new Error('这次没能生成可用配图，也没能改写成不依赖图形的纯文字题，请重试');
            e.code = 'NO_FIGURE';
            throw e;
        }
    }
    // 纯文字兜底后仍不许带坏答案：宁可让学生重试，也不把错答案当标准答案。
    const finalKeyCheck = checkAnswerKey({ answer: similarQuestion?.answerText });
    if (!finalKeyCheck.ok) {
        const e: any = new Error('这次生成的参考答案自相矛盾或算式不成立，已重出，请再试一次');
        e.code = 'BAD_ANSWER_KEY';
        e.reasons = finalKeyCheck.reasons;
        throw e;
    }
    stripIncompleteMarkers(similarQuestion);

    similarQuestion.subject = VALID_SUBJECTS.includes(c.subjectName as any)
        ? c.subjectName as typeof VALID_SUBJECTS[number]
        : "其他";

    logger.info({
        itemId: c.itemId,
        hasFigure: !!similarQuestion.figure,
        figureChars: similarQuestion.figure?.content?.length || 0
    }, 'Similar question generated');

    return similarQuestion;
}

export async function POST(req: Request) {
    const session = await getServerSession(authOptions);

    if (!session?.user) {
        return unauthorized("Authentication required");
    }

    try {
        const { errorItemId, language, difficulty, prefetch } = await req.json();

        const errorItemWithSubject = await prisma.errorItem.findUnique({
            where: { id: errorItemId },
            include: { subject: true }
        });

        if (!errorItemWithSubject) {
            return notFound("Item not found");
        }

        let tags: string[] = [];
        try {
            tags = JSON.parse(errorItemWithSubject.knowledgePoints || "[]");
        } catch (e) {
            tags = [];
        }

        // ★ 2026-10-19（user 报障「举一反三的题目并没有图片」）：
        //   原来只把 questionText 交给模型，原题图压根没传 ⇒ 几何题/图表题的变式题
        //   只有几行文字，学生根本做不了。这里把原始图带上（originalImageUrl 本来就是
        //   data URI，不用再读盘），并告诉模型"这道原题是要看图的"。
        // ★ 批次 WN440：多页题存 JSON 数组，变式题沿用第 1 页（旧单图数据逐字不变）。
        const rawImage = parseOriginalImages(errorItemWithSubject.originalImageUrl || "")[0] || "";
        const usableImage = /^data:image\//i.test(rawImage) && rawImage.length <= MAX_IMAGE_BASE64_CHARS;
        if (rawImage && !usableImage) {
            logger.info({
                itemId: errorItemId,
                imageChars: rawImage.length,
                tooLarge: rawImage.length > MAX_IMAGE_BASE64_CHARS
            }, 'Original image skipped for similar question');
        }
        // ★ 是否"必须配图"的判据：只看题面语义，**不再被有没有原图绑架**（WN448）。
        //   老口径 `usableImage && looksLikeFigure` 的漏洞：错题本身没存原图（大量文字录入题
        //   就是这样），题面又写着「如图是正方体展开图」⇒ requiresImage=false ⇒ 提示词明令
        //   「不要画图」⇒ 变式题只有文字、学生做不了。现在只要题面点名图就让模型按描述
        //   自己画一张内联 SVG 补全；仍按学科收窄，纯文字的英语/语文题不会被硬塞插图。
        const subjectNameForFigure = errorItemWithSubject.subject?.name || "";
        const figureSubjects = new Set(["数学", "物理", "化学", "生物"]);
        const requiresImage = figureSubjects.has(subjectNameForFigure)
            && needsFigureFromQuestion(errorItemWithSubject.questionText || "");

        const lang: 'zh' | 'en' = language === 'en' ? 'en' : 'zh';
        const diff: 'easy' | 'medium' | 'hard' | 'harder' =
            (['easy', 'medium', 'hard', 'harder'].includes(difficulty) ? difficulty : 'medium');

        const ctx: GenCtx = {
            questionText: errorItemWithSubject.questionText || "",
            tags,
            language: lang,
            difficulty: diff,
            gradeSemester: errorItemWithSubject.gradeSemester || null,
            subjectName: errorItemWithSubject.subject?.name || "其他",
            usableImage,
            rawImage,
            requiresImage,
            itemId: errorItemId,
        };

        const key = slotKey(errorItemId, diff, lang);

        // ---- 预生成：只备货，不回题 ----
        // ★ 前端在「交卷」后调用，利用学生看解析的那几秒把下一道题做出来。
        if (prefetch) {
            if (!hasSlot(key)) {
                putSlot(key, generateOne(ctx));
                logger.info({ itemId: errorItemId, diff, lang }, 'Prefetching next similar question');
            }
            return NextResponse.json({ ok: true, prefetching: true });
        }

        // ---- 正常取题：有预生成的就直接给 ----
        const ready = await takeSlot(key);
        if (ready) {
            logger.info({ itemId: errorItemId, diff, lang }, 'Served prefetched similar question');
            return NextResponse.json(ready);
        }

        const similarQuestion = await generateOne(ctx);
        return NextResponse.json(similarQuestion);
    } catch (error) {
        logger.error({ error }, 'Error generating practice');
        const errorMessage = error instanceof Error ? error.message : "Failed to generate practice question";
        return internalError(errorMessage);
    }
}
