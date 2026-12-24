import { useEffect, useRef } from "react"
import {
  getPlayableAmbientTracksInOrder,
  READING_TIMER_AMBIENT_PLAYLIST_ID,
  READING_TIMER_AMBIENT_PLAYLIST_RANDOM_ID,
  READING_TIMER_AMBIENT_TRACKS,
} from "@/constants/readingTimerMedia"

const DEFAULT_VOLUME = 0.32
/** 12번 곡은 큰 배경음들보다 작아서, 재생 음량만 약 7dB 올림 */
const TRACK_12_PLAYBACK_GAIN = 2.24
const TRACK_12_PATH = "/audio/12.Downstream.mp3"

/** 끝부분(페이드아웃 등) 직전에 되감아 반복할 구간(초) */
const AMBIENT_SOFT_LOOP_TAIL_SEC = 5
/** 되감은 뒤 재생을 시작할 시점(초) — 끝 5초 전에 도달하면 여기로 점프 */
const AMBIENT_SOFT_LOOP_RESTART_SEC = 2
/** 이 길이(초) 이상일 때만 소프트 루프(짧은 파일은 기본 loop 유지) */
const AMBIENT_SOFT_LOOP_MIN_DURATION_SEC =
  AMBIENT_SOFT_LOOP_TAIL_SEC + AMBIENT_SOFT_LOOP_RESTART_SEC + 15

/** 다음 곡이 준비됐으면 이 시간(초) 전부터 넘겨, 곡 사이 공백을 줄임 */
const PLAYLIST_HANDOFF_LEAD_SEC = 0.08
const HAVE_FUTURE_DATA = 3

function restartSecondForDuration(d: number): number {
  return Math.min(
    AMBIENT_SOFT_LOOP_RESTART_SEC,
    Math.max(0, d - AMBIENT_SOFT_LOOP_TAIL_SEC - 0.25),
  )
}

function seekSoftLoopRestartForElement(a: HTMLAudioElement) {
  const d = a.duration
  if (!Number.isFinite(d)) return
  a.currentTime = restartSecondForDuration(d)
}

function shuffleIndices(length: number): number[] {
  const order = Array.from({ length }, (_, i) => i)
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[order[i], order[j]] = [order[j]!, order[i]!]
  }
  return order
}

/** 한 사이클이 끝난 뒤 셔플할 때, 직전 곡과 같은 곡으로 시작하지 않도록 함 */
function shuffleIndicesAvoidHead(length: number, avoidTrackIndex: number): number[] {
  if (length <= 1) return shuffleIndices(length)
  for (let attempt = 0; attempt < 12; attempt++) {
    const order = shuffleIndices(length)
    if (order[0] !== avoidTrackIndex) return order
  }
  const order = shuffleIndices(length)
  const swapAt = order.findIndex((idx, i) => i > 0 && idx !== avoidTrackIndex)
  if (swapAt > 0) {
    ;[order[0], order[swapAt]] = [order[swapAt]!, order[0]!]
  }
  return order
}

function isPlaylistTrackId(trackId: string): boolean {
  return (
    trackId === READING_TIMER_AMBIENT_PLAYLIST_ID ||
    trackId === READING_TIMER_AMBIENT_PLAYLIST_RANDOM_ID
  )
}

function resolvePlaylistInitialSrc(
  trackId: string,
  playlistOrder: number[],
): string | null {
  const tracks = getPlayableAmbientTracksInOrder()
  if (tracks.length === 0) return null

  if (trackId === READING_TIMER_AMBIENT_PLAYLIST_RANDOM_ID) {
    const trackIndex = playlistOrder[0]
    if (trackIndex === undefined) return null
    return tracks[trackIndex]?.src ?? null
  }

  if (trackId === READING_TIMER_AMBIENT_PLAYLIST_ID) {
    return tracks[0]?.src ?? null
  }

  return null
}

function resolveInitialAmbientSrc(
  trackId: string,
  playlistOrder: number[],
): string | null {
  if (trackId === "off") return null
  if (isPlaylistTrackId(trackId)) {
    return resolvePlaylistInitialSrc(trackId, playlistOrder)
  }
  return READING_TIMER_AMBIENT_TRACKS.find((t) => t.id === trackId)?.src ?? null
}

