"use client"

import type { Book } from "@/types/book"
import type { ReadingSession } from "@/types/user"
import type { Reread } from "@/types/reread"
import BookMetricPeriodExplorer from "@/components/statistics/BookMetricPeriodExplorer"

type Props = {
  books: Book[]
  readingSessions?: ReadingSession[]
  rereads?: Reread[]
}

export default function BookPeriodStatisticsPanel({
  books,
  readingSessions = [],
  rereads = [],
}: Props) {
  return (
    <BookMetricPeriodExplorer
      books={books}
      readingSessions={readingSessions}
      rereads={rereads}
      defaultPeriodType="month"
      initialMetric="completed"
      allowedPeriodTypes={["week", "month", "year"]}
    />
  )
}
