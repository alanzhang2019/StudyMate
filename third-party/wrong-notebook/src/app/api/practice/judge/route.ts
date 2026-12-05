import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getServerSession } from "next-auth";
import { unauthorized } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { quickAnswer } from "@/lib/ai/quick-answer";
import {
    buildJudgePrompt,
    parseJudgeResponse,
    parseJudgeReferenceError,
    mergeJudge,
    upgradedIndexes,
    type JudgeBlank,
} from "@/lib/practice-judge";
import { hasReferenceError } from "@/lib/answer-key-guard.mjs";
import { hasOrderedPairMismatch } from "@/lib/ordered-pair-guard.mjs";

const logger = createLogger('api:practice:judge');

/**
 * ★ 一次复核 = 一次模型调用 ⇒ 必须节流。
 *   没有节流的话，前端循环打这个接口能把额度烧穿（而且学生自己也会看到一直"复核中"）。
 */
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 20;
const hits = new Map<string, number[]>();

function allowed(uid: string): boolean {
    const now = Date.now();
    const arr = (hits.get(uid) || []).filter(t => now - t < WINDOW_MS);
    if (arr.length >= MAX_PER_WINDOW) {
        hits.set(uid, arr);
        return false;
    }
    arr.push(now);
    hits.set(uid, arr);
    if (hits.size > 2000) hits.clear();   // 防止 Map 无限增长
    return true;
}

const MAX_BLANKS = 8;

export async function POST(req: Request) {
    const session = await getServerSession(authOptions);
    if (!session?.user) return unauthorized();

    // @ts-ignore
    const uid = String(session.user.id || session.user.email || 'anon');
    if (!allowed(uid)) {
        return NextResponse.json({ results: null, upgraded: [], degraded: true, reason: 'rate' }, { status: 429 });
    }

    try {
        const body = await req.json();

        const questionText = String(body?.questionText || "");
        const rawBlanks = Array.isArray(body?.blanks) ? body.blanks.slice(0, MAX_BLANKS) : [];
        const blanks: JudgeBlank[] = rawBlanks.map((b: any) => ({
            user: String(b?.user == null ? "" : b.user),
            correct: String(b?.correct == null ? "" : b.correct),
        }));

        const ruleRaw = Array.isArray(body?.results) ? body.results : [];
        const rule: boolean[] = blanks.map((_, i) => ruleRaw[i] === true);

        if (!blanks.length) return NextResponse.json({ results: [], upgraded: [] });
        // ★★ 497：坐标顺序是确定性语义，不能交给复核模型"看意思一致"。
        //   即使前端传来的规则结果已经误判为 true，这里也直接改回 false，且不调用模型。
        const pairLocked = blanks.map((b) => hasOrderedPairMismatch(b.user, b.correct));
        if (pairLocked.some(Boolean)) {
            return NextResponse.json({
                results: rule.map((r, i) => (pairLocked[i] ? false : r)),
                upgraded: [],
                ordered_pair_locked: true,
            });
        }
        // ★★ 496：确定性发现标准答案自身算错/矛盾时，直接停复核，禁止把坏答案升成「对」。
        //   前端仍保留规则结论；存量坏答案另行清理，避免把学生误判成掌握。
        const badReference = hasReferenceError(questionText)
            || blanks.some((b) => hasReferenceError(b.correct));
        if (badReference) {
            return NextResponse.json({ results: rule, upgraded: [], reference_error: true });
        }
        // 规则已经全对 ⇒ 不需要复核（省一次调用）
        if (rule.every(Boolean)) return NextResponse.json({ results: rule, upgraded: [] });

        const prompt = buildJudgePrompt(questionText, blanks);
        // ★ 用强模型、开思考、给足 max_tokens —— 这条链路要的是判得准，慢一点可以接受
        //   （复核是在学生已经看到结果之后跑的，不会卡住他做题）。
        const text = await quickAnswer(prompt, { maxTokens: 1024, timeoutMs: 30000, thinking: true });
        const ai = parseJudgeResponse(text, blanks.length);
        const referenceError = parseJudgeReferenceError(text);
        const merged = mergeJudge(rule, ai, referenceError)
            .map((v, i) => (pairLocked[i] ? false : v));
        const upgraded = upgradedIndexes(rule, merged);

        logger.info({
            blanks: blanks.length,
            rule,
            ai,
            upgraded,
            referenceError,
            raw: text.slice(0, 160),
        }, 'AI judged practice answer');

        return NextResponse.json({ results: merged, upgraded, reference_error: referenceError });
    } catch (error: any) {
        // ★★ 复核失败**绝不改判**：把 null 还回去，前端原样保留规则结论。
        //   宁可维持一次可能误判的"错"，也不能因为复核超时把学生的答案吞掉。
        logger.warn({ err: error?.message }, 'AI judge failed, keep rule verdict');
        return NextResponse.json({ results: null, upgraded: [], degraded: true });
    }
}
