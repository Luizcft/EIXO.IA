import {
  BUILTIN_PROVIDERS,
  OPENROUTER_FALLBACK_PROVIDERS,
  classifyModelKind,
  envBaseUrlForProvider,
  envKeyForProvider,
  isBuiltinProvider,
  modelCodeOf,
  type ApiStyle,
  type ProviderModelInfo,
} from '../shared/providers'
import { db, nowIso } from './db'

/* -------------------------------------------------------------------------- */
/*                                   Tipos                                    */
/* -------------------------------------------------------------------------- */

export interface ProviderRow {
  id: string
  name: string
  api_style: string
  base_url: string
  api_key: string
  enabled: number
  created_at: string
  updated_at: string
}

export interface ResolvedProvider {
  id: string
  name: string
  apiStyle: ApiStyle
  baseUrl: string
  apiKey: string
  enabled: boolean
  builtin: boolean
  keySource: 'db' | 'env' | 'none'
  baseUrlSource: 'db' | 'env' | 'default'
}

export interface PublicProvider {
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

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface TokenUsage {
  inputTokens?: number
  outputTokens?: number
}

export type StreamChunk =
  | { type: 'text'; delta: string }
  | { type: 'reasoning'; delta: string }
  | { type: 'finish'; usage: TokenUsage }

export class ProviderError extends Error {
  status: number
  constructor(message: string, status = 502) {
    super(message)
    this.name = 'ProviderError'
    this.status = status
  }
}

/* -------------------------------------------------------------------------- */
/*                            Registro de provedores                          */
/* -------------------------------------------------------------------------- */

const trimSlash = (value: string) => value.trim().replace(/\/+$/, '')

function getProviderRow(id: string): ProviderRow | undefined {
  return db.prepare('SELECT * FROM providers WHERE id = ?').get(id) as ProviderRow | undefined
}

function envValue(keys: string[]): string {
  for (const key of keys) {
    const value = process.env[key]?.trim()
    if (value) return value
  }
  return ''
}

export function resolveProvider(id: string): ResolvedProvider {
  const builtin = BUILTIN_PROVIDERS.find((p) => p.id === id)
  const row = getProviderRow(id)

  const name = row?.name?.trim() || builtin?.name || id
  const apiStyle: ApiStyle = (row?.api_style as ApiStyle) || builtin?.apiStyle || 'openai'

  const envBase = builtin?.envBaseUrl ? process.env[builtin.envBaseUrl]?.trim() ?? '' : process.env[envBaseUrlForProvider(id)]?.trim() ?? ''
  let baseUrl = builtin?.baseUrl ?? ''
  let baseUrlSource: ResolvedProvider['baseUrlSource'] = 'default'
  if (envBase) {
    baseUrl = envBase
    baseUrlSource = 'env'
  }
  if (row?.base_url?.trim()) {
    baseUrl = row.base_url.trim()
    baseUrlSource = 'db'
  }

  const envKeys = builtin ? builtin.envKeys : [envKeyForProvider(id)]
  const envKey = envValue(envKeys)
  let apiKey = envKey
  let keySource: ResolvedProvider['keySource'] = envKey ? 'env' : 'none'
  if (row?.api_key?.trim()) {
    apiKey = row.api_key.trim()
    keySource = 'db'
  }

  // Provedores personalizados sem chave no banco ainda podem usar chaves de ambiente de provedores conhecidos
  // (ex.: um provedor "groq" criado manualmente usa GROQ_API_KEY).
  if (!apiKey && !builtin) {
    const guessed = envValue([envKeyForProvider(id)])
    if (guessed) {
      apiKey = guessed
      keySource = 'env'
    }
  }

  return {
    id,
    name,
    apiStyle,
    baseUrl: trimSlash(baseUrl),
    apiKey,
    enabled: row ? !!row.enabled : true,
    builtin: !!builtin,
    keySource,
    baseUrlSource,
  }
}

export function listProviders(): ResolvedProvider[] {
  const rows = db.prepare('SELECT id FROM providers ORDER BY created_at').all() as { id: string }[]
  const ids = new Set<string>(BUILTIN_PROVIDERS.map((p) => p.id))
  for (const row of rows) ids.add(row.id)
  return [...ids].map((id) => resolveProvider(id))
}

function maskKey(key: string): string {
  if (!key) return ''
  if (key.length <= 6) return '••••'
  return `••••${key.slice(-4)}`
}

export function listProvidersForAdmin(): PublicProvider[] {
  return listProviders().map((p) => ({
    id: p.id,
    name: p.name,
    api_style: p.apiStyle,
    base_url: p.baseUrl,
    enabled: p.enabled,
    builtin: p.builtin,
    has_key: !!p.apiKey,
    key_source: p.keySource,
    key_hint: p.keySource === 'db' ? maskKey(p.apiKey) : '',
    base_url_source: p.baseUrlSource,
  }))
}

export function upsertProvider(input: {
  id: string
  name: string
  api_style: ApiStyle
  base_url: string
  api_key?: string | null
  clear_key?: boolean
  enabled?: boolean
}): ResolvedProvider {
  const existing = getProviderRow(input.id)
  const builtin = BUILTIN_PROVIDERS.find((p) => p.id === input.id)
  const now = nowIso()
  let apiKey = existing?.api_key ?? ''
  if (input.clear_key) apiKey = ''
  else if (input.api_key !== undefined && input.api_key !== null && input.api_key.trim() !== '') apiKey = input.api_key.trim()

  db.prepare(
    `INSERT INTO providers (id, name, api_style, base_url, api_key, enabled, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       api_style = excluded.api_style,
       base_url = excluded.base_url,
       api_key = excluded.api_key,
       enabled = excluded.enabled,
       updated_at = excluded.updated_at`,
  ).run(
    input.id,
    input.name.trim() || builtin?.name || input.id,
    input.api_style,
    trimSlash(input.base_url),
    apiKey,
    input.enabled === false ? 0 : 1,
    existing?.created_at ?? now,
    now,
  )
  return resolveProvider(input.id)
}

export function deleteProvider(id: string): void {
  db.prepare('DELETE FROM providers WHERE id = ?').run(id)
}

function canFallbackToOpenRouter(providerId: string): boolean {
  return OPENROUTER_FALLBACK_PROVIDERS.includes(providerId)
}

export function isProviderReadyForChat(id: string): boolean {
  const provider = resolveProvider(id)
  if (!provider.enabled) return false
  if (provider.apiKey) return true
  if (!provider.builtin) return !!provider.baseUrl // provedores locais (ex.: Ollama) podem não exigir chave
  if (canFallbackToOpenRouter(id)) {
    const fallback = resolveProvider('openrouter')
    if (fallback.enabled && fallback.apiKey) return true
  }
  return false
}

/**
 * Descobre qual provedor e qual código de modelo serão realmente usados.
 * - Provedor com chave própria: usa a API nativa (remove o prefixo `provedor/` do código).
 * - Provedor conhecido sem chave, mas com OpenRouter configurado: usa o OpenRouter (código completo).
 */
export function resolveChatTarget(modelId: string): { provider: ResolvedProvider; model: string; viaOpenRouter: boolean } {
  const slash = modelId.indexOf('/')
  const providerId = slash > 0 ? modelId.slice(0, slash) : modelId
  const provider = resolveProvider(providerId)

  if (!provider.enabled) {
    throw new ProviderError(`O provedor ${provider.name} está desativado. Ative-o em Admin > Provedores.`, 400)
  }

  if (provider.apiKey) {
    const model = modelCodeOf(modelId)
    if (!model) throw new ProviderError('Código de modelo inválido.', 400)
    return { provider, model, viaOpenRouter: providerId === 'openrouter' }
  }

  if (!provider.builtin) {
    // Provedor personalizado sem chave (ex.: Ollama local)
    const model = modelCodeOf(modelId)
    if (!model) throw new ProviderError('Código de modelo inválido.', 400)
    return { provider, model, viaOpenRouter: false }
  }

  if (canFallbackToOpenRouter(providerId)) {
    const fallback = resolveProvider('openrouter')
    if (fallback.enabled && fallback.apiKey) {
      return { provider: fallback, model: modelId, viaOpenRouter: true }
    }
  }

  throw new ProviderError(
    `O provedor ${provider.name} ainda não tem chave de API configurada. Peça ao administrador para configurar em Admin > Provedores.`,
    400,
  )
}

/* -------------------------------------------------------------------------- */
/*                       Ajustes de modelo para o OpenRouter                  */
/* -------------------------------------------------------------------------- */

/**
 * Alguns modelos mudam de nome no catálogo do OpenRouter em relação à API nativa
 * (ex.: `claude-sonnet-4-5` na Anthropic → `claude-sonnet-4.5` no OpenRouter) ou são
 * aposentados e substituídos por uma versão mais nova.
 */
const OPENROUTER_ALIASES: Record<string, string[]> = {
  'google/gemini-2.5-pro': ['google/gemini-3.1-pro-preview', 'google/gemini-3-pro-preview'],
  'google/gemini-2.5-flash': ['google/gemini-3.5-flash', 'google/gemini-3-flash-preview'],
  'google/gemini-2.5-flash-lite': ['google/gemini-3.1-flash-lite', 'google/gemini-3.5-flash-lite'],
  'deepseek/deepseek-reasoner': ['deepseek/deepseek-r1-0528', 'deepseek/deepseek-v4-pro'],
}

export function normalizeOpenRouterModel(model: string): string {
  // anthropic/claude-sonnet-4-5 -> anthropic/claude-sonnet-4.5
  const match = /^anthropic\/claude-([a-z]+)-(\d+)-(\d+)$/.exec(model)
  if (match) return `anthropic/claude-${match[1]}-${match[2]}.${match[3]}`
  return model
}

const openRouterCatalogCache = new Map<string, { at: number; ids: Set<string> }>()

async function getOpenRouterCatalog(provider: ResolvedProvider): Promise<Set<string> | null> {
  const cached = openRouterCatalogCache.get(provider.baseUrl)
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.ids
  try {
    const response = await fetch(`${provider.baseUrl}/models`, { headers: openRouterHeaders(provider.baseUrl) })
    if (!response.ok) return cached?.ids ?? null
    const json = (await response.json()) as { data?: { id?: string }[] }
    const ids = new Set((json.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === 'string' && id.length > 0))
    if (ids.size > 0) {
      openRouterCatalogCache.set(provider.baseUrl, { at: Date.now(), ids })
      return ids
    }
  } catch {
    /* sem catálogo: segue com o código original */
  }
  return cached?.ids ?? null
}

/**
 * Confere o código do modelo no catálogo do OpenRouter e aplica os ajustes conhecidos
 * (ponto em vez de hífen nos Claude, modelos aposentados etc.). Se o catálogo não estiver
 * acessível, mantém o código original para não bloquear a chamada.
 */
export async function resolveOpenRouterModel(provider: ResolvedProvider, requested: string): Promise<string> {
  const ids = await getOpenRouterCatalog(provider)
  if (!ids || ids.size === 0) return normalizeOpenRouterModel(requested)
  const candidates = [
    requested,
    normalizeOpenRouterModel(requested),
    ...(OPENROUTER_ALIASES[requested] ?? []),
    ...(OPENROUTER_ALIASES[normalizeOpenRouterModel(requested)] ?? []),
  ]
  for (const candidate of candidates) {
    if (ids.has(candidate)) return candidate
  }
  // Tenta a variante sem sufixos especiais (:free, :batch, :tee) e, por fim, a versão ":free" do mesmo modelo.
  const base = requested.replace(/:(free|batch|tee)$/i, '')
  for (const candidate of [base, `${base}:free`]) {
    if (ids.has(candidate)) return candidate
  }
  return normalizeOpenRouterModel(requested)
}

function openRouterHeaders(baseUrl?: string): Record<string, string> {
  void baseUrl
  return {
    'HTTP-Referer': process.env.APP_URL || 'http://localhost:8787',
    'X-Title': 'Eixo.IA',
  }
}

/* -------------------------------------------------------------------------- */
/*                             Leitura de streams                             */
/* -------------------------------------------------------------------------- */

async function readErrorBody(response: Response): Promise<{ message: string; raw: string }> {
  const raw = await response.text().catch(() => '')
  let message = ''
  try {
    const json = JSON.parse(raw) as { error?: { message?: string } | string; message?: string; detail?: string }
    if (typeof json.error === 'string') message = json.error
    else if (json.error?.message) message = json.error.message
    else if (json.message) message = json.message
    else if (json.detail) message = json.detail
  } catch {
    message = raw.slice(0, 300)
  }
  return { message: message.trim(), raw }
}

function friendlyHttpError(providerName: string, status: number, message: string): ProviderError {
  const lower = message.toLowerCase()
  let text = message
  const moderation = /moderation|flagged|content policy|safety|data policy|privacy/i.test(lower)
  if (status === 402 || /insufficient credits|insufficient_quota|payment required|credit balance|out of credits|not enough credits/i.test(lower)) {
    text = `A conta do provedor ${providerName} está sem créditos ou com o limite atingido${message ? ` (${message})` : ''}.`
  } else if (status === 403 && moderation) {
    text = `O pedido foi recusado pelas políticas do provedor ${providerName}${message ? ` (${message})` : ''}.`
  } else if (status === 401 || (status === 403 && !moderation) || /invalid api key|incorrect api key|invalid credential|user not found|no auth credentials/i.test(lower)) {
    text = `A chave de API do provedor ${providerName} foi recusada. Verifique a chave em Admin > Provedores.`
  } else if (status === 404) {
    text = `O provedor ${providerName} não encontrou o modelo ou o endereço configurado${message ? ` (${message})` : ''}.`
  } else if (status === 429) {
    text = `O provedor ${providerName} atingiu o limite de uso agora. Aguarde alguns instantes e tente novamente.${message ? ` (${message})` : ''}`
  } else if (status >= 500) {
    text = `O provedor ${providerName} está com problemas no momento. Tente novamente em instantes.`
  } else if (!text) {
    text = `O provedor ${providerName} recusou a requisição (HTTP ${status}).`
  } else {
    text = `${providerName}: ${text}`
  }
  return new ProviderError(text, 502)
}

function providerStreamError(providerName: string, error: unknown): ProviderError {
  const message =
    typeof error === 'string'
      ? error
      : error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string'
        ? (error as { message: string }).message
        : 'Erro desconhecido'
  if (error instanceof ProviderError) return error
  return new ProviderError(`${providerName}: ${message.slice(0, 300)}`)
}

interface SseEvent {
  event?: string
  data: string
}

async function* iterateSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let eventName: string | undefined
  let dataLines: string[] = []

