import { useEffect, useRef, useState, type ComponentType } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Check,
  ChevronDown,
  Clapperboard,
  Clock,
  Download,
  Frame,
  LoaderCircle,
  MonitorPlay,
  Sparkles,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  DEFAULT_VIDEO_MODEL,
  VIDEO_MODELS,
  VIDEO_MODEL_CATEGORIES,
  videoCostFor,
  videoCostPerSecondFor,
  type VideoModelCategory,
} from '@shared/providers'
import type { VideoItem } from '@shared/types'
import { AppShell } from '@/components/AppShell'
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  ProviderBadge,
} from '@/components/ui'
import { api, getErrorMessage } from '@/lib/api'
import { useVideoCosts, useVideos } from '@/lib/hooks'
import { cn } from '@/lib/utils'

function modelById(id: string) {
  return VIDEO_MODELS.find((m) => m.id === id) ?? VIDEO_MODELS[0]
}

function defaultDuration(model: { durations: number[] }): number {
  return model.durations.includes(5) ? 5 : model.durations[0]
}

function modelLabel(id: string): string {
  return VIDEO_MODELS.find((m) => m.id === id)?.name ?? id
}

export function VideosPage() {
  return (
    <AppShell section="videos">
      <VideosContent />
    </AppShell>
  )
}

