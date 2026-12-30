import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ChevronLeft,
  ChevronRight,
  EllipsisVertical,
  Globe,
  LayoutGrid,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { NITRO_MODEL, providerOf } from '@shared/providers'
import type { Agent } from '@shared/types'
import { AppShell } from '@/components/AppShell'
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ProviderBadge,
} from '@/components/ui'
import { api, getErrorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useChatModels } from '@/lib/hooks'
import { cn } from '@/lib/utils'

const CATEGORIES = ['Programação', 'Finanças', 'Marketing Digital', 'Jurídico', 'Educação', 'Produtividade', 'Geral']
const fieldClass =
  'mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none transition-colors focus:border-primary'

type AgentDraft = Partial<Agent> & { isNew?: boolean }

export function AgentsPage() {
  return (
    <AppShell section="agents">
      <AgentsContent />
    </AppShell>
  )
}

function AgentsContent() {
  const { user, isAdmin } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [activeTab, setActiveTab] = useState('mine')
  const scrollRef = useRef<HTMLDivElement>(null)
  const [canLeft, setCanLeft] = useState(false)
  const [canRight, setCanRight] = useState(false)
  const [draft, setDraft] = useState<AgentDraft | null>(null)

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const update = () => {
      setCanLeft(el.scrollLeft > 1)
      setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1)
    }
    const observer = new ResizeObserver(update)
    observer.observe(el)
    el.addEventListener('scroll', update, { passive: true })
    update()
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', update)
    }
  }, [])

  const scrollTabs = (direction: number) => {
    const el = scrollRef.current
    if (!el) return
    el.scrollBy({
      left: direction * el.clientWidth * 0.7,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }

  const { data: agents = [] } = useQuery({
    queryKey: ['agents', user?.id],
    enabled: !!user,
    queryFn: () => api<Agent[]>('/agents'),
  })

  const visible = useMemo(() => {
    const term = search.toLowerCase()
    return agents.filter((agent) => {
      if (activeTab === 'mine' && agent.user_id !== user?.id) return false
      if (activeTab !== 'mine' && activeTab !== 'all' && agent.category !== activeTab) return false
      if (activeTab !== 'mine' && !agent.is_public && agent.user_id !== user?.id) return false
      if (!term) return true
      return agent.name.toLowerCase().includes(term) || agent.description.toLowerCase().includes(term)
    })
  }, [agents, search, activeTab, user?.id])

  const openAgent = async (agent: Agent) => {
    try {
      const created = await api<{ id: string }>('/conversations', {
        method: 'POST',
        body: { title: agent.name, model: agent.model, agent_id: agent.id },
      })
      void queryClient.invalidateQueries({ queryKey: ['conversations'] })
      navigate(`/chat/${created.id}`)
    } catch {
      toast.error('Não foi possível abrir o agente.')
    }
  }

  const deleteAgent = async (agent: Agent) => {
    if (!window.confirm(`Excluir o agente "${agent.name}"?`)) return
    try {
      await api(`/agents/${agent.id}`, { method: 'DELETE' })
    } catch {
      toast.error('Não foi possível excluir.')
    }
    void queryClient.invalidateQueries({ queryKey: ['agents'] })
  }

  const tabClass = (tab: string) =>
    cn(
      'h-10 shrink-0 rounded-none border border-transparent border-b-2 px-4 text-sm transition-colors',
      activeTab === tab
        ? 'rounded-t-sm border-border border-b-primary text-foreground'
        : 'text-muted-foreground hover:text-foreground',
    )

  return (
    <div className="mx-auto max-w-4xl px-6 py-10">
      <div className="mb-6 flex justify-end">
        <Button onClick={() => setDraft({ category: 'Geral', model: NITRO_MODEL, emoji: '🤖' })}>
          <Plus className="size-4" />
          Criar agente
        </Button>
      </div>

      <div className="flex flex-col items-center">
        <div className="flex size-16 items-center justify-center rounded-2xl border border-border bg-card">
          <img src="/logo.png" alt="" className="size-9" />
        </div>
        <h1 className="mt-5 font-display text-3xl font-semibold">Agentes</h1>
      </div>

      <label className="mt-8 flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3.5">
        <Search className="size-4 text-muted-foreground" />
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Pesquise ou navegue pelos assuntos abaixo"
          className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </label>

      <div className="relative mt-6">
        <div
          ref={scrollRef}
          role="tablist"
          aria-label="Assuntos dos agentes"
          className="agent-category-scroll flex gap-2 overflow-x-auto"
        >
          <Button
            variant="ghost"
            role="tab"
            aria-selected={activeTab === 'mine'}
            className={tabClass('mine')}
            onClick={() => setActiveTab('mine')}
          >
            <LayoutGrid className="size-4" />
            Meus agentes
          </Button>
          <Button
            variant="ghost"
            role="tab"
            aria-selected={activeTab === 'all'}
            className={tabClass('all')}
            onClick={() => setActiveTab('all')}
          >
            Todos
          </Button>
          {CATEGORIES.map((category) => (
            <Button
              key={category}
              variant="ghost"
              role="tab"
              aria-selected={activeTab === category}
              className={tabClass(category)}
              onClick={() => setActiveTab(category)}
            >
              {category}
            </Button>
          ))}
          <span className="w-9 shrink-0" aria-hidden="true" />
        </div>

        {canLeft && (
          <div className="absolute inset-y-0 left-0 flex items-center bg-background pr-1">
            <Button
              variant="secondary"
              size="iconSm"
              className="size-7 rounded-full border border-border"
              aria-label="Ver assuntos anteriores"
              title="Ver assuntos anteriores"
              onClick={() => scrollTabs(-1)}
            >
              <ChevronLeft className="size-4" />
            </Button>
          </div>
        )}
        {canRight && (
          <div className="absolute inset-y-0 right-0 flex items-center bg-background pl-1">
            <Button
              variant="secondary"
              size="iconSm"
              className="size-7 rounded-full border border-border"
              aria-label="Ver mais assuntos"
              title="Ver mais assuntos"
              onClick={() => scrollTabs(1)}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        )}
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {visible.map((agent) => {
          const provider = providerOf(agent.model)
          const canManage = isAdmin || agent.user_id === user?.id
          return (
            <div key={agent.id} className="group relative flex items-center gap-4 rounded-2xl bg-card p-3 hover:bg-secondary">
              <button
                type="button"
                onClick={() => void openAgent(agent)}
                className="flex min-w-0 flex-1 items-center gap-4 text-left"
              >
                <span className="flex size-16 shrink-0 items-center justify-center rounded-xl bg-secondary text-3xl">
                  {agent.emoji}
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    {provider ? <ProviderBadge provider={provider} /> : <img src="/logo.png" alt="" className="size-5" />}
                    <span className="truncate font-display font-semibold">{agent.name}</span>
                    {agent.is_public && (
                      <Globe className="size-3.5 shrink-0 text-primary" aria-label="Público" />
                    )}
                  </span>
                  <span className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                    {agent.description || agent.category}
                  </span>
                </span>
              </button>

              {canManage && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="Opções do agente"
                      className="self-start rounded p-1 text-muted-foreground hover:text-foreground"
                    >
                      <EllipsisVertical className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setDraft({ ...agent })}>
                      <Pencil />
                      Editar
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void deleteAgent(agent)} className="text-destructive">
                      <Trash2 />
                      Excluir
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          )
        })}
      </div>

      {visible.length === 0 && (
        <p className="mt-10 text-center text-sm text-muted-foreground">
          {activeTab === 'mine'
            ? 'Você ainda não criou agentes. Clique em Criar agente.'
            : 'Nenhum agente encontrado.'}
        </p>
      )}

      <AgentDialog value={draft} isAdmin={isAdmin} onClose={() => setDraft(null)} />
    </div>
  )
}

