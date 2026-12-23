"use client"

import { useState, useEffect, useMemo, useRef } from "react"
import Image from "next/image"
import {
  BookOpen,
  Clock,
  TrendingUp,
  Target,
  Bookmark,
  CheckCircle,
  Calendar,
  Star,
  Trophy,
  Zap,
  Timer,
  Flame,
  ChevronRight,
} from "lucide-react"
import { useRouter } from "next/navigation"
import { withReturnQuery } from "@/utils/navigateBack"
import { Book } from "@/types/book"
import { useAuth } from "@/contexts/AuthContext"
import { useSettings } from "@/contexts/SettingsContext"
import { useData } from "@/contexts/DataContext"
// 체크리스트 컴포넌트 (현재 사용하지 않음, 나중에 사용할 수 있도록 유지)
// import LongTermChecklistSection from "@/components/LongTermChecklistSection"

import { formatDisplayExperienceString } from "@/utils/experienceUtils"
import {
  getLastWeekRangeKST,
  getLastWeekISOStringKST,
  getWeekdayLabelKST,
} from "@/utils/timeUtils"
import { sortBooksByRecentlyRead } from "@/utils/booksSortByLastRead"
import WeeklyReadingTimeCard from "@/components/WeeklyReadingTimeCard"
import DailyReadAloudCard from "@/components/DailyReadAloudCard"
import WeeklyRecapModal, { DaySummary } from "@/components/WeeklyRecapModal"
import BookStatusPeriodModal from "@/components/statistics/BookStatusPeriodModal"
import { buildCompletionEvents } from "@/utils/completionEvents"
import {
  buildSessionsByBookId,
  getBookRegisteredDate,
  getEffectiveReadingStartDate,
} from "@/utils/bookPeriodStatistics"
import type { BookStatModalMetricKey } from "@/types/bookPeriodStatistics"
import { HomePageSkeleton } from "@/components/skeletons"

const WEEKLY_RECAP_STORAGE_KEY = "weeklyRecapShown_"