  const flush = (): SseEvent | null => {
    if (!dataLines.length) {
      eventName = undefined
      return null
    }
    const data = dataLines.join('\n')
    const event = { event: eventName, data }
    eventName = undefined
    dataLines = []
    return event
  }

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let idx: number
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).replace(/\r$/, '')
        buffer = buffer.slice(idx + 1)
        if (line === '') {
          const evt = flush()
          if (evt) yield evt
          continue
        }
        if (line.startsWith(':')) continue
        if (line.startsWith('event:')) eventName = line.slice(6).trim()
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
        // linhas "id:" e "retry:" são ignoradas
      }
    }
    buffer += decoder.decode()
    if (buffer.trim()) {
      const line = buffer.replace(/\r$/, '')
      if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
    }
    const evt = flush()
    if (evt) yield evt
  } finally {
    try {
      reader.releaseLock()
    } catch {
      /* ignore */
    }
  }
}

/* -------------------------------------------------------------------------- */
/*                              OpenAI compatível                             */
/* -------------------------------------------------------------------------- */

function contentToText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') return (part as { text: string }).text
        return ''
      })
      .join('')
  }
  return ''
}

/** Extrai o texto de raciocínio dos formatos usados por DeepSeek, OpenRouter e similares. */
function reasoningTextOf(delta: Record<string, any>): string {
  const direct = delta.reasoning_content ?? delta.reasoning
  if (typeof direct === 'string' && direct) return direct
  // OpenRouter também envia `reasoning_details` (lista com o raciocínio em texto).
  const details = Array.isArray(delta.reasoning_details) ? delta.reasoning_details : Array.isArray(direct) ? direct : null
  if (details) {
    let text = ''
    for (const item of details) {
      if (typeof item === 'string') {
        text += item
        continue
      }
      if (!item || typeof item !== 'object') continue
      const detail = item as Record<string, any>
      const type = String(detail.type ?? '')
      if (type.includes('encrypted')) continue
      const part = typeof detail.text === 'string' ? detail.text : typeof detail.summary === 'string' ? detail.summary : ''
      if (part) text += part
    }
    if (text) return text
  }
  if (direct && typeof direct === 'object') {
    const obj = direct as Record<string, any>
    if (typeof obj.text === 'string') return obj.text
    if (typeof obj.summary === 'string') return obj.summary
  }
  return ''
}

