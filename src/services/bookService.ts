import type { DocumentData, QueryDocumentSnapshot } from "firebase/firestore"
import { ApiClient, ApiError } from "@/lib/apiClient"
import { Book } from "@/types/book"
import { CanonicalBookService } from "@/services/canonicalBookService"
import { ReadingSessionService } from "@/services/readingSessionService"
import { sortBooksByLastReadFromSessions } from "@/utils/booksSortByLastRead"
import { normalizeBookDuplicateKey } from "@/utils/bookTitleKey"
import { editionKeyFromBook } from "@/utils/editionKeyDocId"

export class BookService {
  /**
   * 책을 생성하고, Firestore에 기록된 created_at/updated_at(서버 타임스탬프)이 반영된 문서를 반환합니다.
   * 클라이언트 상태(메인 «최근 등록한 책» 등)에서 정렬이 바로 맞도록 사용합니다.
   */
  static async createBook(bookData: Omit<Book, "id">): Promise<Book> {
    try {
      // 탐색·공유 목록은 isBookPublic==true만 조회한다. 미지정 시 공개가 기본.
      const payload: Omit<Book, "id"> = {
        ...bookData,
        isBookPublic: bookData.isBookPublic ?? true,
        ...(bookData.status === "reading" && !bookData.last_read_at
          ? { last_read_at: new Date() }
          : {}),
      }
      const bookId = await ApiClient.createDocumentWithAutoId("books", payload)
      const book = await this.getBook(bookId)
      if (!book) {
        throw new ApiError(
          "책은 생성되었으나 정보를 불러오지 못했습니다.",
          "BOOK_FETCH_AFTER_CREATE"
        )
      }
      return book
    } catch (error) {
      throw error
    }
  }

  static async getBook(bookId: string): Promise<Book | null> {
    const book = await ApiClient.getDocument<Book>("books", bookId)
    if (!book?.canonicalBookId) return book

    const canonical = await CanonicalBookService.getById(book.canonicalBookId)
    if (!canonical) return book

    return {
      ...book,
      ...(canonical.tocOutline?.length
        ? { tocOutline: canonical.tocOutline }
        : {}),
      ...(canonical.coverUrl && !book.coverUrl
        ? { coverUrl: canonical.coverUrl }
        : {}),
      ...(canonical.isbn13 && !book.isbn13 ? { isbn13: canonical.isbn13 } : {}),
    }
  }

  static async updateBook(
    bookId: string,
    bookData: Partial<Book>
  ): Promise<void> {
    if (bookData.tocOutline !== undefined) {
      const raw = await ApiClient.getDocument<Book>("books", bookId)
      if (raw?.canonicalBookId) {
        await CanonicalBookService.updateTocOutline(
          raw.canonicalBookId,
          bookData.tocOutline,
        )
        const { tocOutline: _toc, ...rest } = bookData
        if (Object.keys(rest).length > 0) {
          await ApiClient.updateDocument("books", bookId, rest)
        }
        return
      }
    }
    await ApiClient.updateDocument("books", bookId, bookData)
  }

  /** 같은 판본(제목+출판사) books 조회 — editionKey 필드 또는 제목 접두 검색 */
  static async findBooksByEditionKey(
    title: string,
    publisher?: string,
    limit = 200,
    userId?: string,
  ): Promise<Book[]> {
    const key = editionKeyFromBook(title, publisher)
    if (userId) {
      const userBooks = await this.getUserBooks(userId)
      return userBooks
        .filter(
          (book) =>
            book.editionKey === key ||
            normalizeBookDuplicateKey(book.title, book.publisher) === key,
        )
        .slice(0, limit)
    }
    const byEditionKey = await ApiClient.queryDocuments<Book>(
      "books",
      [["editionKey", "==", key]],
      undefined,
      "asc",
      limit,
    )
    if (byEditionKey.length > 0) return byEditionKey

    const trimmed = title.trim()
    if (!trimmed) return []
    const candidates = await ApiClient.queryDocuments<Book>(
      "books",
      [
        ["title", ">=", trimmed],
        ["title", "<=", `${trimmed}\uf8ff`],
      ],
      undefined,
      "asc",
      limit,
    )
    return candidates.filter(
      (b) => normalizeBookDuplicateKey(b.title, b.publisher) === key,
    )
  }

  static async updateBookStatus(
    bookId: string,
    status: Book["status"],
    user_id: string
  ): Promise<void> {
    const updateData: { [key: string]: any } = {
      status,
    }

    const book = await this.getBook(bookId)

    if (status === "reading") {
      updateData.hasStartedReading = true
      if (!book?.last_read_at) {
        updateData.last_read_at = new Date()
      }
    } else if (status === "completed") {
      // 완독 처리 시 회독 수 증가
      const currentRereadCount = book?.rereadCount ?? 0
      updateData.completedDate = new Date().toISOString().split("T")[0]
      updateData.rereadCount = currentRereadCount + 1
    }

    await ApiClient.updateDocument("books", bookId, updateData)
  }

