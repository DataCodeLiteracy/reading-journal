import { NextResponse } from "next/server"
import { getAdminFirestore } from "@/lib/firebaseAdmin"
import { verifyFirebaseIdToken } from "@/lib/verifyFirebaseIdToken"
import type { ReadAloudSegment } from "@/types/guardian"

export type MonthlyReadAloudGuardian = {
  userId: string
  displayName: string
  isMe: boolean
}

export type MonthlyReadAloudDayBook = {
  bookId: string
  title: string
  seconds: number
  byGuardian: Array<{
    userId: string
    displayName: string
    seconds: number
  }>
}

export type MonthlyReadAloudDay = {
  date: string
  totalSeconds: number
  byGuardian: Array<{
    userId: string
    displayName: string
    seconds: number
  }>
  byBook: MonthlyReadAloudDayBook[]
}

export type MonthlyReadAloudChild = {
  childUserId: string
  childDisplayName: string
  guardians: MonthlyReadAloudGuardian[]
  monthTotalSeconds: number
  monthByGuardian: Array<{
    userId: string
    displayName: string
    seconds: number
  }>
  days: MonthlyReadAloudDay[]
}

export type MonthlyReadAloudResponse = {
  yearMonth: string
  children: MonthlyReadAloudChild[]
}

function childSecondsFromSegments(
  segments: ReadAloudSegment[],
  childUserId: string,
): number {
  return segments.reduce((total, segment) => {
    if (!segment.child_user_ids?.includes(childUserId)) return total
    const start = new Date(segment.startTime).getTime()
    const end = new Date(segment.endTime).getTime()
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      return total
    }
    return total + Math.floor((end - start) / 1000)
  }, 0)
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate()
}

function displayNameFromUser(data: Record<string, unknown> | undefined): string {
  const name =
    (typeof data?.displayName === "string" && data.displayName.trim()) ||
    (typeof data?.name === "string" && data.name.trim()) ||
    ""
  return name || "보호자"
}