function usageOf(value: any, current: TokenUsage): TokenUsage {
  if (!value || typeof value !== 'object') return current
  return {
    inputTokens: typeof value.prompt_tokens === 'number' ? value.prompt_tokens : current.inputTokens,
    outputTokens: typeof value.completion_tokens === 'number' ? value.completion_tokens : current.outputTokens,
  }
}

async function* streamOpenAiCompatible(
  provider: ResolvedProvider,
  model: string,
  system: string | undefined,
  messages: ChatMessage[],
  signal?: AbortSignal,
): AsyncGenerator<StreamChunk> {
  const url = `${provider.baseUrl}/chat/completions`
  const isOpenRouter = provider.id === 'openrouter'
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'text/event-stream, application/json' }
  if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`
  if (isOpenRouter) Object.assign(headers, openRouterHeaders(provider.baseUrl))

  const baseBody: Record<string, unknown> = {
    model,
    stream: true,
    messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages.map((m) => ({ role: m.role, content: m.content }))],
  }

  const doRequest = async (withUsage: boolean) => {
    const body = withUsage ? { ...baseBody, stream_options: { include_usage: true } } : baseBody
    return fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal })
  }

  let response = await doRequest(true)
  if (!response.ok && response.status === 400) {
    const err = await readErrorBody(response)
    if (/stream_options|include_usage/i.test(err.raw)) {
      response = await doRequest(false)
    } else {
      throw friendlyHttpError(provider.name, response.status, err.message)
    }
  }
  if (!response.ok) {
    const err = await readErrorBody(response)
    throw friendlyHttpError(provider.name, response.status, err.message)
  }
  if (!response.body) throw new ProviderError(`O provedor ${provider.name} não retornou resposta.`)

  let usage: TokenUsage = {}

  // Alguns gateways ignoram `stream: true` e respondem com um JSON único (inclusive erros com HTTP 200).
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  if (contentType.includes('application/json')) {
    const raw = await response.text().catch(() => '')
    let json: Record<string, any> | null = null
    try {
      json = JSON.parse(raw)
    } catch {
      json = null
    }
    if (json) {
      if (json.error) throw providerStreamError(provider.name, json.error)
      const choice = Array.isArray(json.choices) ? json.choices[0] : undefined
      const message = choice?.message ?? choice?.delta
      const reasoning = message ? reasoningTextOf(message) : ''
      if (reasoning) yield { type: 'reasoning', delta: reasoning }
      const text = message ? contentToText(message.content) : ''
      if (text) yield { type: 'text', delta: text }
      usage = usageOf(json.usage, usage)
      if (!text && !reasoning) {
        const reason = choice?.finish_reason ? ` (${choice.finish_reason})` : ''
        throw new ProviderError(`O provedor ${provider.name} retornou uma resposta vazia${reason}.`)
      }
      yield { type: 'finish', usage }
      return
    }
  }

  for await (const evt of iterateSse(response.body)) {
    const data = evt.data.trim()
    if (!data) continue
    if (data === '[DONE]') break
    let json: Record<string, any>
    try {
      json = JSON.parse(data)
    } catch {
      continue
    }
    if (json.error) throw providerStreamError(provider.name, json.error)
    const choice = Array.isArray(json.choices) ? json.choices[0] : undefined
    const delta = choice?.delta ?? choice?.message
    if (delta) {
      const reasoning = reasoningTextOf(delta)
      if (reasoning) yield { type: 'reasoning', delta: reasoning }
      const text = contentToText(delta.content)
      if (text) yield { type: 'text', delta: text }
    }
    if (json.usage && typeof json.usage === 'object') usage = usageOf(json.usage, usage)
  }

  yield { type: 'finish', usage }
}

/* -------------------------------------------------------------------------- */
/*                                 Anthropic                                  */
/* -------------------------------------------------------------------------- */

async function* streamAnthropic(
  provider: ResolvedProvider,
  model: string,
  system: string | undefined,
  messages: ChatMessage[],
  signal?: AbortSignal,
): AsyncGenerator<StreamChunk> {
  const base = provider.baseUrl.endsWith('/v1') ? provider.baseUrl : `${provider.baseUrl}/v1`
  const url = `${base}/messages`

  // Anthropic exige alternância entre user/assistant e começa por user.
  const merged: ChatMessage[] = []
  for (const msg of messages) {
    const last = merged[merged.length - 1]
    if (last && last.role === msg.role) last.content += `\n\n${msg.content}`
    else merged.push({ ...msg })
  }
  while (merged.length && merged[0].role !== 'user') merged.shift()
  if (!merged.length) merged.push({ role: 'user', content: 'Olá' })

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'anthropic-version': '2023-06-01',
  }
  if (provider.apiKey) headers['x-api-key'] = provider.apiKey

  const body: Record<string, unknown> = {
    model,
    max_tokens: Number(process.env.ANTHROPIC_MAX_TOKENS || 8192),
    stream: true,
    messages: merged,
  }
  if (system) body.system = system

  const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal })
  if (!response.ok) {
    const err = await readErrorBody(response)
    throw friendlyHttpError(provider.name, response.status, err.message)
  }
  if (!response.body) throw new ProviderError(`O provedor ${provider.name} não retornou resposta.`)

  const usage: TokenUsage = {}
  for await (const evt of iterateSse(response.body)) {
    const data = evt.data.trim()
    if (!data || data === '[DONE]') continue
    let json: Record<string, any>
    try {
      json = JSON.parse(data)
    } catch {
      continue
    }
    const type = json.type ?? evt.event
    if (type === 'error') {
      throw new ProviderError(`${provider.name}: ${json.error?.message || json.message || 'Erro desconhecido'}`)
    }
    if (type === 'message_start') {
      const u = json.message?.usage
      if (u?.input_tokens != null) usage.inputTokens = Number(u.input_tokens)
      if (u?.output_tokens != null) usage.outputTokens = Number(u.output_tokens)
    } else if (type === 'content_block_delta') {
      const delta = json.delta
      if (delta?.type === 'text_delta' && typeof delta.text === 'string' && delta.text) {
        yield { type: 'text', delta: delta.text }
      } else if (delta?.type === 'thinking_delta' && typeof delta.thinking === 'string' && delta.thinking) {
        yield { type: 'reasoning', delta: delta.thinking }
      }
    } else if (type === 'message_delta') {
      const u = json.usage
      if (u?.output_tokens != null) usage.outputTokens = Number(u.output_tokens)
      if (u?.input_tokens != null) usage.inputTokens = Number(u.input_tokens)
    } else if (type === 'message_stop') {
      break
    }
  }

  yield { type: 'finish', usage }
}

/* -------------------------------------------------------------------------- */
/*                               Google Gemini                                */
/* -------------------------------------------------------------------------- */

async function* streamGoogle(
  provider: ResolvedProvider,
  model: string,
  system: string | undefined,
  messages: ChatMessage[],
  signal?: AbortSignal,
): AsyncGenerator<StreamChunk> {
  const cleanModel = model.replace(/^models\//, '')
  const url = `${provider.baseUrl}/models/${encodeURIComponent(cleanModel)}:streamGenerateContent?alt=sse`

  const merged: { role: 'user' | 'model'; parts: { text: string }[] }[] = []
  for (const msg of messages) {
    const role = msg.role === 'assistant' ? 'model' : 'user'
    const last = merged[merged.length - 1]
    if (last && last.role === role) last.parts[0].text += `\n\n${msg.content}`
    else merged.push({ role, parts: [{ text: msg.content }] })
  }
  while (merged.length && merged[0].role !== 'user') merged.shift()
  if (!merged.length) merged.push({ role: 'user', parts: [{ text: 'Olá' }] })

  const body: Record<string, unknown> = {
    contents: merged,
    generationConfig: { maxOutputTokens: Number(process.env.GEMINI_MAX_TOKENS || 8192) },
  }
  if (system) body.systemInstruction = { parts: [{ text: system }] }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (provider.apiKey) headers['x-goog-api-key'] = provider.apiKey

  const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal })
  if (!response.ok) {
    const err = await readErrorBody(response)
    throw friendlyHttpError(provider.name, response.status, err.message)
  }
  if (!response.body) throw new ProviderError(`O provedor ${provider.name} não retornou resposta.`)

  const usage: TokenUsage = {}
  for await (const evt of iterateSse(response.body)) {
    const data = evt.data.trim()
    if (!data || data === '[DONE]') continue
    let json: Record<string, any>
    try {
      json = JSON.parse(data)
    } catch {
      continue
    }
    if (json.error) {
      throw new ProviderError(`${provider.name}: ${json.error.message || 'Erro desconhecido'}`)
    }
    if (json.usageMetadata) {
      if (typeof json.usageMetadata.promptTokenCount === 'number') usage.inputTokens = json.usageMetadata.promptTokenCount
      if (typeof json.usageMetadata.candidatesTokenCount === 'number') usage.outputTokens = json.usageMetadata.candidatesTokenCount
    }
    const candidate = Array.isArray(json.candidates) ? json.candidates[0] : undefined
    if (!candidate) {
      if (json.promptFeedback?.blockReason) {
        throw new ProviderError(`O pedido foi bloqueado pela política de segurança do Google (${json.promptFeedback.blockReason}).`)
      }
      continue
    }
    const parts = candidate.content?.parts
    if (Array.isArray(parts)) {
      for (const part of parts) {
        if (typeof part?.text !== 'string' || !part.text) continue
        if (part.thought === true) yield { type: 'reasoning', delta: part.text }
        else yield { type: 'text', delta: part.text }
      }
    }
    if (candidate.finishReason && !candidate.content) {
      if (['SAFETY', 'RECITATION', 'PROHIBITED_CONTENT'].includes(candidate.finishReason)) {
        throw new ProviderError(`A resposta foi bloqueada pela política de segurança do Google (${candidate.finishReason}).`)
      }
    }
  }

  yield { type: 'finish', usage }
}

/* -------------------------------------------------------------------------- */
/*                             Entrada unificada                              */
/* -------------------------------------------------------------------------- */

export async function* streamChat(input: {
  modelId: string
  system?: string
  messages: ChatMessage[]
  signal?: AbortSignal
}): AsyncGenerator<StreamChunk> {
  const target = resolveChatTarget(input.modelId)
  const { provider } = target
  let model = target.model
  try {
    // No OpenRouter, ajusta o código do modelo ao catálogo (ex.: claude-sonnet-4-5 → claude-sonnet-4.5).
    if (target.viaOpenRouter) model = await resolveOpenRouterModel(provider, model)
    if (provider.apiStyle === 'anthropic') {
      yield* streamAnthropic(provider, model, input.system, input.messages, input.signal)
    } else if (provider.apiStyle === 'google') {
      yield* streamGoogle(provider, model, input.system, input.messages, input.signal)
    } else {
      yield* streamOpenAiCompatible(provider, model, input.system, input.messages, input.signal)
    }
  } catch (error) {
    if (error instanceof ProviderError) throw error
    if ((error as Error)?.name === 'AbortError') throw error
    const message = (error as Error)?.message || 'Falha de conexão'
    throw new ProviderError(`Não foi possível conectar ao provedor ${provider.name}: ${message}`, 502)
  }
}

/* -------------------------------------------------------------------------- */
/*                         Listagem de modelos remotos                        */
/* -------------------------------------------------------------------------- */

function toModelInfo(item: { id?: unknown; name?: unknown; type?: unknown; outputModalities?: unknown }): ProviderModelInfo | null {
  const id = typeof item.id === 'string' ? item.id.trim() : ''
  if (!id) return null
  const rawName = typeof item.name === 'string' ? item.name.trim() : ''
  const name = rawName && rawName !== id ? rawName : undefined
  const outputModalities = Array.isArray(item.outputModalities)
    ? item.outputModalities.filter((m): m is string => typeof m === 'string')
    : undefined
  const type = typeof item.type === 'string' ? item.type : undefined
  return { id, ...(name ? { name } : {}), kind: classifyModelKind({ id, name, type, outputModalities }) }
}

function dedupeModels(models: (ProviderModelInfo | null)[]): ProviderModelInfo[] {
  const seen = new Set<string>()
  const out: ProviderModelInfo[] = []
  for (const model of models) {
    if (!model || seen.has(model.id)) continue
    seen.add(model.id)
    out.push(model)
  }
  return out
}

/** Tipos do OpenCode que não são de geração de conteúdo (chat, imagem ou vídeo). */
const NON_GENERATIVE_TYPES = new Set(['embedding', 'transcription', 'speech', 'realtime', 'decision', 'rerank', 'moderation', 'audio'])

export async function listProviderModels(providerId: string): Promise<ProviderModelInfo[]> {
  const provider = resolveProvider(providerId)
  const headers: Record<string, string> = {}
  if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`
  if (provider.id === 'openrouter') Object.assign(headers, openRouterHeaders(provider.baseUrl))

  if (provider.apiStyle === 'anthropic') {
    const base = provider.baseUrl.endsWith('/v1') ? provider.baseUrl : `${provider.baseUrl}/v1`
    const h: Record<string, string> = { 'anthropic-version': '2023-06-01' }
    if (provider.apiKey) h['x-api-key'] = provider.apiKey
    const response = await fetch(`${base}/models?limit=1000`, { headers: h })
    if (!response.ok) {
      const err = await readErrorBody(response)
      throw friendlyHttpError(provider.name, response.status, err.message)
    }
    const json = (await response.json()) as { data?: { id?: string; display_name?: string }[] }
    return dedupeModels((json.data ?? []).map((m) => toModelInfo({ id: m.id, name: m.display_name, type: 'chat' })))
  }

  if (provider.apiStyle === 'google') {
    const h: Record<string, string> = {}
    if (provider.apiKey) h['x-goog-api-key'] = provider.apiKey
    const models: (ProviderModelInfo | null)[] = []
    let pageToken = ''
    for (let page = 0; page < 4; page++) {
      const url = `${provider.baseUrl}/models?pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`
      const response = await fetch(url, { headers: h })
      if (!response.ok) {
        const err = await readErrorBody(response)
        throw friendlyHttpError(provider.name, response.status, err.message)
      }
      const json = (await response.json()) as {
        models?: { name?: string; displayName?: string; supportedGenerationMethods?: string[] }[]
        nextPageToken?: string
      }
      for (const m of json.models ?? []) {
        const id = m.name?.replace(/^models\//, '')
        if (!id) continue
        const info = toModelInfo({ id, name: m.displayName })
        const methods = m.supportedGenerationMethods ?? []
        const generative = methods.length === 0 || methods.includes('generateContent') || methods.includes('streamGenerateContent')
        // Mantém modelos de imagem/vídeo (ex.: Imagen, Veo) mesmo quando usam outro método (predict).
        if (!generative && info?.kind === 'chat') continue
        models.push(info)
      }
      if (!json.nextPageToken) break
      pageToken = json.nextPageToken
    }
    return dedupeModels(models)
  }

  // OpenAI compatível (inclui OpenRouter e OpenCode)
  const response = await fetch(`${provider.baseUrl}/models`, { headers })
  if (!response.ok) {
    const err = await readErrorBody(response)
    throw friendlyHttpError(provider.name, response.status, err.message)
  }
  const json = (await response.json()) as { data?: Record<string, any>[]; models?: Record<string, any>[] }
  const list: Record<string, any>[] = json.data ?? json.models ?? []

  // OpenCode informa `type` (chat, image, video, embedding...) e `modalities.output` em cada modelo.
  const describesTypes = list.some((m) => typeof m?.type === 'string')
  if (describesTypes) {
    return dedupeModels(
      list
        .filter((m) => {
          const type = typeof m?.type === 'string' ? m.type.toLowerCase() : ''
          return !type || !NON_GENERATIVE_TYPES.has(type)
        })
        .map((m) =>
          toModelInfo({
            id: m?.id ?? m?.name,
            name: m?.name,
            type: m?.type,
            outputModalities: m?.modalities?.output ?? m?.output_modalities,
          }),
        ),
    )
  }

  // OpenRouter informa `architecture.output_modalities` (ex.: ["text", "image"]).
  return dedupeModels(
    list.map((m) =>
      toModelInfo({
        id: m?.id ?? m?.name,
        name: m?.name ?? m?.display_name,
        outputModalities: m?.architecture?.output_modalities ?? m?.output_modalities,
      }),
    ),
  )
}