  /**
   * 읽고 싶은 책이거나 시작 플래그만 어긋난 경우 «읽는 중»으로 맞춥니다.
   * 타이머 시작·세션 저장 시 호출. 이미 reading/completed면 변경하지 않습니다.
   */
  static async ensureReadingInProgress(
    bookId: string,
  ): Promise<Pick<Book, "status" | "hasStartedReading"> | null> {
    const book = await ApiClient.getDocument<Book>("books", bookId)
    if (!book) return null
    if (book.status === "reading" && book.hasStartedReading) return null
    if (book.status === "completed") return null

    const shouldPromote =
      book.status === "want-to-read" || !book.hasStartedReading
    if (!shouldPromote) return null

    const updateData: Record<string, unknown> = {
      status: "reading",
      hasStartedReading: true,
    }
    if (!book.last_read_at) {
      updateData.last_read_at = new Date()
    }
    await ApiClient.updateDocument("books", bookId, updateData)
    return { status: "reading", hasStartedReading: true }
  }

  /** 보류 해제 — 읽는 중으로 되돌리고 최근 읽은 순 정렬에 반영 */
  static async resumeFromHold(bookId: string): Promise<void> {
    await ApiClient.updateDocument("books", bookId, {
      status: "reading",
      hasStartedReading: true,
      last_read_at: new Date(),
    })
  }

  static async getUserBooks(user_id: string): Promise<Book[]> {
    return await ApiClient.queryDocuments<Book>("books", [
      ["user_id", "==", user_id],
    ])
  }

  /** 전체 유저의 책 목록 (탐색 페이지용, 최대 3000건) */
  static async getAllBooks(limitCount: number = 3000): Promise<Book[]> {
    const list = await ApiClient.queryDocuments<Book>(
      "books",
      [],
      undefined,
      "asc",
      limitCount
    )
    return list
  }

  static async getUserBooksPaginated(
    user_id: string,
    page: number = 1,
    limit: number = 10
  ): Promise<{ books: Book[]; total: number }> {
    try {
      const allBooks = await this.getUserBooks(user_id)
      const total = allBooks.length

      const startIndex = (page - 1) * limit
      const endIndex = startIndex + limit
      const books = allBooks.slice(startIndex, endIndex)

      return { books, total }
    } catch (error) {
      console.error("BookService.getUserBooksPaginated error:", error)
      throw error
    }
  }

  static async getUserBooksByStatus(
    user_id: string,
    status: Book["status"]
  ): Promise<Book[]> {
    return await ApiClient.queryDocuments<Book>("books", [
      ["user_id", "==", user_id],
      ["status", "==", status],
    ])
  }

  static async getUserBooksByStatusPaginated(
    user_id: string,
    status: Book["status"],
    page: number = 1,
    limit: number = 10,
    sortByLastRead: boolean = false
  ): Promise<{ books: Book[]; total: number }> {
    try {
      let statusBooks: Book[]
      if (sortByLastRead && status === "reading") {
        statusBooks = await this.getUserBooksByStatusSortedByLastRead(
          user_id,
          status
        )
      } else {
        statusBooks = await this.getUserBooksByStatus(user_id, status)
      }
      const total = statusBooks.length

      const startIndex = (page - 1) * limit
      const endIndex = startIndex + limit
      const books = statusBooks.slice(startIndex, endIndex)

      return { books, total }
    } catch (error) {
      console.error("BookService.getUserBooksByStatusPaginated error:", error)
      throw error
    }
  }

  /**
   * 사용자의 특정 상태 책 목록을 "가장 최근에 읽은 기록" 순으로 정렬해 반환합니다.
   * 세션의 endTime(종료 시각, ISO UTC) 기준으로 비교하여 한국 시간과 무관하게 정확히 정렬합니다.
   * 독서 세션에 기록이 없는 책은 목록 맨 뒤로 갑니다.
   */
  static async getUserBooksByStatusSortedByLastRead(
    user_id: string,
    status: Book["status"]
  ): Promise<Book[]> {
    const [statusBooks, sessions] = await Promise.all([
      this.getUserBooksByStatus(user_id, status),
      ReadingSessionService.getUserReadingSessions(user_id),
    ])
    return sortBooksByLastReadFromSessions(statusBooks, sessions)
  }

  static async searchUserBooksByStatus(
    user_id: string,
    status: Book["status"],
    searchQuery: string,
    page: number = 1,
    limit: number = 10,
    sortByLastRead: boolean = false
  ): Promise<{ books: Book[]; total: number }> {
    try {
      const statusBooks =
        sortByLastRead && status === "reading"
          ? await this.getUserBooksByStatusSortedByLastRead(user_id, status)
          : await this.getUserBooksByStatus(user_id, status)

      // 검색어가 있으면 필터링
      const filteredBooks = searchQuery.trim()
        ? statusBooks.filter(
            (book) =>
              book.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
              (book.author &&
                book.author.toLowerCase().includes(searchQuery.toLowerCase()))
          )
        : statusBooks

      const total = filteredBooks.length
      const startIndex = (page - 1) * limit
      const endIndex = startIndex + limit
      const books = filteredBooks.slice(startIndex, endIndex)

      return { books, total }
    } catch (error) {
      console.error("BookService.searchUserBooksByStatus error:", error)
      throw error
    }
  }

