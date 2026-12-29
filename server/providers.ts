import {
  BUILTIN_PROVIDERS,
  envBaseUrlForProvider,
  envKeyForProvider,
  isBuiltinProvider,
  modelCodeOf,
  type ApiStyle,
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

export function isProviderReadyForChat(id: string): boolean {
  const provider = resolveProvider(id)
  if (!provider.enabled) return false
  if (provider.apiKey) return true
  if (!provider.builtin) return !!provider.baseUrl // provedores locais (ex.: Ollama) podem não exigir chave
  if (id !== 'openrouter') {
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

  if (providerId !== 'openrouter') {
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
  if (status === 401 || status === 403 || lower.includes('invalid api key') || lower.includes('incorrect api key')) {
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

async function* streamOpenAiCompatible(
  provider: ResolvedProvider,
  model: string,
  system: string | undefined,
  messages: ChatMessage[],
  signal?: AbortSignal,
): AsyncGenerator<StreamChunk> {
  const url = `${provider.baseUrl}/chat/completions`
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`
  if (provider.id === 'openrouter') {
    headers['HTTP-Referer'] = process.env.APP_URL || 'http://localhost:8787'
    headers['X-Title'] = 'Eixo.IA'
  }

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
  let finished = false

  for await (const evt of iterateSse(response.body)) {
    const data = evt.data.trim()
    if (!data) continue
    if (data === '[DONE]') {
      finished = true
      break
    }
    let json: Record<string, any>
    try {
      json = JSON.parse(data)
    } catch {
      continue
    }
    if (json.error) {
      const msg = typeof json.error === 'string' ? json.error : json.error.message || 'Erro desconhecido'
      throw new ProviderError(`${provider.name}: ${msg}`)
    }
    const choice = Array.isArray(json.choices) ? json.choices[0] : undefined
    const delta = choice?.delta ?? choice?.message
    if (delta) {
      const reasoning = delta.reasoning_content ?? delta.reasoning
      if (typeof reasoning === 'string' && reasoning) yield { type: 'reasoning', delta: reasoning }
      if (reasoning && typeof reasoning === 'object') {
        // Alguns provedores (OpenRouter) enviam reasoning_details
      }
      const text = contentToText(delta.content)
      if (text) yield { type: 'text', delta: text }
    }
    if (json.usage && typeof json.usage === 'object') {
      usage = {
        inputTokens: typeof json.usage.prompt_tokens === 'number' ? json.usage.prompt_tokens : usage.inputTokens,
        outputTokens: typeof json.usage.completion_tokens === 'number' ? json.usage.completion_tokens : usage.outputTokens,
      }
    }
  }

  void finished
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
  const { provider, model } = target
  try {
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

export async function listProviderModels(providerId: string): Promise<string[]> {
  const provider = resolveProvider(providerId)
  const headers: Record<string, string> = {}
  if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`

  if (provider.apiStyle === 'anthropic') {
    const base = provider.baseUrl.endsWith('/v1') ? provider.baseUrl : `${provider.baseUrl}/v1`
    const h: Record<string, string> = { 'anthropic-version': '2023-06-01' }
    if (provider.apiKey) h['x-api-key'] = provider.apiKey
    const response = await fetch(`${base}/models?limit=1000`, { headers: h })
    if (!response.ok) {
      const err = await readErrorBody(response)
      throw friendlyHttpError(provider.name, response.status, err.message)
    }
    const json = (await response.json()) as { data?: { id?: string }[] }
    return [...new Set((json.data ?? []).map((m) => m.id).filter((id): id is string => !!id))]
  }

  if (provider.apiStyle === 'google') {
    const h: Record<string, string> = {}
    if (provider.apiKey) h['x-goog-api-key'] = provider.apiKey
    const models: string[] = []
    let pageToken = ''
    for (let page = 0; page < 4; page++) {
      const url = `${provider.baseUrl}/models?pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`
      const response = await fetch(url, { headers: h })
      if (!response.ok) {
        const err = await readErrorBody(response)
        throw friendlyHttpError(provider.name, response.status, err.message)
      }
      const json = (await response.json()) as {
        models?: { name?: string; supportedGenerationMethods?: string[] }[]
        nextPageToken?: string
      }
      for (const m of json.models ?? []) {
        const name = m.name?.replace(/^models\//, '')
        if (!name) continue
        const methods = m.supportedGenerationMethods
        if (methods && !methods.includes('generateContent') && !methods.includes('streamGenerateContent')) continue
        models.push(name)
      }
      if (!json.nextPageToken) break
      pageToken = json.nextPageToken
    }
    return [...new Set(models)]
  }

  // OpenAI compatível
  const response = await fetch(`${provider.baseUrl}/models`, { headers })
  if (!response.ok) {
    const err = await readErrorBody(response)
    throw friendlyHttpError(provider.name, response.status, err.message)
  }
  const json = (await response.json()) as { data?: { id?: string; name?: string }[]; models?: { id?: string; name?: string }[] }
  const list: { id?: string; name?: string }[] = json.data ?? json.models ?? []
  return [
    ...new Set(
      list
        .map((m) => m.id ?? m.name)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    ),
  ]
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
