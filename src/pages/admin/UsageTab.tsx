import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Activity, ArrowDownToLine, ArrowUpFromLine, Coins, MessageSquare } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { UsageDayRow, UsageModelRow, UsageReport, UsageUserRow } from '@shared/types'
import { api } from '@/lib/api'
import { cn, formatDate } from '@/lib/utils'
import { StatCard } from './common'

const PERIODS: { label: string; days: string }[] = [
  { label: 'Hoje', days: '1' },
  { label: '7 dias', days: '7' },
  { label: '30 dias', days: '30' },
  { label: '90 dias', days: '90' },
  { label: 'Tudo', days: 'all' },
]

const num = (value: number) => Number(value || 0).toLocaleString('pt-BR')
const compact = (value: number) =>
  Number(value || 0).toLocaleString('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })

function dayLabel(day: string): string {
  const [, month, d] = day.split('-')
  return `${d}/${month}`
}

function dayLabelLong(day: string): string {
  const date = new Date(`${day}T12:00:00`)
  if (Number.isNaN(date.getTime())) return day
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })
}

const INPUT_COLOR = 'color-mix(in oklab, var(--chart-1) 86%, black)'
const OUTPUT_COLOR = 'color-mix(in oklab, var(--chart-2) 90%, black)'

export function UsageTab() {
  const [days, setDays] = useState('30')

  const { data, isLoading, isPlaceholderData, error } = useQuery({
    queryKey: ['admin-usage', days],
    queryFn: () => api<UsageReport>(`/admin/usage?days=${days}`),
    placeholderData: (previous) => previous,
  })

  if (error) {
    return <p className="py-8 text-center text-muted-foreground">Não foi possível carregar o consumo. Tente novamente.</p>
  }
  if (isLoading || !data) {
    return <p className="py-8 text-center text-muted-foreground">Carregando…</p>
  }

  const sum = (fn: (row: UsageUserRow) => number) => data.users.reduce((total, row) => total + fn(row), 0)
  const inputTokens = sum((u) => u.input_tokens)
  const outputTokens = sum((u) => u.output_tokens)
  const totalTokens = inputTokens + outputTokens
  const creditsUsed = sum((u) => u.credits)

  return (
    <div className={cn('space-y-6 transition-opacity', isPlaceholderData && 'opacity-60')}>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Período">
        {PERIODS.map((period) => (
          <button
            key={period.days}
            type="button"
            onClick={() => setDays(period.days)}
            className={cn(
              'rounded-lg px-3 py-1.5 text-sm',
              days === period.days ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {period.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard
          icon={Activity}
          label="Total de tokens"
          value={num(totalTokens)}
          title={num(totalTokens)}
          className="col-span-2 lg:col-span-1"
        />
        <StatCard icon={ArrowUpFromLine} label="Tokens de entrada" value={num(inputTokens)} title={num(inputTokens)} />
        <StatCard icon={ArrowDownToLine} label="Tokens de saída" value={num(outputTokens)} title={num(outputTokens)} />
        <StatCard icon={MessageSquare} label="Pedidos à IA" value={num(data.requests)} title={num(data.requests)} />
        <StatCard icon={Coins} label="Créditos usados" value={num(creditsUsed)} title={num(creditsUsed)} />
      </div>

      <div className="space-y-1 text-xs text-muted-foreground">
        <p>
          Entrada é o que foi enviado à IA, incluindo o histórico da conversa. Saída é o que ela respondeu.
        </p>
        <p>
          {data.tracking_since
            ? `Tokens e pedidos são contados desde ${formatDate(data.tracking_since)}; os créditos incluem o uso anterior.`
            : 'Os tokens começam a ser contados na próxima mensagem enviada; os créditos incluem o uso anterior.'}
          {data.uncounted > 0 && (
            <>
              {' '}
              Em {num(data.uncounted)} pedido(s) a IA não informou os tokens, por erro ou cancelamento, por exemplo. Eles
              não entram no total de tokens.
            </>
          )}
        </p>
      </div>

      <TokensChart days={data.days} />

      <UsageTable
        title="Consumo por usuário"
        head={['Usuário', 'Pedidos', 'Entrada', 'Saída', 'Total de tokens', 'Créditos usados', 'Saldo']}
        empty="Nenhum consumo neste período."
        rows={data.users.map((user) => ({
          key: user.user_id,
          cells: [
            <div key="u" className="min-w-0">
              <div className="truncate font-medium">{user.display_name || user.email || 'Conta excluída'}</div>
              {user.display_name && user.email && (
                <div className="truncate text-xs text-muted-foreground">{user.email}</div>
              )}
            </div>,
            num(user.requests),
            num(user.input_tokens),
            num(user.output_tokens),
            num(user.input_tokens + user.output_tokens),
            num(user.credits),
            user.balance === null ? '—' : num(user.balance),
          ],
        }))}
      />

      <UsageTable
        title="Consumo por modelo"
        head={['Modelo', 'Pedidos', 'Entrada', 'Saída', 'Total de tokens']}
        empty="Nenhum pedido registrado neste período."
        rows={data.models.map((model: UsageModelRow) => ({
          key: `${model.kind}:${model.model}`,
          cells: [
            <div key="m" className="min-w-0">
              <div className="truncate font-mono text-xs">{model.model}</div>
              <div className="text-[11px] text-muted-foreground">
                {model.kind === 'image' ? 'Imagens' : model.kind === 'video' ? 'Vídeos' : 'Chat'}
              </div>
            </div>,
            num(model.requests),
            num(model.input_tokens),
            num(model.output_tokens),
            num(model.input_tokens + model.output_tokens),
          ],
        }))}
      />
    </div>
  )
}

/* --------------------------------- Gráfico --------------------------------- */

interface TooltipItem {
  dataKey?: string | number
  value?: number | string
  color?: string
  payload?: UsageDayRow
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: TooltipItem[] }) {
  if (!active || !payload?.length) return null
  const day = payload[0]?.payload
  if (!day) return null
  const rows = [
    { key: 'input_tokens', label: 'Entrada', color: INPUT_COLOR },
    { key: 'output_tokens', label: 'Saída', color: OUTPUT_COLOR },
  ]
  return (
    <div className="rounded-xl border border-border bg-popover px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 text-muted-foreground">{dayLabelLong(day.day)}</div>
      <div className="space-y-1">
        {rows.map((row) => (
          <div key={row.key} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: row.color }} />
            <span className="font-semibold">{num(day[row.key as 'input_tokens' | 'output_tokens'])}</span>
            <span className="text-muted-foreground">{row.label}</span>
          </div>
        ))}
        <div className="flex items-center gap-2 border-t border-border pt-1">
          <span className="h-2.5 w-2.5 rounded-sm bg-transparent" />
          <span className="font-semibold">{num(day.input_tokens + day.output_tokens)}</span>
          <span className="text-muted-foreground">Total de tokens</span>
        </div>
      </div>
    </div>
  )
}

function TokensChart({ days }: { days: UsageDayRow[] }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-sm font-semibold">Tokens por dia</h3>
        <div className="flex gap-4 text-xs text-muted-foreground">
          {[
            { label: 'Entrada', color: INPUT_COLOR },
            { label: 'Saída', color: OUTPUT_COLOR },
          ].map((item) => (
            <span key={item.label} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm" style={{ background: item.color }} />
              {item.label}
            </span>
          ))}
        </div>
      </div>

      <div className="h-56 text-xs">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={days} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} maxBarSize={24}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="day"
              tickFormatter={(value: string) => dayLabel(value)}
              tickLine={false}
              axisLine={false}
              minTickGap={24}
              tick={{ fill: 'var(--muted-foreground)' }}
            />
            <YAxis
              tickFormatter={(value: number) => compact(value)}
              tickLine={false}
              axisLine={false}
              width={56}
              allowDecimals={false}
              tick={{ fill: 'var(--muted-foreground)' }}
            />
            <Tooltip cursor={{ fill: 'var(--secondary)' }} content={<ChartTooltip />} />
            <Bar
              dataKey="input_tokens"
              stackId="t"
              fill={INPUT_COLOR}
              stroke="var(--card)"
              strokeWidth={1}
              isAnimationActive={false}
            />
            <Bar
              dataKey="output_tokens"
              stackId="t"
              fill={OUTPUT_COLOR}
              stroke="var(--card)"
              strokeWidth={1}
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">Ver em tabela</summary>
        <div className="mt-2 max-h-72 overflow-auto">
          <table className="w-full">
            <thead className="text-xs text-muted-foreground uppercase">
              <tr className="border-b border-border">
                <th className="px-4 py-2 text-left font-medium">Dia</th>
                <th className="px-4 py-2 text-right font-medium">Entrada</th>
                <th className="px-4 py-2 text-right font-medium">Saída</th>
                <th className="px-4 py-2 text-right font-medium">Total de tokens</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day.day} className="border-b border-border last:border-0">
                  <td className="px-4 py-1.5">{dayLabel(day.day)}</td>
                  <td className="px-4 py-1.5 text-right">{num(day.input_tokens)}</td>
                  <td className="px-4 py-1.5 text-right">{num(day.output_tokens)}</td>
                  <td className="px-4 py-1.5 text-right">{num(day.input_tokens + day.output_tokens)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}

/* --------------------------------- Tabelas --------------------------------- */

function UsageTable({
  title,
  head,
  empty,
  rows,
}: {
  title: string
  head: string[]
  empty: string
  rows: { key: string; cells: ReactNode[] }[]
}) {
  return (
    <section>
      <h3 className="mb-3 font-display text-sm font-semibold">{title}</h3>
      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground uppercase">
            <tr className="border-b border-border">
              {head.map((label, index) => (
                <th
                  key={label}
                  className={cn('px-4 py-3 font-medium whitespace-nowrap', index === 0 ? 'text-left' : 'text-right')}
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-b border-border last:border-0">
                {row.cells.map((cell, index) => (
                  <td
                    key={index}
                    className={cn(
                      'px-4 py-2.5 whitespace-nowrap',
                      index === 0 ? 'max-w-72 text-left' : 'text-right',
                    )}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={head.length} className="px-4 py-8 text-center text-muted-foreground">
                  {empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}
