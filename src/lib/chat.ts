import { ApiError, authHeaders, errorMessageOf, setToken } from './api'

export interface ChatStreamEvent {
  type: string
  delta?: string
  errorText?: string
  messageId?: string
  messageMetadata?: { model?: string }
}

export interface ChatRequestMessage {
  id: string
  role: string
  parts: { type: string; text?: string }[]
}

/**
 * Envia a conversa para POST /api/chat e consome o stream SSE no formato
 * UI Message Stream (text-start / text-delta / reasoning-delta / finish / error).
 */
export async function streamChatCompletion(input: {
  id: string
  model: string
  messages: ChatRequestMessage[]
  signal: AbortSignal
  onEvent: (event: ChatStreamEvent) => void
}): Promise<void> {
  let response: Response
  try {
    response = await fetch('/api/chat', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json', Accept: 'text/event-stream' }),
      body: JSON.stringify({ id: input.id, model: input.model, messages: input.messages }),
      signal: input.signal,
    })
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error
    throw new ApiError('Não foi possível conectar ao servidor. Tente novamente.', 0)
  }

  if (!response.ok) {
    let data: unknown = null
    try {
      data = JSON.parse(await response.text())
    } catch {
      data = null
    }
    const message = errorMessageOf(data, `Erro ${response.status}. Tente novamente.`)
    const code =
      data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : undefined
    if (response.status === 401) setToken(null)
    throw new ApiError(message, response.status, code)
  }

  if (!response.body) throw new ApiError('Resposta inválida do servidor.', 0)

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let streamError: string | null = null

  const processLine = (rawLine: string) => {
    const line = rawLine.trimEnd()
    if (!line.startsWith('data:')) return
    const payload = line.slice(5).trimStart()
    if (!payload || payload === '[DONE]') return
    let event: ChatStreamEvent
    try {
      event = JSON.parse(payload) as ChatStreamEvent
    } catch {
      return
    }
    if (event.type === 'error') {
      streamError = event.errorText || 'Algo deu errado.'
    }
    input.onEvent(event)
  }

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let boundary = buffer.indexOf('\n\n')
    while (boundary >= 0) {
      const block = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + 2)
      for (const line of block.split('\n')) processLine(line)
      boundary = buffer.indexOf('\n\n')
    }
  }
  if (buffer.trim()) {
    for (const line of buffer.split('\n')) processLine(line)
  }

  if (streamError) throw new ApiError(streamError, 500, 'stream_error')
}
