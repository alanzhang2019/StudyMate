import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authOptions } from "@/lib/auth";
import { getServerSession } from "next-auth";
import { unauthorized, badRequest, conflict, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { buildPaperDirectory } from "@/lib/paper-directory.mjs";

const logger = createLogger('api:notebooks');

/**
 * GET /api/notebooks
 * 获取用户所有错题本（Subjects）
 */
export async function GET() {
    const session = await getServerSession(authOptions);

    try {
        let user;
        if (session?.user?.email) {
            user = await prisma.user.findUnique({
                where: { email: session.user.email },
            });
        }

        if (!user) {
            return unauthorized("Authentication required");
        }

        let notebooks = await prisma.subject.findMany({
            where: {
                userId: user.id,
            },
            include: {
                _count: {
                    select: {
                        errorItems: true,
                    },
                },
            },
            orderBy: {
                createdAt: 'desc',
            },
        });

        // If no notebooks exist, create default ones
        if (notebooks.length === 0) {
            const defaultSubjects = ["数学", "英语"];

            await Promise.all(defaultSubjects.map(name =>
                prisma.subject.create({
                    data: {
                        name,
                        userId: user!.id,
                    }
                })
            ));

            // Fetch again
            notebooks = await prisma.subject.findMany({
                where: {
                    userId: user.id,
                },
                include: {
                    _count: {
                        select: {
                            errorItems: true,
                        },
                    },
                },
                orderBy: {
                    createdAt: 'desc',
                },
            });
        }

        // ★ 批次498：每个学科下面挂一层卷子目录，拍卷错题按卷子标题归集。
        //   目录只读本子自己的错题，不跨学科串；没有拍卷题的本子依旧只有学科卡片。
        const scans = await prisma.paperScan.findMany({
            where: { userId: user.id, subjectId: { not: null } },
            select: { id: true, title: true, subjectId: true, createdAt: true },
            orderBy: { createdAt: "desc" },
        });
        const scanCountRows = await prisma.errorItem.groupBy({
            by: ["paperScanId"],
            where: { userId: user.id, paperScanId: { not: null } },
            _count: { _all: true },
        });
        const ungroupedRows = await prisma.errorItem.groupBy({
            by: ["subjectId"],
            where: { userId: user.id, paperScanId: null },
            _count: { _all: true },
        });
        const scanCounts: Record<string, number> = {};
        for (const row of scanCountRows) {
            if (row.paperScanId) scanCounts[row.paperScanId] = row._count._all;
        }
        const ungroupedBySubject: Record<string, number> = {};
        for (const row of ungroupedRows) {
            if (row.subjectId) ungroupedBySubject[row.subjectId] = row._count._all;
        }
        const withDirectories = notebooks.map((nb) => ({
            ...nb,
            paperGroups: buildPaperDirectory(
                scans.filter((s) => s.subjectId === nb.id),
                scanCounts,
                ungroupedBySubject[nb.id] || 0
            ),
        }));

        return NextResponse.json(withDirectories);
    } catch (error) {
        logger.error({ error }, 'Error fetching notebooks');
        return internalError("Failed to fetch notebooks");
    }
}

/**
 * POST /api/notebooks
 * 创建新错题本
 */
export async function POST(req: Request) {
    const session = await getServerSession(authOptions);

    try {
        let user;
        if (session?.user?.email) {
            user = await prisma.user.findUnique({
                where: { email: session.user.email },
            });
        }

        if (!user) {
            return unauthorized("Authentication required");
        }

        const body = await req.json();
        const { name } = body;

        if (!name || !name.trim()) {
            return badRequest("Notebook name is required");
        }

        // 检查是否已存在同名错题本
        const existing = await prisma.subject.findUnique({
            where: {
                name_userId: {
                    name: name.trim(),
                    userId: user.id,
                },
            },
        });

        if (existing) {
            return conflict("Notebook with this name already exists");
        }

        const notebook = await prisma.subject.create({
            data: {
                name: name.trim(),
                userId: user.id,
            },
            include: {
                _count: {
                    select: {
                        errorItems: true,
                    },
                },
            },
        });

        return NextResponse.json(notebook, { status: 201 });
    } catch (error) {
        logger.error({ error }, 'Error creating notebook');
        return internalError("Failed to create notebook");
    }
}
