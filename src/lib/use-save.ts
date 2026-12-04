import { useRef, useState } from 'react'
import { errorText } from './study'

export function useSave(onDone?: () => void) {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(operation: () => Promise<unknown>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError('')
    try {
      await operation()
      onDone?.()
    } catch (cause) {
      setError(errorText(cause, 'Could not save. Please try again.'))
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  return { busy, error, run }
}
