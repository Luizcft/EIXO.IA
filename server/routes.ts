import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import express, { Router, type NextFunction, type Request, type Response } from 'express'
import multer from 'multer'
import {
  API_STYLES,
  IMAGE_MODELS,
  IMAGE_MODEL_CATEGORIES,
  VIDEO_MODELS,
  VIDEO_MODEL_CATEGORIES,
  classifyModelKind,
  imageCostFor,
  imageCostKey,
  imageModelName,
  isModelKind,
  modelKindLabel,
  modelKindPlural,
  slugifyProvider,
  videoCostFor,
  videoCostKey,
  videoModelName,
  videoModelOption,
  type ApiStyle,
  type ModelKind,
} from '../shared/providers'
import {
  PIX_MAX_CREDITS,
  PIX_MAX_PENDING,
  PIX_MIN_CREDITS,
  validatePixKey,
} from '../shared/pix'
import {
  UPLOADS_DIR,
  VIDEOS_DIR,
  db,
  getImageCosts,
  getPixSettings,
  getSetting,
  getVideoCosts,
  newId,
  nowIso,
  setSetting,
} from './db'
import {
  addCredits,
  createUser,
  deleteUserCascade,
  findUserByEmail,
  getCredits,
  getAuthUserById,
  getUserFromRequest,
  hashPassword,
  isAdmin,
  normalizeEmail,
  requireAdmin,
  requireAuth,
  setCredits,
  signToken,
  touchLastSignIn,
  verifyPassword,
  type AuthUser,
} from './auth'
import {
  ProviderError,
  listProviderModels,
  listProvidersForAdmin,
  pickNitroModel,
  resolveChatTarget,
  resolveProvider,
  streamChat,
  testProviderConnection,
  upsertProvider,
  deleteProvider,
  type ChatMessage,
} from './providers'
import { extensionFromMime, generateImage, type ImageReference } from './images'
import { assertVideoProviderReady, expireStaleVideos, runVideoJob } from './videos'

/* -------------------------------------------------------------------------- */
/*                                  Helpers                                   */
/* -------------------------------------------------------------------------- */

class HttpError extends Error {
  status: number
  code?: string
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const asyncRoute =
  (handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res, next)).catch(next)
  }

function param(req: Request, key: string): string {
  const value = (req.params as Record<string, string | string[] | undefined>)[key]
  return Array.isArray(value) ? value[0] ?? '' : value ?? ''
}

function asString(value: unknown, max = 10_000): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function errorPayload(status: number, message: string, code?: string) {
  return code ? { error: code, message, detail: message } : { error: message, message }
}

function fail(status: number, message: string, code?: string): never {
  throw new HttpError(status, message, code)
}

function sessionUser(user: AuthUser) {
  return {
    id: user.id,
    email: user.email,
    is_admin: user.is_admin,
    user_metadata: { full_name: user.display_name ?? '' },
    created_at: user.created_at,
  }
}

function avatarData(displayName: string | null, email: string) {
  return { display_name: displayName, credits: 0, email }
}

function mapModel(row: Record<string, any> | undefined) {
  if (!row) return null as any
  return {
    id: row.id as string,
    name: row.name as string,
    provider: row.provider as string,
    description: (row.description ?? '') as string,
    cost: Number(row.cost),
    enabled: !!row.enabled,
    sort_order: Number(row.sort_order),
    kind: (isModelKind(row.kind) ? row.kind : 'chat') as ModelKind,
  }
}

function mapVideo(row: Record<string, any> | undefined) {
  if (!row) return null as any
  const publicPath = (row.path ?? null) as string | null
  return {
    id: row.id as string,
    prompt: row.prompt as string,
    model: row.model as string,
    duration: Number(row.duration) || 0,
    resolution: (row.resolution ?? '') as string,
    aspect_ratio: (row.aspect_ratio ?? '16:9') as string,
    status: (row.status ?? 'processing') as 'processing' | 'completed' | 'failed',
    error: (row.error ?? null) as string | null,
    url: publicPath,
    cost: Number(row.cost) || 0,
    created_at: row.created_at as string,
    updated_at: (row.updated_at ?? row.created_at) as string,
  }
}

function mapAgent(row: Record<string, any> | undefined) {
  if (!row) return null as any
  return {
    id: row.id as string,
    user_id: row.user_id as string,
    name: row.name as string,
    description: row.description ?? '',
    category: row.category ?? 'Geral',
    instructions: row.instructions as string,
    model: row.model as string,
    emoji: row.emoji ?? '🤖',
    is_public: !!row.is_public,
    created_at: row.created_at as string,
  }
}

function mapInvoice(row: Record<string, any> | undefined) {
  if (!row) return null as any
  return {
    id: row.id as string,
    number: Number(row.number),
    user_id: row.user_id as string,
    credits: Number(row.credits),
    amount: Number(row.amount),
    currency: row.currency ?? 'BRL',
    status: row.status as 'pending' | 'paid' | 'cancelled',
    due_date: row.due_date ?? null,
    note: row.note ?? null,
    created_by: row.created_by ?? null,
    paid_at: row.paid_at ?? null,
    created_at: row.created_at as string,
  }
}

function parseParts(raw: unknown): { type: string; text?: string }[] {
  if (Array.isArray(raw)) return raw as { type: string; text?: string }[]
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

function partsText(parts: { type: string; text?: string }[]): string {
  return parts
    .filter((p) => p.type === 'text' && typeof p.text === 'string')
    .map((p) => p.text)
    .join('')
}

/* -------------------------------------------------------------------------- */
/*                             Conversas / histórico                          */
/* -------------------------------------------------------------------------- */

function getOwnConversation(userId: string, id: string) {
  return db.prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?').get(id, userId) as Record<string, any> | undefined
}

function getNextInvoiceNumber(): number {
  const row = db.prepare('SELECT COALESCE(MAX(number), 0) AS n FROM invoices').get() as { n: number }
  return Number(row.n) + 1
}

function dateOnlyPlusDays(days: number): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000)
  return d.toISOString().slice(0, 10)
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 4 },
})

function handleUpload(req: Request, res: Response, next: NextFunction) {
  upload.array('image[]', 4)(req, res, (error: unknown) => {
    if (!error) return next()
    if (error instanceof multer.MulterError) {
      const message =
        error.code === 'LIMIT_FILE_SIZE'
          ? 'Cada imagem de referência deve ter até 10 MB.'
          : error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE'
            ? 'Anexe até 4 imagens de referência.'
            : 'Não foi possível ler os arquivos enviados.'
      return next(new HttpError(400, message))
    }
    next(error)
  })
}

/* -------------------------------------------------------------------------- */
/*                                  Router                                    */
/* -------------------------------------------------------------------------- */

export const api = Router()

api.use(express.json({ limit: '4mb' }))

/* ------------------------------- Saludinha -------------------------------- */

api.get('/health', (_req, res) => {
  res.json({
    ok: true,
    app: 'Eixo.IA',
    providers: listProvidersForAdmin().map((p) => ({ id: p.id, name: p.name, enabled: p.enabled, has_key: p.has_key })),
  })
})

/* --------------------------------- Auth ----------------------------------- */

api.post(
  '/auth/signup',
  asyncRoute(async (req, res) => {
    const email = normalizeEmail(asString(req.body?.email, 200))
    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    const name = asString(req.body?.name, 120)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Informe um e-mail válido.')
    if (password.length < 8) fail(400, 'A senha deve ter pelo menos 8 caracteres.')
    if (findUserByEmail(email)) fail(400, 'Este e-mail já está cadastrado.')
    const bonus = Number(process.env.SIGNUP_BONUS_CREDITS ?? 1000)
    const user = createUser({ email, password, name, credits: Number.isFinite(bonus) ? Math.max(0, Math.floor(bonus)) : 1000 })
    touchLastSignIn(user.id)
    res.status(201).json({ token: signToken(user.id), user: sessionUser(getAuthUserById(user.id)!) })
  }),
)

api.post(
  '/auth/login',
  asyncRoute(async (req, res) => {
    const email = normalizeEmail(asString(req.body?.email, 200))
    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    const row = findUserByEmail(email)
    if (!row || !row.password_hash || !verifyPassword(password, row.password_hash)) {
      fail(401, 'E-mail ou senha inválidos.')
    }
    touchLastSignIn(row!.id)
    const user = getAuthUserById(row!.id)
    if (!user) fail(401, 'E-mail ou senha inválidos.')
    res.json({ token: signToken(user!.id), user: sessionUser(user!) })
  }),
)

api.get('/auth/me', requireAuth, (req, res) => {
  res.json({ user: sessionUser(req.user!) })
})

api.post('/auth/logout', (_req, res) => {
  res.json({ ok: true })
})

/* --------------------------- Login com Google (OAuth) --------------------- */