/* ------------------------------ Dialog do agente --------------------------- */

function AgentDialog({
  value,
  isAdmin,
  onClose,
}: {
  value: AgentDraft | null
  isAdmin: boolean
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const { data: models = [] } = useChatModels()
  const [form, setForm] = useState<AgentDraft>({})
  const [saving, setSaving] = useState(false)
  const lastSynced = useRef<AgentDraft | null>(null)

  if (value !== lastSynced.current) {
    lastSynced.current = value
    setForm(value ?? {})
  }

  const update = <K extends keyof Agent>(key: K, next: Agent[K]) => setForm((current) => ({ ...current, [key]: next }))

  const save = async () => {
    if (!form.name?.trim() || !form.instructions?.trim()) {
      toast.error('Preencha o nome e as instruções.')
      return
    }
    setSaving(true)
    const payload = {
      name: form.name.trim().slice(0, 80),
      description: (form.description ?? '').trim().slice(0, 300),
      category: form.category ?? 'Geral',
      instructions: form.instructions.trim().slice(0, 8000),
      model: form.model ?? NITRO_MODEL,
      emoji: (form.emoji || '🤖').slice(0, 4),
      is_public: !!(isAdmin && form.is_public),
    }
    try {
      if (form.id) {
        await api(`/agents/${form.id}`, { method: 'PATCH', body: payload })
      } else {
        await api('/agents', { method: 'POST', body: payload })
      }
      toast.success('Agente salvo.')
      await queryClient.invalidateQueries({ queryKey: ['agents'] })
      onClose()
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível salvar o agente.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={!!value} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{form.id ? 'Editar agente' : 'Criar agente'}</DialogTitle>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="flex gap-3">
            <label className="w-20 text-sm">
              Ícone
              <input
                className={cn(fieldClass, 'text-center text-lg')}
                value={form.emoji ?? ''}
                onChange={(event) => update('emoji', event.target.value)}
              />
            </label>
            <label className="flex-1 text-sm">
              Nome
              <input
                className={fieldClass}
                maxLength={80}
                value={form.name ?? ''}
                onChange={(event) => update('name', event.target.value)}
                placeholder="Ex.: Valida Cronograma de TI"
              />
            </label>
          </div>

          <label className="text-sm">
            Descrição
            <input
              className={fieldClass}
              maxLength={300}
              value={form.description ?? ''}
              onChange={(event) => update('description', event.target.value)}
            />
          </label>

          <div className="flex gap-3">
            <label className="flex-1 text-sm">
              Assunto
              <select
                className={fieldClass}
                value={form.category ?? 'Geral'}
                onChange={(event) => update('category', event.target.value)}
              >
                {CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex-1 text-sm">
              Modelo
              <select
                className={fieldClass}
                value={form.model ?? NITRO_MODEL}
                onChange={(event) => update('model', event.target.value)}
              >
                <option value={NITRO_MODEL}>Eixo Nitro (automático)</option>
                {models.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name} — {model.cost} cr
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="text-sm">
            Instruções
            <textarea
              className={cn(fieldClass, 'min-h-32 resize-y')}
              maxLength={8000}
              value={form.instructions ?? ''}
              onChange={(event) => update('instructions', event.target.value)}
              placeholder="Descreva como o agente deve se comportar, o que deve fazer e o que evitar."
            />
          </label>

          {isAdmin && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={!!form.is_public}
                onChange={(event) => update('is_public', event.target.checked)}
                className="size-4 accent-[var(--primary)]"
              />
              Publicar para todos os clientes
            </label>
          )}

          <Button onClick={() => void save()} disabled={saving} className="w-full">
            {saving ? 'Salvando…' : 'Salvar agente'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
