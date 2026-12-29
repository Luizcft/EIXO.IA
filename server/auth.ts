import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { NextFunction, Request, Response } from 'express'
import { DATA_DIR, UPLOADS_DIR, db, newId, nowIso } from './db'

/* -------------------------------------------------------------------------- */
/*                              Segredo / tokens                              */
/* -------------------------------------------------------------------------- */

const AUTH_SECRET = (() => {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET
  const file = path.join(DATA_DIR, '.secret')
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim()
  const secret = crypto.randomBytes(48).toString('hex')
  fs.writeFileSync(file, secret)
  return secret
})()

const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30 // 30 dias

const b64url = (input: string | Buffer) => Buffer.from(input).toString('base64url')

function hmac(data: string): string {
  return crypto.createHmac('sha256', AUTH_SECRET).update(data).digest('base64url')
}

export function signToken(userId: string, ttlSeconds = TOKEN_TTL_SECONDS): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const now = Math.floor(Date.now() / 1000)
  const payload = b64url(JSON.stringify({ sub: userId, iat: now, exp: now + ttlSeconds }))
  return `${header}.${payload}.${hmac(`${header}.${payload}`)}`
}

export function verifyToken(token: string | null | undefined): string | null {
  if (!token) return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [header, payload, signature] = parts
  const expected = hmac(`${header}.${payload}`)
  const a = Buffer.from(signature)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { sub?: string; exp?: number }
    if (!data.sub || !data.exp || data.exp < Math.floor(Date.now() / 1000)) return null
    return data.sub
  } catch {
    return null
  }
}

/* -------------------------------------------------------------------------- */
/*                                  Senhas                                    */
/* -------------------------------------------------------------------------- */

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(password, salt, 64).toString('hex')
  return `scrypt$${salt}$${hash}`
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored) return false
  const [scheme, salt, hash] = stored.split('$')
  if (scheme !== 'scrypt' || !salt || !hash) return false
  const candidate = crypto.scryptSync(password, salt, 64)
  const expected = Buffer.from(hash, 'hex')
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected)
}

/* -------------------------------------------------------------------------- */
/*                                   Tipos                                    */
/* -------------------------------------------------------------------------- */

export interface AuthUser {
  id: string
  email: string
  created_at: string
  display_name: string | null
  credits: number
  is_admin: boolean
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser
    }
  }
}

/* -------------------------------------------------------------------------- */
/*                              Consultas / perfil                            */
/* -------------------------------------------------------------------------- */

