"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import {
  BookOpen,
  Calendar,
  Clock,
  BarChart3,
  Library,
  CheckCircle,
} from "lucide-react"
import { useAuth } from "@/contexts/AuthContext"
import { useData } from "@/contexts/DataContext"
import StatisticsHubCard from "@/components/statistics/StatisticsHubCard"
import StatisticsPageShell from "@/components/statistics/StatisticsPageShell"
import BookPeriodNavigator from "@/components/statistics/BookPeriodNavigator"
import BookPeriodBookList from "@/components/statistics/BookPeriodBookList"
import BookMetricTrendChart from "@/components/statistics/BookMetricTrendChart"
import { StatisticsHubPageSkeleton } from "@/components/skeletons"
import {
  analyzeBooksInPeriod,
  buildSingleMetricTrend,
  formatYmd,
  getBookPeriodRange,
  getBookStatisticsSnapshot,
  isRangeIncludingToday,
  shiftBookPeriodAnchor,
} from "@/utils/bookPeriodStatistics"
import { buildCompletionEvents } from "@/utils/completionEvents"
import type { BookPeriodType } from "@/types/bookPeriodStatistics"

type CompletionPeriod = Extract<BookPeriodType, "week" | "month" | "year">

const PERIOD_TAB_LABELS: Record<CompletionPeriod, string> = {
  week: "주간",
  month: "월간",
  year: "연간",
}