api.get('/auth/google', (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim()
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim()
  if (!clientId || !clientSecret) {
    res.redirect('/auth?error=google_unavailable')
    return
  }
  const appUrl = (process.env.APP_URL || `http://localhost:${process.env.PORT || 8787}`).replace(/\/+$/, '')
  const state = crypto.randomBytes(16).toString('hex')
  res.cookie('eixo_oauth_state', state, { httpOnly: true, sameSite: 'lax', maxAge: 10 * 60 * 1000, path: '/' })
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${appUrl}/api/auth/google/callback`,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  })
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`)
})

api.get(
  '/auth/google/callback',
  asyncRoute(async (req, res) => {
    const appUrl = (process.env.APP_URL || `http://localhost:${process.env.PORT || 8787}`).replace(/\/+$/, '')
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim()
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim()
    const code = typeof req.query.code === 'string' ? req.query.code : ''
    const state = typeof req.query.state === 'string' ? req.query.state : ''
    const cookieHeader = req.headers.cookie ?? ''
    const cookieState = cookieHeader
      .split(';')
      .map((part) => part.trim().split('='))
      .find(([name]) => name === 'eixo_oauth_state')?.[1]
    res.clearCookie('eixo_oauth_state', { path: '/' })
    if (!clientId || !clientSecret || !code || !state || state !== cookieState) {
      res.redirect('/auth?error=google_failed')
      return
    }
    try {
      const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: `${appUrl}/api/auth/google/callback`,
          grant_type: 'authorization_code',
        }),
      })
      if (!tokenResponse.ok) throw new Error('token exchange failed')
      const tokens = (await tokenResponse.json()) as { access_token?: string }
      if (!tokens.access_token) throw new Error('missing access token')
      const infoResponse = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      })
      if (!infoResponse.ok) throw new Error('userinfo failed')
      const info = (await infoResponse.json()) as { sub?: string; email?: string; name?: string; email_verified?: boolean }
      if (!info.email || !info.sub) throw new Error('missing email')
      const email = normalizeEmail(info.email)
      let row = findUserByEmail(email)
      if (!row) {
        const bonus = Number(process.env.SIGNUP_BONUS_CREDITS ?? 1000)
        const created = createUser({
          email,
          name: info.name || email.split('@')[0],
          credits: Number.isFinite(bonus) ? Math.max(0, Math.floor(bonus)) : 1000,
          googleSub: info.sub,
          confirmed: info.email_verified !== false,
        })
        row = findUserByEmail(email)!
        void created
      } else if (!row.google_sub) {
        db.prepare('UPDATE users SET google_sub = ? WHERE id = ?').run(info.sub, row.id)
      }
      touchLastSignIn(row.id)
      res.redirect(`/auth?token=${encodeURIComponent(signToken(row.id))}`)
    } catch (error) {
      console.error('[auth/google] falha:', (error as Error).message)
      res.redirect('/auth?error=google_failed')
    }
  }),
)

/* ------------------------------ Perfil / dados ---------------------------- */

api.get('/profile', requireAuth, (req, res) => {
  const user = req.user!
  res.json({ display_name: user.display_name, credits: user.credits })
})

api.get('/models', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM ai_models WHERE enabled = 1 ORDER BY sort_order, name').all() as Record<string, any>[]
  const models = rows.map(mapModel)
  const kind = typeof req.query.kind === 'string' ? req.query.kind : ''
  res.json(isModelKind(kind) ? models.filter((m) => m.kind === kind) : models)
})

api.get('/image-costs', requireAuth, (_req, res) => {
  res.json({ costs: getImageCosts() })
})

api.get('/image-options', requireAuth, (_req, res) => {
  res.json({ models: IMAGE_MODELS, categories: IMAGE_MODEL_CATEGORIES, costs: getImageCosts() })
})

api.get('/video-costs', requireAuth, (_req, res) => {
  res.json({ costs: getVideoCosts() })
})

api.get('/video-options', requireAuth, (_req, res) => {
  res.json({ models: VIDEO_MODELS, categories: VIDEO_MODEL_CATEGORIES, costs: getVideoCosts() })
})

api.get('/pix-settings', requireAuth, (_req, res) => {
  res.json(getPixSettings())
})

/* -------------------------------- Projetos -------------------------------- */

api.get('/projects', requireAuth, (req, res) => {
  const rows = db
    .prepare('SELECT id, name, created_at FROM projects WHERE user_id = ? ORDER BY created_at')
    .all(req.user!.id) as Record<string, any>[]
  res.json(rows)
})

api.post('/projects', requireAuth, (req, res) => {
  const name = asString(req.body?.name, 80)
  if (!name) fail(400, 'Informe o nome do projeto.')
  const project = { id: newId(), user_id: req.user!.id, name, created_at: nowIso() }
  db.prepare('INSERT INTO projects (id, user_id, name, created_at) VALUES (?, ?, ?, ?)').run(
    project.id,
    project.user_id,
    project.name,
    project.created_at,
  )
  res.status(201).json({ id: project.id, name: project.name, created_at: project.created_at })
})

api.delete('/projects/:id', requireAuth, (req, res) => {
  const result = db.prepare('DELETE FROM projects WHERE id = ? AND user_id = ?').run(param(req, 'id'), req.user!.id)
  if (!result.changes) fail(404, 'Projeto não encontrado.')
  res.json({ ok: true })
})

/* ------------------------------- Conversas -------------------------------- */

api.get('/conversations', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT id, title, model, project_id, updated_at FROM conversations
       WHERE user_id = ? ORDER BY updated_at DESC LIMIT 200`,
    )
    .all(req.user!.id) as Record<string, any>[]
  res.json(
    rows.map((row) => ({
      id: row.id,
      title: row.title,
      model: row.model ?? null,
      project_id: row.project_id ?? null,
      updated_at: row.updated_at,
    })),
  )
})

api.post('/conversations', requireAuth, (req, res) => {
  const userId = req.user!.id
  const title = asString(req.body?.title, 80) || 'Nova conversa'
  const model = asString(req.body?.model, 250) || 'eixo:nitro'
  let projectId: string | null = asString(req.body?.project_id, 64) || null
  let agentId: string | null = asString(req.body?.agent_id, 64) || null

  if (projectId) {
    const project = db.prepare('SELECT id FROM projects WHERE id = ? AND user_id = ?').get(projectId, userId)
    if (!project) projectId = null
  }
  if (agentId) {
    const agent = db.prepare('SELECT id, user_id, is_public FROM agents WHERE id = ?').get(agentId) as
      | { id: string; user_id: string; is_public: number }
      | undefined
    if (!agent || (agent.user_id !== userId && !agent.is_public && !req.user!.is_admin)) agentId = null
  }

  const id = newId()
  const now = nowIso()
  db.prepare(
    `INSERT INTO conversations (id, user_id, title, model, project_id, agent_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, userId, title, model, projectId, agentId, now, now)
  res.status(201).json({ id, title, model, project_id: projectId, agent_id: agentId, created_at: now, updated_at: now })
})

api.get('/conversations/:id', requireAuth, (req, res) => {
  const conv = getOwnConversation(req.user!.id, param(req, 'id'))
  if (!conv) fail(404, 'Conversa não encontrada.')
  let agent: { name: string; emoji: string; instructions: string } | null = null
  if (conv!.agent_id) {
    const row = db.prepare('SELECT name, emoji, instructions FROM agents WHERE id = ?').get(conv!.agent_id) as
      | { name: string; emoji: string; instructions: string }
      | undefined
    if (row) agent = row
  }
  res.json({
    id: conv!.id,
    title: conv!.title,
    model: conv!.model,
    project_id: conv!.project_id ?? null,
    agent_id: conv!.agent_id ?? null,
    agent,
  })
})

api.patch('/conversations/:id', requireAuth, (req, res) => {
  const conv = getOwnConversation(req.user!.id, param(req, 'id'))
  if (!conv) fail(404, 'Conversa não encontrada.')
  if ('project_id' in (req.body ?? {})) {
    const projectId = req.body.project_id ? asString(req.body.project_id, 64) : null
    if (projectId) {
      const project = db.prepare('SELECT id FROM projects WHERE id = ? AND user_id = ?').get(projectId, req.user!.id)
      if (!project) fail(404, 'Projeto não encontrado.')
    }
    db.prepare('UPDATE conversations SET project_id = ? WHERE id = ?').run(projectId || null, conv!.id)
  }
  if (typeof req.body?.title === 'string') {
    const title = asString(req.body.title, 80)
    if (title) db.prepare('UPDATE conversations SET title = ? WHERE id = ?').run(title, conv!.id)
  }
  const updated = getOwnConversation(req.user!.id, param(req, 'id'))!
  res.json({ id: updated.id, title: updated.title, model: updated.model, project_id: updated.project_id ?? null, updated_at: updated.updated_at })
})

