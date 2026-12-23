export type LibraryListTab = "reading" | "want-to-read" | "completed" | "on-hold"

export type LibraryListPages = Record<LibraryListTab, number>

export type LibraryListViewState = {
  tab: LibraryListTab
  pages: LibraryListPages
}

export const LIBRARY_LIST_TABS: LibraryListTab[] = [
  "reading",
  "want-to-read",
  "completed",
  "on-hold",
]

export const INITIAL_LIBRARY_LIST_PAGES: LibraryListPages = {
  reading: 1,
  "want-to-read": 1,
  completed: 1,
  "on-hold": 1,
}

const STORAGE_KEY = "reading-journal:library-list-view"

export function parseLibraryListTab(
  value: string | null | undefined,
): LibraryListTab | null {
  if (
    value === "reading" ||
    value === "want-to-read" ||
    value === "completed" ||
    value === "on-hold"
  ) {
    return value
  }
  return null
}

export function parseLibraryListPage(
  value: string | null | undefined,
): number | null {
  if (!value) return null
  const page = Number(value)
  if (!Number.isInteger(page) || page < 1) return null
  return page
}

function normalizePages(pages: Partial<LibraryListPages> | undefined): LibraryListPages {
  const next = { ...INITIAL_LIBRARY_LIST_PAGES }
  if (!pages) return next
  for (const tab of LIBRARY_LIST_TABS) {
    const page = pages[tab]
    if (typeof page === "number" && Number.isInteger(page) && page >= 1) {
      next[tab] = page
    }
  }
  return next
}

export function loadLibraryListViewState(): LibraryListViewState | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<LibraryListViewState>
    const tab = parseLibraryListTab(parsed.tab)
    if (!tab) return null
    return { tab, pages: normalizePages(parsed.pages) }
  } catch {
    return null
  }
}

export function saveLibraryListViewState(state: LibraryListViewState): void {
  if (typeof window === "undefined") return
  try {
    window.sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        tab: state.tab,
        pages: normalizePages(state.pages),
      }),
    )
  } catch {
    // sessionStorage may be unavailable
  }
}

export function buildLibraryListPath(options: {
  tab: LibraryListTab
  page: number
  searchParams?: URLSearchParams | { toString(): string }
}): string {
  const params = new URLSearchParams(options.searchParams?.toString() ?? "")
  params.set("tab", options.tab)
  params.set("page", String(Math.max(1, options.page)))
  return `/books?${params.toString()}`
}
