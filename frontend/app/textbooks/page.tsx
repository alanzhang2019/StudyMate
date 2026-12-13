'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import TextbookPdfReader, { type PdfReaderHandle } from '../../components/textbook-pdf-reader';
import {
  GRADE_CN,
  SUBJECT_LABEL,
  SUBJECT_NOTE,
  SUBJECT_ORDER,
  TEXTBOOKS,
  formatSize,
  type Stage,
  type SubjectKey,
  type Textbook,
} from '../../lib/textbooks';
import {
  EXAM_PAPERS,
  EXAM_SUBJECT_ORDER,
  VARIANT_LABEL,
  examYears,
  type ExamPaper,
} from '../../lib/examPapers';

/** 每个科目的主题色（tab / 卡片角标） */
const SUBJECT_COLOR: Record<SubjectKey, string> = {
  chinese: '#e05d3d',
  math: '#2f6bff',
  english: '#0aa574',
  science: '#7a3ff2',
  physics: '#0a7ea4',
  chemistry: '#d97706',
  biology: '#16a34a',
  history: '#b45309',
  geography: '#0891b2',
  ethics: '#dc2626',
  politics: '#be185d',
};

/** 高中科目版本说明（深圳高中在用） */
const HS_SUBJECT_NOTE: Partial<Record<SubjectKey, string>> = {
  chinese: '统编版 · 全国统一',
  math: '人教A版 · 深圳主流',
  english: '外研社版 · 深圳主流',
  physics: '人教版 · 深圳主流',
  chemistry: '人教版 · 深圳主流',
  biology: '人教版 · 深圳主流',
  history: '统编版 · 全国统一',
  geography: '人教版 · 深圳主流',
  politics: '统编版 · 全国统一',
};

/** 超过该体积提示「建议下载后阅读」 */
const BIG_SIZE = 40 * 1024 * 1024;

type GradeFilter = 'all' | number;
type Mode = 'textbook' | 'exam';