/**
 * 내 자녀 기준 월별 읽어주기 현황.
 * 자녀에 연결된 모든 보호자의 원본 세션을 모아 일·보호자별로 집계합니다.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      idToken?: string
      yearMonth?: string
    }
    const verified = await verifyFirebaseIdToken(body.idToken ?? "")
    if (!verified) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 })
    }

    const yearMonth = body.yearMonth?.trim() ?? ""
    const match = /^(\d{4})-(\d{2})$/.exec(yearMonth)
    if (!match) {
      return NextResponse.json(
        { error: "yearMonth는 YYYY-MM 형식이어야 합니다." },
        { status: 400 },
      )
    }
    const year = Number(match[1])
    const month = Number(match[2])
    if (
      !Number.isInteger(year) ||
      !Number.isInteger(month) ||
      month < 1 ||
      month > 12
    ) {
      return NextResponse.json({ error: "유효하지 않은 연월입니다." }, { status: 400 })
    }

    const startDate = `${yearMonth}-01`
    const endDate = `${yearMonth}-${String(daysInMonth(year, month)).padStart(2, "0")}`

    const db = getAdminFirestore()
    const myLinksSnap = await db
      .collection("guardianChildLinks")
      .where("guardian_user_id", "==", verified.uid)
      .get()

    if (myLinksSnap.empty) {
      const empty: MonthlyReadAloudResponse = { yearMonth, children: [] }
      return NextResponse.json(empty)
    }

    type LinkRow = {
      child_user_id: string
      child_display_name: string
      guardian_user_id: string
    }

    const myChildren = myLinksSnap.docs.map((doc) => {
      const data = doc.data() as LinkRow
      return {
        childUserId: data.child_user_id,
        childDisplayName: data.child_display_name?.trim() || "자녀",
      }
    })

    const linksByChild = new Map<string, LinkRow[]>()
    await Promise.all(
      myChildren.map(async (child) => {
        const snap = await db
          .collection("guardianChildLinks")
          .where("child_user_id", "==", child.childUserId)
          .get()
        linksByChild.set(
          child.childUserId,
          snap.docs.map((d) => d.data() as LinkRow),
        )
      }),
    )

    const guardianIds = [
      ...new Set(
        [...linksByChild.values()].flatMap((links) =>
          links.map((l) => l.guardian_user_id),
        ),
      ),
    ]

    const guardianNameById = new Map<string, string>()
    await Promise.all(
      guardianIds.map(async (gid) => {
        const userDoc = await db.collection("users").doc(gid).get()
        const base = displayNameFromUser(
          userDoc.data() as Record<string, unknown> | undefined,
        )
        guardianNameById.set(
          gid,
          gid === verified.uid ? (base === "보호자" ? "나" : `${base}(나)`) : base,
        )
      }),
    )

    type SessionRow = {
      user_id: string
      bookId?: string
      date?: string
      reading_mode?: string
      read_aloud_parent_session_id?: string
      read_aloud_segments?: ReadAloudSegment[]
    }

    const sessionsByGuardian = new Map<string, SessionRow[]>()
    const bookIds = new Set<string>()
    await Promise.all(
      guardianIds.map(async (gid) => {
        const snap = await db
          .collection("readingSessions")
          .where("user_id", "==", gid)
          .where("date", ">=", startDate)
          .where("date", "<=", endDate)
          .get()
        const rows = snap.docs
          .map((d) => d.data() as SessionRow)
          .filter(
            (s) =>
              s.reading_mode === "read_aloud" &&
              !s.read_aloud_parent_session_id &&
              Boolean(s.date),
          )
        for (const row of rows) {
          if (row.bookId) bookIds.add(row.bookId)
        }
        sessionsByGuardian.set(gid, rows)
      }),
    )

    const bookTitleById = new Map<string, string>()
    await Promise.all(
      [...bookIds].map(async (bookId) => {
        const doc = await db.collection("books").doc(bookId).get()
        const title = (doc.data() as { title?: string } | undefined)?.title
        bookTitleById.set(
          bookId,
          typeof title === "string" && title.trim() ? title.trim() : "제목 없는 책",
        )
      }),
    )

    const children: MonthlyReadAloudChild[] = myChildren.map((child) => {
      const links = linksByChild.get(child.childUserId) ?? []
      const guardians: MonthlyReadAloudGuardian[] = links.map((link) => ({
        userId: link.guardian_user_id,
        displayName:
          guardianNameById.get(link.guardian_user_id) ?? "보호자",
        isMe: link.guardian_user_id === verified.uid,
      }))

      /** date → guardianId → seconds */
      const dayMap = new Map<string, Map<string, number>>()
      /** date → bookId → guardianId → seconds */
      const dayBookMap = new Map<string, Map<string, Map<string, number>>>()

      for (const link of links) {
        const sessions = sessionsByGuardian.get(link.guardian_user_id) ?? []
        for (const session of sessions) {
          const date = session.date!
          const seconds = childSecondsFromSegments(
            session.read_aloud_segments ?? [],
            child.childUserId,
          )
          if (seconds <= 0) continue
          let byG = dayMap.get(date)
          if (!byG) {
            byG = new Map()
            dayMap.set(date, byG)
          }
          byG.set(
            link.guardian_user_id,
            (byG.get(link.guardian_user_id) ?? 0) + seconds,
          )

          const bookId = session.bookId?.trim() || "__unknown__"
          let byBook = dayBookMap.get(date)
          if (!byBook) {
            byBook = new Map()
            dayBookMap.set(date, byBook)
          }
          let bookGuardians = byBook.get(bookId)
          if (!bookGuardians) {
            bookGuardians = new Map()
            byBook.set(bookId, bookGuardians)
          }
          bookGuardians.set(
            link.guardian_user_id,
            (bookGuardians.get(link.guardian_user_id) ?? 0) + seconds,
          )
        }
      }

      const monthByGuardianMap = new Map<string, number>()
      const days: MonthlyReadAloudDay[] = [...dayMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, byG]) => {
          const byGuardian = [...byG.entries()]
            .map(([userId, seconds]) => ({
              userId,
              displayName: guardianNameById.get(userId) ?? "보호자",
              seconds,
            }))
            .sort((a, b) => b.seconds - a.seconds)
          for (const row of byGuardian) {
            monthByGuardianMap.set(
              row.userId,
              (monthByGuardianMap.get(row.userId) ?? 0) + row.seconds,
            )
          }

          const bookEntries = dayBookMap.get(date) ?? new Map()
          const byBook: MonthlyReadAloudDayBook[] = [...bookEntries.entries()]
            .map(([bookId, guardianSecs]) => {
              const bookByGuardian = [...guardianSecs.entries()]
                .map(([userId, seconds]) => ({
                  userId,
                  displayName: guardianNameById.get(userId) ?? "보호자",
                  seconds,
                }))
                .sort((a, b) => b.seconds - a.seconds)
              return {
                bookId,
                title:
                  bookId === "__unknown__"
                    ? "알 수 없는 책"
                    : bookTitleById.get(bookId) ?? "제목 없는 책",
                seconds: bookByGuardian.reduce((s, r) => s + r.seconds, 0),
                byGuardian: bookByGuardian,
              }
            })
            .sort((a, b) => b.seconds - a.seconds)

          return {
            date,
            totalSeconds: byGuardian.reduce((s, r) => s + r.seconds, 0),
            byGuardian,
            byBook,
          }
        })

      const monthByGuardian = [...monthByGuardianMap.entries()]
        .map(([userId, seconds]) => ({
          userId,
          displayName: guardianNameById.get(userId) ?? "보호자",
          seconds,
        }))
        .sort((a, b) => b.seconds - a.seconds)

      return {
        childUserId: child.childUserId,
        childDisplayName: child.childDisplayName,
        guardians,
        monthTotalSeconds: monthByGuardian.reduce((s, r) => s + r.seconds, 0),
        monthByGuardian,
        days,
      }
    })

    const payload: MonthlyReadAloudResponse = { yearMonth, children }
    return NextResponse.json(payload)
  } catch (error) {
    console.error("[monthly-read-aloud]", error)
    return NextResponse.json(
      { error: "월별 읽어주기 현황을 불러오지 못했습니다." },
      { status: 500 },
    )
  }
}
