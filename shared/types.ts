import type { ModelKind, ProviderId } from './providers'

export interface SessionUser {
  id: string
  email: string
  is_admin?: boolean
  user_metadata?: { full_name?: string }
  created_at?: string
}

export interface Profile {
  display_name: string | null
  credits: number
}

export interface ModelInfo {
  id: string
  name: string
  provider: ProviderId
  description: string
  cost: number
  enabled: boolean
  sort_order: number
  /** Tipo principal do modelo: chat, imagem ou vídeo. */
  kind: ModelKind
}

export interface Conversation {
  id: string
  title: string
  model: string
  project_id: string | null
  updated_at: string
  agent_id?: string | null
}

export interface Project {
  id: string
  name: string
  created_at?: string
}

export type AgentCategory =
  | 'Programação'
  | 'Finanças'
  | 'Marketing Digital'
  | 'Jurídico'
  | 'Educação'
  | 'Produtividade'
  | 'Geral'

export interface Agent {
  id: string
  user_id: string
  name: string
  description: string
  category: AgentCategory | string
  instructions: string
  model: string
  emoji: string
  is_public: boolean
  created_at: string
}

export type MessagePart =
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: string; text?: string }

export interface UIMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  parts: MessagePart[]
  metadata?: { model?: string | null }
}

export interface ImageItem {
  id: string
  prompt: string
  path: string
  url: string
  created_at?: string
}

export type VideoStatus = 'processing' | 'completed' | 'failed'

export interface VideoItem {
  id: string
  prompt: string
  model: string
  duration: number
  resolution: string
  aspect_ratio: string
  status: VideoStatus
  error: string | null
  url: string | null
  cost: number
  created_at: string
  updated_at?: string
}

export interface Invoice {
  id: string
  number: number
  user_id: string
  credits: number
  amount: number
  currency: string
  status: 'pending' | 'paid' | 'cancelled'
  due_date: string | null
  note: string | null
  created_by?: string | null
  paid_at: string | null
  created_at: string
}

export interface PixSettings {
  key: string
  keyType: string
  holder: string
  pricePer1000: number
}

export interface AdminUser {
  id: string
  email: string
  display_name: string | null
  credits: number
  conversation_count: number
  is_admin: boolean
  created_at: string
  last_sign_in_at: string | null
}

export interface CreditTransaction {
  id: string
  amount: number
  balance_after: number
  kind: 'recharge' | 'spend' | 'adjust'
  note: string | null
  created_at: string
}

export interface UsageUserRow {
  user_id: string
  email: string | null
  display_name: string | null
  requests: number
  input_tokens: number
  output_tokens: number
  credits: number
  balance: number | null
}

export interface UsageModelRow {
  kind: 'chat' | 'image' | 'video' | string
  model: string
  requests: number
  input_tokens: number
  output_tokens: number
  credits?: number
}

export interface UsageDayRow {
  day: string
  input_tokens: number
  output_tokens: number
}

export interface UsageReport {
  tracking_since: string | null
  uncounted: number
  requests: number
  days: UsageDayRow[]
  users: UsageUserRow[]
  models: UsageModelRow[]
}