export default function StatisticsHubPage() {
  const router = useRouter()
  const { loading, isLoggedIn } = useAuth()
  const { allBooks, allRereads, allReadingSessions, userStatistics, isLoading } =
    useData()
  const [completionPeriod, setCompletionPeriod] =
    useState<CompletionPeriod>("month")
  const [anchor, setAnchor] = useState(() => new Date())

  useEffect(() => {
    if (!loading && !isLoggedIn) {
      router.push("/login")
    }
  }, [isLoggedIn, loading, router])

  const completionEvents = useMemo(
    () => buildCompletionEvents(allBooks, allRereads),
    [allBooks, allRereads],
  )

  const statsContext = useMemo(
    () => ({
      rereads: allRereads,
      completionEvents,
    }),
    [allRereads, completionEvents],
  )

  const bookSnapshot = useMemo(
    () => getBookStatisticsSnapshot(allBooks, statsContext),
    [allBooks, statsContext],
  )

  const range = useMemo(
    () => getBookPeriodRange(completionPeriod, anchor),
    [completionPeriod, anchor],
  )

  const periodAnalysis = useMemo(
    () => analyzeBooksInPeriod(allBooks, range, statsContext),
    [allBooks, range, statsContext],
  )

  const trend = useMemo(
    () =>
      buildSingleMetricTrend(
        allBooks,
        completionPeriod,
        "completed",
        6,
        anchor,
        statsContext,
      ),
    [allBooks, completionPeriod, anchor, statsContext],
  )

  const today = formatYmd(new Date())
  const canNext = range.end < today
  const isCurrentPeriod = isRangeIncludingToday(range)
  const periodCompleted = periodAnalysis.completedEvents.length
  const uniqueInPeriod = periodAnalysis.completed.length

  if (loading) {
    return <StatisticsHubPageSkeleton />
  }

  if (!isLoggedIn) {
    return null
  }

  const totalHours = userStatistics
    ? Math.floor(userStatistics.totalReadingTime / 3600)
    : 0

  return (
    <StatisticsPageShell
      title="독서 통계"
      description="완독은 재독을 포함해 횟수로 셉니다. 주·월·연으로 나눠 볼 수 있어요."
      backHref="/mypage"
      backLabel="마이페이지"
    >
      {isLoading ? (
        <p className="text-sm text-theme-secondary">불러오는 중…</p>
      ) : (
        <div className="space-y-6">
          <section className="rounded-2xl border-2 border-emerald-600/50 bg-gradient-to-br from-emerald-500/25 via-emerald-500/10 to-theme-secondary p-4 shadow-lg dark:border-emerald-400/40 dark:from-emerald-400/20 sm:p-5">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm dark:bg-emerald-500">
                  <CheckCircle className="h-7 w-7" aria-hidden />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-theme-primary">
                    완독 횟수
                  </h2>
                  <p className="text-xs font-medium text-emerald-800 dark:text-emerald-200">
                    재독하면 횟수가 다시 쌓입니다
                  </p>
                </div>
              </div>
              <div
                className="flex rounded-lg bg-theme-primary/80 p-1 shadow-sm dark:bg-black/30"
                role="tablist"
                aria-label="완독 기간"
              >
                {(["week", "month", "year"] as const).map((period) => {
                  const active = completionPeriod === period
                  return (
                    <button
                      key={period}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setCompletionPeriod(period)
                        setAnchor(new Date())
                      }}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? "bg-emerald-600 text-white shadow-sm dark:bg-emerald-500"
                          : "text-theme-secondary hover:text-theme-primary"
                      }`}
                    >
                      {PERIOD_TAB_LABELS[period]}
                    </button>
                  )
                })}
              </div>
            </div>

            <BookPeriodNavigator
              label={range.label}
              onPrev={() =>
                setAnchor((current) =>
                  shiftBookPeriodAnchor(completionPeriod, current, -1),
                )
              }
              onNext={() =>
                setAnchor((current) =>
                  shiftBookPeriodAnchor(completionPeriod, current, 1),
                )
              }
              canNext={canNext}
            />

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-theme-primary px-4 py-4 shadow-sm dark:bg-black/25">
                <p className="text-xs font-semibold text-theme-secondary">
                  {isCurrentPeriod
                    ? completionPeriod === "week"
                      ? "이번 주 완독"
                      : completionPeriod === "month"
                        ? "이번 달 완독"
                        : "올해 완독"
                    : `${range.label} 완독`}
                </p>
                <p className="mt-1 text-4xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                  {periodCompleted}
                  <span className="ml-1 text-lg font-semibold">회</span>
                </p>
                <p className="mt-1 text-xs text-theme-secondary">
                  책 {uniqueInPeriod}권 · 재독 포함
                </p>
              </div>
              <div className="rounded-xl bg-theme-primary px-4 py-4 shadow-sm dark:bg-black/25">
                <p className="text-xs font-semibold text-theme-secondary">
                  누적 완독
                </p>
                <p className="mt-1 text-4xl font-bold tabular-nums text-theme-primary">
                  {bookSnapshot.completedAllCount}
                  <span className="ml-1 text-lg font-semibold">회</span>
                </p>
                <p className="mt-1 text-xs text-theme-secondary">
                  책 {bookSnapshot.uniqueCompletedBookCount}권
                </p>
              </div>
            </div>
          </section>

          <BookMetricTrendChart rows={trend} metric="completed" />

          <BookPeriodBookList
            books={periodAnalysis.completed}
            metric="completed"
            readingSessions={allReadingSessions}
            completionEvents={periodAnalysis.completedEvents}
          />

          <section className="rounded-xl border border-theme-tertiary bg-theme-secondary p-4 shadow-sm">
            <h2 className="mb-3 text-sm font-semibold text-theme-primary">
              한눈에 보기
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <QuickStat
                label="지금 읽는 중"
                value={`${bookSnapshot.readingNowCount}권`}
              />
              <QuickStat
                label="이번 달 등록"
                value={`${bookSnapshot.registeredThisMonth}권`}
              />
              <QuickStat
                label="읽고 싶은"
                value={`${bookSnapshot.wantToReadCount}권`}
              />
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-sm font-semibold text-theme-primary">
              상세 통계
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <StatisticsHubCard
                title="책 통계"
                description="주·월·연별로 등록과 완독 횟수(재독 포함)를 확인합니다."
                icon={Library}
                iconClassName="text-emerald-600 dark:text-emerald-400"
                stats={[
                  {
                    label: "이번 달 완독",
                    value: `${bookSnapshot.completedThisMonth}회`,
                  },
                  {
                    label: "읽는 중",
                    value: `${bookSnapshot.readingNowCount}권`,
                  },
                  {
                    label: "읽고 싶은",
                    value: `${bookSnapshot.wantToReadCount}권`,
                  },
                ]}
                onClick={() => router.push("/mypage/statistics/books")}
              />

              <StatisticsHubCard
                title="독서 시간"
                description="총 독서 시간, 세션 수, 연속 독서일 등 시간 관련 지표입니다."
                icon={Clock}
                stats={
                  userStatistics
                    ? [
                        { label: "총 시간", value: `${totalHours}h` },
                        {
                          label: "세션",
                          value: userStatistics.totalSessions,
                        },
                        {
                          label: "연속",
                          value: `${userStatistics.readingStreak}일`,
                        },
                      ]
                    : undefined
                }
                onClick={() => router.push("/mypage/statistics/reading-time")}
              />

              <StatisticsHubCard
                title="일별 기록"
                description="날짜별 독서 시간과 세션 목록을 확인합니다."
                icon={Calendar}
                onClick={() => router.push("/mypage/statistics/daily")}
              />

              <StatisticsHubCard
                title="시간대 패턴"
                description="요일·시간대별 독서 습관을 분석합니다."
                icon={BarChart3}
                onClick={() => router.push("/mypage/statistics/time-pattern")}
              />
            </div>
          </section>

          <p className="flex items-center gap-2 text-xs text-theme-tertiary">
            <BookOpen className="h-3.5 w-3.5" aria-hidden />
            완독 횟수는 회독 기록의 완독일 기준입니다. 기록이 없는 예전 완독은
            마지막 완독일로 셉니다.
          </p>
        </div>
      )}
    </StatisticsPageShell>
  )
}

function QuickStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-theme-tertiary/70 bg-theme-primary/60 px-3 py-2.5 dark:border-white/10 dark:bg-black/20">
      <p className="text-[11px] font-medium text-theme-secondary">{label}</p>
      <p className="mt-0.5 text-xl font-bold tabular-nums text-theme-primary">
        {value}
      </p>
    </div>
  )
}