api.delete('/conversations/:id', requireAuth, (req, res) => {
  const result = db.prepare('DELETE FROM conversations WHERE id = ? AND user_id = ?').run(param(req, 'id'), req.user!.id)
  if (!result.changes) fail(404, 'Conversa não encontrada.')
  res.json({ ok: true })
})

api.get('/conversations/:id/messages', requireAuth, (req, res) => {
  const conv = getOwnConversation(req.user!.id, param(req, 'id'))
  if (!conv) fail(404, 'Conversa não encontrada.')
  const rows = db
    .prepare('SELECT ui_id, role, parts, model FROM messages WHERE conversation_id = ? ORDER BY created_at, rowid')
    .all(conv!.id) as { ui_id: string; role: string; parts: string; model: string | null }[]
  res.json(
    rows.map((row) => ({
      id: row.ui_id,
      role: row.role,
      parts: parseParts(row.parts),
      metadata: { model: row.model ?? null },
    })),
  )
})

/* ---------------------------------- Chat ---------------------------------- */

const estimateTokens = (text: string) => Math.max(1, Math.ceil(text.length / 4))

api.post(
  '/chat',
  requireAuth,
  asyncRoute(async (req, res) => {
    const user = req.user!
    const conversationId = asString(req.body?.id, 64)
    const requestedModel = asString(req.body?.model, 250) || 'eixo:nitro'
    const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : []

    const conv = getOwnConversation(user.id, conversationId)
    if (!conv) fail(404, 'Conversa não encontrada.')

    const uiMessages = rawMessages
      .filter((m: any) => m && (m.role === 'user' || m.role === 'assistant'))
      .map((m: any) => {
        const parts = Array.isArray(m.parts)
          ? m.parts.filter((p: any) => p && p.type === 'text' && typeof p.text === 'string')
          : typeof m.content === 'string'
            ? [{ type: 'text', text: m.content }]
            : []
        return { id: String(m.id ?? newId()), role: m.role as 'user' | 'assistant', parts: parts as { type: string; text?: string }[] }
      })
      .filter((m: { parts: { type: string; text?: string }[] }) => partsText(m.parts).length > 0)

    const lastUser = [...uiMessages].reverse().find((m: { role: string }) => m.role === 'user')
    if (!lastUser) fail(400, 'Envie uma mensagem para continuar.')

    const allEnabled = (db.prepare('SELECT * FROM ai_models WHERE enabled = 1 ORDER BY sort_order, name').all() as Record<string, any>[]).map(
      mapModel,
    )
    // O chat (e o Eixo Nitro) só usa modelos cujo tipo principal é "chat".
    const enabledModels = allEnabled.filter((m) => m.kind === 'chat')
    if (!enabledModels.length) fail(400, 'Nenhum modelo de chat disponível no momento.')

    const history: ChatMessage[] = uiMessages.map((m: { role: 'user' | 'assistant'; parts: { type: string; text?: string }[] }) => ({
      role: m.role,
      content: partsText(m.parts),
    }))

    let model = enabledModels[0]
    if (requestedModel && requestedModel !== 'eixo:nitro') {
      const found = enabledModels.find((m) => m.id === requestedModel)
      if (!found) {
        const other = allEnabled.find((m) => m.id === requestedModel)
        if (other) {
          fail(
            400,
            `Este modelo é de ${modelKindLabel(other.kind).toLowerCase()} e não pode ser usado no chat. Use a aba ${modelKindPlural(other.kind)}.`,
          )
        }
        fail(400, 'Modelo indisponível. Escolha outro modelo no topo da conversa.')
      }
      model = found!
    } else {
      const callable = enabledModels.filter((m) => {
        try {
          resolveChatTarget(m.id)
          return true
        } catch {
          return false
        }
      })
      const pool = callable.length ? callable : enabledModels
      const picked = pickNitroModel(history, pool.map((m) => ({ id: m.id, cost: m.cost })))
      if (picked) model = enabledModels.find((m) => m.id === picked.id) ?? model
    }

    const cost = Math.max(1, Number(model.cost) || 1)
    if (getCredits(user.id) < cost) {
      fail(402, 'Créditos insuficientes. Recarregue na página Meu perfil para continuar.', 'insufficient_credits')
    }

    // Valida o provedor antes de iniciar o stream (erros de configuração viram JSON amigável)
    try {
      resolveChatTarget(model.id)
    } catch (error) {
      if (error instanceof ProviderError) fail(error.status >= 400 && error.status < 500 ? error.status : 400, error.message)
      throw error
    }

    // Prompt de sistema do agente (quando a conversa foi iniciada por um agente)
    let system: string | undefined
    if (conv!.agent_id) {
      const agent = db.prepare('SELECT name, instructions FROM agents WHERE id = ?').get(conv!.agent_id) as
        | { name: string; instructions: string }
        | undefined
      if (agent?.instructions?.trim()) {
        system = `Você é "${agent.name}". Siga as instruções abaixo com atenção:\n\n${agent.instructions.trim()}`
      }
    }

    // Persiste a mensagem do usuário (remove duplicata caso o cliente reenvie o mesmo id)
    db.prepare('DELETE FROM messages WHERE conversation_id = ? AND ui_id = ?').run(conv!.id, lastUser!.id)
    db.prepare(
      `INSERT INTO messages (id, conversation_id, ui_id, role, parts, model, created_at)
       VALUES (?, ?, ?, 'user', ?, ?, ?)`,
    ).run(newId(), conv!.id, lastUser!.id, JSON.stringify([{ type: 'text', text: partsText(lastUser!.parts) }]), model.id, nowIso())

    // Stream no formato UI Message Stream (AI SDK)
    res.status(200)
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('Connection', 'keep-alive')
    res.setHeader('X-Accel-Buffering', 'no')
    res.setHeader('x-vercel-ai-ui-message-stream', 'v1')
    res.flushHeaders?.()

    const send = (payload: unknown) => {
      if (!res.writableEnded) res.write(`data: ${JSON.stringify(payload)}\n\n`)
    }
    const sendDone = () => {
      if (!res.writableEnded) res.write('data: [DONE]\n\n')
    }

    const controller = new AbortController()
    let clientGone = false
    res.on('close', () => {
      if (!res.writableEnded) {
        clientGone = true
        controller.abort()
      }
    })

    const assistantUiId = newId()
    send({ type: 'start', messageId: assistantUiId })
    send({ type: 'start-step' })

    let text = ''
    let reasoning = ''
    let textStarted = false
    let reasoningStarted = false
    let usage: { inputTokens?: number; outputTokens?: number } = {}
    let streamError: string | null = null

    try {
      for await (const chunk of streamChat({ modelId: model.id, system, messages: history, signal: controller.signal })) {
        if (chunk.type === 'text') {
          if (!textStarted) {
            send({ type: 'text-start', id: 'text-1' })
            textStarted = true
          }
          text += chunk.delta
          if (!clientGone) send({ type: 'text-delta', id: 'text-1', delta: chunk.delta })
        } else if (chunk.type === 'reasoning') {
          if (!reasoningStarted) {
            send({ type: 'reasoning-start', id: 'reason-1' })
            reasoningStarted = true
          }
          reasoning += chunk.delta
          if (!clientGone) send({ type: 'reasoning-delta', id: 'reason-1', delta: chunk.delta })
        } else if (chunk.type === 'finish') {
          usage = chunk.usage ?? {}
        }
      }
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') {
        streamError =
          error instanceof ProviderError
            ? error.message
            : 'Não foi possível concluir a resposta. Tente novamente em instantes.'
        console.error('[chat] erro no provedor:', (error as Error)?.message || error)
      }
    }

    if (textStarted && !clientGone) send({ type: 'text-end', id: 'text-1' })
    if (reasoningStarted && !clientGone) send({ type: 'reasoning-end', id: 'reason-1' })
    if (!clientGone) send({ type: 'finish-step' })

    const hasContent = !!(text.trim() || reasoning.trim())
    const now = nowIso()

    if (hasContent) {
      const parts: { type: string; text: string }[] = []
      if (reasoning.trim()) parts.push({ type: 'reasoning', text: reasoning })
      if (text.trim()) parts.push({ type: 'text', text })
      db.prepare(
        `INSERT INTO messages (id, conversation_id, ui_id, role, parts, model, created_at)
         VALUES (?, ?, ?, 'assistant', ?, ?, ?)`,
      ).run(newId(), conv!.id, assistantUiId, JSON.stringify(parts), model.id, now)
      db.prepare('UPDATE conversations SET updated_at = ?, model = ? WHERE id = ?').run(now, model.id, conv!.id)

      const inputText = `${system ?? ''}\n${history.map((m) => m.content).join('\n')}`
      const inputTokens = usage.inputTokens ?? estimateTokens(inputText)
      const outputTokens = usage.outputTokens ?? estimateTokens(text + reasoning)
      const charged = addCreditsSafeSpend({
        userId: user.id,
        credits: cost,
        model: model.id,
        conversationId: conv!.id,
        inputTokens,
        outputTokens,
      })
      if (!charged) {
        // Saldo esgotado durante a geração (corrida): cobra o que der e segue
        console.warn('[chat] saldo insuficiente no momento da cobrança', user.id)
      }

      if (!clientGone) {
        send({
          type: 'finish',
          finishReason: 'stop',
          usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens },
          messageMetadata: { model: model.id },
        })
        sendDone()
        res.end()
      }
    } else {
      if (!clientGone) {
        send({
          type: 'error',
          errorText: streamError || 'O modelo não retornou nenhuma resposta. Tente novamente.',
        })
        sendDone()
        res.end()
      }
    }
  }),
)

