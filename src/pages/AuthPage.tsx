import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { getErrorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { EixoWordmark } from '@/components/ui'

const fieldClass =
  'w-full rounded-xl border border-input bg-secondary px-4 py-2.5 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/60 disabled:opacity-50'

export function AuthPage() {
  const { user, loading, signIn, signUp, acceptToken } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [pending, setPending] = useState(false)
  const handledQuery = useRef(false)

  useEffect(() => {
    if (!loading && user) navigate('/', { replace: true })
  }, [user, loading, navigate])

  useEffect(() => {
    if (handledQuery.current) return
    const token = searchParams.get('token')
    const error = searchParams.get('error')
    if (!token && !error) return
    handledQuery.current = true
    const clean = () => navigate('/auth', { replace: true })
    if (token) {
      acceptToken(token)
        .then(() => navigate('/', { replace: true }))
        .catch(() => {
          toast.error('Não foi possível entrar com o Google. Tente novamente.')
          clean()
        })
      return
    }
    if (error === 'google_unavailable') {
      toast.error('Login com Google não está configurado neste servidor. Use e-mail e senha.')
    } else {
      toast.error('Não foi possível entrar com o Google.')
    }
    clean()
  }, [searchParams, acceptToken, navigate])

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (pending) return
    setPending(true)
    try {
      if (mode === 'in') {
        await signIn(email.trim(), password)
      } else {
        if (!name.trim()) {
          toast.error('Informe seu nome.')
          setPending(false)
          return
        }
        await signUp({ name: name.trim(), email: email.trim(), password })
        toast.success('Conta criada! Você já está conectado.')
      }
      navigate('/', { replace: true })
    } catch (error) {
      toast.error(getErrorMessage(error, mode === 'in' ? 'E-mail ou senha inválidos.' : 'Não foi possível criar a conta.'))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4">
      <div className="pointer-events-none absolute -top-40 left-1/2 size-[600px] -translate-x-1/2 rounded-full bg-primary/10 blur-3xl" />
      <div className="relative w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3">
          <img src="/logo.png" alt="" className="size-14" width={56} height={56} />
          <h1 className="font-display text-3xl font-semibold tracking-tight">
            <EixoWordmark />
          </h1>
          <p className="text-center text-sm text-muted-foreground">GPT, Claude e Gemini em um só lugar.</p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-6 shadow-glow">
          <button
            type="button"
            onClick={() => {
              window.location.href = '/api/auth/google'
            }}
            className="w-full rounded-xl border border-input py-2.5 text-sm font-medium transition-colors hover:bg-secondary"
          >
            Continuar com Google
          </button>

          <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            ou
            <span className="h-px flex-1 bg-border" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'up' && (
              <input
                className={fieldClass}
                placeholder="Seu nome"
                autoComplete="name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                disabled={pending}
              />
            )}
            <input
              className={fieldClass}
              type="email"
              placeholder="E-mail"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              disabled={pending}
            />
            <input
              className={fieldClass}
              type="password"
              placeholder="Senha"
              autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
              minLength={mode === 'up' ? 8 : 6}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              disabled={pending}
            />
            <button
              type="submit"
              disabled={pending}
              className="w-full rounded-xl bg-gradient-primary py-2.5 text-sm font-semibold text-primary-foreground transition-all hover:brightness-105 disabled:opacity-50"
            >
              {mode === 'in' ? 'Entrar' : 'Criar conta'}
            </button>
          </form>

          <p className="mt-4 text-center text-sm text-muted-foreground">
            {mode === 'in' ? 'Não tem conta?' : 'Já tem conta?'}{' '}
            <button
              type="button"
              onClick={() => setMode(mode === 'in' ? 'up' : 'in')}
              className="font-medium text-primary hover:underline"
            >
              {mode === 'in' ? 'Cadastre-se' : 'Entrar'}
            </button>
          </p>
        </div>
      </div>
    </div>
  )
}