export default function TextbooksPage() {
  const [mode, setMode] = useState<Mode>('textbook');

  // —— 学段（义务教育 / 高中）——
  const [stage, setStage] = useState<Stage>('compulsory');

  // —— 教材（课本）状态 ——
  const [subject, setSubject] = useState<SubjectKey | 'all'>('all');
  const [grade, setGrade] = useState<GradeFilter>('all');
  const [query, setQuery] = useState('');
  const [reading, setReading] = useState<Textbook | null>(null);
  const [isIOS, setIsIOS] = useState(false);

  // —— 阅读器状态（页码 / 总页数 / 缩放）——
  // currentPage 是「真源」：工具栏输入框、翻页按钮、阅读器滚动三方都以它为准，
  // 阅读器滚动后会把实测页号回写到这里（见 onPageChange）。
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [scale, setScale] = useState(1);
  /** 输入框的草稿值：允许用户先清空再输入，不即时同步成页码 */
  const [pageDraft, setPageDraft] = useState('1');
  const readerRef = useRef<PdfReaderHandle | null>(null);

  // —— 中考真题状态 ——
  const [examSubject, setExamSubject] = useState<SubjectKey | 'all'>('all');
  const [examYear, setExamYear] = useState<number | 'all'>('all');

  useEffect(() => {
    setIsIOS(/iPad|iPhone|iPod/.test(navigator.userAgent));
  }, []);

  // Esc 关闭阅读器
  useEffect(() => {
    if (!reading) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setReading(null);
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [reading]);

  // —— 阅读器回调（都必须是稳定引用：阅读器把它们放进 effect 依赖，
  //    每次渲染换新函数会导致文档反复重新加载）——
  const handleTotalPages = useCallback((n: number) => setTotalPages(n), []);
  const handleScaleChange = useCallback((s: number) => setScale(s), []);
  const handlePageChange = useCallback((p: number) => {
    setCurrentPage(p);
    setPageDraft(String(p));
  }, []);
  const handleReaderError = useCallback(() => setTotalPages(0), []);

  /** 翻到指定页（工具栏输入框回车 / 失焦时调用）。非法输入回滚为当前页。 */
  const jumpToPage = (raw: string) => {
    const n = Number.parseInt(raw, 10);
    if (!Number.isFinite(n) || n < 1 || (totalPages > 0 && n > totalPages)) {
      setPageDraft(String(currentPage));
      return;
    }
    setCurrentPage(n);
    setPageDraft(String(n));
  };

  // ====== 课本派生数据 ======
  const grades = useMemo(() => {
    const pool = (subject === 'all' ? TEXTBOOKS : TEXTBOOKS.filter((b) => b.subject === subject)).filter(
      (b) => (b.stage ?? 'compulsory') === stage
    );
    return [...new Set(pool.map((b) => b.grade))].sort((a, b) => a - b);
  }, [subject, stage]);

  const textbookCounts = useMemo(() => {
    const m = new Map<SubjectKey | 'all', number>();
    const pool = TEXTBOOKS.filter((b) => (b.stage ?? 'compulsory') === stage);
    m.set('all', pool.length);
    for (const s of SUBJECT_ORDER) m.set(s, pool.filter((b) => b.subject === s).length);
    return m;
  }, [stage]);

  const filteredTextbooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TEXTBOOKS.filter((b) => {
      if ((b.stage ?? 'compulsory') !== stage) return false;
      if (subject !== 'all' && b.subject !== subject) return false;
      if (grade !== 'all' && b.grade !== grade) return false;
      if (q) {
        const hay = `${b.title} ${b.publisher} ${SUBJECT_LABEL[b.subject]}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [subject, grade, query, stage]);

  const pickSubject = (s: SubjectKey | 'all') => {
    setSubject(s);
    setGrade('all');
  };

  const pickStage = (s: Stage) => {
    setStage(s);
    setGrade('all');
    // 切换学段后，若当前科目在该学段不存在（如高中无科学/道德与法治），重置为「全部」
    const hasSubject = TEXTBOOKS.some(
      (b) => (b.stage ?? 'compulsory') === s && b.subject === subject
    );
    if (!hasSubject) setSubject('all');
  };

  const openReader = (b: Textbook) => {
    if (isIOS) {
      window.open(`/textbooks/${b.slug}.pdf`, '_blank', 'noopener');
      return;
    }
    // 换书必须重置页码/缩放，否则上一本的 "第 200 页" 会带进这本只有 90 页的书
    setCurrentPage(1);
    setPageDraft('1');
    setTotalPages(0);
    setScale(1);
    setReading(b);
  };

  const totalTextbookSize = useMemo(
    () =>
      TEXTBOOKS.filter((b) => (b.stage ?? 'compulsory') === stage && !b.pending).reduce(
        (acc, b) => acc + b.sizeBytes,
        0
      ),
    [stage]
  );

  const stageCount = useMemo(
    () => TEXTBOOKS.filter((b) => (b.stage ?? 'compulsory') === stage).length,
    [stage]
  );

  const stagePendingCount = useMemo(
    () => TEXTBOOKS.filter((b) => (b.stage ?? 'compulsory') === stage && b.pending).length,
    [stage]
  );

  // ====== 真题派生数据 ======
  const years = useMemo(() => examYears(), []);
  /** 只展示已有真题的科目（避免出现「地理 0」这类空 tab） */
  const examSubjects = useMemo(
    () => EXAM_SUBJECT_ORDER.filter((s) => EXAM_PAPERS.some((p) => p.subject === s)),
    []
  );
  const examCounts = useMemo(() => {
    const m = new Map<SubjectKey | 'all', number>();
    m.set('all', EXAM_PAPERS.length);
    for (const s of EXAM_SUBJECT_ORDER) m.set(s, EXAM_PAPERS.filter((p) => p.subject === s).length);
    return m;
  }, []);

  const filteredExam = useMemo(() => {
    return EXAM_PAPERS.filter((p) => {
      if (examSubject !== 'all' && p.subject !== examSubject) return false;
      if (examYear !== 'all' && p.year !== examYear) return false;
      return true;
    });
  }, [examSubject, examYear]);

  const totalExamSize = useMemo(
    () => EXAM_PAPERS.reduce((acc, p) => acc + p.sizeBytes, 0),
    []
  );

  return (
    <div className="min-h-screen bg-[#F3F6FC] text-slate-900">
      {/* 顶栏 */}
      <nav className="border-b border-[#D9E2F5] bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="text-sm font-medium text-slate-500 hover:text-slate-900">
            ← 返回作业通
          </Link>
          <div className="text-sm text-slate-400">
            {mode === 'textbook'
              ? `${stageCount} 册 · ${formatSize(totalTextbookSize)}${stagePendingCount ? `（${stagePendingCount} 本待上传）` : ''}`
              : `${EXAM_PAPERS.length} 份 · ${formatSize(totalExamSize)}`}
          </div>
        </div>
      </nav>

      {/* 模式切换 */}
      <div className="border-b border-[#D9E2F5] bg-white">
        <div className="mx-auto flex max-w-6xl gap-2 px-6 py-3">
          <button
            onClick={() => setMode('textbook')}
            className={`rounded-full px-5 py-2 text-sm font-semibold transition ${
              mode === 'textbook'
                ? 'bg-[#2B50A8] text-white'
                : 'bg-[#EEF3FC] text-slate-600 hover:bg-[#E2EAFB]'
            }`}
          >
            教材
          </button>
          <button
            onClick={() => setMode('exam')}
            className={`rounded-full px-5 py-2 text-sm font-semibold transition ${
              mode === 'exam'
                ? 'bg-[#C2410C] text-white'
                : 'bg-[#EEF3FC] text-slate-600 hover:bg-[#E2EAFB]'
            }`}
          >
            中考真题
          </button>
        </div>
      </div>

      {/* 学段切换（仅教材模式） */}
      {mode === 'textbook' && (
        <div className="border-b border-[#D9E2F5] bg-white">
          <div className="mx-auto flex max-w-6xl gap-2 px-6 pb-4">
            <button
              onClick={() => pickStage('compulsory')}
              className={`rounded-full px-5 py-1.5 text-sm font-semibold transition ${
                stage === 'compulsory'
                  ? 'bg-[#2B50A8] text-white'
                  : 'bg-[#EEF3FC] text-slate-600 hover:bg-[#E2EAFB]'
              }`}
            >
              义务教育
            </button>
            <button
              onClick={() => pickStage('highschool')}
              className={`rounded-full px-5 py-1.5 text-sm font-semibold transition ${
                stage === 'highschool'
                  ? 'bg-[#4F46E5] text-white'
                  : 'bg-[#EEF3FC] text-slate-600 hover:bg-[#E2EAFB]'
              }`}
            >
              高中
            </button>
          </div>
        </div>
      )}

      {/* 头部 hero */}
      <header
        className="relative text-white"
        style={{
          background:
            mode === 'textbook'
              ? 'linear-gradient(100deg, #24418E 0%, #2B50A8 55%, #3A63C4 100%)'
              : 'linear-gradient(100deg, #9A3412 0%, #C2410C 55%, #EA580C 100%)',
        }}
      >
        <div className="mx-auto max-w-6xl px-6 py-12">
          {mode === 'textbook' ? (
            stage === 'compulsory' ? (
              <>
                <p className="text-xs font-semibold tracking-[0.3em] text-[#BFD4FF]">
                  SHENZHEN TEXTBOOKS
                </p>
                <h1 className="mt-3 text-3xl font-bold sm:text-4xl">深圳九年义务教育系列教材</h1>
                <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#D8E3FA]">
                  覆盖 1-9 年级 · 10 科 89 册，按深圳在用版本收录：小学数学北师大版、小学英语沪教牛津版、
                  小学科学教科版、初中地理湘教版，其余为人教/部编版。支持在线阅读与下载。
                </p>
              </>
            ) : (
              <>
                <p className="text-xs font-semibold tracking-[0.3em] text-[#D9C8FF]">
                  SHENZHEN HIGH SCHOOL TEXTBOOKS
                </p>
                <h1 className="mt-3 text-3xl font-bold sm:text-4xl">深圳高中系列教材</h1>
                <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#E4D9FF]">
                  覆盖语文 / 数学 / 英语 / 物理 / 化学 / 生物 / 历史 / 地理 / 思想政治 9 科 50 册（高中新课标）：
                  语文、政治、历史统编版，数学人教A版，英语外研社版，其余人教版。50 册已全部收录，电子版陆续上传中。
                </p>
              </>
            )
          ) : (
            <>
              <p className="text-xs font-semibold tracking-[0.3em] text-[#FED7AA]">
                SHENZHEN ZHONGKAO PAST PAPERS
              </p>
              <h1 className="mt-3 text-3xl font-bold sm:text-4xl">深圳中考真题库（2008–2025）</h1>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#FFE4CC]">
                覆盖{examSubjects.map((s) => SUBJECT_LABEL[s]).join(' / ')}共 {examSubjects.length} 科，
                历年真题及答案、空白卷、解析卷，2025 年部分科目另有考生回忆版；
                按科目与年份检索，支持一键下载，PDF 可在线预览。真题版权归深圳市招考办及命题方所有，本模块仅供个人学习参考。
              </p>
            </>
          )}
        </div>
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-2"
          style={{
            background:
              'repeating-linear-gradient(90deg, #ffffff 0 16px, transparent 16px 32px)',
          }}
        />
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {mode === 'textbook' ? (
          <>
            {/* 科目 tabs */}
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => pickSubject('all')}
                className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
                  subject === 'all'
                    ? 'bg-[#2B50A8] text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-[#8FA9DE]'
                }`}
              >
                全部 <span className="opacity-60">{textbookCounts.get('all')}</span>
              </button>
              {SUBJECT_ORDER.filter((s) =>
                TEXTBOOKS.some((b) => (b.stage ?? 'compulsory') === stage && b.subject === s)
              ).map((s) => (
                <button
                  key={s}
                  onClick={() => pickSubject(s)}
                  className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
                    subject === s
                      ? 'text-white'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-[#8FA9DE]'
                  }`}
                  style={subject === s ? { backgroundColor: SUBJECT_COLOR[s] } : undefined}
                >
                  {SUBJECT_LABEL[s]} <span className="opacity-60">{textbookCounts.get(s)}</span>
                </button>
              ))}
            </div>

            {/* 年级（义务教育）+ 搜索 */}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {stage === 'compulsory' && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  onClick={() => setGrade('all')}
                  className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                    grade === 'all'
                      ? 'bg-[#2B50A8] text-white'
                      : 'bg-white text-slate-500 ring-1 ring-slate-200 hover:ring-[#8FA9DE]'
                  }`}
                >
                  全部年级
                </button>
                {grades.map((g) => (
                  <button
                    key={g}
                    onClick={() => setGrade(g)}
                    className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                      grade === g
                        ? 'bg-[#2B50A8] text-white'
                        : 'bg-white text-slate-500 ring-1 ring-slate-200 hover:ring-[#8FA9DE]'
                    }`}
                  >
                    {GRADE_CN[g]}年级
                  </button>
                ))}
              </div>
              )}
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索教材，如「一年级」「北师大」…"
                className="ml-auto w-56 rounded-lg border border-[#DCE5F6] bg-white px-3 py-1.5 text-sm outline-none focus:border-[#2B50A8]"
              />
            </div>

            {/* 卡片网格 */}
            {filteredTextbooks.length === 0 ? (
              <p className="py-16 text-center text-sm text-slate-400">没有匹配的教材，换个条件试试</p>
            ) : (
              <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {filteredTextbooks.map((b) => (
                  <article
                    key={b.slug}
                    className="group flex flex-col rounded-2xl bg-white p-5 ring-1 ring-[#DCE5F6] transition hover:shadow-[0_8px_24px_rgba(43,80,168,0.12)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className="rounded-md px-2 py-0.5 text-xs font-semibold text-white"
                        style={{ backgroundColor: SUBJECT_COLOR[b.subject] }}
                      >
                        {SUBJECT_LABEL[b.subject]}
                      </span>
                      <span className="text-xs text-slate-400">
                        {b.pending ? '待上传' : formatSize(b.sizeBytes)}
                      </span>
                    </div>
                    <h2 className="mt-3 text-base font-semibold leading-snug">{b.title}</h2>
                    <p className="mt-1 text-xs text-slate-400">
                      {b.publisher} · {b.semester}
                      {b.lite && ' · 轻量版'}
                    </p>
                    {b.sizeBytes > BIG_SIZE && !b.lite && (
                      <p className="mt-2 text-xs text-amber-600">文件较大，建议下载后阅读</p>
                    )}
                    {b.pending ? (
                      <div className="mt-4 flex gap-2 pt-1">
                        <span className="flex-1 rounded-lg bg-slate-100 px-3 py-1.5 text-center text-xs font-medium text-slate-400">
                          待上传
                        </span>
                        <span className="flex-1 rounded-lg px-3 py-1.5 text-center text-xs font-medium text-slate-300 ring-1 ring-[#E4EBF9]">
                          待上传
                        </span>
                      </div>
                    ) : (
                    <div className="mt-4 flex gap-2 pt-1">
                      <button
                        onClick={() => openReader(b)}
                        className="flex-1 rounded-lg bg-[#2B50A8] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#1F3D8A]"
                      >
                        在线阅读
                      </button>
                      <a
                        href={`/textbooks/${b.slug}.pdf`}
                        download={`${b.title}.pdf`}
                        className="flex-1 rounded-lg px-3 py-1.5 text-center text-xs font-medium text-slate-600 ring-1 ring-[#DCE5F6] transition hover:ring-[#8FA9DE]"
                      >
                        下载
                      </a>
                    </div>
                    )}
                  </article>
                ))}
              </div>
            )}

            {/* 版本说明 */}
            <section className="mt-10 rounded-2xl bg-white p-6 ring-1 ring-[#DCE5F6]">
              <h3 className="text-sm font-semibold text-slate-900">
                {stage === 'compulsory' ? '版本说明（深圳义务教育在用）' : '版本说明（深圳高中在用）'}
              </h3>
              <ul className="mt-3 grid grid-cols-1 gap-x-8 gap-y-1.5 text-xs text-slate-500 sm:grid-cols-2">
                {SUBJECT_ORDER.filter((s) =>
                  TEXTBOOKS.some((b) => (b.stage ?? 'compulsory') === stage && b.subject === s)
                ).map((s) => (
                  <li key={s} className="flex items-center gap-2">
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{ backgroundColor: SUBJECT_COLOR[s] }}
                    />
                    <span className="font-medium text-slate-700">{SUBJECT_LABEL[s]}</span>
                    <span>{stage === 'compulsory' ? SUBJECT_NOTE[s] : HS_SUBJECT_NOTE[s]}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 border-t border-[#E4EBF9] pt-3 text-xs leading-relaxed text-slate-400">
                教材版权归原出版机构所有，本模块仅供教学参考使用。官方电子教材可访问国家中小学智慧教育平台
                basic.smartedu.cn。
              </p>
            </section>
          </>
        ) : (
          <>
            {/* 真题：科目 tabs */}
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => setExamSubject('all')}
                className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
                  examSubject === 'all'
                    ? 'bg-[#C2410C] text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-[#F0A472]'
                }`}
              >
                全部 <span className="opacity-60">{examCounts.get('all')}</span>
              </button>
              {examSubjects.map((s) => (
                <button
                  key={s}
                  onClick={() => setExamSubject(s)}
                  className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
                    examSubject === s
                      ? 'text-white'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-[#F0A472]'
                  }`}
                  style={examSubject === s ? { backgroundColor: SUBJECT_COLOR[s] } : undefined}
                >
                  {SUBJECT_LABEL[s]} <span className="opacity-60">{examCounts.get(s)}</span>
                </button>
              ))}
            </div>

            {/* 真题：年份筛选 */}
            <div className="mt-4 flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => setExamYear('all')}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                  examYear === 'all'
                    ? 'bg-[#C2410C] text-white'
                    : 'bg-white text-slate-500 ring-1 ring-slate-200 hover:ring-[#F0A472]'
                }`}
              >
                全部年份
              </button>
              {years.map((y) => (
                <button
                  key={y}
                  onClick={() => setExamYear(y)}
                  className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                    examYear === y
                      ? 'bg-[#C2410C] text-white'
                      : 'bg-white text-slate-500 ring-1 ring-slate-200 hover:ring-[#F0A472]'
                  }`}
                >
                  {y}
                </button>
              ))}
            </div>

            {/* 真题：卡片网格（仅下载） */}
            {filteredExam.length === 0 ? (
              <p className="py-16 text-center text-sm text-slate-400">没有匹配的真题，换个条件试试</p>
            ) : (
              <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {filteredExam.map((p: ExamPaper) => (
                  <article
                    key={p.slug}
                    className="group flex flex-col rounded-2xl bg-white p-5 ring-1 ring-[#DCE5F6] transition hover:shadow-[0_8px_24px_rgba(194,65,12,0.12)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className="rounded-md px-2 py-0.5 text-xs font-semibold text-white"
                        style={{ backgroundColor: SUBJECT_COLOR[p.subject] }}
                      >
                        {SUBJECT_LABEL[p.subject]}
                      </span>
                      <span className="text-xs text-slate-400">{formatSize(p.sizeBytes)}</span>
                    </div>
                    <h2 className="mt-3 text-base font-semibold leading-snug">{p.title}</h2>
                    <p className="mt-1 text-xs text-slate-400">
                      {p.variant.startsWith('recall')
                        ? '考生回忆整理 · 以官方为准'
                        : VARIANT_LABEL[p.variant]}
                    </p>
                    <div className="mt-4 flex gap-2 pt-1">
                      <a
                        href={`/api/exam-papers/${p.subject}/${p.fileName}`}
                        download={`${p.title}.${p.ext}`}
                        className="flex-1 rounded-lg bg-[#C2410C] px-3 py-1.5 text-center text-xs font-medium text-white transition hover:bg-[#9A3412]"
                      >
                        下载
                      </a>
                      <a
                        href={`/api/exam-papers/${p.subject}/${p.fileName}`}
                        target="_blank"
                        rel="noopener"
                        className="flex-1 rounded-lg px-3 py-1.5 text-center text-xs font-medium text-slate-600 ring-1 ring-[#DCE5F6] transition hover:ring-[#F0A472]"
                      >
                        新标签打开
                      </a>
                    </div>
                  </article>
                ))}
              </div>
            )}

            {/* 真题说明 */}
            <section className="mt-10 rounded-2xl bg-white p-6 ring-1 ring-[#DCE5F6]">
              <h3 className="text-sm font-semibold text-slate-900">使用说明</h3>
              <ul className="mt-3 space-y-1.5 text-xs leading-relaxed text-slate-500">
                <li>· 真题按「科目 → 年份」组织，卷型含 <b>真题及答案</b>、<b>空白卷</b>、<b>解析卷</b>，2025 年部分科目为 <b>回忆版</b>。</li>
                <li>· 文件为 Word 原版（.docx / .doc）或 PDF。Word 下载后可用 Word / WPS 打开；PDF 可点「新标签打开」直接在线预览。</li>
                <li>· 标注「回忆版」的试卷由考生考后回忆整理，题干或答案可能与官方原卷存在出入，请以官方发布为准，仅供备考参考。</li>
                <li>· 真题版权归深圳市招生考试办公室及命题方所有，本模块仅作个人学习参考，请勿商用传播。</li>
              </ul>
            </section>
          </>
        )}
      </main>

      {/* 阅读器弹层（深藏蓝衬底，非纯黑）—— 仅课本使用 */}
      {reading && mode === 'textbook' && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#16295C]/95">
          {/* 顶栏：书名 + 关闭 */}
          <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-2.5 text-white">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{reading.title}</p>
              <p className="text-xs text-[#B9C9EE]">
                {reading.publisher} · {formatSize(reading.sizeBytes)}
                {totalPages > 0 && ` · 共 ${totalPages} 页`}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <a
                href={`/textbooks/${reading.slug}.pdf`}
                target="_blank"
                rel="noopener"
                className="rounded-lg px-3 py-1.5 text-xs text-[#D8E3FA] ring-1 ring-[#4A67B0] hover:bg-[#24418E]"
              >
                新标签打开
              </a>
              <button
                onClick={() => setReading(null)}
                className="rounded-lg bg-white/10 px-4 py-1.5 text-sm font-medium hover:bg-white/20"
              >
                关闭
              </button>
            </div>
          </div>

          {/* 工具栏：翻页 + 页码跳转 + 缩放 */}
          <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-2 text-white">
            <button
              type="button"
              onClick={() => readerRef.current?.goPage(currentPage - 1)}
              disabled={currentPage <= 1}
              data-testid="reader-prev"
              className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              上一页
            </button>

            {/* 页码：输入框可直接键入页码跳转，回车或失焦生效 */}
            <div className="flex items-center gap-1.5 text-xs">
              <input
                value={pageDraft}
                onChange={(e) => setPageDraft(e.target.value.replace(/[^\d]/g, ''))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    jumpToPage(pageDraft);
                    e.currentTarget.blur();
                  } else if (e.key === 'Escape') {
                    e.stopPropagation();
                    setPageDraft(String(currentPage));
                    e.currentTarget.blur();
                  }
                }}
                onBlur={() => jumpToPage(pageDraft)}
                inputMode="numeric"
                aria-label="跳转到页码"
                data-testid="reader-page-input"
                className="w-14 rounded-lg border border-[#4A67B0] bg-[#16295C] px-2 py-1.5 text-center font-medium text-white outline-none focus:border-white/60"
              />
              <span className="text-[#B9C9EE]">/ {totalPages > 0 ? totalPages : '…'}</span>
            </div>

            <button
              type="button"
              onClick={() => readerRef.current?.goPage(currentPage + 1)}
              disabled={totalPages > 0 && currentPage >= totalPages}
              data-testid="reader-next"
              className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              下一页
            </button>

            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                onClick={() => readerRef.current?.zoomOut()}
                data-testid="reader-zoom-out"
                className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium transition hover:bg-white/20"
              >
                缩小
              </button>
              <button
                type="button"
                onClick={() => readerRef.current?.zoomReset()}
                title="恢复 100%"
                data-testid="reader-zoom-reset"
                className="w-14 rounded-lg px-2 py-1.5 text-center text-xs font-medium text-[#D8E3FA] transition hover:bg-white/10"
              >
                {Math.round(scale * 100)}%
              </button>
              <button
                type="button"
                onClick={() => readerRef.current?.zoomIn()}
                data-testid="reader-zoom-in"
                className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium transition hover:bg-white/20"
              >
                放大
              </button>
            </div>
          </div>

          <TextbookPdfReader
            key={reading.slug}
            url={`/textbooks/${reading.slug}.pdf`}
            title={reading.title}
            page={currentPage}
            onPageChange={handlePageChange}
            onTotalPages={handleTotalPages}
            onScaleChange={handleScaleChange}
            onError={handleReaderError}
            handleRef={readerRef}
          />
        </div>
      )}

      {/* 页脚 */}
      <footer className="border-t border-[#D9E2F5] py-8 text-center text-xs text-slate-400">
        深圳义务教育与高中系列教材 · 作业通 aijiangti.cn
      </footer>
    </div>
  );
}