function currentYearMonth(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`
}

function isCurrentMonthYmd(ymd: string | null): boolean {
  return Boolean(ymd?.startsWith(currentYearMonth()))
}

function HomeStatText({
  label,
  value,
  hint,
}: {
  label: string
  value: string
  hint: string
}) {
  return (
    <div className="ml-2 min-w-0">
      <p className="text-xs font-medium text-theme-secondary">{label}</p>
      <p className="text-lg font-bold tabular-nums text-theme-primary">{value}</p>
      <p className="truncate text-[11px] text-theme-secondary">{hint}</p>
    </div>
  )
}

export default function Home() {
  const router = useRouter()
  const { user, userData, loading, isLoggedIn, userUid } = useAuth()
  const { settings } = useSettings()
  const {
    allBooks,
    allReadingSessions,
    allRereads,
    userStatistics,
    userDataInitialized,
  } = useData()

  const completionEvents = useMemo(
    () => buildCompletionEvents(allBooks, allRereads),
    [allBooks, allRereads],
  )
  const sessionsByBookId = useMemo(
    () => buildSessionsByBookId(allReadingSessions),
    [allReadingSessions],
  )
  const totalBooks = allBooks.length
  const readingBooks = allBooks.filter((book) => book.status === "reading")
  const wantToReadBooks = allBooks.filter(
    (book) => book.status === "want-to-read",
  )
  const onHoldBooks = allBooks.filter((book) => book.status === "on-hold")
  const completedTimes = completionEvents.length
  const completedUniqueBooks = new Set(
    completionEvents.map((event) => event.book.id),
  ).size
  const registeredThisMonth = allBooks.filter((book) =>
    isCurrentMonthYmd(getBookRegisteredDate(book)),
  ).length
  const readingStartedThisMonth = allBooks.filter((book) =>
    isCurrentMonthYmd(
      getEffectiveReadingStartDate(book, sessionsByBookId.get(book.id)),
    ),
  ).length
  const wantToReadThisMonth = wantToReadBooks.filter((book) =>
    isCurrentMonthYmd(getBookRegisteredDate(book)),
  ).length
  const ratedBooks = allBooks.filter((book) => book.rating > 0).length
  const averageRating =
    totalBooks === 0
      ? 0
      : allBooks.reduce((acc, book) => acc + book.rating, 0) / totalBooks

  const [showRecapModal, setShowRecapModal] = useState(false)
  const [bookStatModal, setBookStatModal] = useState<BookStatModalMetricKey | null>(
    null,
  )
  const [recapData, setRecapData] = useState<{
    weekLabel: string
    daySummaries: DaySummary[]
    totalSeconds: number
    goalHours: number
    goalMet: boolean
    bonusExp: number | null
  } | null>(null)

  const RECENT_BOOKS_LIMIT = 4
  const [homeBooksTab, setHomeBooksTab] = useState<"reading" | "recent">(
    "reading",
  )
  /** 같은 주·같은 lastWeekISO에 대해 요약 로드를 한 번만 시도 (의존성 재실행 시 모달 반복 방지) */
  const weeklyRecapLoadRef = useRef<string | null>(null)

  const recentReadingBooks = useMemo(() => {
    const reading = allBooks.filter((b) => b.status === "reading")
    return sortBooksByRecentlyRead(reading, allReadingSessions).slice(
      0,
      RECENT_BOOKS_LIMIT,
    )
  }, [allBooks, allReadingSessions])

  // 지난주 독서 요약: 확인 전까지 표시. 확인 시 해당 지난주 키를 저장하고,
  // 다음 월요일이 되면 lastWeekISO가 바뀌어 다시 등장한다.
  useEffect(() => {
    if (!userUid || !userDataInitialized) return

    const lastWeekISO = getLastWeekISOStringKST()
    if (
      typeof window !== "undefined" &&
      localStorage.getItem(WEEKLY_RECAP_STORAGE_KEY + lastWeekISO)
    ) {
      return
    }

    if (weeklyRecapLoadRef.current === lastWeekISO) return
    weeklyRecapLoadRef.current = lastWeekISO

    try {
      const { monday, sunday } = getLastWeekRangeKST()
      const weekLabel = `${monday.slice(5).replace("-", "/")} ~ ${sunday.slice(5).replace("-", "/")}`
      const inRange = allReadingSessions.filter(
        (s) => s.date >= monday && s.date <= sunday,
      )
      const totalSeconds = inRange.reduce((sum, s) => sum + (s.duration ?? 0), 0)
      const goalHours =
        userStatistics?.weeklyReadingGoalHours ??
        settings.weeklyReadingGoalHours ??
        5
      const goalMet = totalSeconds >= goalHours * 3600
      const bonusExp =
        userStatistics?.lastWeeklyBonusWeek === lastWeekISO ? goalHours * 20 : null

      const byDate: Record<string, { bookId: string; duration: number }[]> = {}
      inRange.forEach((s) => {
        if (!byDate[s.date]) byDate[s.date] = []
        const existing = byDate[s.date].find((x) => x.bookId === s.bookId)
        if (existing) existing.duration += s.duration ?? 0
        else byDate[s.date].push({ bookId: s.bookId, duration: s.duration ?? 0 })
      })
      const daySummaries: DaySummary[] = Object.keys(byDate)
        .sort()
        .map((date) => {
          const items = byDate[date].map(({ bookId, duration }) => ({
            bookTitle:
              allBooks.find((b) => b.id === bookId)?.title ?? "알 수 없는 책",
            duration,
          }))
          return {
            date,
            weekday: getWeekdayLabelKST(date),
            items,
          }
        })

      setRecapData({
        weekLabel,
        daySummaries,
        totalSeconds,
        goalHours,
        goalMet,
        bonusExp,
      })
      setShowRecapModal(true)
    } catch (e) {
      console.error("Failed to load weekly recap:", e)
    }
  }, [
    userUid,
    userDataInitialized,
    allReadingSessions,
    userStatistics,
    settings.weeklyReadingGoalHours,
    allBooks,
  ])

  const handleCloseRecapModal = () => {
    const lastWeekISO = getLastWeekISOStringKST()
    if (typeof window !== "undefined") {
      localStorage.setItem(WEEKLY_RECAP_STORAGE_KEY + lastWeekISO, "1")
    }
    setShowRecapModal(false)
    setRecapData(null)
  }

  const recentAddedBooks = useMemo(() => {
    const createdMs = (book: Book) => {
      if (!book.created_at) return 0
      const t = new Date(book.created_at).getTime()
      return Number.isFinite(t) ? t : 0
    }
    return [...allBooks]
      .sort((a, b) => {
        const diff = createdMs(b) - createdMs(a)
        if (diff !== 0) return diff
        // 동일 시각(또는 둘 다 없음)이면 id로 안정 정렬
        return b.id.localeCompare(a.id)
      })
      .slice(0, RECENT_BOOKS_LIMIT)
  }, [allBooks])

  useEffect(() => {
    if (!loading && !isLoggedIn) {
      router.push("/login")
    }
  }, [isLoggedIn, loading, router])

  const handleBookClick = (bookId: string) => {
    router.push(
      withReturnQuery(`/book/${bookId}/${userUid || "1"}`, "/"),
    )
  }

  const homeBooksList =
    homeBooksTab === "reading" ? recentReadingBooks : recentAddedBooks
  const homeBooksEmptyLabel =
    homeBooksTab === "reading"
      ? "읽는 중인 책이 없습니다"
      : "등록한 책이 없습니다"
  const readingBooksCount = readingBooks.length

  if (loading) {
    return <HomePageSkeleton />
  }

  if (!isLoggedIn) {
    return null
  }

  return (
    <div className='min-h-screen bg-theme-gradient pb-20'>
      <div className='container mx-auto px-4 py-6'>
        <header className='mb-6'>
          <div className='mb-4'>
            <h1 className='text-3xl font-bold text-theme-primary'>
              📚 독서 기록장
            </h1>
          </div>
          <p className='text-theme-secondary text-sm'>
            나만의 독서 여정을 기록하고 관리해보세요
          </p>
          {user && (
            <p className='text-sm text-theme-tertiary mt-1'>
              안녕하세요, {userData?.displayName?.trim() || user?.displayName || "사용자"}님!
            </p>
          )}
        </header>
        {/* 장기 체크리스트 섹션 - 현재 서비스에서는 사용하지 않음 */}
        {/* 나중에 사용할 수 있도록 컴포넌트로 분리되어 있음 */}
        {/* 
        {userUid && (
          <LongTermChecklistSection
            userUid={userUid}
            onChecklistComplete={() => {
              // 체크리스트 완료 후 처리 로직
            }}
          />
        )}
        */}

        {/* 이번 주 독서 시간 카드 */}
        {userUid && (
          <div className='mb-6 flex flex-col gap-6'>
            <WeeklyReadingTimeCard userId={userUid} />
            <DailyReadAloudCard />
          </div>
        )}

        {/* 사용자 통계 섹션 */}
        {userStatistics && (
          <div className='mb-6 bg-theme-secondary rounded-lg p-6 shadow-sm border-card'>
            <h2 className='text-lg font-semibold text-theme-primary mb-4'>
              📊 나의 독서 현황
            </h2>
            {(() => {
              const actualExp = userStatistics.experience || 0
              const displayExp = formatDisplayExperienceString(actualExp)
              console.log("[메인 페이지] 사용자 통계:", {
                user_id: userUid,
                level: userStatistics.level || 1,
                actualExperience: actualExp,
                displayExperience: displayExp,
                totalReadingTime: userStatistics.totalReadingTime || 0,
              })
              return null
            })()}
            <div className='grid grid-cols-3 gap-y-5 gap-x-6'>
              <div className='text-center'>
                <div className='flex items-center justify-center mb-2'>
                  <Trophy className='h-6 w-6 text-yellow-500' />
                </div>
                <p className='text-xs text-theme-secondary mb-1'>레벨</p>
                <p className='text-lg font-bold text-theme-primary'>
                  Lv.{userStatistics.level || 1}
                </p>
              </div>

              <div className='text-center'>
                <div className='flex items-center justify-center mb-2'>
                  <Zap className='h-6 w-6 text-purple-500' />
                </div>
                <p className='text-xs text-theme-secondary mb-1'>경험치</p>
                <p className='text-lg font-bold text-theme-primary'>
                  {formatDisplayExperienceString(userStatistics.experience || 0)} EXP
                </p>
              </div>

              <div className='text-center'>
                <div className='flex items-center justify-center mb-2'>
                  <Clock className='h-6 w-6 accent-theme-primary' />
                </div>
                <p className='text-xs text-theme-secondary mb-1'>
                  총 독서 시간
                </p>
                <p className='text-lg font-bold text-theme-primary'>
                  {Math.floor(userStatistics.totalReadingTime / 3600)}시간{" "}
                  {Math.floor((userStatistics.totalReadingTime % 3600) / 60)}분
                </p>
              </div>

              <div className='text-center'>
                <div className='flex items-center justify-center mb-2'>
                  <BookOpen className='h-6 w-6 text-green-500' />
                </div>
                <p className='text-xs text-theme-secondary mb-1'>독서 세션</p>
                <p className='text-lg font-bold text-theme-primary'>
                  {userStatistics.totalSessions}회
                </p>
              </div>

              <div className='text-center'>
                <div className='flex items-center justify-center mb-2'>
                  <Timer className='h-6 w-6 text-blue-500' />
                </div>
                <p className='text-xs text-theme-secondary mb-1'>평균 세션</p>
                <p className='text-lg font-bold text-theme-primary'>
                  {Math.floor(userStatistics.averageSessionTime / 60)}분
                </p>
              </div>

              <div className='text-center'>
                <div className='flex items-center justify-center mb-2'>
                  <Flame className='h-6 w-6 text-orange-500' />
                </div>
                <p className='text-xs text-theme-secondary mb-1'>연속 독서일</p>
                <p className='text-lg font-bold text-theme-primary'>
                  {userStatistics.readingStreak}일
                </p>
              </div>
            </div>
          </div>
        )}

        {/* 책 통계 카드 */}
        <div className='grid grid-cols-2 gap-2 mb-6'>
          <button
            type='button'
            onClick={() => setBookStatModal("registered")}
            className='bg-theme-secondary rounded-lg p-3 shadow-sm border-card text-left transition-colors hover:bg-theme-tertiary/30 active:scale-[0.98]'
          >
            <div className='flex items-center'>
              <BookOpen className='h-5 w-5 shrink-0 accent-theme-primary' />
              <HomeStatText
                label='총 등록된 책'
                value={`${totalBooks}권`}
                hint={`이번 달 ${registeredThisMonth}권`}
              />
            </div>
          </button>

          <button
            type='button'
            onClick={() => setBookStatModal("reading")}
            className='bg-theme-secondary rounded-lg p-3 shadow-sm border-card text-left transition-colors hover:bg-theme-tertiary/30 active:scale-[0.98]'
          >
            <div className='flex items-center'>
              <Bookmark className='h-5 w-5 shrink-0 text-green-500' />
              <HomeStatText
                label='읽는 중'
                value={`${readingBooks.length}권`}
                hint={`이번 달 시작 ${readingStartedThisMonth}권`}
              />
            </div>
          </button>

          <button
            type='button'
            onClick={() => setBookStatModal("completed")}
            className='bg-theme-secondary rounded-lg p-3 shadow-sm border-card text-left transition-colors hover:bg-theme-tertiary/30 active:scale-[0.98]'
          >
            <div className='flex items-center'>
              <CheckCircle className='h-5 w-5 shrink-0 text-green-600' />
              <HomeStatText
                label='완독 횟수'
                value={`${completedTimes}회`}
                hint={`책 ${completedUniqueBooks}권`}
              />
            </div>
          </button>

          <button
            type='button'
            onClick={() => setBookStatModal("wantToRead")}
            className='bg-theme-secondary rounded-lg p-3 shadow-sm border-card text-left transition-colors hover:bg-theme-tertiary/30 active:scale-[0.98]'
          >
            <div className='flex items-center'>
              <Calendar className='h-5 w-5 shrink-0 text-purple-500' />
              <HomeStatText
                label='읽고 싶은 책'
                value={`${wantToReadBooks.length}권`}
                hint={`이번 달 ${wantToReadThisMonth}권`}
              />
            </div>
          </button>

          <div className='bg-theme-secondary rounded-lg p-3 shadow-sm border-card'>
            <div className='flex items-center'>
              <Clock className='h-5 w-5 shrink-0 text-orange-500' />
              <HomeStatText
                label='보류 중'
                value={`${onHoldBooks.length}권`}
                hint={`전체 ${totalBooks}권 중`}
              />
            </div>
          </div>

          <div className='bg-theme-secondary rounded-lg p-3 shadow-sm border-card'>
            <div className='flex items-center'>
              <Star className='h-5 w-5 shrink-0 text-yellow-500' />
              <HomeStatText
                label='평균 평점'
                value={averageRating.toFixed(1)}
                hint={`평점 ${ratedBooks}권`}
              />
            </div>
          </div>
        </div>

        {/* 최근 책: 읽는 중 / 최근 등록 탭 */}
        <div className='mb-6'>
          <div className='mb-3 flex items-center justify-between gap-3'>
            <h2 className='text-lg font-semibold text-theme-primary'>내 책</h2>
            <button
              type='button'
              onClick={() =>
                router.push(
                  homeBooksTab === "reading"
                    ? "/books?tab=reading"
                    : "/books?tab=want-to-read",
                )
              }
              className='shrink-0 text-sm text-accent-theme hover:underline'
            >
              {homeBooksTab === "reading" ? "읽는 중 전체" : "읽을 책 전체"} →
            </button>
          </div>

          <div
            className='mb-3 grid grid-cols-2 rounded-lg bg-theme-tertiary p-1'
            role='tablist'
            aria-label='최근 책 보기'
          >
            <button
              id='home-books-reading-tab'
              type='button'
              role='tab'
              aria-selected={homeBooksTab === "reading"}
              aria-controls='home-books-panel'
              onClick={() => setHomeBooksTab("reading")}
              className={`rounded-md px-3 py-2 text-sm font-semibold transition-colors ${
                homeBooksTab === "reading"
                  ? "bg-theme-secondary text-theme-primary shadow-sm"
                  : "text-theme-secondary"
              }`}
            >
              읽는 중
              {readingBooksCount > 0 ? (
                <span className='ml-1 tabular-nums opacity-70'>
                  {readingBooksCount}
                </span>
              ) : null}
            </button>
            <button
              id='home-books-recent-tab'
              type='button'
              role='tab'
              aria-selected={homeBooksTab === "recent"}
              aria-controls='home-books-panel'
              onClick={() => setHomeBooksTab("recent")}
              className={`rounded-md px-3 py-2 text-sm font-semibold transition-colors ${
                homeBooksTab === "recent"
                  ? "bg-theme-secondary text-theme-primary shadow-sm"
                  : "text-theme-secondary"
              }`}
            >
              최근 등록
            </button>
          </div>

          <div
            id='home-books-panel'
            role='tabpanel'
            aria-labelledby={
              homeBooksTab === "reading"
                ? "home-books-reading-tab"
                : "home-books-recent-tab"
            }
            className='overflow-hidden rounded-lg border-card bg-theme-secondary shadow-sm'
          >
            <div className='max-h-[220px] overflow-y-auto px-4'>
              {homeBooksList.length === 0 ? (
                <div className='py-6 text-center text-sm text-theme-tertiary'>
                  {homeBooksEmptyLabel}
                </div>
              ) : (
                <div>
                  {homeBooksList.map((book: Book) => (
                    <div
                      key={book.id}
                      onClick={() => handleBookClick(book.id)}
                      className='-mx-1 flex cursor-pointer items-center gap-3 rounded-lg border border-transparent px-3 py-2.5 transition-colors first:pt-3 last:pb-3 hover:border-theme-tertiary/50 hover:bg-theme-tertiary/40 active:bg-theme-tertiary/50'
                    >
                      <div className='relative h-12 w-10 shrink-0 overflow-hidden rounded-md bg-theme-tertiary'>
                        {book.coverUrl ? (
                          <Image
                            src={book.coverUrl}
                            alt=''
                            fill
                            className='object-cover'
                            sizes='40px'
                            unoptimized
                          />
                        ) : (
                          <div className='flex h-full w-full items-center justify-center'>
                            <BookOpen className='h-5 w-5 text-theme-tertiary' />
                          </div>
                        )}
                      </div>
                      <div className='min-w-0 flex-1'>
                        <h3 className='truncate font-medium text-theme-primary'>
                          {book.title}
                        </h3>
                        <p className='truncate text-sm text-theme-secondary'>
                          {book.author || "저자 미상"}
                        </p>
                      </div>
                      <ChevronRight className='h-5 w-5 shrink-0 text-theme-tertiary' />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {showRecapModal && recapData && (
        <WeeklyRecapModal
          isOpen={showRecapModal}
          onClose={handleCloseRecapModal}
          weekLabel={recapData.weekLabel}
          daySummaries={recapData.daySummaries}
          totalSeconds={recapData.totalSeconds}
          goalHours={recapData.goalHours}
          goalMet={recapData.goalMet}
          bonusExp={recapData.bonusExp}
        />
      )}

      {bookStatModal && (
        <BookStatusPeriodModal
          isOpen={bookStatModal !== null}
          onClose={() => setBookStatModal(null)}
          metric={bookStatModal}
          books={allBooks}
          readingSessions={allReadingSessions}
          rereads={allRereads}
        />
      )}
    </div>
  )
}