function resetPlaylistState(
  trackId: string,
  playlistOrderRef: { current: number[] },
  playlistIndexRef: { current: number },
  pendingNextOrderRef: { current: number[] | null },
): string | null {
  const tracks = getPlayableAmbientTracksInOrder()
  pendingNextOrderRef.current = null
  if (tracks.length === 0) return null

  if (trackId === READING_TIMER_AMBIENT_PLAYLIST_RANDOM_ID) {
    playlistOrderRef.current = shuffleIndices(tracks.length)
    playlistIndexRef.current = 0
    return tracks[playlistOrderRef.current[0]!]?.src ?? null
  }

  if (trackId === READING_TIMER_AMBIENT_PLAYLIST_ID) {
    playlistIndexRef.current = 0
    return tracks[0]?.src ?? null
  }

  return null
}

function ambientPathFromSrc(src: string): string {
  try {
    return decodeURIComponent(new URL(src, "http://local.invalid").pathname)
  } catch {
    return decodeURIComponent(src.split("?")[0] ?? src)
  }
}

function volumeForAmbientSrc(src: string): number {
  if (ambientPathFromSrc(src) === TRACK_12_PATH) {
    return Math.min(1, DEFAULT_VOLUME * TRACK_12_PLAYBACK_GAIN)
  }
  return DEFAULT_VOLUME
}

function createAmbientAudio(src: string): HTMLAudioElement {
  const audio = new Audio()
  audio.preload = "auto"
  audio.volume = volumeForAmbientSrc(src)
  audio.src = src
  return audio
}

function audioSrcMatches(audio: HTMLAudioElement, src: string): boolean {
  if (!audio.getAttribute("src") && !audio.src) return false
  try {
    return audio.src === new URL(src, window.location.origin).href
  } catch {
    return false
  }
}

function assignAudioSrc(audio: HTMLAudioElement, src: string) {
  audio.volume = volumeForAmbientSrc(src)
  if (audioSrcMatches(audio, src)) {
    audio.currentTime = 0
    return
  }
  audio.pause()
  audio.src = src
  audio.load()
}

function disposeAudioElement(audio: HTMLAudioElement | null) {
  if (!audio) return
  audio.pause()
  audio.removeAttribute("src")
  audio.load()
}

async function unlockAudioElement(
  audio: HTMLAudioElement,
  options?: { muted?: boolean },
): Promise<void> {
  const prevMuted = audio.muted
  const prevTime = audio.currentTime
  if (options?.muted) audio.muted = true
  try {
    await audio.play()
    audio.pause()
    audio.currentTime = prevTime
  } finally {
    audio.muted = prevMuted
  }
}

/**
 * 타이머가 켜져 있을 때만 선택된 트랙을 재생합니다.
 * - 단일 트랙: 긴 트랙은 소프트 루프, 짧은 트랙은 loop
 * - 전곡 순환: 재생 가능한 모든 트랙을 1→N 순서로 재생 후 처음부터 반복
 * - 전곡 랜덤: 재생 가능한 모든 트랙을 랜덤 순서로 재생 후 다시 셔플·반복
 * - 전곡 모드: 다음 곡을 미리 받아 두고 곡이 끝날 때 바로 이어 재생
 */
