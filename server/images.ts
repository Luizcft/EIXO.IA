import { IMAGE_MODELS } from '../shared/providers'
import { ProviderError, resolveProvider } from './providers'

export interface ImageReference {
  buffer: Buffer
  mimetype: string
  originalname: string
}

export interface GenerateImageInput {
  prompt: string
  modelId: string
  size: string
  quality: string
  background: string
  references: ImageReference[]
}

export interface GeneratedImage {
  buffer: Buffer
  mime: string
  ext: string
}

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

export function extensionFromMime(mime: string, fallback = 'png'): string {
  return MIME_TO_EXT[mime.toLowerCase().split(';')[0].trim()] ?? fallback
}

async function readProviderError(response: Response): Promise<string> {
  const raw = await response.text().catch(() => '')
  try {
    const json = JSON.parse(raw) as { error?: { message?: string } | string; message?: string }
    if (typeof json.error === 'string') return json.error
    if (json.error?.message) return json.error.message
    if (json.message) return json.message
  } catch {
    /* ignore */
  }
  return raw.slice(0, 300)
}

function friendlyImageError(providerName: string, status: number, message: string): ProviderError {
  const lower = message.toLowerCase()
  if (status === 401 || status === 403 || lower.includes('api key')) {
    return new ProviderError(`A chave de API do provedor ${providerName} foi recusada. Verifique a chave em Admin > Provedores.`, 502)
  }
  if (status === 429) {
    return new ProviderError(`O provedor ${providerName} atingiu o limite de uso agora. Aguarde alguns instantes e tente novamente.`, 502)
  }
  if (status === 400 && /safety|content policy|moderation|nsfw/i.test(message)) {
    return new ProviderError('O pedido foi recusado pela política de conteúdo do provedor. Tente descrever a imagem de outra forma.', 400)
  }
  if (status === 400 && /billing|quota|insufficient/i.test(message)) {
    return new ProviderError(`A conta do provedor ${providerName} está sem créditos ou com limite atingido.`, 502)
  }
  return new ProviderError(`${providerName}: ${message || `erro ${status} ao gerar a imagem`}`, 502)
}

/* -------------------------------------------------------------------------- */
/*                                   OpenAI                                   */
/* -------------------------------------------------------------------------- */

async function generateWithOpenAi(input: GenerateImageInput, modelId: string): Promise<GeneratedImage> {
  const provider = resolveProvider('openai')
  if (!provider.enabled) throw new ProviderError('O provedor OpenAI está desativado. Ative-o em Admin > Provedores.', 400)
  if (!provider.apiKey) {
    throw new ProviderError('O provedor OpenAI ainda não tem chave de API configurada. Peça ao administrador para configurar em Admin > Provedores.', 400)
  }

  const isFast = modelId.includes('flare')
  const isText = modelId === 'openai/gpt-image-2'
  const defaultModel = process.env.OPENAI_IMAGE_MODEL?.trim() || 'gpt-image-1'
  const realModel = isFast
    ? process.env.OPENAI_IMAGE_MODEL_FAST?.trim() || defaultModel
    : isText
      ? process.env.OPENAI_IMAGE_MODEL_TEXT?.trim() || defaultModel
      : defaultModel
  const isDallE = realModel.startsWith('dall-e')

  const headers: Record<string, string> = { Authorization: `Bearer ${provider.apiKey}` }
  const size = ['1024x1024', '1536x1024', '1024x1536', 'auto'].includes(input.size) ? input.size : '1024x1024'
  let response: Response

  if (isDallE) {
    const sizeMap: Record<string, string> = { '1024x1024': '1024x1024', '1536x1024': '1792x1024', '1024x1536': '1024x1792', auto: '1024x1024' }
    const qualityMap: Record<string, string> = { low: 'standard', medium: 'standard', high: 'hd', xhigh: 'hd', max: 'hd', auto: 'standard' }
    headers['Content-Type'] = 'application/json'
    const body: Record<string, unknown> = {
      model: realModel,
      prompt: input.prompt,
      n: 1,
      size: sizeMap[size] ?? '1024x1024',
      quality: qualityMap[input.quality] ?? 'standard',
      response_format: 'b64_json',
    }
    response = await fetch(`${provider.baseUrl}/images/generations`, { method: 'POST', headers, body: JSON.stringify(body) })
  } else if (input.references.length > 0) {
    const form = new FormData()
    form.set('model', realModel)
    form.set('prompt', input.prompt)
    form.set('size', size)
    const quality = ['low', 'medium', 'high', 'auto'].includes(input.quality) ? input.quality : ['xhigh', 'max'].includes(input.quality) ? 'high' : 'auto'
    form.set('quality', quality)
    if (['auto', 'opaque', 'transparent'].includes(input.background)) form.set('background', input.background)
    form.set('output_format', 'png')
    for (const [index, ref] of input.references.entries()) {
      const mime = ['image/png', 'image/jpeg', 'image/webp'].includes(ref.mimetype) ? ref.mimetype : 'image/png'
      const ext = extensionFromMime(mime)
      form.append('image[]', new Blob([new Uint8Array(ref.buffer)], { type: mime }), ref.originalname || `referencia-${index + 1}.${ext}`)
    }
    response = await fetch(`${provider.baseUrl}/images/edits`, { method: 'POST', headers, body: form })
  } else {
    headers['Content-Type'] = 'application/json'
    const quality = ['low', 'medium', 'high', 'auto'].includes(input.quality) ? input.quality : ['xhigh', 'max'].includes(input.quality) ? 'high' : 'auto'
    const body: Record<string, unknown> = {
      model: realModel,
      prompt: input.prompt,
      n: 1,
      size,
      quality,
      output_format: 'png',
    }
    if (['auto', 'opaque', 'transparent'].includes(input.background)) body.background = input.background
    response = await fetch(`${provider.baseUrl}/images/generations`, { method: 'POST', headers, body: JSON.stringify(body) })
  }

  if (!response.ok) {
    const message = await readProviderError(response)
    throw friendlyImageError('OpenAI', response.status, message)
  }
  const json = (await response.json()) as { data?: { b64_json?: string; url?: string }[] }
  const item = json.data?.[0]
  if (!item) throw new ProviderError('A OpenAI não retornou nenhuma imagem.')

  if (item.b64_json) {
    const buffer = Buffer.from(item.b64_json, 'base64')
    return { buffer, mime: 'image/png', ext: 'png' }
  }
  if (item.url) {
    const fileResponse = await fetch(item.url)
    if (!fileResponse.ok) throw new ProviderError('Não foi possível baixar a imagem gerada pela OpenAI.')
    const mime = fileResponse.headers.get('content-type')?.split(';')[0] || 'image/png'
    const buffer = Buffer.from(await fileResponse.arrayBuffer())
    return { buffer, mime, ext: extensionFromMime(mime) }
  }
  throw new ProviderError('A OpenAI não retornou nenhuma imagem.')
}

