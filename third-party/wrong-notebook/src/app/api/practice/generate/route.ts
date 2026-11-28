import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authOptions } from "@/lib/auth";
import { getServerSession } from "next-auth";
import { getAIService } from "@/lib/ai";
import { notFound, internalError, unauthorized } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { parseOriginalImages } from "@/lib/original-images.mjs";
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
    const similarQuestion = await aiService.generateSimilarQuestion(
        c.questionText,
        c.tags,
        c.language,
        c.difficulty,
        c.gradeSemester,
        { imageBase64: c.usableImage ? c.rawImage : undefined, requiresImage: c.requiresImage }
    );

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
        // ★ 是否"必须配图"的判据：优先用分析阶段写进库的 mistakeStatus 同族标记 ——
        //   但 ErrorItem 表里并没有独立的 requiresImage 列（analyze 阶段那个字段没落库），
        //   所以只能退一步：**有清晰原图 + 题面像图形题**时要求配图。
        //   ★ 只按"有没有图"就强制配图是错的：大量错题是拍照拍进来的纯文字题
        //     （计算题、英语题），逼模型给它们画图只会画出无关插图。
        //   这里用启发式：数学/物理/化学/生物 且题面出现图形类关键词时才要求。
        const subjectNameForFigure = errorItemWithSubject.subject?.name || "";
        const figureSubjects = new Set(["数学", "物理", "化学", "生物"]);
        const figureKeywords = /(图|图形|如图|下图|上图|曲线|坐标系|函数图像|三角形|四边形|圆|角|长度|面积|体积|阴影|电路|装置|表格|统计)/;
        const looksLikeFigure = figureSubjects.has(subjectNameForFigure)
            && figureKeywords.test(errorItemWithSubject.questionText || "");
        const requiresImage = usableImage && looksLikeFigure;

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
