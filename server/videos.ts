import fs from 'node:fs'
import path from 'node:path'
import { videoModelName, videoModelOption } from '../shared/providers'
import { addCredits } from './auth'
import { VIDEOS_DIR, db, newId, nowIso } from './db'
import { ProviderError, resolveProvider, type ResolvedProvider } from './providers'

/* -------------------------------------------------------------------------- */
/*                                 Utilidades                                 */
/* -------------------------------------------------------------------------- */

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function envNumber(name: string, fallback: number): number {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value > 0 ? value : fallback
}

/** Tempo máximo de espera por um vídeo (padrão: 10 minutos). */
export function videoTimeoutMs(): number {
  return envNumber('VIDEO_TIMEOUT_MS', 10 * 60_000)
}

function videoPollIntervalMs(): number {
  return envNumber('VIDEO_POLL_INTERVAL_MS', 5_000)
}

const MIME_TO_EXT: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
}

function extensionFromVideoMime(mime: string): string {
  return MIME_TO_EXT[mime.toLowerCase().split(';')[0].trim()] ?? 'mp4'
}

async function readProviderError(response: Response): Promise<string> {
  const raw = await response.text().catch(() => '')
  try {
    const json = JSON.parse(raw) as { error?: { message?: string } | string; message?: string; detail?: string }
    if (typeof json.error === 'string') return json.error
    if (json.error?.message) return json.error.message
    if (json.message) return json.message
    if (json.detail) return json.detail
  } catch {
    /* ignore */
  }
  return raw.slice(0, 300)
}

function friendlyVideoError(providerName: string, status: number, message: string): ProviderError {
  const lower = message.toLowerCase()
  const moderation = /moderation|flagged|content policy|safety|policy|violat/i.test(lower)
  if (status === 402 || /insufficient credits|insufficient_quota|payment required|credit balance|out of credits|not enough credits/i.test(lower)) {
    return new ProviderError(`A conta do provedor ${providerName} está sem créditos ou com o limite atingido${message ? ` (${message})` : ''}.`, 502)
  }
  if ((status === 401 || status === 403) && !moderation) {
    return new ProviderError(`A chave de API do provedor ${providerName} foi recusada. Verifique a chave em Admin > Provedores.`, 502)
  }
  if (status === 429) {
    return new ProviderError(`O provedor ${providerName} atingiu o limite de uso agora. Aguarde alguns instantes e tente novamente.`, 502)
  }
  if ((status === 400 || status === 422) && moderation) {
    return new ProviderError('O pedido foi recusado pela política de conteúdo do provedor. Tente descrever o vídeo de outra forma.', 400)
  }
  if (status === 404) {
    return new ProviderError(`${providerName} não encontrou o modelo de vídeo ou o endereço configurado${message ? ` (${message})` : ''}.`, 502)
  }
  return new ProviderError(`${providerName}: ${message || `erro ${status} ao gerar o vídeo`}`, 502)
}

function isTrustedUrl(target: string, base: string): boolean {
  try {
    const targetUrl = new URL(target)
    const baseUrl = new URL(base)
    if (targetUrl.protocol !== 'https:' && targetUrl.protocol !== 'http:') return false
    if (targetUrl.hostname === baseUrl.hostname) return true
    // Hosts regionais do OpenRouter (eu.openrouter.ai, us.openrouter.ai) e subdomínios do provedor
    return targetUrl.hostname.endsWith(`.${baseUrl.hostname}`)
  } catch {
    return false
  }
}

/* -------------------------------------------------------------------------- */
/*                          Protocolo assíncrono de vídeo                     */
/* -------------------------------------------------------------------------- */

const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled', 'expired'])

interface VideoJobResponse {
  id?: string
  polling_url?: string
  status?: string
  unsigned_urls?: string[]
  urls?: string[]
  error?: unknown
  message?: string
}

interface VideoRequest {
  prompt: string
  realModel: string
  duration: number
  resolution: string
  aspectRatio: string
}

