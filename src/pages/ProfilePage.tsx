import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Coins,
  Copy,
  Download,
  Folder,
  MessageSquare,
  QrCode,
  ShieldCheck,
  User,
} from 'lucide-react'
import { toast } from 'sonner'
import type { Invoice } from '@shared/types'
import { AppShell } from '@/components/AppShell'
import { Button } from '@/components/ui'
import { api, ApiError, getErrorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useConversations, usePixSettings, useProfile, useProjects } from '@/lib/hooks'
import { downloadInvoicePdf } from '@/lib/invoice-pdf'
import { cn, copyToClipboard, formatBRL, formatNumber, formatPixKey } from '@/lib/utils'

export function ProfilePage() {
  return (
    <AppShell section="profile">
      <ProfileContent />
    </AppShell>
  )
}

function ProfileContent() {
  const { user, isAdmin } = useAuth()
  const { data: profile } = useProfile(true)
  const { data: conversations = [] } = useConversations(true)
  const { data: projects = [] } = useProjects(true)

  const displayName = profile?.display_name || user?.email || ''
  const stats = [
    { icon: Coins, label: 'Créditos', value: profile ? formatNumber(profile.credits) : '—' },
    { icon: MessageSquare, label: 'Conversas', value: conversations.length },
    { icon: Folder, label: 'Projetos', value: projects.length },
  ]

  return (
    <div className="mx-auto max-w-4xl space-y-8 p-6">
      <div className="flex items-center gap-4">
        <div className="flex size-14 items-center justify-center rounded-full bg-gradient-primary text-primary-foreground">
          <User className="size-7" />
        </div>
        <div>
          <h1 className="font-display text-2xl font-semibold">{displayName}</h1>
          <p className="text-sm text-muted-foreground">{user?.email}</p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-2xl border border-border bg-card p-5">
            <stat.icon className="size-5 text-primary" />
            <div className="mt-3 font-display text-3xl font-bold">{stat.value}</div>
            <div className="text-sm text-muted-foreground">{stat.label}</div>
          </div>
        ))}
      </div>

      <PixRecharge name={displayName} email={user?.email ?? ''} />

      <div className="rounded-2xl border border-border bg-card p-5">
        <div className="flex items-center gap-2 font-display font-semibold">
          <ShieldCheck className="size-5 text-primary" />
          Tipo de conta
        </div>
        {isAdmin ? (
          <p className="mt-2 text-sm">
            Você é <b>administrador</b>.{' '}
            <Link to="/admin" className="text-primary underline">
              Abrir administração
            </Link>
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            Conta de usuário. Para virar administrador, peça a um admin atual que libere seu acesso na página de
            administração.
          </p>
        )}
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <section>
          <h2 className="mb-3 font-display font-semibold">Conversas recentes</h2>
          <ul className="space-y-1">
            {conversations.slice(0, 10).map((conversation) => (
              <li key={conversation.id}>
                <Link
                  to={`/chat/${conversation.id}`}
                  className="block truncate rounded-lg px-3 py-2 text-sm hover:bg-secondary"
                >
                  {conversation.title}
                </Link>
              </li>
            ))}
            {conversations.length === 0 && <li className="text-sm text-muted-foreground">Nenhuma conversa ainda.</li>}
          </ul>
        </section>
        <section>
          <h2 className="mb-3 font-display font-semibold">Projetos</h2>
          <ul className="space-y-1">
            {projects.map((project) => (
              <li key={project.id} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm">
                <Folder className="size-4 text-muted-foreground" />
                {project.name}
              </li>
            ))}
            {projects.length === 0 && <li className="text-sm text-muted-foreground">Nenhum projeto ainda.</li>}
          </ul>
        </section>
      </div>
    </div>
  )
}

/* ---------------------------------- Pix ----------------------------------- */