  private static librarySortOrder(
    sort: "recently_added" | "recently_updated" | "recently_read",
    titlePrefix?: string,
  ): { field: string; dir: "asc" | "desc" } {
    if (titlePrefix?.trim()) {
      return { field: "title", dir: "asc" }
    }
    if (sort === "recently_added") return { field: "created_at", dir: "desc" }
    if (sort === "recently_updated") return { field: "updated_at", dir: "desc" }
    // 실제 마지막 독서 시각. 없는 문서는 orderBy에서 빠지므로 백필·세션 저장 시 항상 채운다.
    return { field: "last_read_at", dir: "desc" }
  }

  /** 서재·탐색 등 Firestore 커서 페이지 (복합 인덱스 필요할 수 있음) */
  static async queryUserBooksByStatusPage(options: {
    user_id: string
    status: Book["status"]
    sort: "recently_added" | "recently_updated" | "recently_read"
    level?: string
    categoryDepth2Id?: string
    toReadThisYear?: boolean
    titlePrefix?: string
    pageSize: number
    startAfterSnapshot: QueryDocumentSnapshot<DocumentData> | null
  }) {
    const {
      user_id,
      status,
      sort,
      level,
      categoryDepth2Id,
      toReadThisYear,
      titlePrefix,
      pageSize,
      startAfterSnapshot,
    } = options
    const conditions: Array<[string, string, unknown]> = [
      ["user_id", "==", user_id],
      ["status", "==", status],
    ]
    if (level) conditions.push(["level", "==", level])
    if (categoryDepth2Id) {
      conditions.push(["categoryDepth2Id", "==", categoryDepth2Id])
    }
    if (typeof toReadThisYear === "boolean") {
      conditions.push(["toReadThisYear", "==", toReadThisYear])
    }
    const tp = titlePrefix?.trim()
    if (tp) {
      conditions.push(["title", ">=", tp])
      conditions.push(["title", "<=", `${tp}\uf8ff`])
    }
    const { field, dir } = this.librarySortOrder(sort, titlePrefix)
    return ApiClient.queryCollectionPage<Book>({
      collectionName: "books",
      conditions,
      orderByField: field,
      orderDirection: dir,
      pageSize,
      startAfterSnapshot,
    })
  }

  static async countUserBooksTotal(user_id: string): Promise<number> {
    return ApiClient.countCollection({
      collectionName: "books",
      conditions: [["user_id", "==", user_id]],
    })
  }

  static async countUserBooksByStatus(
    user_id: string,
    status: Book["status"],
    options?: {
      level?: string
      categoryDepth2Id?: string
      toReadThisYear?: boolean
      titlePrefix?: string
    },
  ): Promise<number> {
    const conditions: Array<[string, string, unknown]> = [
      ["user_id", "==", user_id],
      ["status", "==", status],
    ]
    if (options?.level) conditions.push(["level", "==", options.level])
    if (options?.categoryDepth2Id) {
      conditions.push(["categoryDepth2Id", "==", options.categoryDepth2Id])
    }
    if (typeof options?.toReadThisYear === "boolean") {
      conditions.push(["toReadThisYear", "==", options.toReadThisYear])
    }
    const tp = options?.titlePrefix?.trim()
    if (tp) {
      conditions.push(["title", ">=", tp])
      conditions.push(["title", "<=", `${tp}\uf8ff`])
    }
    return ApiClient.countCollection({
      collectionName: "books",
      conditions,
    })
  }

  static async deleteBook(bookId: string): Promise<void> {
    try {
      const book = await this.getBook(bookId)
      if (!book) {
        throw new Error("Book not found")
      }

      const { ReadingSessionService } = await import("./readingSessionService")
      const sessions = await ReadingSessionService.getBookReadingSessions(
        bookId
      )

      await Promise.all(
        sessions.map((session) =>
          ReadingSessionService.deleteReadingSession(session.id)
        )
      )

      await ApiClient.deleteDocument("books", bookId)

      // 전체 탐색용 canonicalBooks 문서는 유지하고, 내 user_id만 연결 해제
      try {
        const { CanonicalBookService } = await import("./canonicalBookService")
        const canonicalId =
          book.canonicalBookId ??
          (
            await CanonicalBookService.findPrimaryByEdition(
              book.title,
              book.publisher,
            )
          )?.id
        if (canonicalId && book.user_id) {
          await CanonicalBookService.unlinkUser(canonicalId, book.user_id)
        }
      } catch (unlinkError) {
        console.warn("Failed to unlink user from canonical book:", unlinkError)
      }
    } catch (error) {
      throw error
    }
  }
}
