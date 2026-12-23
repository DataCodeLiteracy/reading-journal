import type { Book } from "@/types/book"
import type { Reread } from "@/types/reread"

export type CompletionEvent = {
  id: string
  book: Book
  rereadNumber: number
  completedDate: string
}

function ymd(value: string | undefined | null): string | null {
  const d = value?.trim().split("T")[0]
  return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null
}

function expectedCompletionCount(book: Book, datedRecordCount: number): number {
  return Math.max(
    book.rereadCount ?? 0,
    book.status === "completed" ? 1 : 0,
    datedRecordCount,
  )
}

function pushFallbackEvents(
  events: CompletionEvent[],
  book: Book,
  numbers: number[],
  completedDate: string,
) {
  for (const n of numbers) {
    events.push({
      id: `${book.id}-completion-${n}`,
      book,
      rereadNumber: n,
      completedDate,
    })
  }
}

/**
 * 완독 횟수 이벤트.
 * 회독 기록이 있으면 그 완독일을 쓰고, 기록이 빠진 회독은
 * 마지막 완독일로 보충합니다. 기록이 전혀 없는 완독 책은
 * rereadCount(없으면 1)만큼 마지막 완독일로 셉니다.
 */
export function buildCompletionEvents(
  books: Book[],
  rereads: Reread[],
): CompletionEvent[] {
  const rereadsByBook = new Map<string, Reread[]>()
  for (const reread of rereads) {
    const list = rereadsByBook.get(reread.bookId)
    if (list) list.push(reread)
    else rereadsByBook.set(reread.bookId, [reread])
  }

  const events: CompletionEvent[] = []

  for (const book of books) {
    const records = rereadsByBook.get(book.id) ?? []
    const datedByNumber = new Map<number, CompletionEvent>()

    for (const reread of records) {
      const date = ymd(reread.completedDate)
      if (!date) continue
      const rereadNumber = Math.max(1, reread.rereadNumber || 1)
      if (datedByNumber.has(rereadNumber)) continue
      datedByNumber.set(rereadNumber, {
        id: reread.id,
        book,
        rereadNumber,
        completedDate: date,
      })
    }

    const dated = [...datedByNumber.values()]
    const expected = expectedCompletionCount(book, dated.length)
    if (expected <= 0) continue

    if (dated.length > 0) {
      events.push(...dated)
      const fallbackDate =
        ymd(book.completedDate) ??
        dated.reduce(
          (latest, event) =>
            event.completedDate > latest ? event.completedDate : latest,
          dated[0]!.completedDate,
        )
      const missing: number[] = []
      for (let n = 1; n <= expected; n++) {
        if (!datedByNumber.has(n)) missing.push(n)
      }
      if (missing.length > 0) {
        pushFallbackEvents(events, book, missing, fallbackDate)
      }
      continue
    }

    const date = ymd(book.completedDate)
    if (!date) continue
    const numbers = Array.from({ length: expected }, (_, i) => i + 1)
    pushFallbackEvents(events, book, numbers, date)
  }

  return events.sort((a, b) => {
    const byDate = b.completedDate.localeCompare(a.completedDate)
    if (byDate !== 0) return byDate
    const byTitle = a.book.title.localeCompare(b.book.title, "ko")
    if (byTitle !== 0) return byTitle
    return b.rereadNumber - a.rereadNumber
  })
}

export function countCompletionEvents(events: CompletionEvent[]): number {
  return events.length
}

export function uniqueCompletedBookCount(events: CompletionEvent[]): number {
  return new Set(events.map((event) => event.book.id)).size
}

export function completionEventsInRange(
  events: CompletionEvent[],
  start: string,
  end: string,
): CompletionEvent[] {
  return events.filter(
    (event) => event.completedDate >= start && event.completedDate <= end,
  )
}
