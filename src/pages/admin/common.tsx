import type { ComponentType, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export const adminInput =
  'w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/60 disabled:opacity-50'

export const adminInputSm =
  'w-full rounded-lg border border-input bg-secondary px-2.5 py-1.5 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/60 disabled:opacity-50'

export const adminLabel = 'text-xs text-muted-foreground'

export function StatCard({
  icon: Icon,
  label,
  value,
  highlight,
  className,
  title,
}: {
  icon: ComponentType<{ className?: string }>
  label: ReactNode
  value: ReactNode
  highlight?: boolean
  className?: string
  title?: string
}) {
  return (
    <div className={cn('rounded-2xl border border-border bg-card p-4', className)}>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Icon className="size-4 shrink-0 text-primary" />
        {label}
      </div>
      <div
        className={cn('mt-1 font-display text-2xl font-semibold', highlight && 'text-primary')}
        title={title}
      >
        {value}
      </div>
    </div>
  )
}

export const INVOICE_STATUS_LABEL: Record<string, string> = {
  pending: 'Pendente',
  paid: 'Paga',
  cancelled: 'Cancelada',
}
