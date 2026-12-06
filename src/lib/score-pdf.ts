import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl

export async function loadScorePdf(url: string, signal: AbortSignal) {
  signal.throwIfAborted()
  const assets = new URL(`${import.meta.env.BASE_URL}pdf-assets/`, document.baseURI).href
  const task = getDocument({
    url, cMapUrl: assets + 'cmaps/', cMapPacked: true, standardFontDataUrl: assets + 'standard_fonts/',
    wasmUrl: assets + 'wasm/', iccUrl: assets + 'iccs/',
  })
  const dispose = () => { void task.destroy().catch(() => {}) }
  signal.addEventListener('abort', dispose, { once: true })
  try {
    const pdf = await task.promise
    const first = await pdf.getPage(1)
    const viewport = first.getViewport({ scale: 1 })
    return { pdf, pageRatio: viewport.width / viewport.height }
  } catch (error) {
    signal.removeEventListener('abort', dispose)
    if (!signal.aborted) dispose()
    throw error
  }
}
