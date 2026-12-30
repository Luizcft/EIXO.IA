export type ProviderId = 'openai' | 'anthropic' | 'google' | 'deepseek' | 'openrouter' | 'opencode' | (string & {})

/** Como o servidor conversa com o provedor. */
export type ApiStyle = 'openai' | 'anthropic' | 'google'

export const API_STYLES: { id: ApiStyle; label: string; hint: string; defaultBaseUrl: string }[] = [
  {
    id: 'openai',
    label: 'OpenAI compatível',
    hint: 'Funciona com a grande maioria dos provedores (Groq, Mistral, OpenRouter, OpenCode, Together, Fireworks, Ollama, LM Studio, vLLM, DeepSeek, xAI, Perplexity...). Endpoint: /chat/completions.',
    defaultBaseUrl: 'https://api.openai.com/v1',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    hint: 'API no formato da Anthropic. Endpoint: /v1/messages.',
    defaultBaseUrl: 'https://api.anthropic.com',
  },
  {
    id: 'google',
    label: 'Google Gemini',
    hint: 'API Generative Language do Google. Endpoint: /models/{modelo}:streamGenerateContent.',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  },
]

export const KNOWN_PROVIDERS: { id: ProviderId; label: string }[] = [
  { id: 'openai', label: 'OpenAI' },
  { id: 'anthropic', label: 'Anthropic' },
  { id: 'google', label: 'Google' },
  { id: 'deepseek', label: 'DeepSeek' },
  { id: 'openrouter', label: 'OpenRouter' },
  { id: 'opencode', label: 'OpenCode' },
]

/**
 * Provedores nativos cujos códigos de modelo (ex.: `openai/gpt-5.1`) existem também no catálogo
 * do OpenRouter e por isso podem usar a chave do OpenRouter como alternativa quando o provedor
 * nativo estiver sem chave. O OpenCode e o próprio OpenRouter ficam de fora (os códigos não batem).
 */
export const OPENROUTER_FALLBACK_PROVIDERS = ['openai', 'anthropic', 'google', 'deepseek']

export interface BuiltinProvider {
  id: string
  name: string
  apiStyle: ApiStyle
  baseUrl: string
  /** Variáveis de ambiente aceitas para a chave, em ordem de prioridade. */
  envKeys: string[]
  envBaseUrl?: string
}

export const BUILTIN_PROVIDERS: BuiltinProvider[] = [
  {
    id: 'openai',
    name: 'OpenAI',
    apiStyle: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    envKeys: ['OPENAI_API_KEY'],
    envBaseUrl: 'OPENAI_BASE_URL',
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    apiStyle: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    envKeys: ['ANTHROPIC_API_KEY'],
    envBaseUrl: 'ANTHROPIC_BASE_URL',
  },
  {
    id: 'google',
    name: 'Google',
    apiStyle: 'google',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    envKeys: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    envBaseUrl: 'GEMINI_BASE_URL',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    apiStyle: 'openai',
    baseUrl: 'https://api.deepseek.com',
    envKeys: ['DEEPSEEK_API_KEY'],
    envBaseUrl: 'DEEPSEEK_BASE_URL',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    apiStyle: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    envKeys: ['OPENROUTER_API_KEY'],
    envBaseUrl: 'OPENROUTER_BASE_URL',
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    apiStyle: 'openai',
    baseUrl: 'https://opencode.ai/inference/openai/v1',
    envKeys: ['OPENCODE_API_KEY', 'OPENCODE_ZEN_API_KEY'],
    envBaseUrl: 'OPENCODE_BASE_URL',
  },
]

export const NITRO_MODEL = 'eixo:nitro'
export const NITRO_MODEL_NAME = 'Eixo Nitro'
export const NITRO_DESCRIPTION = 'Escolhe o melhor modelo para cada pedido'

export function isBuiltinProvider(provider: string): boolean {
  return BUILTIN_PROVIDERS.some((p) => p.id === provider)
}

