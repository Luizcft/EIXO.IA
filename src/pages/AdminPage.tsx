import { useEffect, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { AppShell } from '@/components/AppShell'
import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/utils'
import { InvoicesTab } from './admin/InvoicesTab'
import { ModelsTab } from './admin/ModelsTab'
import { PixTab } from './admin/PixTab'
import { UsageTab } from './admin/UsageTab'
import { UsersTab } from './admin/UsersTab'

const TABS = [
  { id: 'users', label: 'Usuários' },
  { id: 'usage', label: 'Consumo' },
  { id: 'invoices', label: 'Faturas' },
  { id: 'pix', label: 'Chave Pix' },
  { id: 'models', label: 'Modelos e preços' },
] as const

type TabId = (typeof TABS)[number]['id']

export function AdminPage() {
  const { user, loading, isAdmin } = useAuth()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const tabParam = searchParams.get('tab')
  const tab: TabId = TABS.some((t) => t.id === tabParam) ? (tabParam as TabId) : 'users'
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    if (!loading) {
      if (!user) {
        navigate('/auth', { replace: true })
      } else if (!isAdmin) {
        navigate('/', { replace: true })
      } else {
        setChecking(false)
      }
    }
  }, [loading, user, isAdmin, navigate])

  if (loading || checking) {
    return (
      <AppShell section="admin">
        <div className="p-8 text-center text-muted-foreground">Verificando acesso…</div>
      </AppShell>
    )
  }

  if (!isAdmin) return <Navigate to="/" replace />

  const setTab = (next: TabId) => {
    const params = new URLSearchParams(searchParams)
    if (next === 'users') params.delete('tab')
    else params.set('tab', next)
    setSearchParams(params, { replace: true })
  }

  return (
    <AppShell section="admin">
      <div className="mx-auto flex max-w-6xl flex-wrap gap-1 px-6 pt-6">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              'rounded-lg px-3 py-1.5 text-sm font-medium',
              tab === item.id ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="mx-auto max-w-6xl px-6 py-6">
        {tab === 'users' && <UsersTab />}
        {tab === 'usage' && <UsageTab />}
        {tab === 'invoices' && <InvoicesTab />}
        {tab === 'pix' && <PixTab />}
        {tab === 'models' && <ModelsTab />}
      </div>
    </AppShell>
  )
}