export function useReadingTimerAmbient(isTimerRunning: boolean, trackId: string) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const preloadAudioRef = useRef<HTMLAudioElement | null>(null)
  const useSoftLoopRef = useRef(false)
  const isPlaylistModeRef = useRef(isPlaylistTrackId(trackId))
  const isRandomPlaylistRef = useRef(
    trackId === READING_TIMER_AMBIENT_PLAYLIST_RANDOM_ID,
  )
  const playlistIndexRef = useRef(0)
  const playlistOrderRef = useRef<number[]>([])
  const pendingNextOrderRef = useRef<number[] | null>(null)
  const isTimerRunningRef = useRef(isTimerRunning)
  const tryPlaylistHandoffRef = useRef<(force?: boolean) => void>(() => {})

  useEffect(() => {
    isTimerRunningRef.current = isTimerRunning
  }, [isTimerRunning])

  useEffect(() => {
    isPlaylistModeRef.current = isPlaylistTrackId(trackId)
    isRandomPlaylistRef.current =
      trackId === READING_TIMER_AMBIENT_PLAYLIST_RANDOM_ID
  }, [trackId])

  useEffect(() => {
    disposeAudioElement(audioRef.current)
    disposeAudioElement(preloadAudioRef.current)
    audioRef.current = null
    preloadAudioRef.current = null
    useSoftLoopRef.current = false
    playlistIndexRef.current = 0
    playlistOrderRef.current = []
    pendingNextOrderRef.current = null
    tryPlaylistHandoffRef.current = () => {}

    if (trackId === READING_TIMER_AMBIENT_PLAYLIST_RANDOM_ID) {
      const tracks = getPlayableAmbientTracksInOrder()
      playlistOrderRef.current = shuffleIndices(tracks.length)
    }

    const initialSrc = resolveInitialAmbientSrc(trackId, playlistOrderRef.current)
    if (!initialSrc) return

    let disposed = false
    let playing = createAmbientAudio(initialSrc)
    let preload: HTMLAudioElement | null = null
    let handoffInFlight = false
    let activeHandoffTimeoutId: number | null = null

    const playlistSrcAt = (index: number, order: number[]): string | null => {
      const tracks = getPlayableAmbientTracksInOrder()
      if (tracks.length === 0) return null
      if (isRandomPlaylistRef.current) {
        const trackIndex = order[index]
        if (trackIndex === undefined) return null
        return tracks[trackIndex]?.src ?? null
      }
      return tracks[index]?.src ?? null
    }

    const ensurePendingRandomCycle = () => {
      if (!isRandomPlaylistRef.current) return
      const tracks = getPlayableAmbientTracksInOrder()
      if (tracks.length === 0) return
      if (playlistIndexRef.current !== tracks.length - 1) return
      if (pendingNextOrderRef.current) return
      const lastTrackIndex =
        playlistOrderRef.current[playlistIndexRef.current] ?? 0
      pendingNextOrderRef.current = shuffleIndicesAvoidHead(
        tracks.length,
        lastTrackIndex,
      )
    }

    const followingPlaylistSrc = (): string | null => {
      const tracks = getPlayableAmbientTracksInOrder()
      if (tracks.length === 0) return null

      if (isRandomPlaylistRef.current) {
        if (playlistIndexRef.current + 1 < tracks.length) {
          return playlistSrcAt(
            playlistIndexRef.current + 1,
            playlistOrderRef.current,
          )
        }
        ensurePendingRandomCycle()
        const nextOrder = pendingNextOrderRef.current
        if (!nextOrder) return null
        return playlistSrcAt(0, nextOrder)
      }

      return playlistSrcAt(
        (playlistIndexRef.current + 1) % tracks.length,
        playlistOrderRef.current,
      )
    }

    const preparePreload = () => {
      if (!isPlaylistModeRef.current || disposed) return
      const nextSrc = followingPlaylistSrc()
      if (!nextSrc) return
      if (!preload) {
        preload = createAmbientAudio(nextSrc)
        preloadAudioRef.current = preload
        return
      }
      assignAudioSrc(preload, nextSrc)
      preloadAudioRef.current = preload
    }

    const applyLoopMode = () => {
      if (disposed) return
      if (isPlaylistModeRef.current) {
        useSoftLoopRef.current = false
        playing.loop = false
        return
      }
      const d = playing.duration
      if (Number.isFinite(d) && d >= AMBIENT_SOFT_LOOP_MIN_DURATION_SEC) {
        useSoftLoopRef.current = true
        playing.loop = false
      } else {
        useSoftLoopRef.current = false
        playing.loop = true
      }
    }

    const seekSoftLoopRestart = () => {
      const d = playing.duration
      if (!Number.isFinite(d)) return
      playing.currentTime = restartSecondForDuration(d)
    }

    const advancePlaylistIndex = () => {
      const tracks = getPlayableAmbientTracksInOrder()
      if (tracks.length === 0) return

      if (isRandomPlaylistRef.current) {
        playlistIndexRef.current += 1
        if (playlistIndexRef.current >= tracks.length) {
          const lastTrackIndex =
            playlistOrderRef.current[playlistIndexRef.current - 1] ?? 0
          playlistOrderRef.current =
            pendingNextOrderRef.current ??
            shuffleIndicesAvoidHead(tracks.length, lastTrackIndex)
          pendingNextOrderRef.current = null
          playlistIndexRef.current = 0
        }
        return
      }

      playlistIndexRef.current =
        (playlistIndexRef.current + 1) % tracks.length
    }

    const detachPlayingListeners = (audio: HTMLAudioElement) => {
      audio.removeEventListener("loadedmetadata", applyLoopMode)
      audio.removeEventListener("durationchange", applyLoopMode)
      audio.removeEventListener("timeupdate", onTimeUpdate)
      audio.removeEventListener("ended", onEnded)
    }

    const attachPlayingListeners = (audio: HTMLAudioElement) => {
      audio.addEventListener("loadedmetadata", applyLoopMode)
      audio.addEventListener("durationchange", applyLoopMode)
      audio.addEventListener("timeupdate", onTimeUpdate)
      audio.addEventListener("ended", onEnded)
    }

    const handoffToNextTrack = (force: boolean) => {
      if (disposed || handoffInFlight || !isPlaylistModeRef.current) return
      const tracks = getPlayableAmbientTracksInOrder()
      if (tracks.length === 0) return

      const upcomingSrc = followingPlaylistSrc()
      if (!upcomingSrc) return

      if (!force) {
        if (!preload || !audioSrcMatches(preload, upcomingSrc)) return
        if (preload.readyState < HAVE_FUTURE_DATA) return
      }

      handoffInFlight = true
      const finished = playing
      detachPlayingListeners(finished)

      advancePlaylistIndex()

      if (!preload) {
        preload = createAmbientAudio(upcomingSrc)
      } else if (!audioSrcMatches(preload, upcomingSrc)) {
        assignAudioSrc(preload, upcomingSrc)
      }

      playing = preload
      preload = finished
      playing.volume = volumeForAmbientSrc(upcomingSrc)
      playing.loop = false
      playing.currentTime = 0
      audioRef.current = playing
      preloadAudioRef.current = preload
      attachPlayingListeners(playing)
      applyLoopMode()

      let handoffCompleted = false
      const completeHandoff = () => {
        if (disposed || handoffCompleted) return
        handoffCompleted = true
        if (activeHandoffTimeoutId !== null) {
          window.clearTimeout(activeHandoffTimeoutId)
          activeHandoffTimeoutId = null
        }
        finished.pause()
        finished.currentTime = 0
        preparePreload()
        handoffInFlight = false
      }

      // 다음 곡이 실제로 시작된 뒤에 이전 곡을 멈춰, play() 준비 시간의 공백을 줄임
      activeHandoffTimeoutId = window.setTimeout(completeHandoff, 400)
      if (isTimerRunningRef.current) {
        void playing.play().then(completeHandoff).catch(() => {
          completeHandoff()
        })
      } else {
        completeHandoff()
      }
    }

    const tryPlaylistHandoff = (force = false) => {
      if (disposed || !isPlaylistModeRef.current) return
      if (!isTimerRunningRef.current) return
      // 곡이 끝나면 paused가 true가 되므로, 강제 전환은 종료 이벤트에서도 이어져야 함
      if (!force && playing.paused) return
      if (!force) {
        const d = playing.duration
        if (!Number.isFinite(d) || d <= 0) return
        if (playing.currentTime < d - PLAYLIST_HANDOFF_LEAD_SEC) return
      }
      handoffToNextTrack(force)
    }

    function onTimeUpdate(event: Event) {
      if (disposed || event.currentTarget !== playing) return
      if (isPlaylistModeRef.current) {
        tryPlaylistHandoff(false)
        return
      }
      if (!useSoftLoopRef.current) return
      const d = playing.duration
      if (!Number.isFinite(d)) return
      if (playing.currentTime < d - AMBIENT_SOFT_LOOP_TAIL_SEC) return
      seekSoftLoopRestart()
    }

    function onEnded(event: Event) {
      if (disposed || event.currentTarget !== playing) return
      if (isPlaylistModeRef.current) {
        tryPlaylistHandoff(true)
        return
      }
      if (!useSoftLoopRef.current) return
      const d = playing.duration
      if (!Number.isFinite(d) || d < AMBIENT_SOFT_LOOP_MIN_DURATION_SEC) return
      seekSoftLoopRestart()
      void playing.play().catch(() => {
        /* 재생 거부 등 */
      })
    }

    attachPlayingListeners(playing)
    audioRef.current = playing
    ensurePendingRandomCycle()
    preparePreload()
    tryPlaylistHandoffRef.current = tryPlaylistHandoff

    return () => {
      disposed = true
      if (activeHandoffTimeoutId !== null) {
        window.clearTimeout(activeHandoffTimeoutId)
        activeHandoffTimeoutId = null
      }
      tryPlaylistHandoffRef.current = () => {}
      detachPlayingListeners(playing)
      disposeAudioElement(playing)
      disposeAudioElement(preload)
      if (audioRef.current === playing || audioRef.current === preload) {
        audioRef.current = null
      }
      if (
        preloadAudioRef.current === playing ||
        preloadAudioRef.current === preload
      ) {
        preloadAudioRef.current = null
      }
      useSoftLoopRef.current = false
    }
  }, [trackId])

  useEffect(() => {
    const a = audioRef.current
    const preload = preloadAudioRef.current
    if (!a) return
    if (isTimerRunning) {
      void a.play().catch(() => {
        /* 404·형식 오류·자동재생 제한 등 */
      })
      return
    }

    a.pause()
    a.currentTime = 0
    if (preload) {
      preload.pause()
      preload.currentTime = 0
    }
    if (isPlaylistTrackId(trackId)) {
      const first = resetPlaylistState(
        trackId,
        playlistOrderRef,
        playlistIndexRef,
        pendingNextOrderRef,
      )
      if (first) assignAudioSrc(a, first)

      const tracks = getPlayableAmbientTracksInOrder()
      let nextSrc: string | null = null
      if (tracks.length > 0) {
        if (trackId === READING_TIMER_AMBIENT_PLAYLIST_RANDOM_ID) {
          const nextIndex = playlistOrderRef.current[1]
          nextSrc =
            nextIndex === undefined
              ? (tracks[playlistOrderRef.current[0]!]?.src ?? null)
              : (tracks[nextIndex]?.src ?? null)
        } else {
          nextSrc = tracks[tracks.length === 1 ? 0 : 1]?.src ?? null
        }
      }
      if (nextSrc && preload) assignAudioSrc(preload, nextSrc)
    }
  }, [isTimerRunning, trackId])

  useEffect(() => {
    if (!isTimerRunning) return
    let cancelled = false
    const tick = () => {
      if (cancelled) return
      tryPlaylistHandoffRef.current(false)
      if (!useSoftLoopRef.current) return
      const a = audioRef.current
      if (!a || a.paused) return
      const d = a.duration
      if (!Number.isFinite(d)) return
      if (a.currentTime < d - AMBIENT_SOFT_LOOP_TAIL_SEC) return
      seekSoftLoopRestartForElement(a)
    }
    const id = window.setInterval(tick, 50)
    return () => {
      cancelled = true
      window.clearInterval(id)
    }
  }, [isTimerRunning, trackId])

  const primeAmbientPlaybackFromGesture = async (): Promise<void> => {
    const playing = audioRef.current
    const preload = preloadAudioRef.current
    // 다음 곡 잠금 해제는 제스처 안에서 바로 시작하고, 타이머 시작을 막지 않음
    if (preload) {
      void unlockAudioElement(preload, { muted: true }).catch(() => {
        /* 다음 곡 잠금 해제 실패 */
      })
    }
    // 제스처 타이밍/기기 정책에 따라 실패 가능: 타이머 시작 시 재시도됨
    if (playing) {
      try {
        await unlockAudioElement(playing)
      } catch {
        /* 현재 곡 잠금 해제 실패 */
      }
    }
  }

  return { primeAmbientPlaybackFromGesture }
}