export function isKnownProvider(provider: string): boolean {
  return KNOWN_PROVIDERS.some((p) => p.id === provider)
}

export function providerLabel(provider: string): string {
  return BUILTIN_PROVIDERS.find((p) => p.id === provider)?.name ?? provider
}

/** `openai/gpt-5` -> `openai`; `eixo:nitro` -> undefined */
export function providerOf(model: string | null | undefined): string | undefined {
  return model?.includes('/') ? model.split('/')[0] : undefined
}

/** `groq/llama-3.3-70b` -> `llama-3.3-70b` */
export function modelCodeOf(model: string): string {
  const idx = model.indexOf('/')
  return idx >= 0 ? model.slice(idx + 1) : model
}

/** Converte um nome em slug de provedor: "Meu Provedor" -> "meu-provedor". */
export function slugifyProvider(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
}

/** Nome da variável de ambiente para a chave de um provedor personalizado. */
export function envKeyForProvider(providerId: string): string {
  return `${providerId.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_API_KEY`
}

/** Nome da variável de ambiente para a URL base de um provedor personalizado. */
export function envBaseUrlForProvider(providerId: string): string {
  return `${providerId.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_BASE_URL`
}

/* -------------------------------------------------------------------------- */
/*                     Tipo principal do modelo (chat/imagem/vídeo)           */
/* -------------------------------------------------------------------------- */

export type ModelKind = 'chat' | 'image' | 'video'

export const MODEL_KINDS: { id: ModelKind; label: string; plural: string }[] = [
  { id: 'chat', label: 'Chat', plural: 'Chat' },
  { id: 'image', label: 'Imagem', plural: 'Imagens' },
  { id: 'video', label: 'Vídeo', plural: 'Vídeos' },
]

export function isModelKind(value: unknown): value is ModelKind {
  return value === 'chat' || value === 'image' || value === 'video'
}

export function modelKindLabel(kind: string | null | undefined): string {
  return MODEL_KINDS.find((k) => k.id === kind)?.label ?? 'Chat'
}

export function modelKindPlural(kind: string | null | undefined): string {
  return MODEL_KINDS.find((k) => k.id === kind)?.plural ?? 'Chat'
}

/** Metadados de um modelo devolvido pela listagem de modelos do provedor. */
export interface ProviderModelInfo {
  id: string
  name?: string
  kind: ModelKind
}

const VIDEO_NAME_RE =
  /(^|[\/\-_.:\s])(videos?|veo\d*|sora|kling|runway|pika|luma|hailuo|seedance|vidu|mochi|cogvideo|hunyuan-video|imagine-video|muse-video|wan\d*|t2v|i2v)([\/\-_.:\s\d]|$)/i
const IMAGE_NAME_RE =
  /(^|[\/\-_.:\s])(images?|img\d*|dall-?e|flux|stable-?diffusion|sdxl|sd3|imagen\d*|midjourney|nano-banana|seedream|gpt-image|imagine-image|kolors|ideogram|recraft|cogview|wanx|jimeng|photon|playground-v\d)([\/\-_.:\s\d]|$)/i

/**
 * Descobre o tipo principal de um modelo:
 * 1. Metadados explícitos do provedor (`type` e modalidades de saída);
 * 2. Heurística pelo código/nome (ex.: `veo-3.1` → vídeo, `gpt-image-2` → imagem);
 * 3. Padrão: chat.
 */
