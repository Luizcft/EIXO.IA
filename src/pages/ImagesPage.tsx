import { useEffect, useRef, useState, type ComponentType } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Check,
  ChevronDown,
  Download,
  Frame,
  Gem,
  Image as ImageIcon,
  Layers,
  LoaderCircle,
  Paperclip,
  Pencil,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  DEFAULT_IMAGE_MODEL,
  IMAGE_MODEL_CATEGORIES,
  IMAGE_MODELS,
  imageCostFor,
  type ImageModelCategory,
} from '@shared/providers'
import type { ImageItem } from '@shared/types'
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
import { useImageCosts, useImages } from '@/lib/hooks'
import { cn } from '@/lib/utils'

const SIZE_OPTIONS: [string, string][] = [
  ['1024x1024', '1:1'],
  ['1536x1024', '3:2'],
  ['1024x1536', '2:3'],
  ['auto', 'Automática'],
]
const QUALITY_OPTIONS: [string, string][] = [
  ['low', 'Baixa'],
  ['medium', 'Média'],
  ['high', 'Alta'],
  ['xhigh', 'Extra alta'],
  ['max', 'Máxima'],
  ['auto', 'Automática'],
]
const BACKGROUND_OPTIONS: [string, string][] = [
  ['auto', 'Automático'],
  ['opaque', 'Opaco'],
  ['transparent', 'Transparente'],
]

export function ImagesPage() {
  return (
    <AppShell section="images">
      <ImagesContent />
    </AppShell>
  )
}

