import {
  createElement,
  isValidElement,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Check, ChevronDown, Copy, Download, Lightbulb } from 'lucide-react'
import { toast } from 'sonner'
import { providerOf } from '@shared/providers'
import type { UIMessage } from '@shared/types'
import { AppShell } from '@/components/AppShell'
import { Composer } from '@/components/Composer'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  ProviderBadge,
} from '@/components/ui'
import { api, getErrorMessage } from '@/lib/api'
import { streamChatCompletion } from '@/lib/chat'
import { useModelSelection, useProfile } from '@/lib/hooks'
import { cn, copyToClipboard, downloadFile, newUuid } from '@/lib/utils'

/* --------------------------- Exportação de resposta ------------------------ */

const EXPORT_FORMATS = [
  { id: 'md', label: 'Markdown (.md)', mime: 'text/markdown;charset=utf-8' },
  { id: 'html', label: 'HTML (.html)', mime: 'text/html;charset=utf-8' },
  { id: 'txt', label: 'Texto simples (.txt)', mime: 'text/plain;charset=utf-8' },
] as const

type ExportFormat = (typeof EXPORT_FORMATS)[number]['id']

function exportName(format: ExportFormat): string {
  return `resposta-eixoia.${format}`
}

function markdownToPlainText(markdown: string): string {
  return markdown
    .replace(/```[^\n]*\n([\s\S]*?)```/g, '$1')
    .replace(/^[ \t]{0,3}#{1,6}\s+/gm, '')
    .replace(/^[ \t]{0,3}>\s?/gm, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)\*(?=[^\w*]|$)/g, '$1$2')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^[ \t]*[-*+][ \t]+/gm, '• ')
    .replace(/^[ \t]*([-*_][ \t]*){3,}$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function wrapHtmlDocument(body: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Resposta — Eixo.IA</title>
<style>
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;line-height:1.6;color:#1f2328}
pre{background:#f4f4f5;padding:1rem;border-radius:8px;overflow-x:auto}
code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.9em}
table{border-collapse:collapse}th,td{border:1px solid #d4d4d8;padding:.4rem .7rem}
blockquote{border-left:3px solid #d4d4d8;margin-left:0;padding-left:1rem;color:#52525b}
</style>
</head>
<body>
${body}
</body>
</html>
`
}

function markdownToHtml(markdown: string): string {
  const body = renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm] }, markdown))
  return wrapHtmlDocument(body)
}

async function exportResponse(format: ExportFormat, markdown: string) {
  const option = EXPORT_FORMATS.find((item) => item.id === format)!
  try {
    let content = markdown
    if (format === 'txt') content = markdownToPlainText(markdown)
    if (format === 'html') content = markdownToHtml(markdown)
    downloadFile(exportName(format), content, option.mime)
  } catch {
    toast.error('Não foi possível baixar.')
  }
}

/* ------------------------------- Bloco de código --------------------------- */

const CODE_EXTENSIONS: Record<string, string> = {
  javascript: 'js',
  js: 'js',
  typescript: 'ts',
  ts: 'ts',
  tsx: 'tsx',
  jsx: 'jsx',
  python: 'py',
  py: 'py',
  html: 'html',
  css: 'css',
  json: 'json',
  markdown: 'md',
  md: 'md',
  sql: 'sql',
  bash: 'sh',
  sh: 'sh',
  shell: 'sh',
  java: 'java',
  c: 'c',
  cpp: 'cpp',
  csharp: 'cs',
  cs: 'cs',
  go: 'go',
  rust: 'rs',
  rs: 'rs',
  php: 'php',
  ruby: 'rb',
  rb: 'rb',
  yaml: 'yml',
  yml: 'yml',
  xml: 'xml',
  dart: 'dart',
  r: 'r',
  csv: 'csv',
  text: 'txt',
}

function extractText(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractText).join('')
  if (isValidElement(node)) return extractText((node.props as { children?: ReactNode }).children)
  return ''
}

const iconButton =
  'inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground'

function CodeBlock({ children }: ComponentPropsWithoutRef<'pre'>) {
  const [copied, setCopied] = useState(false)
  const code = extractText(children).replace(/\n$/, '')
  const first = Array.isArray(children) ? children[0] : children
  const className = isValidElement(first) ? (first.props as { className?: string }).className : undefined
  const language = /language-([\w+-]+)/.exec(className ?? '')?.[1]?.toLowerCase() ?? ''
  const extension = CODE_EXTENSIONS[language] ?? ''

  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <div className="flex items-center justify-between border-b border-border bg-card/60 px-3 py-1.5">
        <span className="font-mono text-xs tracking-wide text-muted-foreground uppercase">{language || 'código'}</span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            aria-label="Copiar código"
            title="Copiar código"
            onClick={async () => {
              try {
                await copyToClipboard(code)
                setCopied(true)
                window.setTimeout(() => setCopied(false), 2000)
              } catch {
                toast.error('Não foi possível copiar.')
              }
            }}
            className={iconButton}
          >
            {copied ? <Check className="size-4 text-primary" /> : <Copy className="size-4" />}
          </button>
          <button
            type="button"
            aria-label="Baixar código"
            title="Baixar código"
            onClick={() => downloadFile(extension ? `codigo-eixoia.${extension}` : 'codigo-eixoia.txt', code)}
            className={iconButton}
          >
            <Download className="size-4" />
          </button>
        </div>
      </div>
      <div className="codeblock-body overflow-x-auto px-4 py-3 font-mono text-sm leading-relaxed whitespace-pre">
        {children}
      </div>
    </div>
  )
}

/* ------------------------------ Ações da resposta -------------------------- */

function ResponseActions({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  const [open, setOpen] = useState(false)
  if (!text.trim()) return null

  return (
    <div
      className={cn(
        'flex items-center gap-0.5 transition-opacity sm:group-hover:opacity-100',
        open ? 'opacity-100' : 'opacity-100 sm:opacity-0',
      )}
    >
      <button
        type="button"
        aria-label="Copiar resposta"
        title="Copiar resposta"
        onClick={async () => {
          try {
            await copyToClipboard(text)
            setCopied(true)
            window.setTimeout(() => setCopied(false), 2000)
          } catch {
            toast.error('Não foi possível copiar.')
          }
        }}
        className={iconButton}
      >
        {copied ? <Check className="size-4 text-primary" /> : <Copy className="size-4" />}
      </button>
      <DropdownMenu onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label="Baixar resposta" title="Baixar resposta" className={iconButton}>
            <Download className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuLabel>Baixar como</DropdownMenuLabel>
          {EXPORT_FORMATS.map((format) => (
            <DropdownMenuItem key={format.id} onSelect={() => void exportResponse(format.id, text)}>
              {exportName(format.id)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/* --------------------------------- Página --------------------------------- */

export function ChatPage() {
  const { threadId = '' } = useParams()
  return (
    <AppShell section="chat">
      <ThreadLoader key={threadId} threadId={threadId} />
    </AppShell>
  )
}

function ThreadLoader({ threadId }: { threadId: string }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['messages', threadId],
    staleTime: Infinity,
    queryFn: () => api<UIMessage[]>(`/conversations/${threadId}/messages`),
  })

  if (error) {
    return <p className="p-8 text-center text-destructive">Não foi possível carregar a conversa.</p>
  }
  if (isLoading || !data) {
    return <div className="p-8 text-center text-muted-foreground">Carregando…</div>
  }
  return <ChatView key={threadId} threadId={threadId} initial={data} />
}

type ChatStatus = 'ready' | 'submitted' | 'streaming'

function ChatView({ threadId, initial }: { threadId: string; initial: UIMessage[] }) {
  const queryClient = useQueryClient()
  const { model } = useModelSelection()
  useProfile(true)
  const modelIdRef = useRef(model?.id ?? '')
  modelIdRef.current = model?.id ?? ''

  const [messages, setMessages] = useState<UIMessage[]>(initial)
  const messagesRef = useRef(messages)
  messagesRef.current = messages
  const [status, setStatus] = useState<ChatStatus>('ready')
  const statusRef = useRef<ChatStatus>('ready')
  const abortRef = useRef<AbortController | null>(null)
  const pendingSent = useRef(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  // Sincroniza com o servidor quando a conversa é recarregada
  useEffect(() => {
    if (statusRef.current === 'ready') {
      setMessages(initial)
      messagesRef.current = initial
    }
  }, [initial])

  const sendMessage = useCallback(
    async (text: string) => {
      if (statusRef.current !== 'ready') return
      const modelId = modelIdRef.current
      if (!modelId) {
        toast.error('Nenhum modelo disponível no momento.')
        return
      }

      const userMessage: UIMessage = { id: newUuid(), role: 'user', parts: [{ type: 'text', text }] }
      const assistantId = newUuid()
      const assistantMessage: UIMessage = {
        id: assistantId,
        role: 'assistant',
        parts: [],
        metadata: { model: modelId },
      }
      const history = [...messagesRef.current, userMessage]
      const nextMessages = [...history, assistantMessage]
      messagesRef.current = nextMessages
      setMessages(nextMessages)
      statusRef.current = 'submitted'
      setStatus('submitted')

      const controller = new AbortController()
      abortRef.current = controller
      let receivedAny = false

      const removeEmptyAssistant = () => {
        setMessages((prev) => {
          const next = prev.filter(
            (m) => !(m.id === assistantId && m.parts.every((p) => !(p.text ?? '').trim())),
          )
          messagesRef.current = next
          return next
        })
      }

      try {
        await streamChatCompletion({
          id: threadId,
          model: modelId,
          messages: history
            .filter((m) => m.role === 'user' || m.role === 'assistant')
            .map((m) => ({
              id: m.id,
              role: m.role,
              parts: m.parts
                .filter((p) => p.type === 'text')
                .map((p) => ({ type: 'text', text: p.text ?? '' })),
            })),
          signal: controller.signal,
          onEvent: (event) => {
            if (event.type === 'text-delta' || event.type === 'reasoning-delta') {
              const kind = event.type === 'text-delta' ? 'text' : 'reasoning'
              const delta = event.delta ?? ''
              if (!delta) return
              receivedAny = true
              statusRef.current = 'streaming'
              setStatus('streaming')
              setMessages((prev) => {
                const next = prev.map((m) => {
                  if (m.id !== assistantId) return m
                  const parts = [...m.parts]
                  const index = parts.findIndex((p) => p.type === kind)
                  if (index >= 0) parts[index] = { ...parts[index], text: (parts[index].text ?? '') + delta }
                  else parts.push({ type: kind, text: delta })
                  return { ...m, parts }
                })
                messagesRef.current = next
                return next
              })
            } else if (event.type === 'finish' && event.messageMetadata?.model) {
              const resolvedModel = event.messageMetadata.model
              setMessages((prev) => {
                const next = prev.map((m) => (m.id === assistantId ? { ...m, metadata: { model: resolvedModel } } : m))
                messagesRef.current = next
                return next
              })
            }
          },
        })

        // Streaming concluiu com sucesso
        void queryClient.invalidateQueries({ queryKey: ['profile'] })
        void queryClient.invalidateQueries({ queryKey: ['conversations'] })
      } catch (error) {
        const aborted = (error as Error)?.name === 'AbortError'
        removeEmptyAssistant()
        if (!aborted) {
          let message = getErrorMessage(error, 'Algo deu errado.')
          try {
            const parsed = JSON.parse(message) as { error?: string }
            if (parsed?.error) message = parsed.error
          } catch {
            /* não é JSON */
          }
          toast.error(message || 'Algo deu errado.')
          void queryClient.invalidateQueries({ queryKey: ['profile'] })
          window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: ['profile'] }), 2000)
        } else if (!receivedAny) {
          // nada foi recebido antes de parar
        }
      } finally {
        abortRef.current = null
        statusRef.current = 'ready'
        setStatus('ready')
      }
    },
    [threadId, queryClient],
  )

  // Primeira mensagem vinda da página inicial (criada via sessionStorage)
  const modelId = model?.id ?? ''
  useEffect(() => {
    if (pendingSent.current || !modelId) return
    const key = `eixo:pending:${threadId}`
    let pending: string | null = null
    try {
      pending = sessionStorage.getItem(key)
    } catch {
      pending = null
    }
    if (!pending) return
    pendingSent.current = true
    try {
      sessionStorage.removeItem(key)
    } catch {
      /* ignore */
    }
    const timer = window.setTimeout(() => {
      void sendMessage(pending!)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [threadId, modelId, sendMessage])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, status])

  const busy = status === 'submitted' || status === 'streaming'
  const stop = () => abortRef.current?.abort()

  return (
    <div className="mx-auto flex min-h-full max-w-3xl flex-col px-6">
      <div className="flex-1 space-y-8 py-8">
        {messages.map((message) => (
          <MessageView key={message.id} message={message} fallbackModel={modelId} />
        ))}

        {status === 'submitted' && (
          <div className="flex items-center gap-3">
            <img src="/logo.png" alt="" className="size-7 animate-spin [animation-duration:3s]" />
            <span className="text-sm text-muted-foreground">Pensando…</span>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      <div className="sticky bottom-0 bg-background pt-2 pb-6">
        <Composer
          onSend={(text) => {
            void sendMessage(text)
          }}
          onStop={stop}
          busy={busy}
          autoFocus={!busy}
        />
        <p className="mt-2 text-center text-xs text-muted-foreground">
          {model ? (
            model.id === 'eixo:nitro' ? (
              'Eixo Nitro escolhe o modelo ideal para cada pedido · cobra o custo do modelo usado'
            ) : (
              <>
                Usando {model.name} · {model.cost} crédito(s) por mensagem
              </>
            )
          ) : (
            'Nenhum modelo disponível'
          )}
        </p>
      </div>
    </div>
  )
}

function MessageView({ message, fallbackModel }: { message: UIMessage; fallbackModel: string }) {
  if (message.role === 'user') {
    const text = message.parts
      .map((part) => (part.type === 'text' ? (part.text ?? '') : ''))
      .join('')
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-secondary px-4 py-2.5 text-[15px] whitespace-pre-wrap">
          {text}
        </div>
      </div>
    )
  }

  if (message.role === 'system') return null

  const modelUsed = message.metadata?.model ?? fallbackModel
  const provider = providerOf(modelUsed)
  const text = message.parts
    .map((part) => (part.type === 'text' ? (part.text ?? '') : ''))
    .join('')
    .trim()

  return (
    <div className="group flex gap-3">
      {provider ? (
        <ProviderBadge provider={provider} className="mt-1 size-7 text-xs" />
      ) : (
        <img src="/logo.png" alt="" className="size-7" />
      )}
      <div className="min-w-0 flex-1 space-y-3">
        {message.parts.map((part, index) => {
          if (part.type === 'reasoning' && (part.text ?? '').trim()) {
            return (
              <details
                key={index}
                className="rounded-xl border border-border bg-card/50 px-3 py-2 text-sm text-muted-foreground"
              >
                <summary className="flex cursor-pointer items-center gap-2">
                  <Lightbulb className="size-4" />
                  Raciocínio
                </summary>
                <div className="mt-2 whitespace-pre-wrap">{part.text}</div>
              </details>
            )
          }
          if (part.type === 'text') {
            return (
              <div key={index} className="prose-chat">
                <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ pre: CodeBlock }}>
                  {part.text ?? ''}
                </ReactMarkdown>
              </div>
            )
          }
          return null
        })}
        <ResponseActions text={text} />
      </div>
    </div>
  )
}
