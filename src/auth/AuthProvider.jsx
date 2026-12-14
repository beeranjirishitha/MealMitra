import {
  useEffect,
  useMemo,
  useState,
} from 'react'

import {
  supabase,
  isSupabaseConfigured,
} from '../lib/supabase'

import { AuthContext } from './AuthContext'

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(isSupabaseConfigured)

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      return
    }

    let alive = true
    let authVersion = 0

    const loadProfile = async (user, version) => {
      if (!user) {
        if (alive && version === authVersion) {
          setProfile(null)
        }
        return
      }

      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .maybeSingle()

        if (!alive || version !== authVersion) return

        if (error) {
          console.error('Unable to load profile:', error.message)
          setProfile(null)
          return
        }

        if (data && data.is_active === false) {
          setProfile(null)
          await supabase.auth.signOut()
          return
        }
        setProfile(data ?? null)
      } catch (error) {
        if (alive && version === authVersion) {
          console.error('Unable to load profile:', error)
          setProfile(null)
        }
      }
    }

    const handleSession = async (nextSession) => {
      const version = ++authVersion

      if (!alive) return

      setSession(nextSession)
      setLoading(true)

      await loadProfile(nextSession?.user, version)

      if (alive && version === authVersion) {
        setLoading(false)
      }
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        queueMicrotask(() => {
          if (alive) {
            handleSession(nextSession)
          }
        })
      }
    )

    const initializeAuth = async () => {
      try {
        const { data, error } = await supabase.auth.getSession()

        if (error) {
          throw error
        }

        if (alive) {
          await handleSession(data.session)
        }
      } catch (error) {
        if (alive) {
          console.error('Unable to initialize authentication:', error)
          setSession(null)
          setProfile(null)
          setLoading(false)
        }
      }
    }

    initializeAuth()

    return () => {
      alive = false
      subscription.unsubscribe()
    }
  }, [])

  const value = useMemo(() => ({
    session,
    user: session?.user ?? null,
    profile,
    loading,

    signOut: async () => {
      if (!supabase) {
        throw new Error('Supabase is not configured')
      }

      const { error } = await supabase.auth.signOut()

      if (error) {
        throw error
      }
    },

    refreshProfile: async () => {
      if (!supabase || !session?.user) {
        return
      }

      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', session.user.id)
        .maybeSingle()

      if (error) {
        throw error
      }

      setProfile(data ?? null)
    },
  }), [session, profile, loading])

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}