function addCreditsSafeSpend(input: {
  userId: string
  credits: number
  model: string
  conversationId: string
  inputTokens: number
  outputTokens: number
}): boolean {
  const current = getCredits(input.userId)
  const charge = Math.min(Math.max(0, input.credits), current)
  if (charge <= 0) {
    db.prepare(
      `INSERT INTO usage_logs (id, user_id, kind, model, conversation_id, input_tokens, output_tokens, credits, created_at)
       VALUES (?, ?, 'chat', ?, ?, ?, ?, 0, ?)`,
    ).run(newId(), input.userId, input.model, input.conversationId, input.inputTokens, input.outputTokens, nowIso())
    return false
  }
  db.prepare('UPDATE profiles SET credits = credits - ?, updated_at = ? WHERE id = ?').run(charge, nowIso(), input.userId)
  const next = getCredits(input.userId)
  const now = nowIso()
  db.prepare(
    `INSERT INTO credit_transactions (id, user_id, amount, balance_after, kind, note, created_at)
     VALUES (?, ?, ?, ?, 'spend', ?, ?)`,
  ).run(newId(), input.userId, -charge, next, 'Uso de chat', now)
  db.prepare(
    `INSERT INTO usage_logs (id, user_id, kind, model, conversation_id, input_tokens, output_tokens, credits, created_at)
     VALUES (?, ?, 'chat', ?, ?, ?, ?, ?, ?)`,
  ).run(newId(), input.userId, input.model, input.conversationId, input.inputTokens, input.outputTokens, charge, now)
  return true
}

/* -------------------------------- Agentes --------------------------------- */

api.get('/agents', requireAuth, (req, res) => {
  const user = req.user!
  const rows = (
    isAdmin(user.id)
      ? db.prepare('SELECT * FROM agents ORDER BY created_at DESC').all()
      : db.prepare('SELECT * FROM agents WHERE is_public = 1 OR user_id = ? ORDER BY created_at DESC').all(user.id)
  ) as Record<string, any>[]
  res.json(rows.map(mapAgent))
})

