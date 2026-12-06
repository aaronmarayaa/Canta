import { useEffect, useEffectEvent, useState } from 'react'
import type { Page } from './study'

export const infinitePageSize = 10

export type LoadedPages<T> = Page<T> & { nextOffset: number; loadedAt: number }

export function useInfiniteLoad<T extends { id: string }>(load: (offset: number, signal: AbortSignal) => Promise<Page<T>>, initial?: LoadedPages<T>) {
  const loadPage = useEffectEvent(load)
  const [request, setRequest] = useState<{ offset: number } | null>(() => initial ? null : { offset: 0 })
  const [settled, setSettled] = useState<(LoadedPages<T> & { request: typeof request; failed: boolean }) | undefined>(
    () => initial && { ...initial, request: null, failed: false },
  )

  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    loadPage(request.offset, controller.signal).then((page) => {
      if (controller.signal.aborted) return
      const loadedAt = Date.now()
      setSettled((previous) => {
        const items = new Map((request.offset ? previous?.items ?? [] : []).map((item) => [item.id, item]))
        page.items.forEach((item) => items.set(item.id, item))
        return { request, items: [...items.values()], nextOffset: request.offset + page.items.length, hasMore: page.hasMore, loadedAt, failed: false }
      })
    }, () => {
      if (controller.signal.aborted) return
      setSettled((previous) => ({ request, items: previous?.items ?? [], nextOffset: request.offset, hasMore: true, loadedAt: previous?.loadedAt ?? 0, failed: true }))
    })
    return () => controller.abort()
  }, [request])

  const pending = settled?.request !== request
  function loadMore() {
    if (!pending && settled?.hasMore && !settled.failed) {
      setRequest((current) => current === settled.request ? { offset: settled.nextOffset } : current)
    }
  }

  return {
    items: settled?.items ?? [], pending, failed: !pending && (settled?.failed ?? false),
    snapshot: settled && !settled.failed ? settled : undefined,
    hasMore: settled?.hasMore ?? false, loadMore,
    retry: () => setRequest((current) => ({ offset: current?.offset ?? 0 })),
  }
}

type LoadResult<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error' }

export function useLoad<T>(key: string, load: (signal: AbortSignal) => Promise<T>) {
  const getData = useEffectEvent(load)
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ key: string; attempt: number; value: LoadResult<T> }>()

  useEffect(() => {
    const controller = new AbortController()
    getData(controller.signal).then(
      (data) => { if (!controller.signal.aborted) setResult({ key, attempt, value: { status: 'ready', data } }) },
      () => { if (!controller.signal.aborted) setResult({ key, attempt, value: { status: 'error' } }) },
    )
    return () => controller.abort()
  }, [key, attempt])

  return {
    result: result?.key === key && result.attempt === attempt ? result.value : { status: 'loading' as const },
    retry: () => setAttempt((count) => count + 1),
  }
}

export function useDebounced(value: string, delay = 250) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}
