import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { SessionUser } from '@shared/types'
import { api, getToken, setToken } from './api'

interface AuthContextValue {
  user: SessionUser | null
  loading: boolean
  isAdmin: boolean
  signIn: (email: string, password: string) => Promise<void>
  signUp: (input: { name: string; email: string; password: string }) => Promise<void>
  signOut: () => Promise<void>
  refresh: () => Promise<void>
  acceptToken: (token: string) => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

interface SessionResponse {
  token?: string
  user: SessionUser
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [user, setUser] = useState<SessionUser | null>(null)
  const [loading, setLoading] = useState(true)

  // Trocas de sessão (login, cadastro, saída) nunca devem reaproveitar dados
  // em cache do usuário anterior (perfil, créditos, conversas, admin etc.).
  const resetSession = useCallback(() => {
    queryClient.clear()
  }, [queryClient])

  const loadMe = useCallback(async () => {
    if (!getToken()) {
      setUser(null)
      return
    }
    try {
      const data = await api<{ user: SessionUser }>('/auth/me')
      setUser(data.user)
    } catch {
      setToken(null)
      resetSession()
      setUser(null)
    }
  }, [resetSession])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (getToken()) {
        try {
          const data = await api<{ user: SessionUser }>('/auth/me')
          if (!cancelled) setUser(data.user)
        } catch {
          setToken(null)
          if (!cancelled) {
            resetSession()
            setUser(null)
          }
        }
      }
      if (!cancelled) setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [resetSession])

  const signIn = useCallback(
    async (email: string, password: string) => {
      const data = await api<SessionResponse>('/auth/login', {
        method: 'POST',
        body: { email, password },
      })
      resetSession()
      if (data.token) setToken(data.token)
      setUser(data.user)
    },
    [resetSession],
  )

  const signUp = useCallback(
    async (input: { name: string; email: string; password: string }) => {
      const data = await api<SessionResponse>('/auth/signup', {
        method: 'POST',
        body: input,
      })
      resetSession()
      if (data.token) setToken(data.token)
      setUser(data.user)
    },
    [resetSession],
  )

  const signOut = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' })
    } catch {
      /* ignore */
    }
    setToken(null)
    resetSession()
    setUser(null)
  }, [resetSession])

  const acceptToken = useCallback(
    async (token: string) => {
      setToken(token)
      try {
        const data = await api<{ user: SessionUser }>('/auth/me')
        resetSession()
        setUser(data.user)
      } catch (error) {
        setToken(null)
        resetSession()
        setUser(null)
        throw error
      }
    },
    [resetSession],
  )

  const refresh = useCallback(async () => {
    await loadMe()
  }, [loadMe])

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      isAdmin: !!user?.is_admin,
      signIn,
      signUp,
      signOut,
      refresh,
      acceptToken,
    }),
    [user, loading, signIn, signUp, signOut, refresh, acceptToken],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider')
  return ctx
}
