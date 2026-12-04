import { createContext, useContext, useSyncExternalStore } from 'react'
import type { StudyFile } from './study'

export type Recording = { file: StudyFile; songTitle: string }
type Playback = {
  track: Recording | null
  url: string | null
  pending: boolean
  playing: boolean
  started: boolean
  previewOpen: boolean
  error: string
}

const idle: Playback = { track: null, url: null, pending: false, playing: false, started: false, previewOpen: false, error: '' }
const playbackError = 'Could not play the recording. Try again.'

function releaseUrl(url: string | null) {
  if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
}

export function createAudioPlayer() {
  let audio: HTMLAudioElement | null = null
  let playback = idle
  let generation = 0
  let resolveUrl: (() => Promise<string>) | null = null
  const listeners = new Set<() => void>()

  function publish(next: Playback) {
    if (playback === next) return
    playback = next
    listeners.forEach((listener) => listener())
  }

  function releaseSource() {
    generation += 1
    if (audio?.hasAttribute('src')) {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
    releaseUrl(playback.url)
  }

  function stop(fileId?: string) {
    if (fileId && playback.track?.file.id !== fileId) return
    releaseSource()
    resolveUrl = null
    publish(playback.previewOpen ? { ...idle, previewOpen: true } : idle)
  }

  function onPlaying() {
    if (playback.url && audio && !audio.paused) publish({ ...playback, playing: true, started: true, error: '' })
  }

  function onPlay() {
    if (playback.url && audio && !audio.paused && !playback.playing) publish({ ...playback, playing: true })
  }

  function onPaused() {
    if (playback.playing && (audio?.paused || audio?.ended)) publish({ ...playback, playing: false })
  }

  function onError() {
    if (playback.url && audio?.error) publish({ ...playback, playing: false, error: playbackError })
  }

  const mediaEvents = { play: onPlay, playing: onPlaying, pause: onPaused, ended: onPaused, error: onError }

  function attach(element: HTMLAudioElement | null) {
    if (audio === element) return
    if (audio) {
      for (const [event, listener] of Object.entries(mediaEvents)) audio.removeEventListener(event, listener)
      stop()
    }
    audio = element
    if (audio) for (const [event, listener] of Object.entries(mediaEvents)) audio.addEventListener(event, listener)
  }

  async function resume() {
    if (!audio) return
    const attempt = generation
    try {
      await audio.play()
    } catch (cause) {
      if (attempt !== generation) return
      if (cause instanceof DOMException && (cause.name === 'NotAllowedError' || cause.name === 'AbortError')) return
      publish({ ...playback, playing: false, error: playbackError })
    }
  }

  async function load(track: Recording, lookup: () => Promise<string>, started = false) {
    releaseSource()
    const attempt = generation
    resolveUrl = lookup
    publish({ ...idle, track, pending: true, started, previewOpen: playback.previewOpen })

    try {
      const url = await lookup()
      if (attempt !== generation || !audio) {
        releaseUrl(url)
        return
      }
      audio.src = url
      publish({ ...playback, url, pending: false })
      await resume()
    } catch {
      if (attempt === generation) publish({ ...playback, pending: false, error: 'Could not open the recording. Try again.' })
    }
  }

  function open(track: Recording, lookup: () => Promise<string>) {
    if (track.file.id === playback.track?.file.id) return
    void load(track, lookup)
  }

  function toggle() {
    if (!audio || !playback.track || playback.pending || !resolveUrl) return
    if (playback.error || !playback.url) void load(playback.track, resolveUrl, playback.started)
    else if (!audio.paused && !audio.ended) audio.pause()
    else void resume()
  }

  function seek(position: number) {
    if (audio && Number.isFinite(audio.duration)) audio.currentTime = position
  }

  function rename(fileId: string, title: string) {
    const track = playback.track
    if (track?.file.id === fileId) publish({ ...playback, track: { ...track, file: { ...track.file, title } } })
  }

  function setPreview(previewOpen: boolean) {
    if (playback.previewOpen !== previewOpen) publish({ ...playback, previewOpen })
  }

  return {
    attach, open, toggle, seek, stop, rename, setPreview,
    media: () => audio,
    snapshot: () => playback,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

type AudioPlayer = ReturnType<typeof createAudioPlayer>
export const AudioPlayerContext = createContext<AudioPlayer | null>(null)

export function useAudioPlayer() {
  const player = useContext(AudioPlayerContext)
  if (!player) throw new Error('The workspace audio player is unavailable.')
  return player
}

export function usePlayback(player: AudioPlayer) {
  return useSyncExternalStore(player.subscribe, player.snapshot)
}
