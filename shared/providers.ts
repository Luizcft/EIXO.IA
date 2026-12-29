export type ProviderId = 'openai' | 'anthropic' | 'google' | 'deepseek' | 'openrouter' | (string & {})

/** Como o servidor conversa com o provedor. */
export type ApiStyle = 'openai' | 'anthropic' | 'google'

export const API_STYLES: { id: ApiStyle; label: string; hint: string; defaultBaseUrl: string }[] = [
  {
    id: 'openai',
    label: 'OpenAI compatível',
    hint: 'Funciona com a grande maioria dos provedores (Groq, Mistral, OpenRouter, Together, Fireworks, Ollama, LM Studio, vLLM, DeepSeek, xAI, Perplexity...). Endpoint: /chat/completions.',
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
]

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

export type ImageModelCategory = 'popular' | 'fast' | 'reasoning' | 'specialized'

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
export function imageCostFor(modelId: string, costs?: Record<string, number> | null): number {
  const option = IMAGE_MODELS.find((m) => m.id === modelId) ?? IMAGE_MODELS[0]
  return Math.max(1, costs?.[option.id] ?? option.marketCost)
}
