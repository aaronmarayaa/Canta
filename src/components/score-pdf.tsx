import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist'
import { useLoad } from '@/lib/use-load'
import { Button } from './ui/button'

export function ScorePdf({ url, title }: { url: string; title: string }) {
  const document = useLoad(url, async signal => {
    const { loadScorePdf } = await import('@/lib/score-pdf')
    return loadScorePdf(url, signal)
  })
  if (document.result.status === 'loading') return <p className="empty-state" role="status">Loading music sheet…</p>
  if (document.result.status === 'error') return <div className="empty-state">
    <p role="alert">The music sheet could not be displayed.</p>
    <Button variant="outline" onClick={document.retry}>Try again</Button>
    <a className="inline-link" href={url} target="_blank" rel="noopener noreferrer">Open original PDF</a>
  </div>
  return <PdfPages {...document.result.data} title={title} />
}

function PdfPages({ pdf, pageRatio, title }: { pdf: PDFDocumentProxy; pageRatio: number; title: string }) {
  const container = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [visible, setVisible] = useState(() => new Set([1]))

  useEffect(() => {
    const element = container.current!
    const resize = new ResizeObserver(() => setWidth(element.clientWidth))
    resize.observe(element)
    const observer = new IntersectionObserver(entries => {
      setVisible(current => {
        const next = new Set(current)
        for (const { target, isIntersecting } of entries) {
          const number = Number(target.getAttribute('data-page'))
          if (isIntersecting) next.add(number)
          else next.delete(number)
        }
        return next
      })
    }, { root: element.parentElement, rootMargin: '70% 0px' })
    for (const page of element.children) observer.observe(page)
    return () => { resize.disconnect(); observer.disconnect() }
  }, [pdf])

  return <div className="score-pdf-pages" ref={container} role="group" aria-label={title}>
    {Array.from({ length: pdf.numPages }, (_, i) => <PdfPage key={i} number={i + 1} pdf={pdf}
      initialRatio={pageRatio} width={visible.has(i + 1) ? width : 0} />)}
  </div>
}

function PdfPage({ pdf, number, initialRatio, width }: { pdf: PDFDocumentProxy; number: number; initialRatio: number; width: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ratio, setRatio] = useState(initialRatio)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const element = canvas.current
    if (!element || !width) return
    let cancelled = false
    let task: RenderTask | undefined
    let page: PDFPageProxy | undefined
    async function draw(target: HTMLCanvasElement) {
      page = await pdf.getPage(number)
      if (cancelled) return
      const original = page.getViewport({ scale: 1 })
      const aspect = original.width / original.height
      setRatio(aspect)
      // Retain sharp notation on high-density screens while bounding each canvas's memory.
      const density = Math.min(window.devicePixelRatio || 1, 3, Math.sqrt(4_000_000 * aspect) / width)
      const viewport = page.getViewport({ scale: width * density / original.width })
      target.width = Math.max(1, Math.floor(viewport.width))
      target.height = Math.max(1, Math.floor(viewport.height))
      task = page.render({ canvas: target, viewport })
      await task.promise
      if (!cancelled) setFailed(false)
    }
    void draw(element).catch(() => { if (!cancelled) setFailed(true) })
    return () => {
      cancelled = true
      task?.cancel()
      page?.cleanup()
      element.width = element.height = 0
    }
  }, [pdf, number, width, attempt])

  return <div data-page={number} className="score-pdf-page" style={{ aspectRatio: ratio }}>
    {width > 0 && <canvas key={width} ref={canvas} role="img" aria-label={`Page ${number} of ${pdf.numPages}`} />}
    {width > 0 && failed && <div className="score-page-error"><p role="alert">Page {number} could not be displayed.</p>
      <Button variant="outline" onClick={() => setAttempt(value => value + 1)}>Try again</Button></div>}
  </div>
}
