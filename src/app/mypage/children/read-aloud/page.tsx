"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import ReadAloudDayDetailModal from "@/components/ReadAloudDayDetailModal"
import { useAuth } from "@/contexts/AuthContext"
import { queryKeys } from "@/lib/queryKeys"
import {
  GuardianChildService,
  type MonthlyReadAloudDayDetail,
} from "@/services/guardianChildService"
import { DAILY_READ_ALOUD_GOAL_SECONDS } from "@/types/guardian"
import { canLinkChildren } from "@/utils/koreanAge"
import { navigateBackSmart } from "@/utils/navigateBack"
import { getKoreaDate } from "@/utils/timeUtils"

const GUARDIAN_DOT_COLORS = [
  "bg-teal-600 dark:bg-teal-400",
  "bg-amber-600 dark:bg-amber-400",
  "bg-rose-600 dark:bg-rose-400",
  "bg-violet-600 dark:bg-violet-400",
  "bg-sky-600 dark:bg-sky-400",
  "bg-lime-600 dark:bg-lime-400",
] as const

function dayCellClass(
  hasEntry: boolean,
  done: boolean,
  isToday: boolean,
): string {
  const base =
    "relative flex aspect-square flex-col items-center justify-center overflow-hidden rounded-lg border text-[11px] transition-colors"
  const todayRing = isToday
    ? " ring-2 ring-inset ring-emerald-600 dark:ring-emerald-400"
    : ""
  if (!hasEntry) {
    return `${base} border-theme-tertiary/70 bg-theme-primary/60 text-theme-secondary dark:border-white/10 dark:bg-black/20 dark:text-white/70${todayRing}`
  }
  if (done) {
    return `${base} border-emerald-600/50 bg-emerald-500/30 font-semibold text-emerald-950 dark:border-emerald-400/40 dark:bg-emerald-400/25 dark:text-white/90${todayRing}`
  }
  return `${base} border-amber-600/40 bg-amber-500/20 font-medium text-amber-950 dark:border-amber-400/35 dark:bg-amber-400/20 dark:text-white/85${todayRing}`
}

function currentYearMonth(): string {
  return getKoreaDate(new Date()).slice(0, 7)
}

function shiftYearMonth(yearMonth: string, delta: number): string {
  const [y, m] = yearMonth.split("-").map(Number)
  const d = new Date(y!, m! - 1 + delta, 1)
  const yy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, "0")
  return `${yy}-${mm}`
}