const PRESETS = [500, 1000, 5000, 10000]
const INVOICE_STATUS: Record<string, string> = {
  pending: 'Aguardando confirmação',
  paid: 'Paga',
  cancelled: 'Cancelada',
}
function PixRecharge({ name, email }: { name: string; email: string }) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const { data: pix } = usePixSettings()
  const [credits, setCredits] = useState(1000)
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const { data: invoices = [] } = useQuery({
    queryKey: ['my-invoices', user?.id],
    enabled: !!user?.id,
    queryFn: () => api<Invoice[]>('/invoices/mine'),
  })

  const amount = pix ? Math.round((credits * pix.pricePer1000) / 1000) / 100 : 0

  const requestRecharge = async () => {
    setSubmitting(true)
    try {
      const result = await api<{ number: number }>('/invoices/pix', {
        method: 'POST',
        body: { credits, note },
      })
      toast.success(`Fatura #${result.number} registrada. Os créditos entram assim que o Pix for confirmado.`)
      setNote('')
      await queryClient.invalidateQueries({ queryKey: ['my-invoices'] })
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined
      const message =
        code === 'too_many_pending'
          ? 'Você já tem 3 recargas aguardando confirmação.'
          : code === 'invalid_credits'
            ? 'Escolha entre 100 e 1.000.000 créditos.'
            : getErrorMessage(error, 'Não foi possível registrar a recarga.')
      toast.error(message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5">
      <div className="flex items-center gap-2 font-display font-semibold">
        <QrCode className="size-5 text-primary" />
        Recarga por Pix
      </div>

      <div className="grid gap-2 sm:grid-cols-4">
        {PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => setCredits(preset)}
            className={cn(
              'rounded-xl border px-3 py-3 text-left transition-colors',
              credits === preset ? 'border-primary bg-primary/10' : 'border-border hover:bg-secondary',
            )}
          >
            <div className="font-display font-semibold">{formatNumber(preset)} créditos</div>
            <div className="text-xs text-muted-foreground">
              {pix ? formatBRL(Math.round((preset * pix.pricePer1000) / 1000) / 100) : '—'}
            </div>
          </button>
        ))}
      </div>

      <label className="block text-sm">
        Ou digite a quantidade
        <input
          type="number"
          min={100}
          max={1000000}
          value={Number.isFinite(credits) ? credits : ''}
          onChange={(event) => setCredits(Number(event.target.value))}
          className="input mt-1 w-full"
        />
      </label>

      <div className="rounded-xl bg-secondary p-4 text-sm">
        <div>
          Valor a pagar: <b className="font-display text-lg">{formatBRL(amount)}</b>
        </div>
        {pix?.key ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            Chave Pix:{' '}
            <code className="rounded bg-background px-2 py-1">{formatPixKey(pix.keyType, pix.key)}</code>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                void copyToClipboard(pix.key)
                  .then(() => toast.success('Chave copiada'))
                  .catch(() => toast.error('Não foi possível copiar.'))
              }}
            >
              <Copy className="size-4" />
              Copiar
            </Button>
            {pix.holder && <span className="text-muted-foreground">Favorecido: {pix.holder}</span>}
          </div>
        ) : (
          <p className="mt-2 text-muted-foreground">A chave Pix ainda não foi configurada pelo administrador.</p>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          Faça o Pix, depois clique em "Já fiz o Pix". Os créditos entram no saldo quando o pagamento for confirmado.
        </p>
      </div>

      <input
        value={note}
        onChange={(event) => setNote(event.target.value)}
        maxLength={150}
        placeholder="Observação (ex.: nome de quem pagou)"
        className="input w-full"
      />

      <Button
        onClick={() => void requestRecharge()}
        disabled={submitting || !pix?.key || credits < 100}
      >
        {submitting ? 'Registrando…' : 'Já fiz o Pix'}
      </Button>

      <div>
        <h3 className="mb-2 font-display text-sm font-semibold">Minhas faturas</h3>
        <ul className="divide-y divide-border text-sm">
          {invoices.map((invoice) => (
            <li key={invoice.id} className="flex items-center gap-3 py-2">
              <span className="w-12 text-muted-foreground">#{invoice.number}</span>
              <span className="flex-1">
                {formatNumber(invoice.credits)} créditos · {formatBRL(Number(invoice.amount))}
              </span>
              <span className={cn('text-xs', invoice.status === 'paid' ? 'text-primary' : 'text-muted-foreground')}>
                {INVOICE_STATUS[invoice.status] ?? invoice.status}
              </span>
              <Button
                size="iconSm"
                variant="ghost"
                title="Baixar PDF"
                aria-label={`Baixar PDF da fatura ${invoice.number}`}
                onClick={() => {
                  downloadInvoicePdf({ ...invoice, amount: Number(invoice.amount) }, { name, email }).catch(() =>
                    toast.error('Não foi possível gerar o PDF.'),
                  )
                }}
              >
                <Download className="size-4" />
              </Button>
            </li>
          ))}
          {invoices.length === 0 && <li className="py-2 text-muted-foreground">Nenhuma fatura ainda.</li>}
        </ul>
      </div>
    </section>
  )
}