export function getAuthUserById(userId: string): AuthUser | null {
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.created_at, p.display_name, p.credits
       FROM users u LEFT JOIN profiles p ON p.id = u.id WHERE u.id = ?`,
    )
    .get(userId) as
    | { id: string; email: string; created_at: string; display_name: string | null; credits: number | null }
    | undefined
  if (!row) return null
  const isAdmin = !!db.prepare(`SELECT 1 AS ok FROM user_roles WHERE user_id = ? AND role = 'admin'`).get(userId)
  return {
    id: row.id,
    email: row.email,
    created_at: row.created_at,
    display_name: row.display_name ?? null,
    credits: Number(row.credits ?? 0),
    is_admin: isAdmin,
  }
}

export function isAdmin(userId: string): boolean {
  return !!db.prepare(`SELECT 1 AS ok FROM user_roles WHERE user_id = ? AND role = 'admin'`).get(userId)
}

export function getUserFromRequest(req: Request): AuthUser | null {
  const header = req.headers.authorization
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null
  const userId = verifyToken(token)
  return userId ? getAuthUserById(userId) : null
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const user = getUserFromRequest(req)
  if (!user) {
    res.status(401).json({ error: 'Faça login para continuar.' })
    return
  }
  req.user = user
  next()
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user?.is_admin) {
    res.status(403).json({ error: 'Acesso restrito a administradores.' })
    return
  }
  next()
}

/* -------------------------------------------------------------------------- */
/*                                  Usuários                                  */
/* -------------------------------------------------------------------------- */

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function findUserByEmail(email: string) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(normalizeEmail(email)) as
    | {
        id: string
        email: string
        password_hash: string | null
        email_confirmed: number
        google_sub: string | null
        created_at: string
        last_sign_in_at: string | null
      }
    | undefined
}

export interface CreateUserInput {
  email: string
  password?: string | null
  name?: string | null
  credits?: number
  confirmed?: boolean
  googleSub?: string | null
  isAdmin?: boolean
}

export function createUser(input: CreateUserInput): AuthUser {
  const email = normalizeEmail(input.email)
  const id = newId()
  const now = nowIso()
  const credits = Math.max(0, Math.floor(input.credits ?? 0))
  db.prepare(
    `INSERT INTO users (id, email, password_hash, email_confirmed, google_sub, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(id, email, input.password ? hashPassword(input.password) : null, input.confirmed === false ? 0 : 1, input.googleSub ?? null, now)
  db.prepare(`INSERT INTO profiles (id, display_name, credits, updated_at) VALUES (?, ?, ?, ?)`).run(
    id,
    input.name?.trim() || null,
    credits,
    now,
  )
  db.prepare(`INSERT INTO user_roles (user_id, role) VALUES (?, 'user')`).run(id)
  if (input.isAdmin) db.prepare(`INSERT OR IGNORE INTO user_roles (user_id, role) VALUES (?, 'admin')`).run(id)
  if (credits > 0) {
    db.prepare(
      `INSERT INTO credit_transactions (id, user_id, amount, balance_after, kind, note, created_at)
       VALUES (?, ?, ?, ?, 'recharge', ?, ?)`,
    ).run(newId(), id, credits, credits, input.isAdmin ? 'Conta administradora' : 'Bônus de boas-vindas', now)
  }
  return getAuthUserById(id)!
}

export function touchLastSignIn(userId: string): void {
  db.prepare('UPDATE users SET last_sign_in_at = ? WHERE id = ?').run(nowIso(), userId)
}

export function deleteUserCascade(userId: string): void {
  const images = db.prepare('SELECT path FROM images WHERE user_id = ?').all(userId) as { path: string }[]
  for (const img of images) {
    try {
      fs.rmSync(path.join(UPLOADS_DIR, path.basename(img.path)), { force: true })
    } catch {
      /* ignore */
    }
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(userId)
}

export function ensureAdminUser(): void {
  const email = normalizeEmail(process.env.ADMIN_EMAIL || 'admin@eixo.ia')
  const password = process.env.ADMIN_PASSWORD || 'eixoia-admin'
  const existing = findUserByEmail(email)
  if (!existing) {
    createUser({
      email,
      password,
      name: process.env.ADMIN_NAME || 'Administrador',
      credits: Number(process.env.ADMIN_CREDITS || 100000),
      confirmed: true,
      isAdmin: true,
    })
  } else {
    db.prepare(`INSERT OR IGNORE INTO user_roles (user_id, role) VALUES (?, 'admin')`).run(existing.id)
  }
}

/* -------------------------------------------------------------------------- */
/*                                  Créditos                                  */
/* -------------------------------------------------------------------------- */

export function getCredits(userId: string): number {
  const row = db.prepare('SELECT credits FROM profiles WHERE id = ?').get(userId) as { credits: number } | undefined
  return Number(row?.credits ?? 0)
}

export function addCredits(
  userId: string,
  amount: number,
  kind: 'recharge' | 'spend' | 'adjust',
  note: string | null,
): number {
  const current = getCredits(userId)
  const next = current + amount
  db.prepare('UPDATE profiles SET credits = ?, updated_at = ? WHERE id = ?').run(next, nowIso(), userId)
  db.prepare(
    `INSERT INTO credit_transactions (id, user_id, amount, balance_after, kind, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(newId(), userId, amount, next, kind, note, nowIso())
  return next
}

export function setCredits(userId: string, credits: number): number {
  const current = getCredits(userId)
  const delta = credits - current
  if (delta !== 0) {
    db.prepare('UPDATE profiles SET credits = ?, updated_at = ? WHERE id = ?').run(credits, nowIso(), userId)
    db.prepare(
      `INSERT INTO credit_transactions (id, user_id, amount, balance_after, kind, note, created_at)
       VALUES (?, ?, ?, ?, 'adjust', ?, ?)`,
    ).run(newId(), userId, delta, credits, 'Ajuste manual de saldo', nowIso())
  }
  return credits
}

/**
 * Cobra créditos do usuário de forma atômica (somente se houver saldo suficiente)
 * e registra o consumo. Retorna false se o saldo for insuficiente.
 */
export function chargeCredits(input: {
  userId: string
  credits: number
  note: string
  kind: 'chat' | 'image'
  model: string
  conversationId?: string | null
  inputTokens?: number | null
  outputTokens?: number | null
}): boolean {
  const current = getCredits(input.userId)
  if (current < input.credits) return false
  const next = current - input.credits
  db.prepare('UPDATE profiles SET credits = ?, updated_at = ? WHERE id = ?').run(next, nowIso(), input.userId)
  const now = nowIso()
  db.prepare(
    `INSERT INTO credit_transactions (id, user_id, amount, balance_after, kind, note, created_at)
     VALUES (?, ?, ?, ?, 'spend', ?, ?)`,
  ).run(newId(), input.userId, -input.credits, next, input.note, now)
  db.prepare(
    `INSERT INTO usage_logs (id, user_id, kind, model, conversation_id, input_tokens, output_tokens, credits, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    newId(),
    input.userId,
    input.kind,
    input.model,
    input.conversationId ?? null,
    input.inputTokens ?? null,
    input.outputTokens ?? null,
    input.credits,
    now,
  )
  return true
}

export function logUsage(input: {
  userId: string
  kind: 'chat' | 'image'
  model: string
  conversationId?: string | null
  inputTokens?: number | null
  outputTokens?: number | null
  credits?: number
}): void {
  db.prepare(
    `INSERT INTO usage_logs (id, user_id, kind, model, conversation_id, input_tokens, output_tokens, credits, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    newId(),
    input.userId,
    input.kind,
    input.model,
    input.conversationId ?? null,
    input.inputTokens ?? null,
    input.outputTokens ?? null,
    input.credits ?? 0,
    nowIso(),
  )
}
