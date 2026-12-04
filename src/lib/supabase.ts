import type { SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

const config = url && publishableKey ? { url, publishableKey } : null

export const isSupabaseConfigured = config !== null

let client: Promise<SupabaseClient> | undefined

export function getSupabaseClient() {
  if (!config) {
    return Promise.reject(new Error('Supabase is not configured.'))
  }

  const { url, publishableKey } = config
  client ??= import('@supabase/supabase-js')
    .then(({ createClient }) => createClient(url, publishableKey))
    .catch((error: unknown) => {
      client = undefined
      throw error
    })

  return client
}