/* -------------------------------------------------------------------------- */
/*                               Google Gemini                                */
/* -------------------------------------------------------------------------- */

async function generateWithGoogle(input: GenerateImageInput, modelId: string): Promise<GeneratedImage> {
  const provider = resolveProvider('google')
  if (!provider.enabled) throw new ProviderError('O provedor Google está desativado. Ative-o em Admin > Provedores.', 400)
  if (!provider.apiKey) {
    throw new ProviderError('O provedor Google ainda não tem chave de API configurada. Peça ao administrador para configurar em Admin > Provedores.', 400)
  }

  const defaultModel = process.env.GEMINI_IMAGE_MODEL?.trim() || 'gemini-2.5-flash-image'
  const isPro = modelId === 'google/gemini-3-pro-image'
  const realModel = isPro ? process.env.GEMINI_IMAGE_MODEL_PRO?.trim() || defaultModel : process.env.GEMINI_IMAGE_MODEL_FAST?.trim() || defaultModel

  const parts: Record<string, unknown>[] = [{ text: input.prompt }]
  for (const ref of input.references) {
    const mime = ['image/png', 'image/jpeg', 'image/webp'].includes(ref.mimetype) ? ref.mimetype : 'image/png'
    parts.push({ inlineData: { mimeType: mime, data: ref.buffer.toString('base64') } })
  }

  const url = `${provider.baseUrl}/models/${encodeURIComponent(realModel)}:generateContent`
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': provider.apiKey },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
    }),
  })
  if (!response.ok) {
    const message = await readProviderError(response)
    throw friendlyImageError('Google', response.status, message)
  }
  const json = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string; inlineData?: { mimeType?: string; data?: string } }[] }; finishReason?: string }[]
    promptFeedback?: { blockReason?: string }
  }
  const candidate = json.candidates?.[0]
  if (json.promptFeedback?.blockReason) {
    throw new ProviderError(`O pedido foi bloqueado pela política de segurança do Google (${json.promptFeedback.blockReason}).`, 400)
  }
  const imagePart = candidate?.content?.parts?.find((p) => p.inlineData?.data)
  if (!imagePart?.inlineData?.data) {
    const textPart = candidate?.content?.parts?.find((p) => p.text)?.text
    throw new ProviderError(
      textPart
        ? `O modelo não gerou uma imagem: ${textPart.slice(0, 200)}`
        : 'O modelo não retornou nenhuma imagem. Tente descrever a imagem de outra forma.',
    )
  }
  const mime = imagePart.inlineData.mimeType || 'image/png'
  return { buffer: Buffer.from(imagePart.inlineData.data, 'base64'), mime, ext: extensionFromMime(mime) }
}

/* -------------------------------------------------------------------------- */
/*                              Entrada unificada                             */
/* -------------------------------------------------------------------------- */

export async function generateImage(input: GenerateImageInput): Promise<GeneratedImage> {
  const option = IMAGE_MODELS.find((m) => m.id === input.modelId) ?? IMAGE_MODELS[0]
  if (option.provider === 'google') return generateWithGoogle(input, option.id)
  return generateWithOpenAi(input, option.id)
}