api.post('/agents', requireAuth, (req, res) => {
  const user = req.user!
  const name = asString(req.body?.name, 80)
  const instructions = asString(req.body?.instructions, 8000)
  if (!name || !instructions) fail(400, 'Preencha o nome e as instruções.')
  const id = newId()
  const now = nowIso()
  const agent = {
    id,
    user_id: user.id,
    name,
    description: asString(req.body?.description, 300),
    category: asString(req.body?.category, 40) || 'Geral',
    instructions,
    model: asString(req.body?.model, 250) || 'eixo:nitro',
    emoji: (typeof req.body?.emoji === 'string' ? req.body.emoji.trim() : '').slice(0, 4) || '🤖',
    is_public: isAdmin(user.id) && !!req.body?.is_public ? 1 : 0,
    created_at: now,
  }
  db.prepare(
    `INSERT INTO agents (id, user_id, name, description, category, instructions, model, emoji, is_public, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    agent.id,
    agent.user_id,
    agent.name,
    agent.description,
    agent.category,
    agent.instructions,
    agent.model,
    agent.emoji,
    agent.is_public,
    agent.created_at,
  )
  res.status(201).json(mapAgent(agent))
})

api.patch('/agents/:id', requireAuth, (req, res) => {
  const user = req.user!
  const existing = db.prepare('SELECT * FROM agents WHERE id = ?').get(param(req, 'id')) as Record<string, any> | undefined
  if (!existing) fail(404, 'Agente não encontrado.')
  if (existing!.user_id !== user.id && !isAdmin(user.id)) fail(403, 'Você não tem permissão para alterar este agente.')
  const name = req.body?.name !== undefined ? asString(req.body.name, 80) : existing!.name
  const instructions = req.body?.instructions !== undefined ? asString(req.body.instructions, 8000) : existing!.instructions
  if (!name || !instructions) fail(400, 'Preencha o nome e as instruções.')
  const isPublic = isAdmin(user.id) ? (req.body?.is_public !== undefined ? (req.body.is_public ? 1 : 0) : existing!.is_public) : existing!.is_public
  const next = {
    name,
    description: req.body?.description !== undefined ? asString(req.body.description, 300) : existing!.description,
    category: req.body?.category !== undefined ? asString(req.body.category, 40) || 'Geral' : existing!.category,
    instructions,
    model: req.body?.model !== undefined ? asString(req.body.model, 250) || 'eixo:nitro' : existing!.model,
    emoji: req.body?.emoji !== undefined ? (typeof req.body.emoji === 'string' ? req.body.emoji.trim() : '').slice(0, 4) || '🤖' : existing!.emoji,
    is_public: isPublic,
  }
  db.prepare(
    `UPDATE agents SET name = ?, description = ?, category = ?, instructions = ?, model = ?, emoji = ?, is_public = ? WHERE id = ?`,
  ).run(next.name, next.description, next.category, next.instructions, next.model, next.emoji, next.is_public, existing!.id)
  res.json(mapAgent({ ...existing, ...next }))
})

api.delete('/agents/:id', requireAuth, (req, res) => {
  const user = req.user!
  const existing = db.prepare('SELECT user_id FROM agents WHERE id = ?').get(param(req, 'id')) as { user_id: string } | undefined
  if (!existing) fail(404, 'Agente não encontrado.')
  if (existing!.user_id !== user.id && !isAdmin(user.id)) fail(403, 'Você não tem permissão para excluir este agente.')
  db.prepare('DELETE FROM agents WHERE id = ?').run(param(req, 'id'))
  res.json({ ok: true })
})

/* --------------------------------- Imagens -------------------------------- */

api.get('/images', requireAuth, (req, res) => {
  const rows = db
    .prepare('SELECT id, prompt, path, created_at FROM images WHERE user_id = ? ORDER BY created_at DESC LIMIT 60')
    .all(req.user!.id) as { id: string; prompt: string; path: string; created_at: string }[]
  res.json(
    rows.map((row) => ({
      id: row.id,
      prompt: row.prompt,
      path: row.path,
      created_at: row.created_at,
      url: `/api/uploads/images/${path.basename(row.path)}`,
    })),
  )
})

api.get('/uploads/images/:file', (req, res) => {
  const file = path.basename(param(req, 'file'))
  const fullPath = path.join(UPLOADS_DIR, file)
  if (!fs.existsSync(fullPath)) {
    res.status(404).end()
    return
  }
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
  res.sendFile(fullPath)
})

api.delete('/images/:id', requireAuth, (req, res) => {
  const row = db.prepare('SELECT id, path FROM images WHERE id = ? AND user_id = ?').get(param(req, 'id'), req.user!.id) as
    | { id: string; path: string }
    | undefined
  if (!row) fail(404, 'Imagem não encontrada.')
  try {
    fs.rmSync(path.join(UPLOADS_DIR, path.basename(row!.path)), { force: true })
  } catch {
    /* ignore */
  }
  db.prepare('DELETE FROM images WHERE id = ?').run(row!.id)
  res.json({ ok: true })
})

api.post(
  '/generate-image',
  requireAuth,
  handleUpload,
  asyncRoute(async (req, res) => {
    const user = req.user!
    const prompt = asString(req.body?.prompt, 2000)
    if (prompt.length < 3) fail(400, 'Descreva a imagem que você quer criar (mínimo de 3 caracteres).')

    const modelId = IMAGE_MODELS.some((m) => m.id === asString(req.body?.model, 120)) ? asString(req.body?.model, 120) : IMAGE_MODELS[0].id
    const size = asString(req.body?.size, 20) || '1024x1024'
    const quality = asString(req.body?.quality, 20) || 'medium'
    const background = asString(req.body?.background, 20) || 'auto'

    const files = (Array.isArray(req.files) ? req.files : []) as Express.Multer.File[]
    const references: ImageReference[] = []
    for (const file of files) {
      const mime = file.mimetype?.toLowerCase() ?? ''
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(mime) || file.size > 10 * 1024 * 1024) {
        fail(400, 'Anexe até 4 imagens PNG, JPG ou WebP, com até 10 MB cada.')
      }
      references.push({ buffer: file.buffer, mimetype: mime, originalname: file.originalname })
    }
    if (references.length > 4) fail(400, 'Anexe até 4 imagens PNG, JPG ou WebP, com até 10 MB cada.')

    const cost = imageCostFor(modelId, getImageCosts())
    if (getCredits(user.id) < cost) {
      fail(402, `Créditos insuficientes para gerar esta imagem (${cost} créditos).`, 'insufficient_credits')
    }

    let generated
    try {
      generated = await generateImage({ prompt, modelId, size, quality, background, references })
    } catch (error) {
      if (error instanceof ProviderError) fail(error.status === 400 ? 400 : 502, error.message)
      throw error
    }

    // Cobrança atômica após a geração bem-sucedida
    const current = getCredits(user.id)
    if (current < cost) fail(402, `Créditos insuficientes para gerar esta imagem (${cost} créditos).`, 'insufficient_credits')
    db.prepare('UPDATE profiles SET credits = credits - ?, updated_at = ? WHERE id = ?').run(cost, nowIso(), user.id)
    const balance = getCredits(user.id)
    const now = nowIso()
    db.prepare(
      `INSERT INTO credit_transactions (id, user_id, amount, balance_after, kind, note, created_at)
       VALUES (?, ?, ?, ?, 'spend', ?, ?)`,
    ).run(newId(), user.id, -cost, balance, `Imagem · ${imageModelName(modelId)}`, now)
    db.prepare(
      `INSERT INTO usage_logs (id, user_id, kind, model, conversation_id, input_tokens, output_tokens, credits, created_at)
       VALUES (?, ?, 'image', ?, NULL, NULL, NULL, ?, ?)`,
    ).run(newId(), user.id, modelId, cost, now)

    const id = newId()
    const filename = `${id}.${generated.ext || extensionFromMime(generated.mime)}`
    fs.writeFileSync(path.join(UPLOADS_DIR, filename), generated.buffer)
    const publicPath = `/api/uploads/images/${filename}`
    db.prepare('INSERT INTO images (id, user_id, prompt, path, created_at) VALUES (?, ?, ?, ?, ?)').run(id, user.id, prompt, publicPath, now)

    res.status(201).json({
      image: { id, prompt, path: publicPath, created_at: now, url: publicPath },
      credits: balance,
      cost,
    })
  }),
)

/* --------------------------------- Vídeos --------------------------------- */

api.get('/videos', requireAuth, (req, res) => {
  expireStaleVideos(req.user!.id)
  const rows = db
    .prepare('SELECT * FROM videos WHERE user_id = ? ORDER BY created_at DESC LIMIT 60')
    .all(req.user!.id) as Record<string, any>[]
  res.json(rows.map(mapVideo))
})

api.get('/uploads/videos/:file', (req, res) => {
  const file = path.basename(param(req, 'file'))
  const fullPath = path.join(VIDEOS_DIR, file)
  if (!fs.existsSync(fullPath)) {
    res.status(404).end()
    return
  }
  // res.sendFile aceita Range (necessário para avançar/voltar no player de vídeo)
  res.setHeader('Cache-Control', 'public, max-age=3600')
  res.sendFile(fullPath)
})

api.delete('/videos/:id', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM videos WHERE id = ? AND user_id = ?').get(param(req, 'id'), req.user!.id) as
    | Record<string, any>
    | undefined
  if (!row) fail(404, 'Vídeo não encontrado.')
  if (row!.status === 'processing') fail(400, 'Este vídeo ainda está sendo gerado. Aguarde para excluí-lo.')
  if (row!.path) {
    try {
      fs.rmSync(path.join(VIDEOS_DIR, path.basename(String(row!.path))), { force: true })
    } catch {
      /* ignore */
    }
  }
  db.prepare('DELETE FROM videos WHERE id = ?').run(row!.id)
  res.json({ ok: true })
})

api.post(
  '/generate-video',
  requireAuth,
  asyncRoute(async (req, res) => {
    const user = req.user!
    const prompt = asString(req.body?.prompt, 2000)
    if (prompt.length < 3) fail(400, 'Descreva o vídeo que você quer criar (mínimo de 3 caracteres).')

    const requestedModel = asString(req.body?.model, 120)
    const option = VIDEO_MODELS.find((m) => m.id === requestedModel) ?? VIDEO_MODELS[0]

    const rawDuration = req.body?.duration === undefined || req.body?.duration === '' || req.body?.duration === null ? null : Number(req.body.duration)
    const duration = rawDuration === null ? (option.durations.includes(5) ? 5 : option.durations[0]) : rawDuration
    if (!Number.isFinite(duration) || !option.durations.includes(duration)) {
      fail(400, `Duração inválida para ${option.name}. Escolha entre ${option.durations.join(', ')} segundos.`)
    }

    const rawResolution = asString(req.body?.resolution, 20)
    const resolution = rawResolution || option.resolutions[0]
    if (!option.resolutions.includes(resolution)) {
      fail(400, `Resolução inválida para ${option.name}. Escolha entre ${option.resolutions.join(', ')}.`)
    }

    const rawAspect = asString(req.body?.aspect_ratio, 10)
    const aspectRatio = rawAspect || option.aspectRatios[0]
    if (!option.aspectRatios.includes(aspectRatio)) {
      fail(400, `Proporção inválida para ${option.name}. Escolha entre ${option.aspectRatios.join(', ')}.`)
    }

    const cost = videoCostFor(option.id, duration, getVideoCosts())
    if (getCredits(user.id) < cost) {
      fail(402, `Créditos insuficientes para gerar este vídeo (${cost} créditos).`, 'insufficient_credits')
    }

    // Valida o provedor antes de cobrar (erros de configuração não consomem créditos)
    try {
      assertVideoProviderReady(option.id)
    } catch (error) {
      if (error instanceof ProviderError) fail(error.status >= 400 && error.status < 500 ? error.status : 400, error.message)
      throw error
    }

    const id = newId()
    const now = nowIso()
    // Cobra no aceite do pedido; se a geração falhar, os créditos são devolvidos automaticamente.
    db.prepare('UPDATE profiles SET credits = credits - ?, updated_at = ? WHERE id = ?').run(cost, now, user.id)
    const balance = getCredits(user.id)
    db.prepare(
      `INSERT INTO credit_transactions (id, user_id, amount, balance_after, kind, note, created_at)
       VALUES (?, ?, ?, ?, 'spend', ?, ?)`,
    ).run(newId(), user.id, -cost, balance, `Vídeo · ${videoModelName(option.id)} (${duration}s)`, now)
    db.prepare(
      `INSERT INTO videos (id, user_id, prompt, model, duration, resolution, aspect_ratio, status, error, path, provider_job_id, cost, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'processing', NULL, NULL, NULL, ?, ?, ?)`,
    ).run(id, user.id, prompt, option.id, duration, resolution, aspectRatio, cost, now, now)

    const row = db.prepare('SELECT * FROM videos WHERE id = ?').get(id)
    res.status(202).json({ video: mapVideo(row), credits: balance, cost })

    // Geração assíncrona: o frontend acompanha pela lista de vídeos (status "processing" → "completed"/"failed").
    void runVideoJob(id)
  }),
)

/* ------------------------------ Faturas / Pix ----------------------------- */

api.get('/invoices/mine', requireAuth, (req, res) => {
  const rows = db
    .prepare('SELECT * FROM invoices WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
    .all(req.user!.id) as Record<string, any>[]
  res.json(rows.map(mapInvoice))
})

api.post('/invoices/pix', requireAuth, (req, res) => {
  const user = req.user!
  const credits = Number.parseInt(String(req.body?.credits ?? ''), 10)
  if (!Number.isFinite(credits) || credits < PIX_MIN_CREDITS || credits > PIX_MAX_CREDITS) {
    fail(400, 'Escolha entre 100 e 1.000.000 créditos.', 'invalid_credits')
  }
  const pending = Number(
    (db.prepare(`SELECT COUNT(*) AS n FROM invoices WHERE user_id = ? AND status = 'pending'`).get(user.id) as { n: number }).n,
  )
  if (pending >= PIX_MAX_PENDING) {
    fail(400, 'Você já tem 3 recargas aguardando confirmação.', 'too_many_pending')
  }
  const pix = getPixSettings()
  if (!pix.key) fail(400, 'A chave Pix ainda não foi configurada pelo administrador.', 'pix_not_configured')

  const amount = Math.round((credits * pix.pricePer1000) / 1000) / 100
  const note = asString(req.body?.note, 150) || null
  const id = newId()
  const number = getNextInvoiceNumber()
  const now = nowIso()
  const dueDate = dateOnlyPlusDays(3)
  db.prepare(
    `INSERT INTO invoices (id, number, user_id, credits, amount, currency, status, due_date, note, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, 'BRL', 'pending', ?, ?, ?, ?)`,
  ).run(id, number, user.id, credits, amount, dueDate, note, user.id, now)
  const invoice = mapInvoice(db.prepare('SELECT * FROM invoices WHERE id = ?').get(id))
  res.status(201).json({ number, invoice })
})

/* ---------------------------------- Admin --------------------------------- */

const admin = Router()
admin.use(requireAuth, requireAdmin)

/* ---- Usuários ---- */

function adminUserRow(id: string) {
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.created_at, u.last_sign_in_at, p.display_name, p.credits,
              (SELECT COUNT(*) FROM conversations c WHERE c.user_id = u.id) AS conversation_count,
              EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'admin') AS is_admin
       FROM users u LEFT JOIN profiles p ON p.id = u.id WHERE u.id = ?`,
    )
    .get(id) as Record<string, any> | undefined
  if (!row) return null
  return {
    id: row.id as string,
    email: row.email as string,
    display_name: (row.display_name ?? null) as string | null,
    credits: Number(row.credits ?? 0),
    conversation_count: Number(row.conversation_count ?? 0),
    is_admin: !!row.is_admin,
    created_at: row.created_at as string,
    last_sign_in_at: (row.last_sign_in_at ?? null) as string | null,
  }
}

admin.get('/users', (_req, res) => {
  const rows = db.prepare('SELECT id FROM users ORDER BY created_at ASC').all() as { id: string }[]
  res.json(rows.map((r) => adminUserRow(r.id)).filter(Boolean))
})

admin.post('/users', (req, res) => {
  const email = normalizeEmail(asString(req.body?.email, 200))
  const password = typeof req.body?.password === 'string' ? req.body.password : ''
  const name = asString(req.body?.name, 120)
  const credits = Number.parseInt(String(req.body?.credits ?? '0'), 10)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Informe um e-mail válido.')
  if (password.length < 8) fail(400, 'A senha deve ter pelo menos 8 caracteres.')
  if (!Number.isFinite(credits) || credits < 0) fail(400, 'Créditos inválidos.')
  if (findUserByEmail(email)) fail(400, 'Este e-mail já está cadastrado.')
  const user = createUser({ email, password, name, credits, confirmed: true })
  res.status(201).json(adminUserRow(user.id))
})

admin.patch('/users/:id', (req, res) => {
  const target = getAuthUserById(param(req, 'id'))
  if (!target) fail(404, 'Usuário não encontrado.')
  if (req.body && 'name' in req.body) {
    const name = asString(req.body.name, 120)
    db.prepare('UPDATE profiles SET display_name = ?, updated_at = ? WHERE id = ?').run(name || null, nowIso(), target!.id)
  }
  if (req.body && 'credits' in req.body) {
    const credits = Number.parseInt(String(req.body.credits), 10)
    if (!Number.isFinite(credits) || credits < 0) fail(400, 'Valor inválido.')
    setCredits(target!.id, credits)
  }
  if (req.body && typeof req.body.make_admin === 'boolean') {
    if (!req.body.make_admin && target!.id === req.user!.id) {
      fail(400, 'Você não pode remover seu próprio acesso.', 'cannot_remove_own_admin')
    }
    if (req.body.make_admin) db.prepare(`INSERT OR IGNORE INTO user_roles (user_id, role) VALUES (?, 'admin')`).run(target!.id)
    else db.prepare(`DELETE FROM user_roles WHERE user_id = ? AND role = 'admin'`).run(target!.id)
  }
  res.json(adminUserRow(target!.id))
})

admin.delete('/users/:id', (req, res) => {
  if (param(req, 'id') === req.user!.id) fail(400, 'Você não pode excluir sua própria conta.')
  const target = getAuthUserById(param(req, 'id'))
  if (!target) fail(404, 'Usuário não encontrado.')
  deleteUserCascade(target!.id)
  res.json({ ok: true })
})

admin.get('/users/:id/conversations', (req, res) => {
  const rows = db
    .prepare('SELECT id, title, model, updated_at FROM conversations WHERE user_id = ? ORDER BY updated_at DESC')
    .all(param(req, 'id')) as Record<string, any>[]
  res.json(rows)
})

admin.get('/conversations/:id/messages', (req, res) => {
  const rows = db
    .prepare('SELECT id, role, parts, model, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at, rowid')
    .all(param(req, 'id')) as { id: string; role: string; parts: string; model: string | null; created_at: string }[]
  res.json(
    rows.map((row) => ({ id: row.id, role: row.role, parts: parseParts(row.parts), model: row.model, created_at: row.created_at })),
  )
})

admin.delete('/conversations/:id', (req, res) => {
  db.prepare('DELETE FROM conversations WHERE id = ?').run(param(req, 'id'))
  res.json({ ok: true })
})

/* ---- Consumo ---- */

function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10)
}