function formatYearMonthLabel(yearMonth: string): string {
  const [y, m] = yearMonth.split("-")
  return `${y}년 ${Number(m)}월`
}

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h}시간 ${m}분`
  if (m > 0) return `${m}분 ${sec > 0 ? `${sec}초` : ""}`.trim()
  return `${sec}초`
}

function formatDayLabel(date: string): string {
  const d = new Date(`${date}T12:00:00+09:00`)
  return d.toLocaleDateString("ko-KR", {
    month: "numeric",
    day: "numeric",
    weekday: "short",
  })
}

function daysInMonth(yearMonth: string): number {
  const [y, m] = yearMonth.split("-").map(Number)
  return new Date(y!, m!, 0).getDate()
}

/** 해당 월 1일의 요일 (0=일 … 6=토) */
function firstWeekday(yearMonth: string): number {
  const [y, m] = yearMonth.split("-").map(Number)
  return new Date(y!, m! - 1, 1).getDay()
}

/** 현재 월이면 오늘까지, 과거 월이면 그 달 전체 일수 */
function elapsedDaysInMonth(yearMonth: string): number {
  const nowYm = currentYearMonth()
  if (yearMonth < nowYm) return daysInMonth(yearMonth)
  if (yearMonth > nowYm) return 0
  return Number(getKoreaDate(new Date()).slice(8, 10))
}

type ChildDayRow = MonthlyReadAloudDayDetail

type ChildMonthInsight = {
  calendarDays: number
  dailyAverageSeconds: number
  goalDays: number
  partialDays: number
  emptyDaysElapsed: number
  goalRatePct: number
  longestEmptyStreak: number
  minutesShortOfDailyGoal: number
  tips: string[]
}

function buildChildMonthInsight(
  yearMonth: string,
  monthTotalSeconds: number,
  days: ChildDayRow[],
  guardians: Array<{ userId: string; displayName: string; isMe: boolean }>,
  monthByGuardian: Array<{ userId: string; displayName: string; seconds: number }>,
): ChildMonthInsight {
  const calendarDays = daysInMonth(yearMonth)
  const elapsed = Math.max(1, elapsedDaysInMonth(yearMonth))
  const dailyAverageSeconds = monthTotalSeconds / calendarDays
  const dayLookup = new Map(days.map((d) => [d.date, d.totalSeconds]))

  let goalDays = 0
  let partialDays = 0
  let emptyDaysElapsed = 0
  let longestEmptyStreak = 0
  let streak = 0

  for (let day = 1; day <= elapsed; day++) {
    const date = `${yearMonth}-${String(day).padStart(2, "0")}`
    const seconds = dayLookup.get(date) ?? 0
    if (seconds >= DAILY_READ_ALOUD_GOAL_SECONDS) {
      goalDays += 1
      streak = 0
    } else if (seconds > 0) {
      partialDays += 1
      streak = 0
    } else {
      emptyDaysElapsed += 1
      streak += 1
      longestEmptyStreak = Math.max(longestEmptyStreak, streak)
    }
  }

  const goalRatePct = Math.round((goalDays / elapsed) * 100)
  const minutesShortOfDailyGoal = Math.max(
    0,
    Math.ceil(
      (DAILY_READ_ALOUD_GOAL_SECONDS - dailyAverageSeconds) / 60,
    ),
  )

  const tips: string[] = []
  const nameHint = guardians.length >= 2 ? "우리 집" : "오늘"

  if (monthTotalSeconds === 0) {
    tips.push(
      `${formatYearMonthLabel(yearMonth)}에는 아직 읽어주기 기록이 없어요. 하루 15분만 시작해도 달력이 채워집니다.`,
    )
  } else if (dailyAverageSeconds < DAILY_READ_ALOUD_GOAL_SECONDS) {
    tips.push(
      `이 달 ${calendarDays}일 기준 하루 평균이 15분에 ${minutesShortOfDailyGoal}분 모자라요. 남은 날 조금씩만 더해도 평균이 바로 올라갑니다.`,
    )
  } else {
    tips.push(
      `하루 평균이 15분을 넘었어요. ${nameHint} 페이스를 이번 달 끝까지 유지해 보세요.`,
    )
  }

  if (emptyDaysElapsed >= 3) {
    tips.push(
      `읽어주지 않은 날이 ${emptyDaysElapsed}일이에요. 빈날을 이틀에 한 번만 줄여도 달성률이 눈에 띄게 달라집니다.`,
    )
  }

  if (longestEmptyStreak >= 3) {
    tips.push(
      `가장 긴 공백이 ${longestEmptyStreak}일 연속이었어요. 짧은 그림책 한 권이라도 이어서 읽어주면 공백이 줄어듭니다.`,
    )
  }

  if (partialDays >= 2 && goalDays < elapsed * 0.5) {
    tips.push(
      `읽어준 날 중 ${partialDays}일은 15분 미만이에요. 이미 연 날을 조금만 더 이어가면 달성일이 늘어요.`,
    )
  }

  if (guardians.length >= 2 && monthByGuardian.length > 0) {
    const top = monthByGuardian[0]!
    const total = monthByGuardian.reduce((s, r) => s + r.seconds, 0) || 1
    const share = Math.round((top.seconds / total) * 100)
    if (share >= 70) {
      tips.push(
        `읽어주기 시간의 ${share}%를 ${top.displayName}이(가) 담당했어요. 다른 보호자와 요일을 나눠 보면 부담이 줄어듭니다.`,
      )
    } else {
      tips.push(
        `보호자별로 시간이 나뉘어 쌓이고 있어요. 서로 빈날을 메워 주면 달성일이 더 빨리 늘어납니다.`,
      )
    }
  }

  if (goalRatePct >= 70 && tips.length < 3) {
    tips.push(
      `지금까지 15분 달성률이 ${goalRatePct}%예요. 이 흐름이면 한 달 습관으로 굳히기 좋은 구간입니다.`,
    )
  }

  return {
    calendarDays,
    dailyAverageSeconds,
    goalDays,
    partialDays,
    emptyDaysElapsed,
    goalRatePct,
    longestEmptyStreak,
    minutesShortOfDailyGoal,
    tips: tips.slice(0, 3),
  }
}

export default function MonthlyReadAloudPage() {
  const router = useRouter()
  const { isLoggedIn, loading, userUid, userData } = useAuth()
  const eligible = canLinkChildren(userData?.birthYear)
  const [yearMonth, setYearMonth] = useState(currentYearMonth)
  const [selectedChildIndex, setSelectedChildIndex] = useState(0)
  const [dayModal, setDayModal] = useState<{
    childName: string
    date: string
    day: MonthlyReadAloudDayDetail | null
    showGuardians: boolean
  } | null>(null)

  useEffect(() => {
    if (!loading && !isLoggedIn) router.replace("/login")
  }, [isLoggedIn, loading, router])

  useEffect(() => {
    if (!loading && isLoggedIn && userData && !eligible) {
      router.replace("/mypage")
    }
  }, [loading, isLoggedIn, userData, eligible, router])

  const monthlyQuery = useQuery({
    queryKey: queryKeys.guardian.monthlyReadAloud(userUid, yearMonth),
    queryFn: () => GuardianChildService.fetchMonthlyReadAloud(yearMonth),
    enabled: Boolean(userUid) && eligible,
    staleTime: 60_000,
  })

  const children = monthlyQuery.data?.children ?? []
  const dayCount = daysInMonth(yearMonth)
  const padStart = firstWeekday(yearMonth)

  useEffect(() => {
    if (children.length === 0) {
      setSelectedChildIndex(0)
      return
    }
    setSelectedChildIndex((prev) =>
      Math.min(Math.max(0, prev), children.length - 1),
    )
  }, [children.length, yearMonth])

  const colorByGuardianId = useMemo(() => {
    const ids = [
      ...new Set(
        children.flatMap((c) => c.guardians.map((g) => g.userId)),
      ),
    ].sort()
    const map = new Map<string, string>()
    ids.forEach((id, i) => {
      map.set(id, GUARDIAN_DOT_COLORS[i % GUARDIAN_DOT_COLORS.length]!)
    })
    return map
  }, [children])

  const childInsights = useMemo(() => {
    return children.map((child) =>
      buildChildMonthInsight(
        yearMonth,
        child.monthTotalSeconds,
        child.days,
        child.guardians,
        child.monthByGuardian,
      ),
    )
  }, [children, yearMonth])

  const kidsDailyAverageSeconds = useMemo(() => {
    if (children.length === 0) return 0
    const sum = children.reduce((acc, child) => {
      return acc + child.monthTotalSeconds / dayCount
    }, 0)
    return sum / children.length
  }, [children, dayCount])

  if (loading || !isLoggedIn || !eligible) return null

  return (
    <div className="min-h-screen bg-theme-gradient pb-24">
      <div className="container mx-auto max-w-2xl px-4 py-6">
        <header className="mb-6">
          <button
            type="button"
            onClick={() => navigateBackSmart(router, "/")}
            className="mb-3 inline-flex items-center gap-1 text-sm text-theme-secondary"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            뒤로
          </button>
          <h1 className="text-2xl font-bold text-theme-primary">
            월별 읽어주기
          </h1>
          <p className="mt-1 text-sm text-theme-secondary">
            자녀별로 한 달 동안 누가 얼마만큼 읽어줬는지 볼 수 있습니다.
            보호자가 둘 이상이면 날짜마다 보호자별 시간이 함께 표시됩니다.
          </p>
        </header>

        <div className="mb-6 flex items-center justify-between gap-3 rounded-xl border-card bg-theme-secondary px-3 py-2.5 shadow-sm">
          <button
            type="button"
            onClick={() => setYearMonth((ym) => shiftYearMonth(ym, -1))}
            className="rounded-lg p-2 text-theme-secondary hover:bg-theme-tertiary hover:text-theme-primary"
            aria-label="이전 달"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <p className="text-sm font-semibold text-theme-primary">
            {formatYearMonthLabel(yearMonth)}
          </p>
          <button
            type="button"
            onClick={() => setYearMonth((ym) => shiftYearMonth(ym, 1))}
            className="rounded-lg p-2 text-theme-secondary hover:bg-theme-tertiary hover:text-theme-primary disabled:pointer-events-none disabled:opacity-40"
            aria-label="다음 달"
            disabled={yearMonth >= currentYearMonth()}
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>

        {monthlyQuery.isPending ? (
          <p className="py-12 text-center text-sm text-theme-secondary">
            불러오는 중…
          </p>
        ) : monthlyQuery.isError ? (
          <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {monthlyQuery.error instanceof Error
              ? monthlyQuery.error.message
              : "현황을 불러오지 못했습니다."}
          </p>
        ) : children.length === 0 ? (
          <p className="rounded-xl border border-dashed border-theme-tertiary p-8 text-center text-sm text-theme-secondary">
            연결된 자녀가 없습니다. 자녀 관리에서 먼저 연결해 주세요.
          </p>
        ) : (
          <div className="space-y-6">
            <section className="rounded-xl border border-emerald-600/35 bg-emerald-500/15 p-4 shadow-sm dark:border-emerald-400/40 dark:bg-emerald-400/15">
              <h2 className="text-sm font-semibold text-theme-primary">
                {formatYearMonthLabel(yearMonth)} 한눈에
              </h2>
              <p className="mt-1 text-xs text-theme-secondary">
                {dayCount}일 기준 · 자녀 {children.length}명의 하루 평균
              </p>
              <p className="mt-3 text-2xl font-bold tabular-nums text-emerald-800 dark:text-emerald-300">
                {formatClock(Math.round(kidsDailyAverageSeconds))}
                <span className="ml-1 text-sm font-medium text-theme-secondary">
                  / 자녀·하루
                </span>
              </p>
              <p className="mt-2 text-xs leading-relaxed text-theme-primary/85 dark:text-theme-primary">
                {kidsDailyAverageSeconds >= DAILY_READ_ALOUD_GOAL_SECONDS
                  ? "자녀 평균이 하루 15분을 넘겼어요. 이 페이스면 습관으로 자리잡기 좋습니다."
                  : `자녀 평균이 하루 15분보다 ${Math.ceil((DAILY_READ_ALOUD_GOAL_SECONDS - kidsDailyAverageSeconds) / 60)}분 적어요. 한 명만 더 챙겨 읽어도 평균이 바로 올라갑니다.`}
              </p>
            </section>

            {children.length === 2 ? (
              <div
                className="flex gap-2 rounded-xl border border-theme-tertiary bg-theme-secondary p-1.5 shadow-sm dark:border-white/15"
                role="tablist"
                aria-label="자녀 선택"
              >
                {children.map((child, index) => {
                  const selected = index === selectedChildIndex
                  return (
                    <button
                      key={child.childUserId}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setSelectedChildIndex(index)}
                      className={`min-w-0 flex-1 truncate rounded-lg border px-3 py-2.5 text-sm font-semibold transition-colors ${
                        selected
                          ? "border-emerald-600/45 bg-emerald-500/20 text-theme-primary shadow-sm dark:border-emerald-400/50 dark:bg-emerald-400/20 dark:text-emerald-50"
                          : "border-transparent bg-theme-tertiary/50 text-theme-tertiary hover:border-theme-tertiary hover:bg-theme-tertiary hover:text-theme-secondary dark:bg-black/20"
                      }`}
                    >
                      {child.childDisplayName}
                    </button>
                  )
                })}
              </div>
            ) : null}

            {children.length >= 3 ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border-card bg-theme-secondary px-3 py-2.5 shadow-sm">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedChildIndex((prev) =>
                      prev <= 0 ? children.length - 1 : prev - 1,
                    )
                  }
                  className="rounded-lg p-2 text-theme-secondary hover:bg-theme-tertiary hover:text-theme-primary"
                  aria-label="이전 자녀"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <p className="min-w-0 truncate text-center text-sm font-semibold text-theme-primary">
                  {children[selectedChildIndex]?.childDisplayName}
                  <span className="ml-1.5 font-normal text-theme-tertiary">
                    {selectedChildIndex + 1}/{children.length}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedChildIndex((prev) =>
                      prev >= children.length - 1 ? 0 : prev + 1,
                    )
                  }
                  className="rounded-lg p-2 text-theme-secondary hover:bg-theme-tertiary hover:text-theme-primary"
                  aria-label="다음 자녀"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </div>
            ) : null}

            {(() => {
              const childIndex = Math.min(
                selectedChildIndex,
                Math.max(0, children.length - 1),
              )
              const child = children[childIndex]
              if (!child) return null
              const showGuardians = child.guardians.length >= 2
              const dayLookup = new Map(
                child.days.map((d) => [d.date, d] as const),
              )
              const insight = childInsights[childIndex]!
              const avgProgress = Math.min(
                1,
                insight.dailyAverageSeconds / DAILY_READ_ALOUD_GOAL_SECONDS,
              )

              return (
                <section
                  key={child.childUserId}
                  className="rounded-xl border-card bg-theme-secondary p-4 shadow-sm sm:p-5"
                >
                  <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="text-lg font-semibold text-theme-primary">
                        {child.childDisplayName}
                      </h2>
                      <p className="mt-0.5 text-xs text-theme-tertiary">
                        15분 달성 {insight.goalDays}일 · 합계{" "}
                        {formatClock(child.monthTotalSeconds)}
                      </p>
                    </div>
                  </div>

                  <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="rounded-lg border border-theme-tertiary/70 bg-theme-primary/50 px-3 py-2.5 dark:border-white/10 dark:bg-black/20">
                      <p className="text-[10px] font-medium text-theme-tertiary">
                        하루 평균
                      </p>
                      <p className="mt-0.5 text-sm font-bold tabular-nums text-theme-primary">
                        {formatClock(Math.round(insight.dailyAverageSeconds))}
                      </p>
                      <p className="mt-0.5 text-[10px] text-theme-tertiary">
                        {insight.calendarDays}일 기준
                      </p>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-theme-tertiary">
                        <div
                          className={`h-full rounded-full ${
                            avgProgress >= 1
                              ? "bg-emerald-500"
                              : "bg-amber-500"
                          }`}
                          style={{ width: `${Math.round(avgProgress * 100)}%` }}
                        />
                      </div>
                    </div>
                    <div className="rounded-lg border border-theme-tertiary/70 bg-theme-primary/50 px-3 py-2.5 dark:border-white/10 dark:bg-black/20">
                      <p className="text-[10px] font-medium text-theme-tertiary">
                        달성률
                      </p>
                      <p className="mt-0.5 text-sm font-bold tabular-nums text-theme-primary">
                        {insight.goalRatePct}%
                      </p>
                      <p className="mt-0.5 text-[10px] text-theme-tertiary">
                        {insight.goalDays}일 / {elapsedDaysInMonth(yearMonth)}일
                      </p>
                    </div>
                    <div className="rounded-lg border border-theme-tertiary/70 bg-theme-primary/50 px-3 py-2.5 dark:border-white/10 dark:bg-black/20">
                      <p className="text-[10px] font-medium text-theme-tertiary">
                        빈날
                      </p>
                      <p className="mt-0.5 text-sm font-bold tabular-nums text-theme-primary">
                        {insight.emptyDaysElapsed}일
                      </p>
                      <p className="mt-0.5 text-[10px] text-theme-tertiary">
                        최장 공백 {insight.longestEmptyStreak}일
                      </p>
                    </div>
                    <div className="rounded-lg border border-theme-tertiary/70 bg-theme-primary/50 px-3 py-2.5 dark:border-white/10 dark:bg-black/20">
                      <p className="text-[10px] font-medium text-theme-tertiary">
                        평균 부족분
                      </p>
                      <p className="mt-0.5 text-sm font-bold tabular-nums text-theme-primary">
                        {insight.minutesShortOfDailyGoal === 0
                          ? "목표 도달"
                          : `${insight.minutesShortOfDailyGoal}분`}
                      </p>
                      <p className="mt-0.5 text-[10px] text-theme-tertiary">
                        하루 15분 대비
                      </p>
                    </div>
                  </div>

                  {insight.tips.length > 0 ? (
                    <details className="group mb-4 rounded-lg border border-amber-700/30 bg-amber-50 open:pb-2.5 dark:border-amber-300/35 dark:bg-amber-950/55">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-[11px] font-semibold text-amber-950 marker:content-none dark:text-amber-50 [&::-webkit-details-marker]:hidden">
                        <span>이번 달 읽어주기 팁 · {insight.tips.length}개</span>
                        <ChevronDown
                          className="h-3.5 w-3.5 shrink-0 text-amber-800 transition-transform group-open:rotate-180 dark:text-amber-200"
                          aria-hidden
                        />
                      </summary>
                      <ul className="space-y-1.5 border-t border-amber-700/15 px-3 pt-2 dark:border-amber-200/15">
                        {insight.tips.map((tip) => (
                          <li
                            key={tip}
                            className="text-xs leading-relaxed text-amber-950/90 dark:text-amber-50/95"
                          >
                            · {tip}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}

                  {showGuardians && (
                    <ul className="mb-3 flex flex-wrap gap-2">
                      {child.guardians.map((g) => (
                        <li
                          key={g.userId}
                          className="inline-flex items-center gap-1.5 rounded-full bg-theme-tertiary/70 px-2.5 py-1 text-xs text-theme-secondary"
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${colorByGuardianId.get(g.userId) ?? "bg-theme-tertiary"}`}
                            aria-hidden
                          />
                          {g.displayName}
                          {child.monthByGuardian.find(
                            (r) => r.userId === g.userId,
                          ) ? (
                            <span className="font-semibold tabular-nums text-theme-primary">
                              {formatClock(
                                child.monthByGuardian.find(
                                  (r) => r.userId === g.userId,
                                )!.seconds,
                              )}
                            </span>
                          ) : (
                            <span className="tabular-nums">0초</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {!showGuardians && child.monthByGuardian[0] && (
                    <p className="mb-3 text-xs text-theme-secondary">
                      {child.monthByGuardian[0].displayName} ·{" "}
                      {formatClock(child.monthTotalSeconds)}
                    </p>
                  )}

                  <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-theme-secondary">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded border border-theme-tertiary/70 bg-theme-primary/60 dark:border-white/10 dark:bg-black/20" />
                      없음
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded border border-amber-600/40 bg-amber-500/20 dark:border-amber-400/35 dark:bg-amber-400/20" />
                      진행
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded border border-emerald-600/50 bg-emerald-500/30 dark:border-emerald-400/40 dark:bg-emerald-400/25" />
                      15분 달성
                    </span>
                  </div>
                  <div className="mb-1.5 grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-theme-secondary">
                    {["일", "월", "화", "수", "목", "금", "토"].map((w) => (
                      <span key={w}>{w}</span>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-1.5">
                    {Array.from({ length: padStart }, (_, i) => (
                      <div key={`pad-${i}`} className="aspect-square" />
                    ))}
                    {Array.from({ length: dayCount }, (_, i) => {
                      const day = i + 1
                      const date = `${yearMonth}-${String(day).padStart(2, "0")}`
                      const entry = dayLookup.get(date)
                      const seconds = entry?.totalSeconds ?? 0
                      const done = seconds >= DAILY_READ_ALOUD_GOAL_SECONDS
                      const progress = Math.min(
                        1,
                        seconds / DAILY_READ_ALOUD_GOAL_SECONDS,
                      )
                      const isToday = date === getKoreaDate(new Date())
                      return (
                        <button
                          key={date}
                          type="button"
                          onClick={() =>
                            setDayModal({
                              childName: child.childDisplayName,
                              date,
                              day: entry
                                ? {
                                    ...entry,
                                    byBook: entry.byBook ?? [],
                                  }
                                : {
                                    date,
                                    totalSeconds: 0,
                                    byGuardian: [],
                                    byBook: [],
                                  },
                              showGuardians,
                            })
                          }
                          className={`${dayCellClass(Boolean(entry), done, isToday)} cursor-pointer hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60`}
                          title={
                            entry
                              ? `${formatDayLabel(date)} · ${formatClock(seconds)}`
                              : formatDayLabel(date)
                          }
                          aria-label={`${formatDayLabel(date)} 읽어주기 상세`}
                        >
                          {entry && !done ? (
                            <span
                              className="absolute inset-x-0 bottom-0 bg-amber-600/35 dark:bg-amber-300/30"
                              style={{ height: `${Math.max(12, Math.round(progress * 100))}%` }}
                              aria-hidden
                            />
                          ) : null}
                          <span className="absolute inset-0 z-[1] flex items-center justify-center tabular-nums leading-none">
                            {day}
                          </span>
                          {done ? (
                            <Check
                              className="absolute bottom-0.5 left-1/2 z-[1] h-2.5 w-2.5 -translate-x-1/2 text-emerald-800 dark:text-emerald-200"
                              strokeWidth={2.5}
                              aria-hidden
                            />
                          ) : entry && showGuardians ? (
                            <span className="absolute bottom-0.5 left-1/2 z-[1] flex -translate-x-1/2 gap-0.5">
                              {entry.byGuardian.slice(0, 3).map((g) => (
                                <span
                                  key={g.userId}
                                  className={`h-1.5 w-1.5 rounded-full ring-1 ring-white/80 dark:ring-black/40 ${colorByGuardianId.get(g.userId) ?? "bg-theme-tertiary"}`}
                                />
                              ))}
                            </span>
                          ) : null}
                        </button>
                      )
                    })}
                  </div>

                  {child.days.length > 0 ? (
                    <ul className="mt-4 space-y-2 border-t border-theme-tertiary/60 pt-3">
                      {[...child.days].reverse().map((day) => (
                        <li
                          key={day.date}
                          className="rounded-lg bg-theme-tertiary/40 px-3 py-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium text-theme-primary">
                              {formatDayLabel(day.date)}
                            </span>
                            <span className="text-xs font-semibold tabular-nums text-theme-secondary">
                              {formatClock(day.totalSeconds)}
                              {day.totalSeconds >=
                              DAILY_READ_ALOUD_GOAL_SECONDS ? (
                                <span className="ml-1 text-green-600 dark:text-green-400">
                                  달성
                                </span>
                              ) : null}
                            </span>
                          </div>
                          {showGuardians ? (
                            <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
                              {day.byGuardian.map((g) => (
                                <li
                                  key={g.userId}
                                  className="inline-flex items-center gap-1 text-xs text-theme-secondary"
                                >
                                  <span
                                    className={`h-1.5 w-1.5 rounded-full ${colorByGuardianId.get(g.userId) ?? "bg-theme-tertiary"}`}
                                    aria-hidden
                                  />
                                  {g.displayName}{" "}
                                  <span className="font-medium tabular-nums text-theme-primary">
                                    {formatClock(g.seconds)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-4 border-t border-theme-tertiary/60 pt-3 text-center text-xs text-theme-tertiary">
                      이 달에는 읽어주기 기록이 없습니다.
                    </p>
                  )}
                </section>
              )
            })()}
          </div>
        )}
      </div>

      <ReadAloudDayDetailModal
        isOpen={Boolean(dayModal)}
        onClose={() => setDayModal(null)}
        childName={dayModal?.childName ?? ""}
        dateLabel={dayModal ? formatDayLabel(dayModal.date) : ""}
        day={dayModal?.day ?? null}
        showGuardians={dayModal?.showGuardians ?? false}
      />
    </div>
  )
}