function VideosContent() {
  const queryClient = useQueryClient()
  const { data: costs } = useVideoCosts()
  const { data: videos = [], isLoading } = useVideos()

  const [prompt, setPrompt] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [modelId, setModelId] = useState(DEFAULT_VIDEO_MODEL)
  const [duration, setDuration] = useState(() => defaultDuration(modelById(DEFAULT_VIDEO_MODEL)))
  const [resolution, setResolution] = useState(() => modelById(DEFAULT_VIDEO_MODEL).resolutions[0])
  const [aspectRatio, setAspectRatio] = useState(() => modelById(DEFAULT_VIDEO_MODEL).aspectRatios[0])
  const [lightbox, setLightbox] = useState<VideoItem | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const selectedModel = modelById(modelId)
  const cost = costs === undefined ? undefined : videoCostFor(modelId, duration, costs)
  const processing = videos.filter((video) => video.status === 'processing')

  // Avisa quando um vídeo acompanhado nesta sessão termina (ou falha e devolve os créditos).
  const trackedRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    const current = new Set(videos.filter((video) => video.status === 'processing').map((video) => video.id))
    let refunded = false
    for (const id of trackedRef.current) {
      if (current.has(id)) continue
      const video = videos.find((item) => item.id === id)
      if (!video) continue
      // Os avisos aparecem no topo para não cobrirem o botão Gerar no composer fixo.
      if (video.status === 'failed') {
        refunded = true
        toast.error(video.error || 'Não foi possível gerar o vídeo. Os créditos foram devolvidos.', {
          position: 'top-center',
        })
      } else if (video.status === 'completed') {
        toast.success('Seu vídeo está pronto!', { position: 'top-center' })
      }
    }
    trackedRef.current = current
    if (refunded) void queryClient.invalidateQueries({ queryKey: ['profile'] })
  }, [videos, queryClient])

  const chooseModel = (id: string) => {
    const next = modelById(id)
    setModelId(next.id)
    setDuration((current) => (next.durations.includes(current) ? current : defaultDuration(next)))
    setResolution((current) => (next.resolutions.includes(current) ? current : next.resolutions[0]))
    setAspectRatio((current) => (next.aspectRatios.includes(current) ? current : next.aspectRatios[0]))
  }

  const generate = async () => {
    if (prompt.trim().length < 3 || sending || cost === undefined) return
    setSending(true)
    setError('')
    try {
      await api('/generate-video', {
        method: 'POST',
        body: { prompt, model: modelId, duration, resolution, aspect_ratio: aspectRatio },
      })
      setPrompt('')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['videos'] }),
        queryClient.invalidateQueries({ queryKey: ['profile'] }),
      ])
    } catch (err) {
      const message = getErrorMessage(err, 'Erro ao gerar vídeo.')
      setError(message)
      toast.error(message, { position: 'top-center' })
    } finally {
      setSending(false)
    }
  }

  const downloadVideo = async (video: VideoItem) => {
    if (!video.url) return
    try {
      const response = await fetch(video.url)
      if (!response.ok) throw new Error('fetch failed')
      const blob = await response.blob()
      const objectUrl = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = objectUrl
      anchor.download = `eixoia-${video.id}.mp4`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
    } catch {
      window.open(video.url, '_blank', 'noopener')
    }
  }

  const deleteVideo = async (video: VideoItem) => {
    if (video.status === 'processing') {
      toast.error('Este vídeo ainda está sendo gerado. Aguarde para excluí-lo.', { position: 'top-center' })
      return
    }
    if (!window.confirm('Excluir este vídeo?')) return
    try {
      await api(`/videos/${video.id}`, { method: 'DELETE' })
      void queryClient.invalidateQueries({ queryKey: ['videos'] })
    } catch (err) {
      toast.error(getErrorMessage(err, 'Não foi possível excluir o vídeo.'), { position: 'top-center' })
    }
  }

  return (
    <div className="mx-auto flex min-h-full max-w-6xl flex-col px-4 pt-7 sm:px-8">
      <div className="mb-6 flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold">Criar vídeos</h1>
        <span className="text-xs text-muted-foreground">
          {videos.length} {videos.length === 1 ? 'vídeo' : 'vídeos'}
          {processing.length > 0 ? ` · ${processing.length} em geração` : ''}
        </span>
      </div>

      <div className="flex-1 pb-8">
        {!isLoading && videos.length === 0 && !sending && (
          <div className="flex min-h-64 flex-col items-center justify-center gap-4 text-muted-foreground">
            <Clapperboard className="size-12 stroke-1" />
            <p className="text-sm">Sua galeria de vídeos está vazia</p>
            <p className="max-w-md text-center text-xs">
              Descreva a cena abaixo, escolha o modelo e a duração e clique em Gerar. A geração leva alguns minutos e
              você pode continuar usando o app enquanto espera.
            </p>
          </div>
        )}

        {(isLoading || sending || videos.length > 0) && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {sending && (
              <div
                className="flex aspect-video flex-col items-center justify-center gap-3 rounded-lg border border-border bg-secondary/40"
                aria-live="polite"
              >
                <LoaderCircle className="size-7 animate-spin text-primary" />
                <span className="text-sm text-muted-foreground">Enviando pedido…</span>
              </div>
            )}

            {isLoading &&
              !sending &&
              Array.from({ length: 3 }).map((_, index) => (
                <div
                  key={`loading-${index}`}
                  className="flex aspect-video flex-col items-center justify-center gap-3 rounded-lg border border-border bg-secondary/40"
                  aria-live="polite"
                >
                  {index === 0 && <LoaderCircle className="size-7 animate-spin text-primary" />}
                  {index === 0 && <span className="text-sm text-muted-foreground">Carregando…</span>}
                </div>
              ))}

            {videos.map((video) => {
              if (video.status === 'processing') {
                return (
                  <div
                    key={video.id}
                    className="relative flex aspect-video flex-col items-center justify-center gap-2 overflow-hidden rounded-lg border border-border bg-secondary/40 p-4 text-center"
                    aria-live="polite"
                  >
                    <LoaderCircle className="size-7 animate-spin text-primary" />
                    <span className="text-sm text-muted-foreground">Gerando vídeo…</span>
                    <span className="line-clamp-2 text-xs text-foreground/80">{video.prompt}</span>
                    <span className="text-[11px] text-muted-foreground">
                      {modelLabel(video.model)} · {video.duration}s · {video.resolution} · {video.aspect_ratio}
                    </span>
                  </div>
                )
              }

              if (video.status === 'failed') {
                return (
                  <div
                    key={video.id}
                    className="relative flex aspect-video flex-col items-center justify-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-center"
                  >
                    <TriangleAlert className="size-6 text-destructive" />
                    <span className="text-sm font-medium text-destructive">Não foi possível gerar o vídeo</span>
                    <span className="line-clamp-3 text-xs text-muted-foreground">{video.error || 'Tente novamente.'}</span>
                    <span className="line-clamp-1 text-[11px] text-muted-foreground">{video.prompt}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => void deleteVideo(video)}
                      aria-label="Excluir vídeo"
                      title="Excluir vídeo"
                      className="absolute top-2 right-2 text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                )
              }

              return (
                <figure key={video.id} className="group relative overflow-hidden rounded-lg border border-border bg-card">
                  <button
                    type="button"
                    onClick={() => setLightbox(video)}
                    aria-label={`Abrir vídeo: ${video.prompt}`}
                    className="block h-auto w-full rounded-none p-0"
                  >
                    <video
                      src={video.url ?? undefined}
                      muted
                      playsInline
                      preload="metadata"
                      className="pointer-events-none aspect-video w-full bg-black object-cover transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transition-none"
                    />
                  </button>
                  <span className="pointer-events-none absolute top-2 left-2 rounded-md bg-background/80 px-2 py-0.5 text-[11px] font-medium text-foreground backdrop-blur">
                    {video.duration}s · {video.resolution} · {video.aspect_ratio}
                  </span>
                  <figcaption className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end gap-2 bg-gradient-to-t from-background/95 via-background/70 to-transparent px-3 pt-10 pb-2.5 opacity-0 transition-opacity duration-200 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 block text-sm font-medium text-foreground">{video.prompt}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {modelLabel(video.model)} · {video.cost} créditos
                      </span>
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => void downloadVideo(video)}
                      aria-label="Baixar vídeo"
                      title="Baixar vídeo"
                      className="pointer-events-auto"
                    >
                      <Download className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => void deleteVideo(video)}
                      aria-label="Excluir vídeo"
                      title="Excluir vídeo"
                      className="pointer-events-auto text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </figcaption>
                </figure>
              )
            })}
          </div>
        )}
      </div>

      <div className="sticky bottom-0 bg-background pt-3 pb-5">
        <div className="overflow-hidden rounded-lg border border-input bg-card">
          <textarea
            ref={textareaRef}
            aria-label="Descrição do vídeo"
            maxLength={2000}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            rows={3}
            placeholder="Descreva o vídeo que você quer criar…"
            disabled={sending}
            className="block w-full resize-none bg-transparent p-4 text-sm outline-none placeholder:text-muted-foreground disabled:opacity-60"
          />

          <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-3">
            <VideoModelPicker value={modelId} onChange={chooseModel} costs={costs} />

            <SettingPicker
              label="Duração"
              value={String(duration)}
              onChange={(value) => setDuration(Number(value))}
              icon={Clock}
              options={selectedModel.durations.map((seconds) => [String(seconds), `${seconds}s`])}
            />
            <SettingPicker
              label="Resolução"
              value={resolution}
              onChange={setResolution}
              icon={MonitorPlay}
              options={selectedModel.resolutions.map((value) => [value, value])}
            />
            <SettingPicker
              label="Proporção"
              value={aspectRatio}
              onChange={setAspectRatio}
              icon={Frame}
              options={selectedModel.aspectRatios.map((value) => [value, value])}
            />

            <Button
              onClick={() => void generate()}
              disabled={sending || prompt.trim().length < 3 || cost === undefined}
              className="ml-auto gap-2 bg-gradient-primary"
            >
              {sending ? <LoaderCircle className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
              <span>{sending ? 'Enviando…' : 'Gerar'}</span>
              <span className="border-l border-primary-foreground/20 pl-2 text-xs">{cost ?? '…'} créditos</span>
            </Button>
          </div>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {error}
          </p>
        )}
      </div>

      <Dialog open={!!lightbox} onOpenChange={(open) => !open && setLightbox(null)}>
        <DialogContent className="max-w-4xl">
          <DialogTitle className="pr-5 text-sm font-normal">{lightbox?.prompt}</DialogTitle>
          {lightbox?.url && (
            <video
              key={lightbox.id}
              src={lightbox.url}
              controls
              autoPlay
              playsInline
              className="max-h-[70vh] w-full rounded-md bg-black object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

/* --------------------------- Seletor de modelo ---------------------------- */

function VideoModelPicker({
  value,
  onChange,
  costs,
}: {
  value: string
  onChange: (id: string) => void
  costs?: Record<string, number>
}) {
  const selected = modelById(value)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 gap-2 bg-secondary/60 px-2.5 text-xs sm:text-sm" aria-label="Modelo de vídeo">
          <ProviderBadge provider={selected.provider} />
          {selected.name}
          <ChevronDown className="size-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-88 max-w-[calc(100vw-2rem)]">
        {VIDEO_MODEL_CATEGORIES.map(([category, label], index) => {
          const models = VIDEO_MODELS.filter((m) => m.category === (category as VideoModelCategory))
          if (!models.length) return null
          return (
            <div key={category}>
              {index > 0 && <DropdownMenuSeparator />}
              <DropdownMenuLabel>{label}</DropdownMenuLabel>
              {models.map((model) => (
                <DropdownMenuItem
                  key={model.id}
                  onSelect={() => onChange(model.id)}
                  className={cn('gap-3 py-2', model.id === value && 'bg-accent')}
                >
                  <ProviderBadge provider={model.provider} className="size-7 text-xs" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{model.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{model.description}</span>
                  </span>
                  <span className="shrink-0 text-xs text-primary">
                    {costs === undefined ? '…' : `${videoCostPerSecondFor(model.id, costs)} cr/s`}
                  </span>
                </DropdownMenuItem>
              ))}
            </div>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/* ------------------------------ Seletor de ajuste -------------------------- */

function SettingPicker({
  label,
  value,
  onChange,
  icon: Icon,
  options,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  icon: ComponentType<{ className?: string }>
  options: [string, string][]
}) {
  const current = options.find(([id]) => id === value)?.[1] ?? options[0]?.[1] ?? ''
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          aria-label={label}
          title={label}
          className="h-9 w-auto gap-2 border-0 bg-secondary/60 px-2.5 text-xs sm:text-sm"
        >
          <Icon className="size-4 shrink-0 text-muted-foreground" />
          {current}
          <ChevronDown className="size-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {options.map(([id, text]) => (
          <DropdownMenuItem key={id} onSelect={() => onChange(id)} className={cn(id === value && 'bg-accent')}>
            <span className="flex-1">{text}</span>
            {id === value && <Check className="size-4 text-primary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