/**
 * Testa a conexão com o provedor: valida a chave (quando o provedor exige uma) e lista os modelos.
 */
export async function testProviderConnection(providerId: string): Promise<{ count: number; sample: string[]; models: ProviderModelInfo[] }> {
  const provider = resolveProvider(providerId)
  if (!provider.enabled) {
    throw new ProviderError(`O provedor ${provider.name} está desativado. Ative-o antes de testar a conexão.`, 400)
  }
  if (!provider.baseUrl) throw new ProviderError(`Informe a URL base do provedor ${provider.name}.`, 400)
  if (provider.builtin && !provider.apiKey) {
    throw new ProviderError(
      `O provedor ${provider.name} ainda não tem chave de API configurada. Salve a chave em Editar para testar a conexão.`,
      400,
    )
  }
  // No OpenRouter a listagem de modelos é pública; /key é o endpoint que valida a chave de verdade.
  if (provider.id === 'openrouter' && provider.apiKey) {
    let response: Response
    try {
      response = await fetch(`${provider.baseUrl}/key`, { headers: { Authorization: `Bearer ${provider.apiKey}`, ...openRouterHeaders(provider.baseUrl) } })
    } catch (error) {
      throw new ProviderError(`Não foi possível conectar ao provedor ${provider.name}: ${(error as Error)?.message || 'falha de rede'}`, 502)
    }
    if (!response.ok) {
      const err = await readErrorBody(response)
      throw friendlyHttpError(provider.name, response.status, err.message)
    }
  }
  const models = await listProviderModels(providerId)
  return { count: models.length, sample: models.slice(0, 8).map((m) => m.id), models }
}