admin.get('/usage', (req, res) => {
  const daysParam = typeof req.query.days === 'string' ? req.query.days : '30'
  const days = daysParam === 'all' ? null : Math.max(1, Math.min(3650, Number.parseInt(daysParam, 10) || 30))
  const cutoff = days ? new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString() : null
  const where = cutoff ? 'WHERE l.created_at >= ?' : ''
  const params = cutoff ? [cutoff] : []

  const totals = db
    .prepare(`SELECT COUNT(*) AS requests FROM usage_logs l ${where}`)
    .get(...params) as { requests: number }
  const uncounted = db
    .prepare(`SELECT COUNT(*) AS n FROM usage_logs l ${where ? `${where} AND` : 'WHERE'} l.input_tokens IS NULL`)
    .get(...params) as { n: number }
  const tracking = db.prepare('SELECT MIN(created_at) AS since FROM usage_logs WHERE input_tokens IS NOT NULL').get() as {
    since: string | null
  }

  const users = db
    .prepare(
      `SELECT u.id AS user_id, u.email AS email, p.display_name AS display_name,
              COUNT(*) AS requests,
              COALESCE(SUM(l.input_tokens), 0) AS input_tokens,
              COALESCE(SUM(l.output_tokens), 0) AS output_tokens,
              COALESCE(SUM(l.credits), 0) AS credits,
              p.credits AS balance
       FROM usage_logs l
       JOIN users u ON u.id = l.user_id
       LEFT JOIN profiles p ON p.id = u.id
       ${where}
       GROUP BY u.id
       ORDER BY credits DESC, requests DESC`,
    )
    .all(...params) as Record<string, any>[]

  const models = db
    .prepare(
      `SELECT l.kind AS kind, l.model AS model, COUNT(*) AS requests,
              COALESCE(SUM(l.input_tokens), 0) AS input_tokens,
              COALESCE(SUM(l.output_tokens), 0) AS output_tokens,
              COALESCE(SUM(l.credits), 0) AS credits
       FROM usage_logs l ${where}
       GROUP BY l.kind, l.model
       ORDER BY credits DESC, requests DESC`,
    )
    .all(...params) as Record<string, any>[]

  const dayRows = db
    .prepare(
      `SELECT substr(l.created_at, 1, 10) AS day,
              COALESCE(SUM(l.input_tokens), 0) AS input_tokens,
              COALESCE(SUM(l.output_tokens), 0) AS output_tokens
       FROM usage_logs l ${where}
       GROUP BY substr(l.created_at, 1, 10)
       ORDER BY day`,
    )
    .all(...params) as { day: string; input_tokens: number; output_tokens: number }[]

  // Série diária contínua (inclui dias sem uso) para o gráfico
  const today = new Date()
  const dayMap = new Map(dayRows.map((d) => [d.day, d]))
  let start: Date
  if (cutoff) start = new Date(cutoff)
  else if (dayRows.length) start = new Date(`${dayRows[0].day}T00:00:00.000Z`)
  else start = new Date(today.getTime() - 29 * 24 * 60 * 60 * 1000)
  start = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()))
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()))
  let series: { day: string; input_tokens: number; output_tokens: number }[]
  if (end.getTime() - start.getTime() > 400 * 24 * 60 * 60 * 1000) {
    // período muito longo: usa apenas os dias com dados
    series = dayRows.map((d) => ({ day: d.day, input_tokens: Number(d.input_tokens), output_tokens: Number(d.output_tokens) }))
  } else {
    series = []
    for (let cursor = new Date(start); cursor.getTime() <= end.getTime(); cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000)) {
      const key = utcDay(cursor)
      const found = dayMap.get(key)
      series.push({
        day: key,
        input_tokens: Number(found?.input_tokens ?? 0),
        output_tokens: Number(found?.output_tokens ?? 0),
      })
    }
  }

  res.json({
    tracking_since: tracking.since ?? null,
    uncounted: Number(uncounted.n),
    requests: Number(totals.requests),
    days: series,
    users: users.map((u) => ({
      user_id: u.user_id,
      email: u.email ?? null,
      display_name: u.display_name ?? null,
      requests: Number(u.requests),
      input_tokens: Number(u.input_tokens),
      output_tokens: Number(u.output_tokens),
      credits: Number(u.credits),
      balance: u.balance === null || u.balance === undefined ? null : Number(u.balance),
    })),
    models: models.map((m) => ({
      kind: m.kind,
      model: m.model,
      requests: Number(m.requests),
      input_tokens: Number(m.input_tokens),
      output_tokens: Number(m.output_tokens),
      credits: Number(m.credits),
    })),
  })
})

