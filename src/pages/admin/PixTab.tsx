import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, QrCode, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  PIX_DEFAULT_PRICE_CENTS_PER_1000,
  PIX_KEY_TYPES,
  formatPixKey,
  validatePixKey,
  type PixKeyType,
} from '@shared/pix'
import type { PixSettings } from '@shared/types'
import { Spinner } from '@/components/ui'
import { api, getErrorMessage } from '@/lib/api'
import { cn, formatBRL } from '@/lib/utils'

export function PixTab() {
  const { data, isLoading } = useQuery({
    queryKey: ['pix-settings'],
    queryFn: () => api<PixSettings>('/pix-settings'),
  })

  if (isLoading) {
    return <p className="py-8 text-center text-muted-foreground">Carregando…</p>
  }

  const settings: PixSettings = data ?? { key: '', keyType: '', holder: '', pricePer1000: PIX_DEFAULT_PRICE_CENTS_PER_1000 }
  return (
    <PixForm
      key={`${settings.key}|${settings.keyType}|${settings.holder}|${settings.pricePer1000}`}
      settings={settings}
    />
  )
}

function PixForm({ settings }: { settings: PixSettings }) {
  const queryClient = useQueryClient()
  const initialType = (PIX_KEY_TYPES.some((t) => t.id === settings.keyType) ? settings.keyType : 'cpf') as PixKeyType
  const [type, setType] = useState<PixKeyType>(initialType)
  const [key, setKey] = useState(settings.key ? formatPixKey(settings.keyType, settings.key) : '')
  const [holder, setHolder] = useState(settings.holder ?? '')
  const [price, setPrice] = useState(
    (settings.pricePer1000 ? settings.pricePer1000 / 100 : PIX_DEFAULT_PRICE_CENTS_PER_1000 / 100)
      .toFixed(2)
      .replace('.', ','),
  )
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [touched, setTouched] = useState(false)

  const active = settings.key ? { type: settings.keyType || 'random', key: settings.key } : null
  const typeInfo = PIX_KEY_TYPES.find((t) => t.id === type) ?? PIX_KEY_TYPES[0]

  const validation = useMemo(() => (key.trim() ? validatePixKey(type, key) : null), [type, key])
  const priceCents = useMemo(() => {
    const parsed = Number(price.replace(',', '.'))
    return Number.isFinite(parsed) ? Math.round(parsed * 100) : NaN
  }, [price])

  const dirty =
    key.trim() !== (active ? formatPixKey(active.type, active.key) : '') ||
    type !== initialType ||
    holder.trim() !== (settings.holder ?? '').trim() ||
    priceCents !== settings.pricePer1000

  const reset = () => {
    setType(initialType)
    setKey(active ? formatPixKey(active.type, active.key) : '')
    setHolder(settings.holder ?? '')
    setPrice((settings.pricePer1000 / 100).toFixed(2).replace('.', ','))
    setTouched(false)
  }

  const save = async () => {
    setTouched(true)
    const result = validatePixKey(type, key)
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    if (holder.trim().length < 3) {
      toast.error('Informe o nome do favorecido (quem recebe o Pix).')
      return
    }
    if (!Number.isFinite(priceCents) || priceCents < 1 || priceCents > 1_000_000) {
      toast.error('Preço de 1.000 créditos inválido.')
      return
    }
    setSaving(true)
    try {
      await api('/admin/pix', {
        method: 'PUT',
        body: { type, key: result.value, holder: holder.trim().slice(0, 100), priceCents },
      })
      toast.success('Chave Pix salva. Os clientes já veem a nova chave.')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['pix-settings'] }),
        queryClient.invalidateQueries({ queryKey: ['my-invoices'] }),
      ])
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível salvar a chave Pix.'))
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!window.confirm('Remover a chave Pix? Os clientes não poderão mais pedir recargas por Pix.')) return
    setRemoving(true)
    try {
      await api('/admin/pix', { method: 'DELETE' })
      toast.success('Chave Pix removida.')
      await queryClient.invalidateQueries({ queryKey: ['pix-settings'] })
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível remover.'))
    } finally {
      setRemoving(false)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
      <section className="space-y-5 rounded-2xl border border-border bg-card p-5">
        <div className="flex items-center gap-2 font-display font-semibold">
          <QrCode className="size-5 text-primary" />
          Chave Pix para recebimento
        </div>

        <div
          className={cn(
            'flex items-center gap-2 rounded-xl border px-3 py-2 text-sm',
            active ? 'border-primary/40 bg-primary/10' : 'border-border bg-background text-muted-foreground',
          )}
        >
          <CheckCircle2 className="size-4 shrink-0 text-primary" />
          {active ? (
            <span className="min-w-0 break-all">
              Chave ativa:{' '}
              <span className="font-medium text-foreground">{formatPixKey(active.type, active.key)}</span>{' '}
              <span className="text-muted-foreground">
                ({PIX_KEY_TYPES.find((t) => t.id === active.type)?.label ?? active.type})
              </span>
            </span>
          ) : (
            'Nenhuma chave cadastrada. Os clientes ainda não conseguem pedir recarga por Pix.'
          )}
        </div>

        <div>
          <div className="mb-1.5 text-sm">Tipo da chave</div>
          <div className="flex flex-wrap gap-2">
            {PIX_KEY_TYPES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setType(item.id)
                  setTouched(false)
                }}
                className={cn(
                  'rounded-lg border px-3 py-1.5 text-sm transition-colors',
                  type === item.id
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border text-muted-foreground hover:text-foreground',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <label className="block text-sm">
          Chave Pix
          <input
            className="input mt-1 w-full"
            placeholder={typeInfo.placeholder}
            value={key}
            onChange={(event) => {
              setKey(event.target.value)
              setTouched(true)
            }}
          />
          {key.trim() && validation?.ok && (
            <span className="mt-1 block text-xs text-primary">Chave válida: {formatPixKey(type, validation.value)}</span>
          )}
          {key.trim() && validation && !validation.ok && (touched || key.trim().length > 3) && (
            <span className="mt-1 block text-xs text-destructive">{validation.error}</span>
          )}
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            Favorecido (nome que aparece no banco)
            <input
              className="input mt-1 w-full"
              value={holder}
              maxLength={100}
              onChange={(event) => setHolder(event.target.value)}
              placeholder="Ex.: Maria Silva"
            />
          </label>
          <label className="text-sm">
            Preço de 1.000 créditos (R$)
            <input
              className="input mt-1 w-full"
              inputMode="decimal"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              placeholder="5,00"
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="rounded-xl bg-gradient-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {saving ? 'Salvando…' : 'Salvar chave Pix'}
          </button>
          {active && (
            <button
              type="button"
              onClick={() => void remove()}
              disabled={removing}
              className="flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-50"
            >
              {removing ? <Spinner className="size-4" /> : <Trash2 className="size-4" />}
              Remover chave
            </button>
          )}
          {dirty && (
            <button
              type="button"
              onClick={reset}
              className="rounded-xl px-4 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              Descartar alterações
            </button>
          )}
        </div>

        <p className="text-xs text-muted-foreground">
          O sistema não consegue confirmar sozinho que o Pix caiu na sua conta. Confira no seu banco e marque a fatura como
          paga na aba Faturas para liberar os créditos ao cliente.
        </p>
      </section>

      <aside className="h-fit rounded-2xl border border-border bg-card p-5">
        <div className="mb-3 text-sm font-medium text-muted-foreground">Como o cliente vê</div>
        <div className="rounded-xl border border-border bg-background p-4 text-sm">
          <div className="font-display font-semibold">Recarga por Pix</div>
          <div className="mt-2 text-xs text-muted-foreground">
            1.000 créditos = {Number.isFinite(priceCents) && priceCents > 0 ? formatBRL(priceCents / 100) : '—'}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            Chave Pix:{' '}
            <code className="rounded bg-secondary px-2 py-1 text-xs break-all">
              {key.trim() && validation?.ok ? formatPixKey(type, validation.value) : active ? formatPixKey(active.type, active.key) : '—'}
            </code>
          </div>
          {holder.trim() && <div className="mt-2 text-muted-foreground">Favorecido: {holder.trim()}</div>}
        </div>
      </aside>
    </div>
  )
}