/* -------------------------------------------------------------------------- */
/*                          Eixo Nitro (roteamento)                           */
/* -------------------------------------------------------------------------- */

const COMPLEX_HINTS =
  /(c[oó]digo|programa|fun[cç][aã]o|implement|refator|debug|stack ?trace|algoritmo|arquitetura|sql|regex|prova|demonstr|teorema|an[aá]lise|estrat[eé]gia|contrato|jur[ií]dic|tese|disserta|artigo|relat[oó]rio|plano de|passo a passo|compare|avalie|otimiz|complex)/i

const SIMPLE_HINTS = /^(oi+|ol[aá]|bom dia|boa tarde|boa noite|tudo bem|e a[ií]|obrigad[oa]|valeu|ok|certo|teste|testando|hey|hello)\b[\s!?.]*$/i

export interface NitroCandidate {
  id: string
  cost: number
}

/**
 * Escolhe o modelo ideal para o pedido:
 * - pedidos complexos/longos → modelo mais capaz (maior custo) disponível;
 * - saudações/pedidos curtos → modelo mais econômico disponível;
 * - pedidos intermediários → modelo intermediário.
 */
export function pickNitroModel(messages: ChatMessage[], models: NitroCandidate[]): NitroCandidate | null {
  if (!models.length) return null
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content ?? ''
  const text = lastUser.trim()
  const sorted = [...models].sort((a, b) => a.cost - b.cost)

  if (text.length <= 40 && SIMPLE_HINTS.test(text)) return sorted[0]

  const complex = COMPLEX_HINTS.test(text) || text.length > 600
  if (complex) return sorted[sorted.length - 1]

  if (text.length < 120) return sorted[0]
  return sorted[Math.floor(sorted.length / 2)]
}