/* ---- Faturas ---- */

admin.get('/invoices', (_req, res) => {
  const rows = db.prepare('SELECT * FROM invoices ORDER BY created_at DESC').all() as Record<string, any>[]
  res.json(rows.map(mapInvoice))
})

admin.post('/invoices', (req, res) => {
  const userId = asString(req.body?.user_id, 64)
  const credits = Number.parseInt(String(req.body?.credits ?? ''), 10)
  const amount = Number.parseFloat(String(req.body?.amount ?? '').replace(',', '.'))
  const dueDateRaw = asString(req.body?.due_date, 10)
  const note = asString(req.body?.note, 200) || null
  if (!userId || !Number.isFinite(credits) || credits <= 0 || !Number.isFinite(amount) || amount < 0) {
    fail(400, 'Preencha cliente, créditos e valor.')
  }
  const target = getAuthUserById(userId)
  if (!target) fail(404, 'Cliente não encontrado.')
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(dueDateRaw) ? dueDateRaw : null
  const id = newId()
  const number = getNextInvoiceNumber()
  db.prepare(
    `INSERT INTO invoices (id, number, user_id, credits, amount, currency, status, due_date, note, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, 'BRL', 'pending', ?, ?, ?, ?)`,
  ).run(id, number, userId, credits, amount, dueDate, note, req.user!.id, nowIso())
  res.status(201).json(mapInvoice(db.prepare('SELECT * FROM invoices WHERE id = ?').get(id)))
})

admin.post('/invoices/:id/pay', (req, res) => {
  const row = db.prepare('SELECT * FROM invoices WHERE id = ?').get(param(req, 'id')) as Record<string, any> | undefined
  if (!row) fail(404, 'Fatura não encontrada.')
  if (row!.status === 'paid') fail(400, 'Esta fatura já foi paga.')
  if (row!.status === 'cancelled') fail(400, 'Esta fatura foi cancelada.')
  const now = nowIso()
  db.prepare(`UPDATE invoices SET status = 'paid', paid_at = ? WHERE id = ?`).run(now, row!.id)
  addCredits(row!.user_id, Number(row!.credits), 'recharge', `Fatura #${row!.number}`)
  res.json({ ok: true, invoice: mapInvoice(db.prepare('SELECT * FROM invoices WHERE id = ?').get(row!.id)) })
})

admin.patch('/invoices/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM invoices WHERE id = ?').get(param(req, 'id')) as Record<string, any> | undefined
  if (!row) fail(404, 'Fatura não encontrada.')
  const status = asString(req.body?.status, 20)
  if (status !== 'cancelled') fail(400, 'Status inválido.')
  if (row!.status !== 'pending') fail(400, 'Só é possível cancelar faturas pendentes.')
  db.prepare(`UPDATE invoices SET status = 'cancelled' WHERE id = ?`).run(row!.id)
  res.json({ ok: true, invoice: mapInvoice(db.prepare('SELECT * FROM invoices WHERE id = ?').get(row!.id)) })
})

/* ---- Créditos do usuário ---- */

admin.get('/credits/:userId', (req, res) => {
  const rows = db
    .prepare('SELECT id, amount, balance_after, kind, note, created_at FROM credit_transactions WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 500')
    .all(param(req, 'userId')) as Record<string, any>[]
  res.json(rows.map((row) => ({ ...row, amount: Number(row.amount), balance_after: Number(row.balance_after) })))
})

admin.post('/credits/:userId/add', (req, res) => {
  const target = getAuthUserById(param(req, 'userId'))
  if (!target) fail(404, 'Usuário não encontrado.')
  const amount = Number.parseInt(String(req.body?.amount ?? ''), 10)
  if (!Number.isFinite(amount) || amount <= 0) fail(400, 'Informe uma quantidade válida.')
  const note = asString(req.body?.note, 200) || 'Recarga manual'
  const balance = addCredits(target!.id, amount, 'recharge', note)
  res.json({ ok: true, credits: balance })
})

/* ---- Modelos de chat ---- */

admin.get('/models', (_req, res) => {
  const rows = db.prepare('SELECT * FROM ai_models ORDER BY sort_order, name').all() as Record<string, any>[]
  res.json(rows.map(mapModel))
})

admin.post('/models', (req, res) => {
  const id = asString(req.body?.id, 250)
  const name = asString(req.body?.name, 120)
  const provider = asString(req.body?.provider, 64)
  const description = asString(req.body?.description, 300)
  const cost = Number.parseInt(String(req.body?.cost ?? ''), 10)
  if (!id) fail(400, 'Informe o código do modelo.')
  if (id.length > 250) fail(400, 'O código do modelo é longo demais.')
  if (!id.includes('/')) fail(400, `O código deve começar com "${provider || 'provedor'}/".`)
  if (!name) fail(400, 'Informe um nome.')
  if (!Number.isFinite(cost) || cost < 1 || cost > 1000) fail(400, 'Custo deve ficar entre 1 e 1000.')
  const providerExists = listProvidersForAdmin().some((p) => p.id === provider)
  if (!provider || !providerExists) fail(400, 'Fornecedor não cadastrado. Cadastre-o primeiro em Admin > Provedores.')
  if (!id.startsWith(`${provider}/`)) fail(400, `O código deve começar com "${provider}/".`)
  if (id.slice(provider.length + 1).trim().length === 0) fail(400, 'Informe o código do modelo.')
  const existing = db.prepare('SELECT id FROM ai_models WHERE id = ?').get(id)
  if (existing) fail(409, 'Esse modelo já existe.', 'model_exists')
  const maxOrder = Number((db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS n FROM ai_models').get() as { n: number }).n)
  const sortOrder = req.body?.sort_order !== undefined && Number.isFinite(Number(req.body.sort_order)) ? Number(req.body.sort_order) : maxOrder + 1
  // Tipo principal: usa o informado (ex.: detectado pelo provedor) ou identifica automaticamente pelo código/nome.
  const requestedKind = asString(req.body?.kind, 10)
  const kind: ModelKind = isModelKind(requestedKind) ? requestedKind : classifyModelKind({ id, name })
  db.prepare(
    'INSERT INTO ai_models (id, name, provider, description, cost, enabled, sort_order, kind) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
  ).run(id, name, provider, description, cost, sortOrder, kind)
  res.status(201).json(mapModel(db.prepare('SELECT * FROM ai_models WHERE id = ?').get(id)))
})

admin.post(
  '/models/test',
  asyncRoute(async (req, res) => {
    const id = asString(req.body?.id, 250)
    const row = db.prepare('SELECT * FROM ai_models WHERE id = ?').get(id) as Record<string, any> | undefined
    if (!row) fail(404, 'Modelo não encontrado.')
    const rowKind: ModelKind = isModelKind(row!.kind) ? row!.kind : 'chat'
    if (rowKind !== 'chat') {
      fail(
        400,
        `"${row!.name}" é um modelo de ${modelKindLabel(rowKind).toLowerCase()} e não responde no chat. Para testá-lo, gere um ${rowKind === 'image' ? 'imagem na aba Imagens' : 'vídeo na aba Vídeos'}.`,
      )
    }
    let reply = ''
    try {
      for await (const chunk of streamChat({
        modelId: row!.id,
        messages: [{ role: 'user', content: 'Responda apenas com a palavra "ok".' }],
      })) {
        if (chunk.type === 'text') reply += chunk.delta
        if (reply.length > 200) break
      }
    } catch (error) {
      if (error instanceof ProviderError) fail(400, error.message)
      throw error
    }
    res.json({ ok: true, reply: reply.trim().slice(0, 120) })
  }),
)

admin.patch('/models/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM ai_models WHERE id = ?').get(param(req, 'id')) as Record<string, any> | undefined
  if (!row) fail(404, 'Modelo não encontrado.')
  const name = req.body?.name !== undefined ? asString(req.body.name, 120) : row!.name
  const description = req.body?.description !== undefined ? asString(req.body.description, 300) : row!.description
  const cost = req.body?.cost !== undefined ? Number.parseInt(String(req.body.cost), 10) : Number(row!.cost)
  const sortOrder = req.body?.sort_order !== undefined ? Number(req.body.sort_order) || 0 : Number(row!.sort_order)
  const enabled = req.body?.enabled !== undefined ? (req.body.enabled ? 1 : 0) : row!.enabled
  const currentKind: ModelKind = isModelKind(row!.kind) ? row!.kind : 'chat'
  if (req.body?.kind !== undefined && !isModelKind(req.body.kind)) fail(400, 'Tipo de modelo inválido. Use chat, image ou video.')
  const kind: ModelKind = req.body?.kind !== undefined ? (req.body.kind as ModelKind) : currentKind
  if (!name) fail(400, 'Informe um nome.')
  if (!Number.isFinite(cost) || cost < 1 || cost > 1000) fail(400, 'Custo deve ficar entre 1 e 1000.')
  db.prepare('UPDATE ai_models SET name = ?, description = ?, cost = ?, sort_order = ?, enabled = ?, kind = ? WHERE id = ?').run(
    name,
    description,
    cost,
    sortOrder,
    enabled,
    kind,
    row!.id,
  )
  res.json(mapModel(db.prepare('SELECT * FROM ai_models WHERE id = ?').get(row!.id)))
})