export function classifyModelKind(input: {
  id?: string | null
  name?: string | null
  type?: string | null
  outputModalities?: string[] | null
}): ModelKind {
  const type = String(input.type ?? '')
    .toLowerCase()
    .trim()
  if (type === 'video') return 'video'
  if (type === 'image') return 'image'

  const outputs = (input.outputModalities ?? []).map((m) => String(m).toLowerCase().trim()).filter(Boolean)
  if (outputs.some((m) => m === 'video' || m.startsWith('video/'))) return 'video'
  if (outputs.some((m) => m === 'image' || m.startsWith('image/'))) return 'image'
  // O provedor informou as modalidades de saída e nenhuma é imagem/vídeo: é chat.
  if (outputs.length > 0) return 'chat'

  if (['chat', 'text', 'responses', 'messages', 'chat-completions', 'generate-content'].includes(type)) return 'chat'

  const haystack = `${input.id ?? ''} ${input.name ?? ''}`.trim()
  if (!haystack) return 'chat'
  if (VIDEO_NAME_RE.test(haystack)) return 'video'
  if (IMAGE_NAME_RE.test(haystack)) return 'image'
  return 'chat'
}

export type ImageModelCategory = 'popular' | 'fast' | 'reasoning' | 'specialized' | 'custom'

export interface ImageModelOption {
  id: string
  name: string
  provider: ProviderId
  category: ImageModelCategory
  description: string
  /** Preço de mercado em créditos (1 crédito = US$ 0,001) */
  marketCost: number
}

export const IMAGE_MODEL_CATEGORIES: [ImageModelCategory, string][] = [
  ['popular', 'Mais usados'],
  ['fast', 'Mais rápidos'],
  ['reasoning', 'Maior raciocínio'],
  ['specialized', 'Mais especializados'],
  ['custom', 'Dos seus provedores'],
]

export const IMAGE_MODELS: ImageModelOption[] = [
  {
    id: 'openai/gpt-image-2.5-sunburst',
    name: 'GPT Image 2.5',
    provider: 'openai',
    category: 'popular',
    description: 'Alta qualidade para qualquer uso',
    marketCost: 53,
  },
  {
    id: 'openai/gpt-image-2.5-flare',
    name: 'GPT Image 2.5 Flare',
    provider: 'openai',
    category: 'fast',
    description: 'Resultado mais rápido para o dia a dia',
    marketCost: 53,
  },
  {
    id: 'google/gemini-3.1-flash-lite-image',
    name: 'Gemini Flash Lite Image',
    provider: 'google',
    category: 'fast',
    description: 'O mais barato, ótimo para rascunhos',
    marketCost: 34,
  },
  {
    id: 'google/gemini-3-pro-image',
    name: 'Gemini 3 Pro Image',
    provider: 'google',
    category: 'reasoning',
    description: 'Entende pedidos complexos e detalhados',
    marketCost: 134,
  },
  {
    id: 'openai/gpt-image-2',
    name: 'GPT Image 2',
    provider: 'openai',
    category: 'specialized',
    description: 'Textos, cartazes e tipografia',
    marketCost: 53,
  },
]

export const DEFAULT_IMAGE_MODEL = IMAGE_MODELS[0].id