function ImagesContent() {
  const queryClient = useQueryClient()
  const { data: costs } = useImageCosts()
  const { data: images = [], isLoading } = useImages()

  const [prompt, setPrompt] = useState('')
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [size, setSize] = useState('1024x1024')
  const [quality, setQuality] = useState('medium')
  const [background, setBackground] = useState('auto')
  const [modelId, setModelId] = useState(DEFAULT_IMAGE_MODEL)
  const [files, setFiles] = useState<File[]>([])
  const [previews, setPreviews] = useState<string[]>([])
  const [lightbox, setLightbox] = useState<ImageItem | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const selectedModel = IMAGE_MODELS.find((m) => m.id === modelId) ?? IMAGE_MODELS[0]
  const isOpenAI = selectedModel.provider === 'openai'
  const cost = costs === undefined ? undefined : imageCostFor(modelId, costs)

  useEffect(() => {
    const urls = files.map((file) => URL.createObjectURL(file))
    setPreviews(urls)
    return () => urls.forEach((url) => URL.revokeObjectURL(url))
  }, [files])

  const generate = async () => {
    if (prompt.trim().length < 3 || generating || cost === undefined) return
    setGenerating(true)
    setError('')
    try {
      const form = new FormData()
      for (const [key, value] of Object.entries({ prompt, model: modelId, size, quality, background })) {
        form.set(key, value)
      }
      files.forEach((file) => form.append('image[]', file))
      await api('/generate-image', { method: 'POST', body: form })
      setPrompt('')
      setFiles([])
      await queryClient.invalidateQueries({ queryKey: ['images'] })
    } catch (err) {
      const message = getErrorMessage(err, 'Erro ao gerar imagem.')
      setError(message)
      toast.error(message)
    } finally {
      setGenerating(false)
      void queryClient.invalidateQueries({ queryKey: ['profile'] })
    }
  }

  const fetchBlob = async (url: string) => {
    const response = await fetch(url)
    if (!response.ok) throw new Error('fetch failed')
    return response.blob()
  }

  const downloadImage = async (image: ImageItem) => {
    try {
      const blob = await fetchBlob(image.url)
      const objectUrl = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = objectUrl
      anchor.download = `eixoia-${image.id}.png`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
    } catch {
      window.open(image.url, '_blank', 'noopener')
    }
  }

  const editImage = async (image: ImageItem) => {
    if (files.length >= 4) {
      toast.error('Você já anexou 4 imagens. Remova uma para editar esta.')
      return
    }
    try {
      const blob = await fetchBlob(image.url)
      const type = ['image/png', 'image/jpeg', 'image/webp'].includes(blob.type) ? blob.type : 'image/png'
      const file = new File([blob], `imagem-${image.id}.${type.split('/')[1]}`, { type })
      setFiles((current) => [...current, file])
      setPrompt('')
      toast.success('Imagem anexada. Descreva as alterações e clique em Gerar.')
      window.setTimeout(() => textareaRef.current?.focus(), 50)
    } catch {
      toast.error('Não foi possível carregar a imagem para edição.')
    }
  }

  const deleteImage = async (image: ImageItem) => {
    if (!window.confirm('Excluir esta imagem?')) return
    try {
      await api(`/images/${image.id}`, { method: 'DELETE' })
      void queryClient.invalidateQueries({ queryKey: ['images'] })
    } catch {
      toast.error('Não foi possível excluir a imagem.')
    }
  }

  return (
    <div className="mx-auto flex min-h-full max-w-6xl flex-col px-4 pt-7 sm:px-8">
      <div className="mb-6 flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold">Criar imagens</h1>
        <span className="text-xs text-muted-foreground">{images.length} imagens</span>
      </div>

      <div className="flex-1 pb-8">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(generating || isLoading) && (
            <div
              className="flex aspect-square flex-col items-center justify-center gap-3 rounded-lg border border-border bg-secondary/40"
              aria-live="polite"
            >
              <LoaderCircle className="size-7 animate-spin text-primary" />
              <span className="text-sm text-muted-foreground">{generating ? 'Criando imagem…' : 'Carregando…'}</span>
            </div>
          )}

          {images.map((image) => (
            <figure
              key={image.id}
              className="group relative overflow-hidden rounded-lg border border-border bg-card"
            >
              <button
                type="button"
                onClick={() => setLightbox(image)}
                aria-label={`Abrir imagem: ${image.prompt}`}
                className="block h-auto w-full rounded-none p-0"
              >
                <img
                  src={image.url}
                  alt={image.prompt}
                  loading="lazy"
                  className="aspect-square w-full object-cover transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transition-none"
                />
              </button>
              <figcaption className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end gap-2 bg-gradient-to-t from-background/95 via-background/70 to-transparent px-3 pt-10 pb-2.5 opacity-0 transition-opacity duration-200 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                <span className="line-clamp-2 min-w-0 flex-1 text-sm font-medium text-foreground">{image.prompt}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => void editImage(image)}
                  aria-label="Editar imagem"
                  title="Editar imagem"
                  className="pointer-events-auto"
                >
                  <Pencil className="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => void downloadImage(image)}
                  aria-label="Baixar imagem"
                  title="Baixar imagem"
                  className="pointer-events-auto"
                >
                  <Download className="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => void deleteImage(image)}
                  aria-label="Excluir imagem"
                  title="Excluir imagem"
                  className="pointer-events-auto text-destructive"
                >
                  <Trash2 className="size-4" />
                </Button>
              </figcaption>
            </figure>
          ))}
        </div>

        {!generating && !isLoading && images.length === 0 && (
          <div className="flex min-h-64 flex-col items-center justify-center gap-4 text-muted-foreground">
            <ImageIcon className="size-12 stroke-1" />
            <p className="text-sm">Sua galeria está vazia</p>
          </div>
        )}
      </div>

      <div className="sticky bottom-0 bg-background pt-3 pb-5">
        <div className="overflow-hidden rounded-lg border border-input bg-card">
          {files.length > 0 && (
            <div className="flex flex-wrap gap-3 px-4 pt-4">
              {files.map((file, index) => (
                <div key={`${file.name}-${index}`} className="relative">
                  <img
                    src={previews[index]}
                    alt={`Referência ${index + 1}: ${file.name}`}
                    className="size-16 rounded-md border border-border object-cover"
                  />
                  <Button
                    variant="secondary"
                    size="iconSm"
                    className="absolute -top-2 -right-2 size-6 rounded-full"
                    aria-label={`Remover referência ${index + 1}`}
                    onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}
                  >
                    <X className="size-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          )}

          <textarea
            ref={textareaRef}
            aria-label="Descrição da imagem"
            maxLength={2000}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            rows={3}
            placeholder={
              files.length
                ? 'Descreva as alterações para as imagens de referência…'
                : 'Descreva a imagem que você quer criar…'
            }
            disabled={generating}
            className="block w-full resize-none bg-transparent p-4 text-sm outline-none placeholder:text-muted-foreground disabled:opacity-60"
          />

          <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              className="hidden"
              onChange={(event) => {
                const selected = Array.from(event.target.files ?? [])
                const invalid = selected.some(
                  (file) =>
                    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024,
                )
                if (invalid || files.length + selected.length > 4) {
                  toast.error('Anexe até 4 imagens PNG, JPG ou WebP, com até 10 MB cada.')
                } else {
                  setFiles((current) => [...current, ...selected])
                }
                event.target.value = ''
              }}
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label="Anexar referência"
              title="Anexar referência"
              disabled={generating || files.length >= 4}
              onClick={() => fileInputRef.current?.click()}
            >
              <Paperclip className="size-4" />
            </Button>

            <ImageModelPicker value={modelId} onChange={setModelId} costs={costs} />

            <fieldset
              disabled={generating || !isOpenAI}
              title={isOpenAI ? undefined : 'Ajustes disponíveis só nos modelos GPT Image'}
              className={cn('flex flex-wrap gap-2', !isOpenAI && 'opacity-50')}
            >
              <SettingPicker label="Proporção" value={size} onChange={setSize} icon={Frame} options={SIZE_OPTIONS} />
              <SettingPicker
                label="Qualidade"
                value={quality}
                onChange={setQuality}
                icon={Gem}
                options={QUALITY_OPTIONS}
              />
              <SettingPicker
                label="Fundo"
                value={background}
                onChange={setBackground}
                icon={Layers}
                options={BACKGROUND_OPTIONS}
              />
            </fieldset>

            <Button
              onClick={() => void generate()}
              disabled={generating || prompt.trim().length < 3 || cost === undefined}
              className="ml-auto gap-2 bg-gradient-primary"
            >
              {generating ? <LoaderCircle className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
              <span>{generating ? 'Gerando…' : 'Gerar'}</span>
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
          {lightbox && (
            <img src={lightbox.url} alt={lightbox.prompt} className="max-h-[70vh] w-full rounded-md object-contain" />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

/* --------------------------- Seletor de modelo ---------------------------- */

function ImageModelPicker({
  value,
  onChange,
  costs,
}: {
  value: string
  onChange: (id: string) => void
  costs?: Record<string, number>
}) {
  const selected = IMAGE_MODELS.find((m) => m.id === value) ?? IMAGE_MODELS[0]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 gap-2 bg-secondary/60 px-2.5 text-xs sm:text-sm" aria-label="Modelo de imagem">
          <ProviderBadge provider={selected.provider} />
          {selected.name}
          <ChevronDown className="size-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80">
        {IMAGE_MODEL_CATEGORIES.map(([category, label], index) => (
          <div key={category}>
            {index > 0 && <DropdownMenuSeparator />}
            <DropdownMenuLabel>{label}</DropdownMenuLabel>
            {IMAGE_MODELS.filter((m) => m.category === (category as ImageModelCategory)).map((model) => (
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
                  {costs === undefined ? '…' : `${imageCostFor(model.id, costs)} cr`}
                </span>
              </DropdownMenuItem>
            ))}
          </div>
        ))}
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