admin.delete('/models/:id', (req, res) => {
  const result = db.prepare('DELETE FROM ai_models WHERE id = ?').run(param(req, 'id'))
  if (!result.changes) fail(404, 'Modelo não encontrado.')
  res.json({ ok: true })
})

/* ---- Provedores (qualquer LLM de qualquer fornecedor) ---- */

admin.get('/providers', (_req, res) => {
  res.json({
    providers: listProvidersForAdmin(),
    styles: API_STYLES.map(({ id, label }) => ({ id, label })),
  })
})

function validateProviderBody(req: Request, forcedId?: string) {
  const rawName = asString(req.body?.name, 80)
  const rawId = forcedId ?? asString(req.body?.id, 64)
  const id = slugifyProvider(rawId || rawName)
  if (!id || id.length < 2 || id.length > 32 || !/^[a-z0-9][a-z0-9_-]*$/.test(id)) {
    fail(400, 'Informe um identificador válido (letras minúsculas, números, hífen ou sublinhado; 2 a 32 caracteres).')
  }
  const name = rawName || id
  if (name.length > 80) fail(400, 'Nome do provedor é longo demais.')
  const apiStyle = asString(req.body?.api_style, 20) || 'openai'
  if (!['openai', 'anthropic', 'google'].includes(apiStyle)) fail(400, 'Estilo de API inválido.')
  const baseUrl = asString(req.body?.base_url, 300).replace(/\/+$/, '')
  if (!/^https?:\/\/[^\s]+$/i.test(baseUrl)) fail(400, 'Informe uma URL base válida (começando com http:// ou https://).')
  const apiKey = typeof req.body?.api_key === 'string' ? req.body.api_key : undefined
  const clearKey = req.body?.clear_key === true
  const enabled = req.body?.enabled === undefined ? undefined : !!req.body.enabled
  return { id, name, apiStyle: apiStyle as ApiStyle, baseUrl, apiKey, clearKey, enabled }
}

function publicProvider(id: string) {
  const found = listProvidersForAdmin().find((p) => p.id === id)
  if (!found) fail(404, 'Provedor não encontrado.')
  return found
}

admin.post('/providers', (req, res) => {
  const body = validateProviderBody(req)
  upsertProvider({
    id: body.id,
    name: body.name,
    api_style: body.apiStyle,
    base_url: body.baseUrl,
    api_key: body.apiKey,
    clear_key: body.clearKey,
    enabled: body.enabled,
  })
  res.status(201).json({ provider: publicProvider(body.id) })
})

admin.patch('/providers/:id', (req, res) => {
  const existing = listProvidersForAdmin().find((p) => p.id === param(req, 'id'))
  if (!existing) fail(404, 'Provedor não encontrado.')
  const body = validateProviderBody(req, existing!.id)
  upsertProvider({
    id: body.id,
    name: body.name,
    api_style: body.apiStyle,
    base_url: body.baseUrl,
    api_key: body.apiKey,
    clear_key: body.clearKey,
    enabled: body.enabled ?? existing!.enabled,
  })
  res.json({ provider: publicProvider(body.id) })
})

admin.delete('/providers/:id', (req, res) => {
  const existing = listProvidersForAdmin().find((p) => p.id === param(req, 'id'))
  if (!existing) fail(404, 'Provedor não encontrado.')
  if (existing!.builtin) fail(400, 'Provedores nativos não podem ser excluídos. Você pode desativá-los ou limpar a chave.')
  const inUse = db.prepare('SELECT COUNT(*) AS n FROM ai_models WHERE provider = ?').get(existing!.id) as { n: number }
  if (Number(inUse.n) > 0) {
    fail(400, `Existem ${inUse.n} modelo(s) usando este provedor. Exclua-os antes de remover o provedor.`)
  }
  deleteProvider(existing!.id)
  res.json({ ok: true })
})

admin.get(
  '/providers/:id/models',
  asyncRoute(async (req, res) => {
    const provider = listProvidersForAdmin().find((p) => p.id === param(req, 'id'))
    if (!provider) fail(404, 'Provedor não encontrado.')
    try {
      const models = await listProviderModels(param(req, 'id'))
      res.json({ models })
    } catch (error) {
      if (error instanceof ProviderError) fail(400, error.message)
      throw error
    }
  }),
)

admin.post(
  '/providers/:id/test',
  asyncRoute(async (req, res) => {
    const provider = listProvidersForAdmin().find((p) => p.id === param(req, 'id'))
    if (!provider) fail(404, 'Provedor não encontrado.')
    try {
      const result = await testProviderConnection(param(req, 'id'))
      const kinds = { chat: 0, image: 0, video: 0 }
      for (const model of result.models) kinds[model.kind] += 1
      res.json({ ok: true, count: result.count, sample: result.sample, kinds })
    } catch (error) {
      if (error instanceof ProviderError) fail(400, error.message)
      throw error
    }
  }),
)

/* ---- Preços dos vídeos (créditos por segundo) ---- */

admin.put('/video-costs', (req, res) => {
  const modelId = asString(req.body?.modelId, 160)
  const cost = Number.parseInt(String(req.body?.cost ?? ''), 10)
  if (!VIDEO_MODELS.some((m) => m.id === modelId)) fail(404, 'Modelo de vídeo não encontrado.')
  if (!Number.isFinite(cost) || cost < 1 || cost > 100_000) fail(400, 'Use um valor entre 1 e 100000.')
  setSetting(videoCostKey(modelId), { int: cost })
  res.json({ ok: true, costs: getVideoCosts() })
})

/* ---- Preços das imagens ---- */

admin.put('/image-costs', (req, res) => {
  const modelId = asString(req.body?.modelId, 120)
  const cost = Number.parseInt(String(req.body?.cost ?? ''), 10)
  if (!IMAGE_MODELS.some((m) => m.id === modelId)) fail(404, 'Modelo de imagem não encontrado.')
  if (!Number.isFinite(cost) || cost < 1 || cost > 1000) fail(400, 'Use um valor entre 1 e 1000.')
  setSetting(imageCostKey(modelId), { int: cost })
  res.json({ ok: true, costs: getImageCosts() })
})

/* ---- Chave Pix ---- */

admin.put('/pix', (req, res) => {
  const type = asString(req.body?.type, 20)
  const key = asString(req.body?.key, 200)
  const holder = asString(req.body?.holder, 100)
  const priceCents = Number.parseInt(String(req.body?.priceCents ?? ''), 10)
  const validation = validatePixKey(type, key)
  if (!validation.ok) fail(400, validation.error)
  if (holder.length < 3) fail(400, 'Informe o nome do favorecido (quem recebe o Pix).')
  if (!Number.isFinite(priceCents) || priceCents < 1 || priceCents > 1_000_000) fail(400, 'Preço de 1.000 créditos inválido.')
  setSetting('pix_key', { text: validation.value })
  setSetting('pix_key_type', { text: type })
  setSetting('pix_holder', { text: holder })
  setSetting('credit_price_cents_per_1000', { int: priceCents })
  res.json({ ok: true, settings: getPixSettings() })
})

admin.delete('/pix', (_req, res) => {
  setSetting('pix_key', { text: '' })
  setSetting('pix_key_type', { text: '' })
  res.json({ ok: true, settings: getPixSettings() })
})

api.use('/admin', admin)

/* ----------------------------- Erros da API ------------------------------- */

api.use((_req, res) => {
  res.status(404).json({ error: 'Rota não encontrada.' })
})

api.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) {
    if (!res.writableEnded) res.end()
    return
  }
  if (error instanceof HttpError) {
    res.status(error.status).json(errorPayload(error.status, error.message, error.code))
    return
  }
  const err = error as { type?: string; status?: number; message?: string }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Requisição inválida.' })
    return
  }
  console.error('[api] erro inesperado:', error)
  res.status(500).json({ error: 'Erro interno do servidor. Tente novamente.' })
})

/* --------------------------- Exports auxiliares --------------------------- */

export { getUserFromRequest, hashPassword, getSetting, avatarData }