export const IMAGE_SIZES = ['auto', '1024x1024', '1536x1024', '1024x1536'] as const
export const IMAGE_QUALITIES = ['auto', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export const IMAGE_BACKGROUNDS = ['auto', 'opaque', 'transparent'] as const

export const imageCostKey = (modelId: string) => `image_cost:${modelId}`

export function imageModelName(modelId: string): string {
  return IMAGE_MODELS.find((m) => m.id === modelId)?.name ?? modelId
}

/** Créditos cobrados por imagem gerada em um modelo (mínimo 1). */
export function imageCostFor(
  modelId: string,
  costs?: Record<string, number> | null,
  models: ImageModelOption[] = IMAGE_MODELS,
): number {
  const option = models.find((m) => m.id === modelId) ?? models[0]
  if (!option) return 1
  return Math.max(1, Math.round(costs?.[option.id] ?? option.marketCost))
}

/* -------------------------------------------------------------------------- */
/*                              Modelos de vídeo                              */
/* -------------------------------------------------------------------------- */

export type VideoModelCategory = 'popular' | 'fast' | 'specialized'

export interface VideoModelOption {
  id: string
  name: string
  provider: ProviderId
  category: VideoModelCategory
  description: string
  /** Código real enviado para a API do provedor (ex.: `google/veo-3.1` no OpenRouter, `veo-3.1` no OpenCode) */
  realModel: string
  durations: number[]
  resolutions: string[]
  aspectRatios: string[]
  /** Preço de mercado em créditos por segundo de vídeo (1 crédito = US$ 0,001) */
  marketCostPerSecond: number
}

export const VIDEO_MODEL_CATEGORIES: [VideoModelCategory, string][] = [
  ['popular', 'Mais usados'],
  ['fast', 'Mais rápidos e econômicos'],
  ['specialized', 'Especializados'],
]

export const VIDEO_MODELS: VideoModelOption[] = [
  {
    id: 'openrouter/google/veo-3.1-fast',
    name: 'Veo 3.1 Fast',
    provider: 'openrouter',
    category: 'popular',
    description: 'Rápido e econômico, com áudio',
    realModel: 'google/veo-3.1-fast',
    durations: [4, 6, 8],
    resolutions: ['720p', '1080p'],
    aspectRatios: ['16:9', '9:16'],
    marketCostPerSecond: 100,
  },
  {
    id: 'openrouter/google/veo-3.1',
    name: 'Veo 3.1',
    provider: 'openrouter',
    category: 'popular',
    description: 'Alta qualidade com áudio',
    realModel: 'google/veo-3.1',
    durations: [4, 6, 8],
    resolutions: ['720p', '1080p', '4K'],
    aspectRatios: ['16:9', '9:16'],
    marketCostPerSecond: 400,
  },
  {
    id: 'openrouter/bytedance/seedance-2.6',
    name: 'Seedance 2.6',
    provider: 'openrouter',
    category: 'popular',
    description: 'Clipes de até 30s com áudio sincronizado',
    realModel: 'bytedance/seedance-2.6',
    durations: [4, 6, 8, 10, 12, 15],
    resolutions: ['720p', '1080p'],
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    marketCostPerSecond: 120,
  },
  {
    id: 'openrouter/bytedance/seedance-2.5-flash',
    name: 'Seedance 2.5 Flash',
    provider: 'openrouter',
    category: 'fast',
    description: 'Geração rápida para rascunhos e redes sociais',
    realModel: 'bytedance/seedance-2.5-flash',
    durations: [4, 5, 6, 8, 10, 12],
    resolutions: ['480p', '720p'],
    aspectRatios: ['16:9', '9:16', '1:1'],
    marketCostPerSecond: 60,
  },
  {
    id: 'openrouter/x-ai/grok-imagine-video-1.5',
    name: 'Grok Imagine Video 1.5',
    provider: 'openrouter',
    category: 'fast',
    description: 'Clipes criativos de 1 a 15 segundos',
    realModel: 'x-ai/grok-imagine-video-1.5',
    durations: [1, 2, 3, 4, 6, 8, 10, 12, 15],
    resolutions: ['480p', '720p', '1080p'],
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '21:9'],
    marketCostPerSecond: 140,
  },
  {
    id: 'openrouter/alibaba/wan-3.0',
    name: 'Wan 3.0',
    provider: 'openrouter',
    category: 'popular',
    description: 'Vídeos realistas com boa relação custo-benefício',
    realModel: 'alibaba/wan-3.0',
    durations: [2, 3, 4, 5, 6, 8, 10],
    resolutions: ['480p', '720p', '1080p'],
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    marketCostPerSecond: 100,
  },
  {
    id: 'openrouter/google/gemini-omni-1.2-flash',
    name: 'Gemini Omni 1.2 Flash',
    provider: 'openrouter',
    category: 'fast',
    description: 'Vídeo com áudio gerado pelo Gemini',
    realModel: 'google/gemini-omni-1.2-flash',
    durations: [3, 4, 5, 6, 8, 10],
    resolutions: ['720p', '1080p'],
    aspectRatios: ['16:9', '9:16'],
    marketCostPerSecond: 70,
  },
  {
    id: 'openrouter/runway/gen-4.5',
    name: 'Runway Gen-4.5',
    provider: 'openrouter',
    category: 'specialized',
    description: 'Movimento de câmera cinematográfico',
    realModel: 'runway/gen-4.5',
    durations: [2, 3, 4, 5, 6, 8, 10],
    resolutions: ['720p'],
    aspectRatios: ['16:9', '9:16'],
    marketCostPerSecond: 120,
  },
  {
    id: 'openrouter/minimax/hailuo-3',
    name: 'MiniMax H3',
    provider: 'openrouter',
    category: 'specialized',
    description: 'Alta definição 2K para cenas detalhadas',
    realModel: 'minimax/hailuo-3',
    durations: [5, 6, 8, 10, 12, 15],
    resolutions: ['2K'],
    aspectRatios: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
    marketCostPerSecond: 130,
  },
  {
    id: 'opencode/veo-3.1-fast',
    name: 'Veo 3.1 Fast (OpenCode)',
    provider: 'opencode',
    category: 'fast',
    description: 'Veo 3.1 Fast pela sua chave do OpenCode',
    realModel: 'veo-3.1-fast',
    durations: [4, 6, 8],
    resolutions: ['720p', '1080p'],
    aspectRatios: ['16:9', '9:16'],
    marketCostPerSecond: 100,
  },
  {
    id: 'opencode/veo-3.1',
    name: 'Veo 3.1 (OpenCode)',
    provider: 'opencode',
    category: 'popular',
    description: 'Veo 3.1 pela sua chave do OpenCode',
    realModel: 'veo-3.1',
    durations: [4, 6, 8],
    resolutions: ['720p', '1080p', '4K'],
    aspectRatios: ['16:9', '9:16'],
    marketCostPerSecond: 400,
  },
  {
    id: 'opencode/seedance-2.5-flash',
    name: 'Seedance 2.5 Flash (OpenCode)',
    provider: 'opencode',
    category: 'fast',
    description: 'Seedance 2.5 Flash pela sua chave do OpenCode',
    realModel: 'seedance-2.5-flash',
    durations: [4, 5, 6, 8, 10, 12],
    resolutions: ['720p', '1080p'],
    aspectRatios: ['16:9', '9:16', '1:1'],
    marketCostPerSecond: 100,
  },
  {
    id: 'opencode/seedance-2.5',
    name: 'Seedance 2.5 (OpenCode)',
    provider: 'opencode',
    category: 'popular',
    description: 'Seedance 2.5 pela sua chave do OpenCode',
    realModel: 'seedance-2.5',
    durations: [4, 5, 6, 8, 10, 12, 15],
    resolutions: ['720p', '1080p'],
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    marketCostPerSecond: 150,
  },
]

export const DEFAULT_VIDEO_MODEL = VIDEO_MODELS[0].id

export const videoCostKey = (modelId: string) => `video_cost:${modelId}`

export function videoModelName(modelId: string): string {
  return VIDEO_MODELS.find((m) => m.id === modelId)?.name ?? modelId
}

export function videoModelOption(modelId: string): VideoModelOption {
  return VIDEO_MODELS.find((m) => m.id === modelId) ?? VIDEO_MODELS[0]
}

/** Créditos cobrados por segundo de vídeo em um modelo (mínimo 1). */
export function videoCostPerSecondFor(modelId: string, costs?: Record<string, number> | null): number {
  const option = videoModelOption(modelId)
  return Math.max(1, Math.round(costs?.[option.id] ?? option.marketCostPerSecond))
}

/** Créditos totais para gerar um vídeo com a duração escolhida. */
export function videoCostFor(modelId: string, duration: number, costs?: Record<string, number> | null): number {
  return Math.max(1, Math.round(videoCostPerSecondFor(modelId, costs) * Math.max(1, Math.round(duration || 1))))
}
