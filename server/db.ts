import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  IMAGE_MODELS,
  VIDEO_MODELS,
  classifyModelKind,
  imageCostKey,
  videoCostKey,
  type ImageModelOption,
} from '../shared/providers'
import { PIX_DEFAULT_PRICE_CENTS_PER_1000 } from '../shared/pix'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export const ROOT_DIR = path.resolve(__dirname, '..')
export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT_DIR, 'data')
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads', 'images')
export const VIDEOS_DIR = path.join(DATA_DIR, 'uploads', 'videos')

fs.mkdirSync(UPLOADS_DIR, { recursive: true })
fs.mkdirSync(VIDEOS_DIR, { recursive: true })

export const db = new DatabaseSync(path.join(DATA_DIR, 'eixoia.db'))

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT,
    email_confirmed INTEGER NOT NULL DEFAULT 0,
    google_sub TEXT,
    created_at TEXT NOT NULL,
    last_sign_in_at TEXT
  );

  CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    display_name TEXT,
    credits INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT
  );

  CREATE TABLE IF NOT EXISTS user_roles (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    PRIMARY KEY (user_id, role)
  );

  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Geral',
    instructions TEXT NOT NULL,
    model TEXT NOT NULL DEFAULT 'eixo:nitro',
    emoji TEXT NOT NULL DEFAULT '🤖',
    is_public INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    model TEXT,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_conversations_user ON conversations(user_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_conversations_project ON conversations(project_id);

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    ui_id TEXT NOT NULL,
    role TEXT NOT NULL,
    parts TEXT NOT NULL,
    model TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at);

  CREATE TABLE IF NOT EXISTS ai_models (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    provider TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    cost INTEGER NOT NULL DEFAULT 1,
    enabled INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    kind TEXT NOT NULL DEFAULT 'chat'
  );

  CREATE TABLE IF NOT EXISTS providers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    api_style TEXT NOT NULL DEFAULT 'openai',
    base_url TEXT NOT NULL,
    api_key TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS images (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    prompt TEXT NOT NULL,
    path TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_images_user ON images(user_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS videos (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    prompt TEXT NOT NULL,
    model TEXT NOT NULL,
    duration INTEGER NOT NULL DEFAULT 5,
    resolution TEXT NOT NULL DEFAULT '',
    aspect_ratio TEXT NOT NULL DEFAULT '16:9',
    status TEXT NOT NULL DEFAULT 'processing',
    error TEXT,
    path TEXT,
    provider_job_id TEXT,
    cost INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_videos_user ON videos(user_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS invoices (
    id TEXT PRIMARY KEY,
    number INTEGER NOT NULL UNIQUE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    credits INTEGER NOT NULL,
    amount REAL NOT NULL,
    currency TEXT NOT NULL DEFAULT 'BRL',
    status TEXT NOT NULL DEFAULT 'pending',
    due_date TEXT,
    note TEXT,
    created_by TEXT,
    paid_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS credit_transactions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    kind TEXT NOT NULL,
    note TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_credit_tx_user ON credit_transactions(user_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    int_value INTEGER NOT NULL DEFAULT 0,
    text_value TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS usage_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'chat',
    model TEXT NOT NULL,
    conversation_id TEXT,
    input_tokens INTEGER,
    output_tokens INTEGER,
    credits INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_usage_created ON usage_logs(created_at);
`)

export const nowIso = () => new Date().toISOString()
export const newId = () => crypto.randomUUID()

/* -------------------------------------------------------------------------- */
/*                                Migrações                                   */
/* -------------------------------------------------------------------------- */

function ensureColumn(table: string, column: string, ddl: string): boolean {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
  if (columns.some((c) => c.name === column)) return false
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`)
  return true
}

// Bancos criados antes do tipo de modelo existir: adiciona a coluna e classifica o que já existe.
if (ensureColumn('ai_models', 'kind', "kind TEXT NOT NULL DEFAULT 'chat'")) {
  const rows = db.prepare('SELECT id, name FROM ai_models').all() as { id: string; name: string }[]
  const update = db.prepare('UPDATE ai_models SET kind = ? WHERE id = ?')
  for (const row of rows) {
    const kind = classifyModelKind({ id: row.id, name: row.name })
    if (kind !== 'chat') update.run(kind, row.id)
  }
}

export function providerOfKnownModel(provider: string): boolean {
  return ['openai', 'anthropic', 'google', 'deepseek'].includes(provider)
}

/* -------------------------------------------------------------------------- */
/*                               Configurações                                */
/* -------------------------------------------------------------------------- */

export function getSetting(key: string): { int_value: number; text_value: string } | undefined {
  const row = db.prepare('SELECT int_value, text_value FROM app_settings WHERE key = ?').get(key) as
    | { int_value: number; text_value: string }
    | undefined
  return row ? { int_value: Number(row.int_value), text_value: row.text_value ?? '' } : undefined
}

export function setSetting(key: string, value: { int?: number; text?: string }): void {
  const current = getSetting(key)
  const intValue = value.int ?? current?.int_value ?? 0
  const textValue = value.text ?? current?.text_value ?? ''
  db.prepare(
    `INSERT INTO app_settings (key, int_value, text_value) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET int_value = excluded.int_value, text_value = excluded.text_value`,
  ).run(key, intValue, textValue)
}

export function getImageCosts(): Record<string, number> {
  const rows = db.prepare(`SELECT key, int_value FROM app_settings WHERE key LIKE 'image_cost:%'`).all() as {
    key: string
    int_value: number
  }[]
  const costs: Record<string, number> = {}
  for (const row of rows) costs[row.key.slice('image_cost:'.length)] = Number(row.int_value)
  return costs
}

export function getVideoCosts(): Record<string, number> {
  const rows = db.prepare(`SELECT key, int_value FROM app_settings WHERE key LIKE 'video_cost:%'`).all() as {
    key: string
    int_value: number
  }[]
  const costs: Record<string, number> = {}
  for (const row of rows) costs[row.key.slice('video_cost:'.length)] = Number(row.int_value)
  return costs
}

export function getPixSettings() {
  return {
    key: getSetting('pix_key')?.text_value ?? '',
    keyType: getSetting('pix_key_type')?.text_value ?? '',
    holder: getSetting('pix_holder')?.text_value ?? '',
    pricePer1000: getSetting('credit_price_cents_per_1000')?.int_value || PIX_DEFAULT_PRICE_CENTS_PER_1000,
  }
}

/* -------------------------------------------------------------------------- */
/*                                  Seeds                                     */
/* -------------------------------------------------------------------------- */

const DEFAULT_CHAT_MODELS = [
  {
    id: 'openai/gpt-5.1',
    name: 'GPT-5.1',
    provider: 'openai',
    description: 'Raciocínio avançado para problemas complexos',
    cost: 12,
    sort_order: 1,
  },
  {
    id: 'openai/gpt-5-mini',
    name: 'GPT-5 Mini',
    provider: 'openai',
    description: 'Equilíbrio entre velocidade e qualidade',
    cost: 4,
    sort_order: 2,
  },
  {
    id: 'openai/gpt-5-nano',
    name: 'GPT-5 Nano',
    provider: 'openai',
    description: 'Respostas rápidas para o dia a dia',
    cost: 1,
    sort_order: 3,
  },
  {
    id: 'anthropic/claude-opus-4-1',
    name: 'Claude Opus 4.1',
    provider: 'anthropic',
    description: 'O modelo mais capaz da Anthropic',
    cost: 15,
    sort_order: 4,
  },
  {
    id: 'anthropic/claude-sonnet-4-5',
    name: 'Claude Sonnet 4.5',
    provider: 'anthropic',
    description: 'Excelente para código e escrita',
    cost: 6,
    sort_order: 5,
  },
  {
    id: 'anthropic/claude-haiku-4-5',
    name: 'Claude Haiku 4.5',
    provider: 'anthropic',
    description: 'Rápido e econômico',
    cost: 2,
    sort_order: 6,
  },
  {
    id: 'google/gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    provider: 'google',
    description: 'Contexto gigante e raciocínio forte',
    cost: 10,
    sort_order: 7,
  },
  {
    id: 'google/gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    provider: 'google',
    description: 'Muito rápido com ótimo custo-benefício',
    cost: 2,
    sort_order: 8,
  },
  {
    id: 'deepseek/deepseek-chat',
    name: 'DeepSeek Chat',
    provider: 'deepseek',
    description: 'Chat geral eficiente e econômico',
    cost: 1,
    sort_order: 9,
  },
  {
    id: 'deepseek/deepseek-reasoner',
    name: 'DeepSeek Reasoner',
    provider: 'deepseek',
    description: 'Raciocínio passo a passo',
    cost: 3,
    sort_order: 10,
  },
]

function seedIfEmpty(): void {
  const modelsCount = Number((db.prepare('SELECT COUNT(*) AS n FROM ai_models').get() as { n: number }).n)
  if (modelsCount === 0) {
    const insert = db.prepare(
      `INSERT INTO ai_models (id, name, provider, description, cost, enabled, sort_order) VALUES (?, ?, ?, ?, ?, 1, ?)`,
    )
    for (const m of DEFAULT_CHAT_MODELS) {
      insert.run(m.id, m.name, m.provider, m.description, m.cost, m.sort_order)
    }
  }

  // Preços padrão das imagens (preço de mercado) — só define quando ainda não existe
  for (const model of IMAGE_MODELS) {
    const key = imageCostKey(model.id)
    if (!getSetting(key)) setSetting(key, { int: model.marketCost, text: '' })
  }
  // Preços padrão dos vídeos (créditos por segundo) — só define quando ainda não existe
  for (const model of VIDEO_MODELS) {
    const key = videoCostKey(model.id)
    if (!getSetting(key)) setSetting(key, { int: model.marketCostPerSecond, text: '' })
  }
  if (!getSetting('credit_price_cents_per_1000')) {
    setSetting('credit_price_cents_per_1000', { int: PIX_DEFAULT_PRICE_CENTS_PER_1000, text: '' })
  }
}

seedIfEmpty()

export function listImageModelOptions(): ImageModelOption[] {
  return IMAGE_MODELS
}
