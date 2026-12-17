"use client"

import { BookOpen, X } from "lucide-react"
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock"
import type { MonthlyReadAloudDayDetail } from "@/services/guardianChildService"
import { DAILY_READ_ALOUD_GOAL_SECONDS } from "@/types/guardian"

type Props = {
  isOpen: boolean
  onClose: () => void
  childName: string
  dateLabel: string
  day: MonthlyReadAloudDayDetail | null
  showGuardians: boolean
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

export default function ReadAloudDayDetailModal({
  isOpen,
  onClose,
  childName,
  dateLabel,
  day,
  showGuardians,
}: Props) {
  useBodyScrollLock(isOpen)
  if (!isOpen) return null

  const books = day?.byBook ?? []
  const total = day?.totalSeconds ?? 0
  const done = total >= DAILY_READ_ALOUD_GOAL_SECONDS

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center overflow-hidden overscroll-none p-3 sm:p-4">
      <div
        className="absolute inset-0 bg-theme-backdrop"
        aria-hidden
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="read-aloud-day-title"
        className="modal-form-shell modal-dialog-surface relative z-10 flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-theme-tertiary px-5 py-4">
          <div className="min-w-0">
            <p className="text-xs text-theme-secondary">{childName}</p>
            <h2
              id="read-aloud-day-title"
              className="mt-0.5 text-lg font-semibold text-theme-primary"
            >
              {dateLabel}
            </h2>
            <p className="mt-1 text-xs text-theme-secondary">
              합계 {formatClock(total)}
              {done ? (
                <span className="ml-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                  · 15분 달성
                </span>
              ) : total > 0 ? (
                <span className="ml-1.5">· 15분 미달</span>
              ) : null}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-theme-secondary transition-colors hover:bg-theme-tertiary hover:text-theme-primary"
            aria-label="닫기"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {books.length === 0 && total <= 0 ? (
            <p className="py-8 text-center text-sm text-theme-secondary">
              이 날에는 읽어주기 기록이 없습니다.
              <span className="mt-2 block text-xs text-theme-tertiary">
                예전 기록 중에는 «읽어주기» 모드·자녀 구간이 저장되지 않은
                세션이 있어 여기에 안 보일 수 있습니다.
              </span>
            </p>
          ) : books.length === 0 && total > 0 ? (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-theme-secondary">
                이 날 읽어주기 시간은 있지만, 책별 상세가 없는 기록입니다.
                (예전에 저장된 세션이거나 책 정보가 비어 있는 경우)
              </p>
              {showGuardians && (day?.byGuardian.length ?? 0) > 0 ? (
                <ul className="space-y-2">
                  {day!.byGuardian.map((g) => (
                    <li
                      key={g.userId}
                      className="flex items-center justify-between gap-2 rounded-lg border border-theme-tertiary bg-theme-tertiary/30 px-3 py-2.5 text-sm"
                    >
                      <span className="text-theme-secondary">{g.displayName}</span>
                      <span className="font-semibold tabular-nums text-theme-primary">
                        {formatClock(g.seconds)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-lg border border-theme-tertiary bg-theme-tertiary/30 px-3 py-2.5 text-sm font-semibold tabular-nums text-theme-primary">
                  합계 {formatClock(total)}
                </p>
              )}
            </div>
          ) : (
            <ul className="space-y-3">
              {books.map((book) => (
                <li
                  key={book.bookId}
                  className="rounded-lg border border-theme-tertiary bg-theme-tertiary/30 px-3 py-3"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-800 dark:text-emerald-300">
                      <BookOpen className="h-4 w-4" aria-hidden />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold leading-snug text-theme-primary">
                        {book.title}
                      </p>
                      <p className="mt-1 text-xs font-semibold tabular-nums text-theme-secondary">
                        {formatClock(book.seconds)}
                      </p>
                      {showGuardians && book.byGuardian.length > 0 ? (
                        <ul className="mt-2 space-y-1 border-t border-theme-tertiary/70 pt-2">
                          {book.byGuardian.map((g) => (
                            <li
                              key={g.userId}
                              className="flex items-center justify-between gap-2 text-xs text-theme-secondary"
                            >
                              <span className="truncate">{g.displayName}</span>
                              <span className="shrink-0 font-medium tabular-nums text-theme-primary">
                                {formatClock(g.seconds)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border-t border-theme-tertiary px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-lg bg-accent-theme px-4 py-2.5 text-sm font-semibold text-white"
          >
            확인
          </button>
        </div>
      </div>
    </div>
  )
}