function jobErrorMessage(job: VideoJobResponse): string {
  const error = job.error
  if (typeof error === 'string' && error.trim()) return error.trim()
  if (error && typeof error === 'object') {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string' && message.trim()) return message.trim()
  }
  if (typeof job.message === 'string' && job.message.trim()) return job.message.trim()
  return ''
}

/**
 * Base usada para a API de vídeos do provedor.
 * - OpenRouter: a própria URL base (`https://openrouter.ai/api/v1`).
 * - OpenCode: os modelos de vídeo usam a API compatível com OpenRouter embutida
 *   (`https://opencode.ai/inference/openrouter/api/v1`, derivada de `.../inference/openai/v1`).
 */
export function videoApiBase(provider: ResolvedProvider): string {
  if (provider.id === 'opencode') {
    if (/\/openai\/v1\/?$/.test(provider.baseUrl)) {
      return provider.baseUrl.replace(/\/openai\/v1\/?$/, '/openrouter/api/v1')
    }
  }
  return provider.baseUrl
}

function buildVideoRequest(optionId: string, input: { prompt: string; duration: number; resolution: string; aspectRatio: string }): VideoRequest {
  const option = videoModelOption(optionId)
  return {
    prompt: input.prompt,
    realModel: option.realModel,
    duration: input.duration,
    resolution: input.resolution,
    aspectRatio: input.aspectRatio,
  }
}

