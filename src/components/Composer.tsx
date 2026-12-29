import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { ArrowUp, FileText, Mic, Paperclip, RotateCcw, Square, WandSparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'

const ACCEPT = '.txt,.md,.csv,.json,.xml,.yaml,.yml,.log,.js,.jsx,.ts,.tsx,.py,.html,.css,.sql'
const MAX_FILE_BYTES = 102400
const MAX_FILES = 4

interface AttachedFile {
  id: string
  name: string
  file: File
}

interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: { results: ArrayLike<{ isFinal?: boolean; 0?: { transcript?: string } }> }) => void) | null
  onerror: ((event: { error?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

function improvePrompt(value: string): string {
  const text = value.trim()
  if (!text) return ''
  return `Pedido:\n${text}\n\nCritérios para a resposta:\n- Responda diretamente ao pedido, com clareza e organização.\n- Preserve os detalhes e as restrições informados.\n- Se faltar uma informação essencial, pergunte antes de assumir.\n- Quando útil, inclua exemplos e passos práticos.`
}

async function buildMessage(text: string, files: AttachedFile[]): Promise<string> {
  const contents: { name: string; content: string }[] = []
  for (const item of files) {
    const content = await item.file.text()
    if (!content.trim()) throw new Error('Um dos arquivos está vazio.')
    if (item.file.size > MAX_FILE_BYTES) throw new Error('Cada arquivo deve ter até 100 KB.')
    if (content.includes('\0') || content.includes('\uFFFD')) throw new Error('Use arquivos de texto em UTF-8.')
    contents.push({ name: item.name, content })
  }
  if (contents.reduce((total, file) => total + file.content.length, 0) > 30000) {
    throw new Error('Os arquivos ultrapassam o limite de 30.000 caracteres por mensagem.')
  }
  return [
    text.trim(),
    ...contents.map((file) => `Arquivo anexado: ${file.name}\n<conteudo_do_arquivo>\n${file.content}\n</conteudo_do_arquivo>`),
  ]
    .filter(Boolean)
    .join('\n\n')
}

export interface ComposerProps {
  onSend: (text: string) => void | Promise<void>
  onStop?: () => void
  busy?: boolean
  placeholder?: string
  autoFocus?: boolean
  className?: string
}

export function Composer({
  onSend,
  onStop,
  busy = false,
  placeholder = 'Pergunte qualquer coisa…',
  autoFocus = true,
  className,
}: ComposerProps) {
  const [value, setValue] = useState('')
  const [files, setFiles] = useState<AttachedFile[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [improvedFrom, setImprovedFrom] = useState<string | null>(null)
  const [listening, setListening] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)

  const disabled = busy || submitting

  useEffect(() => {
    if (autoFocus && !busy) textareaRef.current?.focus()
  }, [autoFocus, busy])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`
  }, [value])

  const stopDictation = useCallback(() => {
    const recognition = recognitionRef.current
    if (recognition) {
      recognition.onend = null
      recognition.onerror = null
      recognition.onresult = null
      recognition.abort()
      recognitionRef.current = null
    }
    setListening(false)
  }, [])

  useEffect(() => () => stopDictation(), [stopDictation])

  const toggleDictation = () => {
    if (recognitionRef.current) {
      stopDictation()
      return
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike
      webkitSpeechRecognition?: new () => SpeechRecognitionLike
    }
    const Recognition = win.SpeechRecognition ?? win.webkitSpeechRecognition
    if (!Recognition) {
      toast.error('Ditado indisponível neste navegador. Tente o Chrome ou Edge com acesso ao microfone.')
      return
    }
    const recognition = new Recognition()
    recognition.lang = 'pt-BR'
    recognition.continuous = true
    recognition.interimResults = false
    recognition.onresult = (event) => {
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i]
        const transcript = result?.[0]?.transcript
        if (result?.isFinal && transcript) {
          setValue((current) => [current.trimEnd(), transcript.trim()].filter(Boolean).join(' '))
          setImprovedFrom(null)
        }
      }
    }
    recognition.onerror = (event) => {
      setListening(false)
      recognitionRef.current = null
      if (event.error === 'aborted') return
      const messages: Record<string, string> = {
        'not-allowed': 'Permita o acesso ao microfone para ditar sua mensagem.',
        'audio-capture': 'Não foi possível acessar o microfone.',
        'no-speech': 'Nenhuma fala foi detectada. Clique no microfone para tentar novamente.',
        network: 'O serviço de ditado do navegador não está disponível no momento.',
      }
      toast.error(messages[event.error ?? ''] ?? 'Não foi possível iniciar o ditado neste navegador.')
    }
    recognition.onend = () => {
      setListening(false)
      recognitionRef.current = null
    }
    recognitionRef.current = recognition
    try {
      recognition.start()
      setListening(true)
    } catch {
      recognitionRef.current = null
      toast.error('Não foi possível iniciar o microfone.')
    }
  }

  const submit = async () => {
    if (disabled || listening) return
    if (!value.trim() && !files.length) return
    stopDictation()
    setSubmitting(true)
    try {
      const message = await buildMessage(value, files)
      await onSend(message)
      setValue('')
      setFiles([])
      setImprovedFrom(null)
      if (textareaRef.current) textareaRef.current.style.height = 'auto'
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível enviar a mensagem.')
    } finally {
      setSubmitting(false)
      textareaRef.current?.focus()
    }
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    void submit()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void submit()
    }
  }

  const handleFiles = (list: FileList | null) => {
    const selected = Array.from(list ?? [])
    if (!selected.length) return
    const invalid = selected.some((file) => file.size > MAX_FILE_BYTES)
    if (invalid) {
      toast.error('Cada arquivo deve ter até 100 KB.')
      return
    }
    if (files.length + selected.length > MAX_FILES) {
      toast.error('Anexe no máximo 4 arquivos por mensagem.')
      return
    }
    setFiles((current) => [
      ...current,
      ...selected.map((file) => ({ id: `${file.name}-${Date.now()}-${Math.random()}`, name: file.name, file })),
    ])
    setImprovedFrom(null)
  }

  const canSend = busy ? !!onStop : !submitting && !listening && (!!value.trim() || files.length > 0)

  return (
    <form onSubmit={handleSubmit} className={cn('w-full', className)}>
      <div className="rounded-2xl border border-border bg-card p-2 shadow-glow">
        {files.length > 0 && (
          <div className="flex flex-wrap gap-2 px-2 pt-1 pb-2">
            {files.map((item) => (
              <div
                key={item.id}
                className="flex max-w-full min-w-0 items-center gap-2 rounded-md border border-border bg-secondary px-2 py-1 text-xs text-secondary-foreground"
              >
                <FileText className="size-4 shrink-0 text-primary" />
                <span className="max-w-48 truncate">{item.name}</span>
                <button
                  type="button"
                  aria-label={`Remover ${item.name}`}
                  title="Remover arquivo"
                  disabled={disabled}
                  onClick={() => setFiles((current) => current.filter((f) => f.id !== item.id))}
                  className="rounded p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-50"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <textarea
          ref={textareaRef}
          aria-label="Mensagem"
          rows={2}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          onChange={(event) => {
            setValue(event.target.value)
            setImprovedFrom(null)
          }}
          onKeyDown={handleKeyDown}
          className="block max-h-[260px] min-h-20 w-full resize-none bg-transparent px-3 py-2 text-[15px] text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-60"
        />

        <div className="flex items-center gap-2 px-2 pb-1">
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPT}
            multiple
            className="hidden"
            onChange={(event) => {
              handleFiles(event.target.files)
              event.target.value = ''
            }}
          />
          <button
            type="button"
            aria-label="Anexar arquivo"
            title="Anexar arquivo de texto ou código"
            disabled={disabled}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex size-9 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
          >
            <Paperclip className="size-4" />
          </button>

          <div className="flex flex-1 items-center justify-end gap-2">
            {listening && (
              <span role="status" className="text-xs text-primary">
                Ouvindo…
              </span>
            )}
            <button
              type="button"
              aria-label={improvedFrom === null ? 'Melhorar prompt' : 'Desfazer melhoria'}
              title={improvedFrom === null ? 'Melhorar prompt' : 'Desfazer melhoria'}
              disabled={disabled || listening || !value.trim()}
              onClick={() => {
                if (improvedFrom === null) {
                  setImprovedFrom(value)
                  setValue(improvePrompt(value))
                } else {
                  setValue(improvedFrom)
                  setImprovedFrom(null)
                }
                textareaRef.current?.focus()
              }}
              className="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
            >
              {improvedFrom === null ? <WandSparkles className="size-4" /> : <RotateCcw className="size-4" />}
            </button>
            <button
              type="button"
              aria-label={listening ? 'Parar ditado' : 'Escrever por áudio'}
              title={listening ? 'Parar ditado' : 'Escrever por áudio'}
              aria-pressed={listening}
              disabled={disabled}
              onClick={toggleDictation}
              className={cn(
                'inline-flex size-9 items-center justify-center rounded-lg transition-colors disabled:opacity-40',
                listening ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              {listening ? <Square className="size-4" /> : <Mic className="size-4" />}
            </button>
            <button
              type={busy && onStop ? 'button' : 'submit'}
              aria-label={busy ? 'Parar' : 'Enviar'}
              title={busy ? 'Parar' : 'Enviar'}
              disabled={busy ? !onStop : !canSend}
              onClick={busy && onStop ? onStop : undefined}
              className="inline-flex size-10 items-center justify-center rounded-xl bg-gradient-primary text-primary-foreground transition-all hover:brightness-105 disabled:opacity-40"
            >
              {busy && onStop ? (
                <Square className="size-4 fill-current" />
              ) : submitting ? (
                <span className="size-4 animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground" />
              ) : (
                <ArrowUp className="size-5" />
              )}
            </button>
          </div>
        </div>
      </div>
    </form>
  )
}
