import { createClient } from '@supabase/supabase-js'

const rawSupabaseUrl = import.meta.env.VITE_SUPABASE_URL
const rawSupabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY

const supabaseUrl = rawSupabaseUrl?.trim().replace(/\/+$/, '')
const supabaseKey = rawSupabaseKey?.trim()

const hasPlaceholderValues =
  !supabaseUrl ||
  !supabaseKey ||
  supabaseUrl.includes('your-project') ||
  supabaseKey.includes('your-supabase-')

let validSupabaseUrl = false

if (!hasPlaceholderValues) {
  try {
    const parsedUrl = new URL(supabaseUrl)

    validSupabaseUrl =
      parsedUrl.protocol === 'https:' ||
      parsedUrl.hostname === 'localhost'
  } catch {
    validSupabaseUrl = false
  }
}

export const isSupabaseConfigured =
  Boolean(validSupabaseUrl && supabaseKey)

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  : null