function providerHeaders(provider: ResolvedProvider): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' }
  if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`
  if (provider.id === 'openrouter') {
    headers['HTTP-Referer'] = process.env.APP_URL || 'http://localhost:8787'
    headers['X-Title'] = 'Eixo.IA'
  }
  return headers
}

/**
 * Gera um vídeo usando a API assíncrona de vídeos (OpenRouter e OpenCode):
 * envia o pedido, acompanha o status até concluir e baixa o arquivo.
 */
async function generateWithVideoApi(
  provider: ResolvedProvider,
  base: string,
  request: VideoRequest,
): Promise<{ buffer: Buffer; mime: string; ext: string }> {
  const headers = providerHeaders(provider)
  const body: Record<string, unknown> = {
    model: request.realModel,
    prompt: request.prompt,
    duration: request.duration,
    resolution: request.resolution,
    aspect_ratio: request.aspectRatio,
  }

  let submit: Response
  try {
    submit = await fetch(`${base}/videos`, { method: 'POST', headers, body: JSON.stringify(body), redirect: 'error' })
  } catch (error) {
    throw new ProviderError(`Não foi possível conectar ao provedor ${provider.name}: ${(error as Error)?.message || 'falha de rede'}`, 502)
  }
  if (!submit.ok) {
    const message = await readProviderError(submit)
    throw friendlyVideoError(provider.name, submit.status, message)
  }
  const job = (await submit.json().catch(() => null)) as VideoJobResponse | null
  if (!job) throw new ProviderError(`${provider.name} retornou uma resposta inválida ao pedido de vídeo.`, 502)

  const pollingBase = job.polling_url && isTrustedUrl(job.polling_url, base) ? job.polling_url : job.id ? `${base}/videos/${encodeURIComponent(job.id)}` : ''
  if (!pollingBase) throw new ProviderError(`${provider.name} não informou o identificador do vídeo.`, 502)

  let current: VideoJobResponse = job
  let status = String(job.status ?? 'pending').toLowerCase()
  const startedAt = Date.now()
  const timeout = videoTimeoutMs()
  const interval = videoPollIntervalMs()

  while (!TERMINAL_STATUSES.has(status)) {
    if (Date.now() - startedAt > timeout) {
      throw new ProviderError(`O provedor ${provider.name} demorou demais para gerar o vídeo. Tente novamente em instantes.`, 504)
    }
    await sleep(interval)
    let poll: Response
    try {
      poll = await fetch(pollingBase, { headers, redirect: 'error' })
    } catch (error) {
      throw new ProviderError(`Não foi possível acompanhar a geração no provedor ${provider.name}: ${(error as Error)?.message || 'falha de rede'}`, 502)
    }
    if (!poll.ok) {
      const message = await readProviderError(poll)
      throw friendlyVideoError(provider.name, poll.status, message)
    }
    current = ((await poll.json().catch(() => null)) as VideoJobResponse | null) ?? current
    status = String(current.status ?? status).toLowerCase()
  }

  if (status !== 'completed') {
    const detail = jobErrorMessage(current)
    const label =
      status === 'expired'
        ? 'expirou antes de ficar pronto'
        : status === 'cancelled'
          ? 'foi cancelado'
          : 'falhou'
    throw new ProviderError(`A geração do vídeo ${label} no provedor ${provider.name}${detail ? `: ${detail.slice(0, 300)}` : '.'}`, status === 'failed' ? 400 : 502)
  }

  const downloadUrl =
    (Array.isArray(current.unsigned_urls) && current.unsigned_urls.find((url) => typeof url === 'string' && url)) ||
    (Array.isArray(current.urls) && current.urls.find((url) => typeof url === 'string' && url)) ||
    (current.id ? `${base}/videos/${encodeURIComponent(current.id)}/content` : '')
  if (!downloadUrl || !isTrustedUrl(downloadUrl, base)) {
    throw new ProviderError(`${provider.name} não retornou o endereço do vídeo gerado.`, 502)
  }

  let download: Response
  try {
    // URLs do OpenRouter (inclusive hosts regionais) exigem a mesma autenticação do polling.
    download = await fetch(downloadUrl, {
      headers: headers.Authorization ? { Authorization: headers.Authorization } : {},
      redirect: 'follow',
    })
  } catch (error) {
    throw new ProviderError(`Não foi possível baixar o vídeo do provedor ${provider.name}: ${(error as Error)?.message || 'falha de rede'}`, 502)
  }
  if (!download.ok) {
    const message = await readProviderError(download)
    throw friendlyVideoError(provider.name, download.status, message)
  }
  const mime = (download.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  const buffer = Buffer.from(await download.arrayBuffer())
  if (mime.includes('json') || mime.startsWith('text/') || buffer.length === 0) {
    throw new ProviderError(`${provider.name} não retornou um arquivo de vídeo válido.`, 502)
  }
  return { buffer, mime: mime.startsWith('video/') ? mime : 'video/mp4', ext: extensionFromVideoMime(mime.startsWith('video/') ? mime : 'video/mp4') }
}

/* -------------------------------------------------------------------------- */
/*                              Job de geração                                */
/* -------------------------------------------------------------------------- */

interface VideoRow {
  id: string
  user_id: string
  prompt: string
  model: string
  duration: number
  resolution: string
  aspect_ratio: string
  status: string
  error: string | null
  path: string | null
  provider_job_id: string | null
  cost: number
  created_at: string
  updated_at: string
}

/** Garante que o provedor do modelo de vídeo está ativo e com chave configurada. */
export function assertVideoProviderReady(modelId: string): ResolvedProvider {
  const option = videoModelOption(modelId)
  const provider = resolveProvider(option.provider)
  if (!provider.enabled) {
    throw new ProviderError(`O provedor ${provider.name} está desativado. Ative-o em Admin > Provedores.`, 400)
  }
  if (!provider.baseUrl) throw new ProviderError(`Informe a URL base do provedor ${provider.name}.`, 400)
  if (provider.builtin && !provider.apiKey) {
    throw new ProviderError(
      `O provedor ${provider.name} ainda não tem chave de API configurada. Peça ao administrador para configurar em Admin > Provedores.`,
      400,
    )
  }
  return provider
}

/** Marca o vídeo como falho (se ainda estiver em processamento) e devolve os créditos uma única vez. */
export function failVideoJob(videoId: string, message: string, refundNote?: string): boolean {
  const row = db.prepare('SELECT * FROM videos WHERE id = ?').get(videoId) as VideoRow | undefined
  if (!row) return false
  const result = db
    .prepare(`UPDATE videos SET status = 'failed', error = ?, updated_at = ? WHERE id = ? AND status = 'processing'`)
    .run(message.slice(0, 500), nowIso(), videoId)
  if (!result.changes) return false
  const cost = Number(row.cost) || 0
  if (cost > 0) {
    try {
      addCredits(row.user_id, cost, 'recharge', refundNote ?? `Estorno · vídeo não gerado (${videoModelName(row.model)})`)
    } catch (error) {
      console.error('[videos] falha ao estornar créditos:', (error as Error)?.message || error)
    }
  }
  return true
}

/** Executa a geração em segundo plano e atualiza o banco ao terminar. */
export async function runVideoJob(videoId: string): Promise<void> {
  const row = db.prepare('SELECT * FROM videos WHERE id = ?').get(videoId) as VideoRow | undefined
  if (!row || row.status !== 'processing') return
  try {
    const option = videoModelOption(row.model)
    const provider = assertVideoProviderReady(row.model)
    const base = videoApiBase(provider)
    const generated = await generateWithVideoApi(
      provider,
      base,
      buildVideoRequest(row.model, {
        prompt: row.prompt,
        duration: Number(row.duration) || option.durations[0],
        resolution: row.resolution || option.resolutions[0],
        aspectRatio: row.aspect_ratio || option.aspectRatios[0],
      }),
    )
    // O vídeo pode ter sido excluído enquanto era gerado: confere antes de gravar o arquivo.
    const stillThere = db.prepare('SELECT status FROM videos WHERE id = ?').get(videoId) as { status: string } | undefined
    if (!stillThere || stillThere.status !== 'processing') return
    const filename = `${videoId}.${generated.ext || 'mp4'}`
    fs.writeFileSync(path.join(VIDEOS_DIR, filename), generated.buffer)
    const publicPath = `/api/uploads/videos/${filename}`
    const now = nowIso()
    const updated = db
      .prepare(
        `UPDATE videos SET status = 'completed', error = NULL, path = ?, updated_at = ? WHERE id = ? AND status = 'processing'`,
      )
      .run(publicPath, now, videoId)
    if (!updated.changes) return
    db.prepare(
      `INSERT INTO usage_logs (id, user_id, kind, model, conversation_id, input_tokens, output_tokens, credits, created_at)
       VALUES (?, ?, 'video', ?, NULL, NULL, NULL, ?, ?)`,
    ).run(newId(), row.user_id, row.model, Number(row.cost) || 0, now)
  } catch (error) {
    const message =
      error instanceof ProviderError
        ? error.message
        : `Não foi possível gerar o vídeo${(error as Error)?.message ? `: ${(error as Error).message}` : '.'}`
    console.error('[videos] falha na geração:', videoId, message)
    failVideoJob(videoId, message)
  }
}

/**
 * Jobs em processamento não sobrevivem a um reinício do servidor (ficam apenas em memória).
 * Marca esses vídeos como falhos e devolve os créditos.
 */
export function reconcileOrphanVideos(): void {
  const rows = db.prepare(`SELECT id FROM videos WHERE status = 'processing'`).all() as { id: string }[]
  for (const row of rows) {
    failVideoJob(row.id, 'A geração foi interrompida antes de terminar. Os créditos foram devolvidos.', 'Estorno · geração de vídeo interrompida')
  }
}

/** Expira jobs presos em processamento por tempo demais (ex.: processo travado). */
export function expireStaleVideos(userId?: string): void {
  const cutoff = new Date(Date.now() - (videoTimeoutMs() + 2 * 60_000)).toISOString()
  const rows = (
    userId
      ? db.prepare(`SELECT id FROM videos WHERE status = 'processing' AND created_at < ? AND user_id = ?`).all(cutoff, userId)
      : db.prepare(`SELECT id FROM videos WHERE status = 'processing' AND created_at < ?`).all(cutoff)
  ) as { id: string }[]
  for (const row of rows) {
    failVideoJob(row.id, 'A geração demorou demais e foi encerrada. Os créditos foram devolvidos.', 'Estorno · tempo esgotado na geração de vídeo')
  }
}
