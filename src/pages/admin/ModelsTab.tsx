import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Check,
  Eye,
  EyeOff,
  Image as ImageIcon,
  KeyRound,
  Pencil,
  PlugZap,
  Plus,
  RefreshCw,
  Save,
  Server,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  API_STYLES,
  IMAGE_MODELS,
  slugifyProvider,
  type ApiStyle,
} from '@shared/providers'
import type { ModelInfo } from '@shared/types'
import { ProviderBadge, Spinner } from '@/components/ui'
import { api, getErrorMessage } from '@/lib/api'
import { useModels } from '@/lib/hooks'
import { cn } from '@/lib/utils'

const inputCls =
  'w-full rounded-lg border border-input bg-secondary px-2.5 py-1.5 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/60 disabled:opacity-50'
const labelCls = 'text-xs text-muted-foreground'

interface AdminProvider {
  id: string
  name: string
  api_style: ApiStyle
  base_url: string
  enabled: boolean
  builtin: boolean
  has_key: boolean
  key_source: 'db' | 'env' | 'none'
  key_hint: string
  base_url_source: 'db' | 'env' | 'default'
}

const KEY_SOURCE_LABEL: Record<string, string> = {
  db: 'chave salva no painel',
  env: 'chave do .env',
  none: 'sem chave',
}

const STYLE_LABEL: Record<string, string> = Object.fromEntries(API_STYLES.map((s) => [s.id, s.label]))

export function ModelsTab() {
  return (
    <div className="space-y-8">
      <ImageCostsSection />
      <ProvidersSection />
      <ChatModelsSection />
      <AddModelSection />
    </div>
  )
}

/* --------------------------- Preço das imagens ----------------------------- */

