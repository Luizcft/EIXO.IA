import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ChevronDown,
  ChevronRight,
  Coins,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Shield,
  ShieldOff,
  Trash2,
  UserPlus,
  Users as UsersIcon,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { providerOf } from '@shared/providers'
import type { AdminUser, Conversation, CreditTransaction, UIMessage } from '@shared/types'
import { ProviderBadge } from '@/components/ui'
import { api, getErrorMessage } from '@/lib/api'
import { cn, formatDateTime } from '@/lib/utils'
import { StatCard, adminInput } from './common'

const KIND_LABEL: Record<string, string> = { recharge: 'Recarga', spend: 'Uso', adjust: 'Ajuste' }

export function UsersTab() {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [showNew, setShowNew] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creditsUser, setCreditsUser] = useState<AdminUser | null>(null)
  const [conversationsUser, setConversationsUser] = useState<AdminUser | null>(null)

  const { data: users = [], isLoading, error } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => api<AdminUser[]>('/admin/users'),
  })

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return users
    return users.filter((u) => `${u.email} ${u.display_name ?? ''}`.toLowerCase().includes(term))
  }, [users, search])

  const totalCredits = users.reduce((sum, u) => sum + Number(u.credits || 0), 0)
  const totalConversations = users.reduce((sum, u) => sum + Number(u.conversation_count || 0), 0)

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-users'] })
    void queryClient.invalidateQueries({ queryKey: ['admin-credits'] })
  }

  const editName = async (user: AdminUser) => {
    const name = window.prompt('Nome do usuário', user.display_name ?? '')
    if (name === null) return
    try {
      await api(`/admin/users/${user.id}`, { method: 'PATCH', body: { name: name.trim().slice(0, 120) } })
      toast.success('Nome atualizado.')
      invalidate()
    } catch (err) {
      toast.error(getErrorMessage(err, 'Não foi possível atualizar.'))
    }
  }

  const toggleAdmin = async (user: AdminUser) => {
    const next = !user.is_admin
    if (next && !window.confirm(`Tornar ${user.email} administrador?`)) return
    try {
      await api(`/admin/users/${user.id}`, { method: 'PATCH', body: { make_admin: next } })
      toast.success(next ? 'Usuário promovido a administrador.' : 'Acesso de administrador removido.')
      invalidate()
    } catch (err) {
      toast.error(getErrorMessage(err, 'Não foi possível atualizar.'))
    }
  }

  const removeUser = async (user: AdminUser) => {
    if (!window.confirm(`Excluir o usuário ${user.email}? Todos os dados dele serão removidos.`)) return
    try {
      await api(`/admin/users/${user.id}`, { method: 'DELETE' })
      toast.success('Usuário excluído.')
      if (selectedId === user.id) setSelectedId(null)
      invalidate()
    } catch (err) {
      toast.error(getErrorMessage(err, 'Não foi possível excluir.'))
    }
  }

  if (error) {
    return <p className="py-8 text-center text-muted-foreground">Não foi possível carregar os usuários.</p>
  }

  return (
    <div>
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatCard icon={UsersIcon} label="Usuários" value={users.length} />
        <StatCard icon={Coins} label="Créditos em circulação" value={totalCredits.toLocaleString('pt-BR')} />
        <StatCard icon={MessageSquare} label="Conversas" value={totalConversations} />
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <label className="flex w-full max-w-sm items-center gap-2 rounded-xl bg-secondary px-3 py-2">
          <Search className="size-4 text-muted-foreground" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar por nome ou e-mail…"
            className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </label>
        <button
          type="button"
          onClick={() => setShowNew((v) => !v)}
          className="flex items-center gap-1.5 rounded-xl bg-gradient-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
        >
          <UserPlus className="size-4" />
          Novo usuário
        </button>
      </div>

      {showNew && (
        <NewUserForm
          onDone={() => {
            setShowNew(false)
            invalidate()
          }}
        />
      )}

      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground uppercase">
            <tr className="border-b border-border">
              <th className="px-4 py-3 font-medium">Usuário</th>
              <th className="px-4 py-3 font-medium">Cadastro</th>
              <th className="px-4 py-3 font-medium">Último acesso</th>
              <th className="px-4 py-3 font-medium">Conversas</th>
              <th className="px-4 py-3 font-medium">Créditos</th>
              <th className="px-4 py-3 font-medium">Ações</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                  Carregando…
                </td>
              </tr>
            )}
            {filtered.map((user) => (
              <tr
                key={user.id}
                className={cn(
                  'border-b border-border last:border-0 hover:bg-secondary/50',
                  selectedId === user.id && 'bg-secondary/50',
                )}
              >
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2 font-medium">
                    {user.display_name ?? '—'}
                    {user.is_admin && (
                      <span className="rounded-md bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                        ADMIN
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">{user.email}</div>
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{formatDateTime(user.created_at)}</td>
                <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                  {user.last_sign_in_at ? formatDateTime(user.last_sign_in_at) : '—'}
                </td>
                <td className="px-4 py-3">{Number(user.conversation_count)}</td>
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => setCreditsUser(user)}
                    title="Gerenciar créditos"
                    className="flex items-center gap-1.5 rounded-lg border border-input px-2 py-1 font-display font-semibold hover:border-primary/50"
                  >
                    <Coins className="size-3.5 text-primary" />
                    {user.credits.toLocaleString('pt-BR')}
                  </button>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId((cur) => (cur === user.id ? null : user.id))
                        setConversationsUser(user)
                      }}
                      className="rounded-lg bg-secondary px-2.5 py-1 text-xs hover:bg-accent"
                    >
                      Conversas
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreditsUser(user)}
                      className="rounded-lg bg-secondary px-2.5 py-1 text-xs hover:bg-accent"
                    >
                      Créditos
                    </button>
                    <button
                      type="button"
                      onClick={() => void editName(user)}
                      title="Editar nome"
                      aria-label="Editar nome"
                      className="rounded-lg bg-secondary p-1.5 hover:bg-accent"
                    >
                      <Pencil className="size-4 text-muted-foreground" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleAdmin(user)}
                      title={user.is_admin ? 'Remover admin' : 'Tornar admin'}
                      aria-label={user.is_admin ? 'Remover admin' : 'Tornar admin'}
                      className="rounded-lg bg-secondary p-1.5 hover:bg-accent"
                    >
                      {user.is_admin ? (
                        <ShieldOff className="size-4 text-primary" />
                      ) : (
                        <Shield className="size-4 text-muted-foreground" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeUser(user)}
                      title="Excluir usuário"
                      aria-label="Excluir usuário"
                      className="rounded-lg bg-secondary p-1.5 hover:bg-destructive/20"
                    >
                      <Trash2 className="size-4 text-destructive" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {!isLoading && filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                  Nenhum usuário encontrado.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {selectedId && conversationsUser?.id === selectedId && (
        <ConversationsDrawer user={conversationsUser} onClose={() => setSelectedId(null)} />
      )}

      {creditsUser && (
        <CreditsDrawer
          user={creditsUser}
          onClose={() => setCreditsUser(null)}
          onChanged={invalidate}
        />
      )}
    </div>
  )
}

