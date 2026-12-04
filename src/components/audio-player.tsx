import { useEffect, useEffectEvent, useState } from 'react'
import { ArrowRight, Headphones, LoaderCircle, Pause, Play, X } from 'lucide-react'
import { useAudioPlayer, usePlayback } from '@/lib/audio-player'
import type { StudyFile, StudyRepository } from '@/lib/study'
import { Button } from './ui/button'

function PlaybackButton({ title, playing, pending, onClick }: { title: string; playing: boolean; pending: boolean; onClick: () => void }) {
  const label = pending ? `Loading ${title}` : `${playing ? 'Pause' : 'Play'} ${title}`
  return <Button className="playback-toggle" type="button" size="icon" onClick={onClick} disabled={pending} aria-label={label} title={label}>
    {pending ? <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> :
      playing ? <Pause className="size-5" aria-hidden="true" /> : <Play className="size-5" aria-hidden="true" />}
  </Button>
}

function readProgress(audio: HTMLAudioElement | null) {
  return { elapsed: audio?.currentTime ?? 0, duration: audio && Number.isFinite(audio.duration) ? audio.duration : 0 }
}

function timeLabel(seconds: number) {
  const elapsed = Math.floor(seconds)
  return `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`
}

function PlaybackTimeline({ audio, onSeek }: { audio: HTMLAudioElement | null; onSeek: (position: number) => void }) {
  const [{ elapsed, duration }, setProgress] = useState(() => readProgress(audio))

  useEffect(() => {
    if (!audio) return
    const events = ['timeupdate', 'loadedmetadata', 'durationchange', 'emptied']
    const update = () => {
      const next = readProgress(audio)
      setProgress((previous) => previous.elapsed === next.elapsed && previous.duration === next.duration ? previous : next)
    }
    for (const event of events) audio.addEventListener(event, update)
    update()
    return () => { for (const event of events) audio.removeEventListener(event, update) }
  }, [audio])

  return <div className="playback-timeline">
    <span aria-hidden="true">{timeLabel(elapsed)}</span>
    <input type="range" min={0} max={duration || 1} step={0.1} value={Math.min(elapsed, duration)} disabled={!duration}
      aria-label="Playback position" aria-valuetext={`${timeLabel(elapsed)} of ${timeLabel(duration)}`} onChange={(event) => onSeek(event.currentTarget.valueAsNumber)} />
    <span aria-hidden="true">{timeLabel(duration)}</span>
  </div>
}

export function AudioPlayerDock() {
  const player = useAudioPlayer()
  const playback = usePlayback(player)
  const track = playback.track

  return <>
    <audio ref={player.attach} preload="none" hidden aria-hidden="true" />
    {track && playback.started && !playback.previewOpen && <aside className="mini-player" aria-label="Audio player">
      <div className="mini-player-track">
        <span className="mini-player-icon"><Headphones size={20} aria-hidden="true" /></span>
        <div>
          <strong title={track.file.title}>{track.file.title}</strong>
          <span title={track.songTitle}>{track.songTitle}{track.file.voice && ` · ${track.file.voice}`}</span>
        </div>
      </div>
      <PlaybackButton title={track.file.title} playing={playback.playing} pending={playback.pending} onClick={player.toggle} />
      <PlaybackTimeline key={track.file.id} audio={player.media()} onSeek={player.seek} />
      <Button type="button" size="icon" variant="ghost" className="mini-player-close" aria-label="Close audio player" title="Close audio player" onClick={() => player.stop()}><X className="size-5" aria-hidden="true" /></Button>
      {playback.error && <p className="mini-player-error" role="alert">{playback.error}</p>}
    </aside>}
  </>
}

export function RecordingPreview({ file, songTitle, repository }: { file: StudyFile; songTitle: string; repository: StudyRepository }) {
  const player = useAudioPlayer()
  const playback = usePlayback(player)
  const openTrack = useEffectEvent(() => player.open({ file, songTitle }, () => repository.openFile(file)))
  useEffect(() => {
    player.setPreview(true)
    openTrack()
    return () => player.setPreview(false)
  }, [file.id, player])

  const current = playback.track?.file.id === file.id
  const pending = !current || playback.pending

  return <div className="recording-preview">
    <div className="recording-controls">
      <PlaybackButton title={file.title} playing={current && playback.playing} pending={pending} onClick={player.toggle} />
      <PlaybackTimeline audio={current ? player.media() : null} onSeek={player.seek} />
    </div>
    {pending && <p className="muted" role="status">Opening recording…</p>}
    {current && playback.error && <p className="form-error" role="alert">{playback.error}</p>}
    {current && playback.url && <Button asChild variant="outline"><a href={playback.url} target="_blank" rel="noopener noreferrer">Open audio in new tab <ArrowRight aria-hidden="true" /></a></Button>}
  </div>
}
