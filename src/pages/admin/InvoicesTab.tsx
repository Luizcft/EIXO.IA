import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Ban,
  CheckCircle2,
  Coins,
  Download,
  FilePlus2,
  Plus,
  ReceiptText,
  Wallet,
} from 'lucide-react'
import { toast } from 'sonner'
import type { AdminUser, Invoice } from '@shared/types'
import { Spinner } from '@/components/ui'
import { api, getErrorMessage } from '@/lib/api'
import { downloadInvoicePdf } from '@/lib/invoice-pdf'
import { cn, formatBRL, formatDate, formatDateTime } from '@/lib/utils'
import { INVOICE_STATUS_LABEL, StatCard, adminInput } from './common'

const STATUS_STYLE: Record<string, string> = {
  paid: 'bg-primary/15 text-primary',
  pending: 'bg-secondary text-foreground',
  cancelled: 'bg-destructive/15 text-destructive',
}

type Filter = 'all' | 'pending' | 'paid' | 'cancelled'

export function InvoicesTab() {
  const queryClient = useQueryClient()
  const [filter, setFilter] = useState<Filter>('all')
  const [showNew, setShowNew] = useState(false)

  const { data: invoices = [], isLoading } = useQuery({
    queryKey: ['admin-invoices'],
    queryFn: () => api<Invoice[]>('/admin/invoices'),
  })
  const { data: users = [] } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => api<AdminUser[]>('/admin/users'),
  })

  const customer = (userId: string) => {
    const user = users.find((u) => u.id === userId)
    return user
      ? { name: user.display_name ?? user.email, email: user.email }
      : { name: 'Conta excluída', email: '' }
  }

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-invoices'] })
    void queryClient.invalidateQueries({ queryKey: ['admin-users'] })
    void queryClient.invalidateQueries({ queryKey: ['admin-credits'] })
  }

  const totalBy = (status: Invoice['status']) =>
    invoices.filter((inv) => inv.status === status).reduce((sum, inv) => sum + Number(inv.amount), 0)
  const countBy = (status: Invoice['status']) => invoices.filter((inv) => inv.status === status).length
  const generated = invoices
    .filter((inv) => inv.status !== 'cancelled')
    .reduce((sum, inv) => sum + Number(inv.amount), 0)

  const pendingByUser = useMemo(() => {
    const map = new Map<string, { count: number; amount: number }>()
    for (const invoice of invoices) {
      if (invoice.status !== 'pending') continue
      const current = map.get(invoice.user_id) ?? { count: 0, amount: 0 }
      current.count += 1
      current.amount += Number(invoice.amount)
      map.set(invoice.user_id, current)
    }
    return Array.from(map.entries())
  }, [invoices])

  const visible = filter === 'all' ? invoices : invoices.filter((inv) => inv.status === filter)

  const markPaid = async (invoice: Invoice) => {
    if (
      !window.confirm(
        `Marcar a fatura #${invoice.number} como paga? Os créditos serão adicionados à conta do cliente.`,
      )
    )
      return
    try {
      await api(`/admin/invoices/${invoice.id}/pay`, { method: 'POST' })
      toast.success('Fatura paga e créditos adicionados.')
      refresh()
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível marcar como paga.'))
    }
  }

  const cancel = async (invoice: Invoice) => {
    if (!window.confirm(`Cancelar a fatura #${invoice.number}?`)) return
    try {
      await api(`/admin/invoices/${invoice.id}`, { method: 'PATCH', body: { status: 'cancelled' } })
      toast.success('Fatura cancelada.')
      refresh()
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível cancelar.'))
    }
  }

  const pdf = (invoice: Invoice) => {
    downloadInvoicePdf({ ...invoice, amount: Number(invoice.amount) }, customer(invoice.user_id)).catch(() =>
      toast.error('Não foi possível gerar o PDF.'),
    )
  }

  const filterClass = (value: Filter) =>
    cn(
      'rounded-lg px-3 py-1.5 text-sm',
      filter === value ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground',
    )

  const today = new Date()
  today.setHours(23, 59, 59, 999)

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard icon={ReceiptText} label={`Geradas (${invoices.length})`} value={formatBRL(generated)} />
        <StatCard icon={CheckCircle2} label={`Pagas (${countBy('paid')})`} value={formatBRL(totalBy('paid'))} />
        <StatCard icon={Wallet} label={`Pendentes (${countBy('pending')})`} value={formatBRL(totalBy('pending'))} />
      </div>

      {pendingByUser.length > 0 && (
        <div className="rounded-2xl border border-border bg-card p-4">
          <h3 className="mb-3 font-display text-sm font-semibold">Quanto cada cliente deve</h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {pendingByUser.map(([userId, info]) => (
              <div
                key={userId}
                className="flex items-center justify-between gap-2 rounded-xl bg-secondary/60 px-3 py-2 text-sm"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{customer(userId).name}</div>
                  <div className="text-xs text-muted-foreground">{info.count} fatura(s)</div>
                </div>
                <div className="shrink-0 font-display font-semibold text-primary">{formatBRL(info.amount)}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1">
          {(['all', 'pending', 'paid', 'cancelled'] as Filter[]).map((value) => (
            <button key={value} type="button" className={filterClass(value)} onClick={() => setFilter(value)}>
              {value === 'all' ? 'Todas' : `${INVOICE_STATUS_LABEL[value]}s`}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setShowNew((v) => !v)}
          className="flex items-center gap-1.5 rounded-xl bg-gradient-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
        >
          <Plus className="size-4" />
          Nova fatura
        </button>
      </div>

      {showNew && (
        <NewInvoiceForm
          users={users}
          onDone={() => {
            setShowNew(false)
            refresh()
          }}
        />
      )}

      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground uppercase">
            <tr className="border-b border-border">
              <th className="px-4 py-3 font-medium">Nº</th>
              <th className="px-4 py-3 font-medium">Cliente</th>
              <th className="px-4 py-3 font-medium">Emissão</th>
              <th className="px-4 py-3 font-medium">Vencimento</th>
              <th className="px-4 py-3 font-medium">Créditos</th>
              <th className="px-4 py-3 font-medium">Valor</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Ações</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">
                  Carregando…
                </td>
              </tr>
            )}
            {visible.map((invoice) => {
              const client = customer(invoice.user_id)
              const overdue =
                invoice.status === 'pending' && invoice.due_date && new Date(`${invoice.due_date}T23:59:59`) < today
              return (
                <tr key={invoice.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-3 font-mono text-xs">#{invoice.number}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{client.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {client.email}
                      {invoice.note ? ` · ${invoice.note}` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                    {formatDate(invoice.created_at)}
                  </td>
                  <td
                    className={cn(
                      'px-4 py-3 whitespace-nowrap',
                      overdue ? 'text-destructive' : 'text-muted-foreground',
                    )}
                  >
                    {formatDate(invoice.due_date)}
                    {overdue ? ' (vencida)' : ''}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">{Number(invoice.credits).toLocaleString('pt-BR')}</td>
                  <td className="px-4 py-3 font-semibold whitespace-nowrap">{formatBRL(Number(invoice.amount))}</td>
                  <td className="px-4 py-3">
                    <span
                      className={cn(
                        'rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap',
                        STATUS_STYLE[invoice.status] ?? 'bg-secondary',
                      )}
                    >
                      {INVOICE_STATUS_LABEL[invoice.status] ?? invoice.status}
                    </span>
                    {invoice.status === 'paid' && invoice.paid_at && (
                      <div className="mt-1 text-[11px] whitespace-nowrap text-muted-foreground">
                        em {formatDateTime(invoice.paid_at)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => pdf(invoice)}
                        title="Baixar PDF"
                        aria-label={`Baixar PDF da fatura ${invoice.number}`}
                        className="rounded-lg bg-secondary p-1.5 hover:bg-accent"
                      >
                        <Download className="size-4 text-muted-foreground" />
                      </button>
                      {invoice.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void markPaid(invoice)}
                            className="flex items-center gap-1 rounded-lg bg-secondary px-2.5 py-1 text-xs whitespace-nowrap hover:bg-accent"
                          >
                            <Coins className="size-3.5 text-primary" />
                            Marcar paga
                          </button>
                          <button
                            type="button"
                            onClick={() => void cancel(invoice)}
                            title="Cancelar"
                            aria-label={`Cancelar fatura ${invoice.number}`}
                            className="rounded-lg bg-secondary p-1.5 hover:bg-destructive/20"
                          >
                            <Ban className="size-4 text-destructive" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
            {!isLoading && visible.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">
                  Nenhuma fatura aqui.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/* ------------------------------ Nova fatura -------------------------------- */

function NewInvoiceForm({ users, onDone }: { users: AdminUser[]; onDone: () => void }) {
  const [userId, setUserId] = useState('')
  const [credits, setCredits] = useState('10000')
  const [amount, setAmount] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async () => {
    const parsedCredits = Number.parseInt(credits, 10)
    const parsedAmount = Number.parseFloat(amount.replace(',', '.'))
    if (!userId || !Number.isFinite(parsedCredits) || parsedCredits <= 0 || !Number.isFinite(parsedAmount) || parsedAmount < 0) {
      toast.error('Preencha cliente, créditos e valor.')
      return
    }
    setSaving(true)
    try {
      await api('/admin/invoices', {
        method: 'POST',
        body: {
          user_id: userId,
          credits: parsedCredits,
          amount: parsedAmount,
          due_date: dueDate || undefined,
          note: note.trim() || undefined,
        },
      })
      toast.success('Fatura gerada.')
      onDone()
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível gerar a fatura.'))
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
      className="grid gap-3 rounded-2xl border border-primary/40 bg-card p-4 sm:grid-cols-6"
    >
      <select
        value={userId}
        onChange={(event) => setUserId(event.target.value)}
        aria-label="Cliente"
        className={cn(adminInput, 'sm:col-span-2')}
      >
        <option value="">Cliente…</option>
        {users.map((user) => (
          <option key={user.id} value={user.id}>
            {user.display_name ? `${user.display_name} (${user.email})` : user.email}
          </option>
        ))}
      </select>
      <input
        type="number"
        min={1}
        placeholder="Créditos"
        aria-label="Créditos"
        value={credits}
        onChange={(event) => setCredits(event.target.value)}
        className={adminInput}
      />
      <input
        inputMode="decimal"
        placeholder="Valor (R$)"
        aria-label="Valor em reais"
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        className={adminInput}
      />
      <input
        type="date"
        title="Vencimento"
        aria-label="Vencimento"
        value={dueDate}
        onChange={(event) => setDueDate(event.target.value)}
        className={adminInput}
      />
      <button
        type="submit"
        disabled={saving}
        className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
      >
        {saving ? <Spinner className="size-4" /> : <FilePlus2 className="size-4" />}
        {saving ? 'Gerando…' : 'Gerar'}
      </button>
      <input
        placeholder="Observação (opcional)"
        aria-label="Observação"
        value={note}
        onChange={(event) => setNote(event.target.value)}
        maxLength={200}
        className={cn(adminInput, 'sm:col-span-6')}
      />
    </form>
  )
}