/* ------------------------------ Novo usuário ------------------------------- */

function NewUserForm({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [credits, setCredits] = useState('0')
  const [saving, setSaving] = useState(false)

  const submit = async () => {
    setSaving(true)
    try {
      await api('/admin/users', {
        method: 'POST',
        body: { email: email.trim(), password, name: name.trim(), credits: Number(credits) || 0 },
      })
      toast.success('Usuário criado.')
      onDone()
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível criar o usuário.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
      className="mb-4 grid gap-3 rounded-2xl border border-primary/40 bg-card p-4 sm:grid-cols-5"
    >
      <input
        className={adminInput}
        type="email"
        required
        placeholder="E-mail"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <input
        className={adminInput}
        type="password"
        required
        minLength={8}
        placeholder="Senha (mín. 8)"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
      <input
        className={adminInput}
        placeholder="Nome"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <input
        className={adminInput}
        type="number"
        min={0}
        placeholder="Créditos"
        value={credits}
        onChange={(event) => setCredits(event.target.value)}
      />
      <button
        type="submit"
        disabled={saving}
        className="rounded-xl bg-gradient-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
      >
        {saving ? 'Criando…' : 'Criar usuário'}
      </button>
    </form>
  )
}

/* -------------------------- Drawer de conversas ---------------------------- */

function ConversationsDrawer({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [openId, setOpenId] = useState<string | null>(null)

  const { data: conversations = [], isLoading } = useQuery({
    queryKey: ['admin-convos', user.id],
    queryFn: () => api<Conversation[]>(`/admin/users/${user.id}/conversations`),
  })

  const remove = async (conversation: Conversation) => {
    if (!window.confirm(`Excluir a conversa "${conversation.title}"?`)) return
    try {
      await api(`/admin/conversations/${conversation.id}`, { method: 'DELETE' })
      toast.success('Conversa excluída.')
      void queryClient.invalidateQueries({ queryKey: ['admin-convos', user.id] })
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] })
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível excluir.'))
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-background/70 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-border bg-panel">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="truncate font-display font-semibold">
            Conversas de {user.display_name || user.email}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-lg p-1.5 hover:bg-secondary"
          >
            <X className="size-5" />
          </button>
        </div>
        <div className="flex-1 space-y-2 overflow-y-auto p-5">
          {isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
          {!isLoading && conversations.length === 0 && (
            <p className="text-sm text-muted-foreground">Nenhuma conversa.</p>
          )}
          {conversations.map((conversation) => (
            <div key={conversation.id} className="rounded-xl border border-border bg-card">
              <div className="flex items-center gap-2 px-3 py-2">
                <button
                  type="button"
                  onClick={() => setOpenId((cur) => (cur === conversation.id ? null : conversation.id))}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  {openId === conversation.id ? (
                    <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="truncate text-sm font-medium">{conversation.title}</span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {formatDateTime(conversation.updated_at)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void remove(conversation)}
                  title="Excluir conversa"
                  aria-label="Excluir conversa"
                  className="rounded-lg p-1.5 text-destructive hover:bg-destructive/15"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
              {openId === conversation.id && <MessagesView conversationId={conversation.id} />}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function MessagesView({ conversationId }: { conversationId: string }) {
  const { data: messages = [], isLoading } = useQuery({
    queryKey: ['admin-msgs', conversationId],
    queryFn: () =>
      api<(UIMessage & { model?: string | null; created_at?: string })[]>(
        `/admin/conversations/${conversationId}/messages`,
      ),
  })

  if (isLoading) return <p className="px-4 pb-3 text-sm text-muted-foreground">Carregando…</p>

  return (
    <div className="space-y-4 border-t border-border px-4 py-3">
      {messages.length === 0 && <p className="text-sm text-muted-foreground">Conversa vazia.</p>}
      {messages.map((message) => {
        const text = (Array.isArray(message.parts) ? message.parts : [])
          .filter((part) => part.type === 'text')
          .map((part) => part.text ?? '')
          .join('')
        const provider = message.role === 'assistant' ? providerOf(message.model ?? message.metadata?.model) : undefined
        return (
          <div key={message.id}>
            <div className="mb-1 flex items-center gap-2 text-[11px] text-muted-foreground">
              {provider && <ProviderBadge provider={provider} className="size-4 text-[9px]" />}
              <span className="font-semibold tracking-wide uppercase">
                {message.role === 'user' ? 'Usuário' : message.role === 'assistant' ? 'Assistente' : message.role}
              </span>
              {message.model && <span className="font-mono normal-case">{message.model}</span>}
              {message.created_at && <span>· {formatDateTime(message.created_at)}</span>}
            </div>
            <div className="rounded-lg bg-secondary/50 px-3 py-2 text-sm whitespace-pre-wrap">{text || '—'}</div>
          </div>
        )
      })}
    </div>
  )
}

/* --------------------------- Drawer de créditos ---------------------------- */

function CreditsDrawer({
  user,
  onClose,
  onChanged,
}: {
  user: AdminUser
  onClose: () => void
  onChanged: () => void
}) {
  const queryClient = useQueryClient()
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  const { data: transactions = [], isLoading } = useQuery({
    queryKey: ['admin-credits', user.id],
    queryFn: () => api<CreditTransaction[]>(`/admin/credits/${user.id}`),
  })

  // Busca o saldo atualizado (o usuário no drawer pode estar desatualizado após recargas)
  const { data: users = [] } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => api<AdminUser[]>('/admin/users'),
  })
  const current = users.find((u) => u.id === user.id) ?? user

  const recharged = transactions.filter((t) => t.kind === 'recharge').reduce((sum, t) => sum + t.amount, 0)
  const spent = transactions.filter((t) => t.kind === 'spend').reduce((sum, t) => sum - t.amount, 0)

  const addCredits = async () => {
    const value = Number.parseInt(amount, 10)
    if (!value || value <= 0) {
      toast.error('Informe uma quantidade válida.')
      return
    }
    setSaving(true)
    try {
      await api(`/admin/credits/${user.id}/add`, {
        method: 'POST',
        body: { amount: value, note: note.trim() || 'Recarga manual' },
      })
      toast.success(`${value.toLocaleString('pt-BR')} créditos adicionados.`)
      setAmount('')
      setNote('')
      void queryClient.invalidateQueries({ queryKey: ['admin-credits', user.id] })
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      void queryClient.invalidateQueries({ queryKey: ['profile'] })
      onChanged()
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível recarregar.'))
    } finally {
      setSaving(false)
    }
  }

  const setBalance = async () => {
    const answer = window.prompt('Novo saldo de créditos', String(current.credits))
    if (answer === null) return
    const value = Number.parseInt(answer, 10)
    if (Number.isNaN(value) || value < 0) {
      toast.error('Valor inválido.')
      return
    }
    try {
      await api(`/admin/users/${user.id}`, { method: 'PATCH', body: { credits: value } })
      toast.success('Créditos atualizados.')
      void queryClient.invalidateQueries({ queryKey: ['admin-credits', user.id] })
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      onChanged()
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível atualizar.'))
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-background/70 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-border bg-panel">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="truncate font-display font-semibold">
            Créditos de {current.display_name || current.email}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-lg p-1.5 hover:bg-secondary"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard icon={Coins} label="Saldo atual" value={current.credits.toLocaleString('pt-BR')} />
            <StatCard icon={Coins} label="Total recarregado" value={recharged.toLocaleString('pt-BR')} />
            <StatCard
              icon={Coins}
              label="Total usado"
              value={`−${Math.abs(spent).toLocaleString('pt-BR')}`}
            />
          </div>

          <button
            type="button"
            onClick={() => void setBalance()}
            className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            Definir saldo exato…
          </button>

          <form
            onSubmit={(event) => {
              event.preventDefault()
              void addCredits()
            }}
            className="flex flex-wrap gap-2 rounded-2xl border border-border bg-card p-4"
          >
            <input
              type="number"
              min={1}
              placeholder="Créditos"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              className={cn(adminInput, 'w-32')}
            />
            <input
              placeholder="Observação (ex.: Pix R$ 50, pedido #12)"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={200}
              className={cn(adminInput, 'min-w-0 flex-1')}
            />
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-gradient-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {saving ? 'Salvando…' : 'Recarregar'}
            </button>
          </form>

          <div className="overflow-hidden rounded-2xl border border-border bg-card">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground uppercase">
                <tr className="border-b border-border">
                  <th className="px-4 py-2 font-medium">Data</th>
                  <th className="px-4 py-2 font-medium">Tipo</th>
                  <th className="px-4 py-2 font-medium">Observação</th>
                  <th className="px-4 py-2 text-right font-medium">Valor</th>
                  <th className="px-4 py-2 text-right font-medium">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                      Carregando…
                    </td>
                  </tr>
                )}
                {transactions.map((transaction) => (
                  <tr key={transaction.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-2 whitespace-nowrap text-muted-foreground">
                      {formatDateTime(transaction.created_at)}
                    </td>
                    <td className="px-4 py-2">{KIND_LABEL[transaction.kind] ?? transaction.kind}</td>
                    <td className="max-w-52 truncate px-4 py-2 text-muted-foreground">
                      {transaction.note || '—'}
                    </td>
                    <td
                      className={cn(
                        'px-4 py-2 text-right font-semibold whitespace-nowrap',
                        transaction.amount > 0 ? 'text-primary' : 'text-muted-foreground',
                      )}
                    >
                      {transaction.amount > 0 ? '+' : ''}
                      {transaction.amount.toLocaleString('pt-BR')}
                    </td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      {transaction.balance_after.toLocaleString('pt-BR')}
                    </td>
                  </tr>
                ))}
                {!isLoading && transactions.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                      Nenhuma movimentação registrada ainda.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}