function ImageCostsSection() {
  const queryClient = useQueryClient()
  const { data: costs } = useQuery({
    queryKey: ['image-costs'],
    queryFn: () => api<{ costs: Record<string, number> }>('/image-costs').then((r) => r.costs),
  })
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState<string | null>(null)

  const save = async (modelId: string, value: number) => {
    if (!Number.isFinite(value) || value < 1 || value > 1000) {
      toast.error('Use um valor entre 1 e 1000.')
      return
    }
    setSaving(modelId)
    try {
      const result = await api<{ costs: Record<string, number> }>('/admin/image-costs', {
        method: 'PUT',
        body: { modelId, cost: value },
      })
      queryClient.setQueryData(['image-costs'], result.costs)
      queryClient.invalidateQueries({ queryKey: ['image-options'] })
      setDrafts((current) => {
        const next = { ...current }
        delete next[modelId]
        return next
      })
      toast.success('Preço da imagem atualizado.')
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível salvar.'))
    } finally {
      setSaving(null)
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <h2 className="mb-1 flex items-center gap-2 font-display font-semibold">
        <ImageIcon className="size-4 text-primary" />
        Preço das imagens por modelo
      </h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Créditos cobrados por imagem gerada em cada modelo. Padrão: preço de mercado, com 1 crédito = US$ 0,001.
      </p>
      <div className="space-y-2">
        {IMAGE_MODELS.map((model) => {
          const current = costs?.[model.id] ?? model.marketCost
          const value = drafts[model.id] ?? String(current)
          const dirty = drafts[model.id] !== undefined && Number(drafts[model.id]) !== current
          const numeric = Number(value)
          return (
            <div
              key={model.id}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-secondary/40 px-3 py-2"
            >
              <ProviderBadge provider={model.provider} className="size-7 text-xs" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{model.name}</div>
                <div className="truncate text-[11px] text-muted-foreground">
                  {model.id} · mercado: {model.marketCost}
                </div>
              </div>
              <input
                type="number"
                min={1}
                max={1000}
                value={value}
                aria-label={`Créditos ${model.name}`}
                onChange={(event) => setDrafts((d) => ({ ...d, [model.id]: event.target.value }))}
                className={cn(inputCls, 'w-24')}
              />
              <button
                type="button"
                onClick={() => void save(model.id, model.marketCost)}
                className="rounded-lg bg-secondary px-2 py-1.5 text-xs text-muted-foreground hover:text-foreground"
              >
                Mercado
              </button>
              <button
                type="button"
                onClick={() => void save(model.id, numeric)}
                disabled={!dirty || saving === model.id}
                aria-label="Salvar"
                title="Salvar"
                className="rounded-lg bg-gradient-primary p-1.5 text-primary-foreground disabled:opacity-30"
              >
                {saving === model.id ? <Spinner className="size-4" /> : <Save className="size-4" />}
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/* -------------------------------- Provedores ------------------------------- */

function ProvidersSection() {
  const queryClient = useQueryClient()
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-providers'],
    queryFn: () => api<{ providers: AdminProvider[]; styles: { id: string; label: string }[] }>('/admin/providers'),
  })
  const providers = data?.providers ?? []
  const [editing, setEditing] = useState<string | null>(null) // id | 'new' | null
  const [discovering, setDiscovering] = useState<string | null>(null)
  const [testing, setTesting] = useState<string | null>(null)

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-providers'] })
    void queryClient.invalidateQueries({ queryKey: ['models'] })
    void queryClient.invalidateQueries({ queryKey: ['admin-provider-models'] })
  }

  const remove = async (provider: AdminProvider) => {
    if (!window.confirm(`Excluir o provedor ${provider.name} e a chave dele?`)) return
    try {
      await api(`/admin/providers/${provider.id}`, { method: 'DELETE' })
      toast.success('Provedor excluído.')
      setDiscovering((cur) => (cur === provider.id ? null : cur))
      refresh()
    } catch (err) {
      toast.error(getErrorMessage(err, 'Não foi possível excluir o provedor.'))
    }
  }

  const testConnection = async (provider: AdminProvider) => {
    setTesting(provider.id)
    try {
      const result = await api<{ ok: boolean; count: number; sample: string[] }>(
        `/admin/providers/${provider.id}/test`,
        { method: 'POST' },
      )
      toast.success(
        `Conexão com ${provider.name} funcionando: ${result.count} modelo(s) encontrado(s)${
          result.sample.length ? ` (ex.: ${result.sample.slice(0, 3).join(', ')})` : ''
        }.`,
      )
      refresh()
      setDiscovering(provider.id)
    } catch (err) {
      toast.error(getErrorMessage(err, `Não foi possível conectar a ${provider.name}.`))
    } finally {
      setTesting(null)
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <h2 className="mb-1 flex items-center gap-2 font-display font-semibold">
        <Server className="size-4 text-primary" />
        Provedores
      </h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Cadastre <b className="text-foreground">qualquer LLM de qualquer fornecedor</b>: OpenAI, Anthropic, Google,
        DeepSeek, OpenRouter, Groq, Mistral, xAI, Together, Fireworks, Perplexity, Ollama, LM Studio, vLLM ou qualquer
        outra API compatível. Escolha o formato de API, informe a URL base e a chave (deixe em branco para servidores
        locais sem chave). Depois use “Buscar modelos” para adicionar os modelos do provedor com um clique.
      </p>

      {isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
      {error && <p className="text-sm text-destructive">Não foi possível carregar os provedores.</p>}

      <div className="space-y-2">
        {providers.map((provider) =>
          editing === provider.id ? (
            <ProviderForm
              key={provider.id}
              provider={provider}
              onClose={() => setEditing(null)}
              onSaved={() => {
                setEditing(null)
                refresh()
              }}
            />
          ) : (
            <div key={provider.id}>
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-secondary/40 px-3 py-2">
                <ProviderBadge provider={provider.id} className="size-7 text-xs" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {provider.name}
                    <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {provider.id}
                    </span>
                    <span className="rounded bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      {STYLE_LABEL[provider.api_style] ?? provider.api_style}
                    </span>
                    {provider.builtin && (
                      <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                        NATIVO
                      </span>
                    )}
                    {!provider.enabled && (
                      <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">
                        DESATIVADO
                      </span>
                    )}
                  </div>
                  <div className="truncate text-[11px] text-muted-foreground">
                    {provider.base_url} ·{' '}
                    {provider.has_key ? (
                      <span className="text-primary">
                        <KeyRound className="mr-0.5 inline size-3" />
                        {KEY_SOURCE_LABEL[provider.key_source]}
                        {provider.key_hint ? ` ••••${provider.key_hint}` : ''}
                      </span>
                    ) : (
                      <span>sem chave (ok para servidores locais)</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void testConnection(provider)}
                  disabled={testing === provider.id}
                  className="flex items-center gap-1.5 rounded-lg bg-secondary px-2.5 py-1.5 text-xs hover:bg-accent disabled:opacity-50"
                  title="Testar conexão e listar modelos"
                >
                  {testing === provider.id ? <Spinner className="size-3.5" /> : <PlugZap className="size-3.5 text-primary" />}
                  Testar conexão
                </button>
                <button
                  type="button"
                  onClick={() => setDiscovering((cur) => (cur === provider.id ? null : provider.id))}
                  className={cn(
                    'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs',
                    discovering === provider.id ? 'bg-primary/15 text-primary' : 'bg-secondary hover:bg-accent',
                  )}
                  title="Buscar modelos disponíveis neste provedor"
                >
                  <RefreshCw className="size-3.5" />
                  Buscar modelos
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(provider.id)}
                  className="rounded-lg bg-secondary p-1.5 text-muted-foreground hover:text-foreground"
                  aria-label={`Editar ${provider.name}`}
                  title="Editar"
                >
                  <Pencil className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void remove(provider)}
                  disabled={provider.builtin}
                  className="rounded-lg bg-secondary p-1.5 text-destructive disabled:cursor-not-allowed disabled:opacity-30"
                  aria-label={`Excluir ${provider.name}`}
                  title={provider.builtin ? 'Provedores nativos não podem ser excluídos' : 'Excluir'}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
              {discovering === provider.id && (
                <ProviderModels
                  provider={provider}
                  onClose={() => setDiscovering(null)}
                  onAdded={refresh}
                />
              )}
            </div>
          ),
        )}
      </div>

      {editing === 'new' ? (
        <div className="mt-2">
          <ProviderForm
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null)
              refresh()
            }}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setEditing('new')}
          className="mt-3 flex items-center gap-1.5 rounded-xl border border-dashed border-input px-4 py-2.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <Plus className="size-4" />
          Adicionar provedor
        </button>
      )}
    </section>
  )
}

const QUICK_PROVIDERS: { name: string; api_style: ApiStyle; base_url: string }[] = [
  { name: 'Groq', api_style: 'openai', base_url: 'https://api.groq.com/openai/v1' },
  { name: 'Mistral', api_style: 'openai', base_url: 'https://api.mistral.ai/v1' },
  { name: 'xAI (Grok)', api_style: 'openai', base_url: 'https://api.x.ai/v1' },
  { name: 'Together AI', api_style: 'openai', base_url: 'https://api.together.xyz/v1' },
  { name: 'Fireworks AI', api_style: 'openai', base_url: 'https://api.fireworks.ai/inference/v1' },
  { name: 'Perplexity', api_style: 'openai', base_url: 'https://api.perplexity.ai' },
  { name: 'Cerebras', api_style: 'openai', base_url: 'https://api.cerebras.ai/v1' },
  { name: 'Ollama (local)', api_style: 'openai', base_url: 'http://localhost:11434/v1' },
  { name: 'LM Studio (local)', api_style: 'openai', base_url: 'http://localhost:1234/v1' },
  { name: 'vLLM (local)', api_style: 'openai', base_url: 'http://localhost:8000/v1' },
]

function ProviderForm({
  provider,
  onClose,
  onSaved,
}: {
  provider?: AdminProvider
  onClose: () => void
  onSaved: () => void
}) {
  const isEdit = !!provider
  const [name, setName] = useState(provider?.name ?? '')
  const [identifier, setIdentifier] = useState(provider?.id ?? '')
  const [apiStyle, setApiStyle] = useState<ApiStyle>(provider?.api_style ?? 'openai')
  const [baseUrl, setBaseUrl] = useState(provider?.base_url ?? '')
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [enabled, setEnabled] = useState(provider?.enabled ?? true)
  const [saving, setSaving] = useState(false)

  const style = API_STYLES.find((s) => s.id === apiStyle) ?? API_STYLES[0]
  const finalId = isEdit ? provider!.id : identifier.trim() ? slugifyProvider(identifier) : slugifyProvider(name)

  const submit = async () => {
    if (!name.trim()) {
      toast.error('Informe o nome do provedor.')
      return
    }
    if (!isEdit && (!finalId || finalId.length < 2)) {
      toast.error('Informe um identificador com pelo menos 2 letras.')
      return
    }
    if (!/^https?:\/\/\S+/i.test(baseUrl.trim())) {
      toast.error('Informe uma URL base válida (começando com http:// ou https://).')
      return
    }
    setSaving(true)
    const body: Record<string, unknown> = {
      name: name.trim().slice(0, 80),
      api_style: apiStyle,
      base_url: baseUrl.trim(),
      enabled,
    }
    if (!isEdit) body.id = finalId
    if (apiKey.trim()) body.api_key = apiKey.trim()
    try {
      await api(isEdit ? `/admin/providers/${provider!.id}` : '/admin/providers', {
        method: isEdit ? 'PATCH' : 'POST',
        body,
      })
      toast.success(isEdit ? 'Provedor atualizado.' : 'Provedor adicionado. Agora busque e adicione um modelo dele.')
      onSaved()
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível salvar o provedor.'))
    } finally {
      setSaving(false)
    }
  }

  const clearKey = async () => {
    if (!provider) return
    if (!window.confirm(`Limpar a chave salva de ${provider.name}?`)) return
    setSaving(true)
    try {
      await api(`/admin/providers/${provider.id}`, {
        method: 'PATCH',
        body: { name: provider.name, api_style: provider.api_style, base_url: provider.base_url, clear_key: true },
      })
      toast.success('Chave removida.')
      onSaved()
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível limpar a chave.'))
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
      className="grid gap-3 rounded-xl border border-primary/40 bg-card p-4 sm:grid-cols-2"
    >
      {!isEdit && (
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          {QUICK_PROVIDERS.map((quick) => (
            <button
              key={quick.name}
              type="button"
              onClick={() => {
                setName(quick.name)
                setIdentifier(slugifyProvider(quick.name))
                setApiStyle(quick.api_style)
                setBaseUrl(quick.base_url)
              }}
              className="rounded-lg bg-secondary px-2.5 py-1 text-xs hover:bg-accent"
            >
              {quick.name}
            </button>
          ))}
        </div>
      )}

      <label className={labelCls}>
        Nome
        <input
          required
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Ex.: Groq, Mistral, Meu servidor"
          className={cn(inputCls, 'mt-1')}
        />
      </label>

      <label className={labelCls}>
        Identificador {isEdit ? '' : '(opcional)'}
        <input
          maxLength={32}
          value={isEdit ? provider!.id : identifier}
          disabled={isEdit}
          onChange={(event) => setIdentifier(event.target.value)}
          placeholder="ex.: groq"
          className={cn(inputCls, 'mt-1 font-mono')}
        />
        {!isEdit && finalId && (
          <span className="mt-1 block text-[11px] text-muted-foreground">
            Os modelos ficarão como <span className="font-mono text-primary">{finalId}/codigo-do-modelo</span>
          </span>
        )}
      </label>

      <label className={labelCls}>
        Estilo de API
        <select
          value={apiStyle}
          onChange={(event) => setApiStyle(event.target.value as ApiStyle)}
          className={cn(inputCls, 'mt-1')}
        >
          {API_STYLES.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
        <span className="mt-1 block text-[11px] leading-relaxed text-muted-foreground">{style.hint}</span>
      </label>

      <label className={labelCls}>
        Endereço da API (URL base)
        <input
          required
          type="url"
          value={baseUrl}
          onChange={(event) => setBaseUrl(event.target.value)}
          placeholder={style.defaultBaseUrl}
          className={cn(inputCls, 'mt-1')}
        />
        <span className="mt-1 block text-[11px] text-muted-foreground">
          Ex.: <span className="font-mono">{style.defaultBaseUrl}</span>
        </span>
      </label>

      <label className={cn(labelCls, 'sm:col-span-2')}>
        Chave da API {isEdit ? '(deixe em branco para manter a atual)' : '(opcional para servidores locais)'}
        <div className="relative mt-1">
          <input
            type={showKey ? 'text' : 'password'}
            autoComplete="new-password"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={
              isEdit
                ? provider!.has_key
                  ? `Chave atual: ${KEY_SOURCE_LABEL[provider!.key_source]}${provider!.key_hint ? ` ••••${provider!.key_hint}` : ''}`
                  : 'Nenhuma chave salva'
                : 'Cole aqui a chave do provedor (sk-…)'
            }
            className={cn(inputCls, 'pr-10')}
          />
          <button
            type="button"
            onClick={() => setShowKey((v) => !v)}
            aria-label={showKey ? 'Ocultar chave' : 'Mostrar chave'}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
          >
            {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        {isEdit && provider!.key_source === 'db' && (
          <button
            type="button"
            onClick={() => void clearKey()}
            className="mt-1 text-[11px] text-destructive hover:underline"
          >
            Limpar chave salva
          </button>
        )}
      </label>

      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
          className="size-4 accent-[var(--primary)]"
        />
        Provedor ativo (desmarque para ocultar os modelos dele)
      </label>

      <div className="flex gap-2 sm:col-span-2">
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-gradient-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          {saving ? 'Salvando…' : 'Salvar'}
        </button>
        <button type="button" onClick={onClose} className="rounded-lg bg-secondary px-4 py-2 text-sm">
          Cancelar
        </button>
      </div>
    </form>
  )
}

function ProviderModels({
  provider,
  onClose,
  onAdded,
}: {
  provider: AdminProvider
  onClose: () => void
  onAdded: () => void
}) {
  const queryClient = useQueryClient()
  const { data: existing = [] } = useQuery({
    queryKey: ['admin-models'],
    queryFn: () => api<ModelInfo[]>('/admin/models'),
  })
  const existingIds = useMemo(() => new Set(existing.map((m) => m.id)), [existing])
  const [filter, setFilter] = useState('')
  const [adding, setAdding] = useState<string | null>(null)
  const [addingAll, setAddingAll] = useState(false)

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-provider-models', provider.id],
    queryFn: () => api<{ models: string[] }>(`/admin/providers/${provider.id}/models`),
    retry: false,
    staleTime: 30_000,
  })

  const models = data?.models ?? []
  const filtered = filter.trim()
    ? models.filter((code) => code.toLowerCase().includes(filter.trim().toLowerCase()))
    : models
  const pending = filtered.filter((code) => !existingIds.has(`${provider.id}/${code}`))

  const addModel = async (code: string) => {
    const id = `${provider.id}/${code}`
    setAdding(code)
    try {
      await api('/admin/models', {
        method: 'POST',
        body: {
          id,
          name: code.split('/').pop() || code,
          provider: provider.id,
          description: `Modelo de ${provider.name}`,
          cost: 5,
        },
      })
      toast.success(`Modelo ${code} adicionado.`)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-models'] }),
        queryClient.invalidateQueries({ queryKey: ['models'] }),
      ])
      onAdded()
    } catch (err) {
      toast.error(getErrorMessage(err, 'Não foi possível adicionar o modelo.'))
    } finally {
      setAdding(null)
    }
  }

  const addAll = async () => {
    setAddingAll(true)
    let added = 0
    for (const code of pending.slice(0, 60)) {
      try {
        await api('/admin/models', {
          method: 'POST',
          body: {
            id: `${provider.id}/${code}`,
            name: code.split('/').pop() || code,
            provider: provider.id,
            description: `Modelo de ${provider.name}`,
            cost: 5,
          },
        })
        added++
      } catch {
        /* segue para o próximo */
      }
    }
    setAddingAll(false)
    toast.success(`${added} modelo(s) adicionado(s).`)
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-models'] }),
      queryClient.invalidateQueries({ queryKey: ['models'] }),
    ])
    onAdded()
  }

  return (
    <div className="mt-2 rounded-xl border border-border bg-background/60 p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Modelos disponíveis em {provider.name}
        </span>
        <div className="flex-1" />
        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isFetching}
          className="flex items-center gap-1 rounded-lg bg-secondary px-2 py-1 text-xs hover:bg-accent disabled:opacity-50"
        >
          <RefreshCw className={cn('size-3.5', isFetching && 'animate-spin')} />
          Atualizar
        </button>
        <button type="button" onClick={onClose} aria-label="Fechar" className="rounded-lg p-1 hover:bg-secondary">
          <X className="size-4 text-muted-foreground" />
        </button>
      </div>

      {isLoading && (
        <p className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
          <Spinner /> Buscando os modelos…
        </p>
      )}
      {error && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {getErrorMessage(error, 'Não foi possível listar os modelos deste provedor.')}
        </p>
      )}

      {!isLoading && !error && (
        <>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Filtrar modelos…"
              className={cn(inputCls, 'max-w-xs flex-1')}
            />
            <span className="text-xs text-muted-foreground">
              {models.length} modelo(s) encontrado(s) · {pending.length} ainda não adicionado(s)
            </span>
            <div className="flex-1" />
            {pending.length > 0 && (
              <button
                type="button"
                onClick={() => void addAll()}
                disabled={addingAll}
                className="flex items-center gap-1.5 rounded-lg bg-gradient-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
              >
                {addingAll ? <Spinner className="size-3.5" /> : <Plus className="size-3.5" />}
                Adicionar todos ({Math.min(pending.length, 60)})
              </button>
            )}
          </div>

          {models.length === 0 && (
            <p className="py-2 text-sm text-muted-foreground">
              O provedor não retornou modelos. Você ainda pode adicionar um modelo manualmente em “Adicionar modelo”.
            </p>
          )}

          {models.length > 0 && filtered.length === 0 && (
            <p className="py-2 text-sm text-muted-foreground">Nenhum modelo corresponde ao filtro.</p>
          )}

          <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
            {filtered.map((code) => {
              const id = `${provider.id}/${code}`
              const exists = existingIds.has(id)
              return (
                <div
                  key={code}
                  className="flex items-center gap-2 rounded-lg bg-secondary/50 px-2.5 py-1.5 text-sm"
                >
                  <span className="min-w-0 flex-1 truncate font-mono text-xs" title={id}>
                    {code}
                  </span>
                  {exists ? (
                    <span className="flex items-center gap-1 text-xs text-primary">
                      <Check className="size-3.5" /> Adicionado
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void addModel(code)}
                      disabled={adding === code || addingAll}
                      className="flex items-center gap-1 rounded-md bg-background px-2 py-1 text-xs hover:bg-accent disabled:opacity-50"
                    >
                      {adding === code ? <Spinner className="size-3.5" /> : <Plus className="size-3.5" />}
                      Adicionar
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

/* ----------------------------- Modelos de chat ----------------------------- */

function ChatModelsSection() {
  const queryClient = useQueryClient()
  const { data: models = [], isLoading } = useModels()

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['models'] })
    void queryClient.invalidateQueries({ queryKey: ['admin-models'] })
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <h2 className="mb-1 font-display font-semibold">Modelos de chat</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Ative, desative e defina quantos créditos cada mensagem custa. A ordem define a posição no seletor. O Eixo Nitro
        escolhe automaticamente entre os modelos ativos (de qualquer provedor).
      </p>
      <div className="space-y-2">
        {isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
        {!isLoading && models.length === 0 && (
          <p className="text-sm text-muted-foreground">Nenhum modelo cadastrado. Adicione um abaixo.</p>
        )}
        {models.map((model) => (
          <ModelRow key={model.id} model={model} onChanged={invalidate} />
        ))}
      </div>
    </section>
  )
}

function ModelRow({ model, onChanged }: { model: ModelInfo; onChanged: () => void }) {
  const [name, setName] = useState(model.name)
  const [description, setDescription] = useState(model.description ?? '')
  const [cost, setCost] = useState(String(model.cost))
  const [order, setOrder] = useState(String(model.sort_order))
  const [enabled, setEnabled] = useState(!!model.enabled)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)

  useEffect(() => {
    setName(model.name)
    setDescription(model.description ?? '')
    setCost(String(model.cost))
    setOrder(String(model.sort_order))
    setEnabled(!!model.enabled)
  }, [model])

  const dirty =
    name !== model.name ||
    description !== (model.description ?? '') ||
    cost !== String(model.cost) ||
    order !== String(model.sort_order) ||
    enabled !== !!model.enabled

  const save = async () => {
    const numericCost = Number(cost)
    if (!Number.isFinite(numericCost) || numericCost < 1 || numericCost > 1000) {
      toast.error('Custo deve ficar entre 1 e 1000.')
      return
    }
    setSaving(true)
    try {
      await api(`/admin/models/${encodeURIComponent(model.id)}`, {
        method: 'PATCH',
        body: {
          name: name.trim(),
          description: description.trim(),
          cost: numericCost,
          sort_order: Number(order) || 0,
          enabled,
        },
      })
      toast.success('Modelo atualizado.')
      onChanged()
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível salvar.'))
    } finally {
      setSaving(false)
    }
  }

  const test = async () => {
    setTesting(true)
    try {
      const result = await api<{ ok: boolean; reply: string }>('/admin/models/test', {
        method: 'POST',
        body: { id: model.id },
      })
      toast.success(`${model.name} respondeu${result.reply ? `: “${result.reply}”` : '.'}`)
    } catch (error) {
      toast.error(getErrorMessage(error, `${model.name} não respondeu.`))
    } finally {
      setTesting(false)
    }
  }

  const remove = async () => {
    if (!window.confirm(`Excluir o modelo ${model.name}?`)) return
    try {
      await api(`/admin/models/${encodeURIComponent(model.id)}`, { method: 'DELETE' })
      toast.success('Modelo excluído.')
      onChanged()
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível excluir.'))
    }
  }

  return (
    <div
      className={cn(
        'grid grid-cols-[auto_1fr] items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 md:grid-cols-[auto_1fr_1.4fr_90px_70px_auto] md:items-center',
        !enabled && 'opacity-60',
      )}
    >
      <ProviderBadge provider={model.provider} className="size-7 text-xs" />
      <div className="min-w-0">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-label="Nome do modelo"
          className={inputCls}
        />
        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          <span className="truncate font-mono">{model.id}</span>
          <button
            type="button"
            onClick={() => void test()}
            disabled={testing}
            className="shrink-0 text-primary hover:underline disabled:opacity-50"
          >
            {testing ? 'Testando…' : 'Testar'}
          </button>
        </div>
      </div>
      <input
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        placeholder="Descrição"
        aria-label="Descrição"
        className={cn(inputCls, 'col-span-2 md:col-span-1')}
      />
      <label className="text-[11px] text-muted-foreground">
        Créditos
        <input
          type="number"
          min={1}
          max={1000}
          value={cost}
          onChange={(event) => setCost(event.target.value)}
          className={cn(inputCls, 'mt-0.5')}
        />
      </label>
      <label className="text-[11px] text-muted-foreground">
        Ordem
        <input
          type="number"
          value={order}
          onChange={(event) => setOrder(event.target.value)}
          className={cn(inputCls, 'mt-0.5')}
        />
      </label>
      <div className="col-span-2 flex items-center gap-2 md:col-span-1">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
          aria-label="Ativo"
          title="Ativo"
          className="size-4 accent-[var(--primary)]"
        />
        <button
          type="button"
          onClick={() => void save()}
          disabled={!dirty || saving}
          aria-label="Salvar"
          title="Salvar"
          className="rounded-lg bg-gradient-primary p-1.5 text-primary-foreground disabled:opacity-30"
        >
          {saving ? <Spinner className="size-4" /> : <Save className="size-4" />}
        </button>
        <button
          type="button"
          onClick={() => void remove()}
          aria-label="Excluir"
          title="Excluir"
          className="rounded-lg bg-secondary p-1.5 text-destructive"
        >
          <Trash2 className="size-4" />
        </button>
      </div>
    </div>
  )
}

/* ------------------------------ Adicionar modelo --------------------------- */

function AddModelSection() {
  const queryClient = useQueryClient()
  const { data: providerData } = useQuery({
    queryKey: ['admin-providers'],
    queryFn: () => api<{ providers: AdminProvider[] }>('/admin/providers'),
  })
  const providers = providerData?.providers ?? []
  const [provider, setProvider] = useState('')
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [cost, setCost] = useState('5')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!provider && providers.length) setProvider(providers[0].id)
  }, [providers, provider])

  const selected = providers.find((p) => p.id === provider)

  const { data: discovered, isFetching: discovering } = useQuery({
    queryKey: ['admin-provider-models', provider],
    enabled: !!provider,
    retry: false,
    staleTime: 30_000,
    queryFn: () => api<{ models: string[] }>(`/admin/providers/${provider}/models`).then((r) => r.models),
  })

  const submit = async () => {
    const trimmedCode = code.trim().replace(new RegExp(`^${provider.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`), '')
    const id = trimmedCode.startsWith(`${provider}/`) ? trimmedCode : `${provider}/${trimmedCode}`
    if (!provider) {
      toast.error('Escolha o fornecedor. Cadastre um provedor primeiro se necessário.')
      return
    }
    if (!trimmedCode) {
      toast.error('Informe o código do modelo.')
      return
    }
    if (!name.trim()) {
      toast.error('Informe um nome.')
      return
    }
    const numericCost = Number(cost)
    if (!Number.isFinite(numericCost) || numericCost < 1 || numericCost > 1000) {
      toast.error('Custo deve ficar entre 1 e 1000.')
      return
    }
    setSaving(true)
    try {
      await api('/admin/models', {
        method: 'POST',
        body: {
          id,
          name: name.trim().slice(0, 120),
          provider,
          description: description.trim().slice(0, 300),
          cost: numericCost,
        },
      })
      toast.success('Modelo adicionado.')
      setCode('')
      setName('')
      setDescription('')
      setCost('5')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['models'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-models'] }),
      ])
    } catch (error) {
      toast.error(getErrorMessage(error, 'Não foi possível adicionar.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <h2 className="mb-1 font-display font-semibold">Adicionar modelo</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Adicione qualquer modelo de qualquer fornecedor cadastrado. O código é o nome que a API do provedor usa (ex.:{' '}
        <span className="font-mono">llama-3.3-70b-versatile</span>, <span className="font-mono">mistral-large-latest</span>,{' '}
        <span className="font-mono">qwen2.5:14b</span>).
      </p>

      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
        className="grid gap-3 rounded-xl border border-border bg-background/50 p-4 sm:grid-cols-2"
      >
        <label className={labelCls}>
          Fornecedor
          <select
            value={provider}
            onChange={(event) => setProvider(event.target.value)}
            className={cn(inputCls, 'mt-1')}
          >
            {providers.length === 0 && <option value="">Nenhum provedor cadastrado</option>}
            {providers.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} ({item.id})
                {item.has_key ? '' : ' — sem chave'}
              </option>
            ))}
          </select>
        </label>

        <label className={labelCls}>
          Código do modelo
          <div className="mt-1 flex items-stretch">
            <span className="flex items-center rounded-l-lg border border-r-0 border-input bg-secondary/70 px-2 font-mono text-[11px] whitespace-nowrap text-muted-foreground">
              {provider || 'provedor'}/
            </span>
            <input
              value={code}
              onChange={(event) => {
                const value = event.target.value
                setCode(value)
                if (!name.trim()) {
                  const clean = value.replace(new RegExp(`^${provider.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`), '')
                  if (clean.trim()) setName(clean.trim())
                }
              }}
              placeholder={discovered?.length ? 'Escolha ou digite o código' : 'nome-do-modelo'}
              list="provider-models"
              className={cn(inputCls, 'rounded-l-none')}
            />
          </div>
          <datalist id="provider-models">
            {(discovered ?? []).map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
          {discovering && <span className="mt-1 block text-[11px] text-muted-foreground">Buscando os modelos…</span>}
          {!discovering && discovered && discovered.length > 0 && (
            <span className="mt-1 block text-[11px] text-muted-foreground">
              {discovered.length} modelos encontrados. Digite para filtrar.
            </span>
          )}
        </label>

        <label className={labelCls}>
          Nome exibido
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={120}
            placeholder="Ex.: Llama 3.3 70B"
            className={cn(inputCls, 'mt-1')}
          />
        </label>

        <label className={labelCls}>
          Créditos por mensagem
          <input
            type="number"
            min={1}
            max={1000}
            value={cost}
            onChange={(event) => setCost(event.target.value)}
            className={cn(inputCls, 'mt-1')}
          />
        </label>

        <label className={cn(labelCls, 'sm:col-span-2')}>
          Descrição
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={300}
            placeholder="Ex.: Rápido e barato para o dia a dia"
            className={cn(inputCls, 'mt-1')}
          />
        </label>

        {selected && !selected.has_key && (
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Dica: {selected.name} está sem chave. Se ele exigir autenticação, edite o provedor em “Provedores” e salve a
            chave antes de testar o modelo.
          </p>
        )}

        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-gradient-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
          >
            {saving ? 'Adicionando…' : 'Adicionar modelo'}
          </button>
        </div>
      </form>
    </section>
  )
}
