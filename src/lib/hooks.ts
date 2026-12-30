import { useCallback, useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  NITRO_MODEL,
  NITRO_MODEL_NAME,
  NITRO_DESCRIPTION,
  type ImageModelOption,
  type VideoModelOption,
} from '@shared/providers'
import type { Conversation, ImageItem, ModelInfo, PixSettings, Profile, Project, VideoItem } from '@shared/types'
import { api } from './api'

const MODEL_STORAGE_KEY = 'eixo:model'
const modelListeners = new Set<(value: string | null) => void>()

function broadcastModel(value: string | null) {
  try {
    if (value === null) localStorage.removeItem(MODEL_STORAGE_KEY)
    else localStorage.setItem(MODEL_STORAGE_KEY, value)
  } catch {
    /* ignore */
  }
  modelListeners.forEach((listener) => listener(value))
}

export type SelectedModel = ModelInfo & { isNitro?: boolean }

const nitroModel: SelectedModel = {
  id: NITRO_MODEL,
  name: NITRO_MODEL_NAME,
  provider: '',
  description: NITRO_DESCRIPTION,
  cost: 0,
  enabled: true,
  sort_order: 0,
  kind: 'chat',
  isNitro: true,
}

/** Um modelo só pode ser usado no chat quando o tipo principal dele é "chat". */
export function isChatModel(model: { kind?: string | null }): boolean {
  return !model.kind || model.kind === 'chat'
}

export function useModels() {
  return useQuery({
    queryKey: ['models'],
    queryFn: () => api<ModelInfo[]>('/models'),
    staleTime: 60_000,
  })
}

/** Modelos de chat habilitados (exclui modelos de imagem e vídeo). */
export function useChatModels() {
  const query = useModels()
  const chatModels = useMemo(() => (query.data ?? []).filter(isChatModel), [query.data])
  return { ...query, data: chatModels }
}

/** Modelos que o Eixo Nitro pode escolher (apenas chat; prefere os que não são :free). */
export function nitroCandidates(models: ModelInfo[]): ModelInfo[] {
  const chat = models.filter(isChatModel)
  const paid = chat.filter((m) => !m.id.endsWith(':free'))
  return paid.length ? paid : chat
}

/** Seleção global de modelo (compartilhada entre header, home, chat, agentes). */
export function useModelSelection() {
  const { data: allModels = [] } = useModels()
  const models = useMemo(() => allModels.filter(isChatModel), [allModels])
  const [stored, setStored] = useState<string | null>(() => {
    try {
      return localStorage.getItem(MODEL_STORAGE_KEY)
    } catch {
      return null
    }
  })

  useEffect(() => {
    const listener = (value: string | null) => setStored(value)
    modelListeners.add(listener)
    const onStorage = (event: StorageEvent) => {
      if (event.key === MODEL_STORAGE_KEY) setStored(event.newValue)
    }
    window.addEventListener('storage', onStorage)
    return () => {
      modelListeners.delete(listener)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  const explicit = stored && stored !== NITRO_MODEL ? models.find((m) => m.id === stored) : undefined
  const isNitro = !explicit
  const model: SelectedModel | null = explicit ?? (models.length ? nitroModel : null)

  const setModel = useCallback((id: string) => {
    broadcastModel(id)
  }, [])

  return { model, models, setModel, isNitro }
}

export function useProfile(enabled = true) {
  return useQuery({
    queryKey: ['profile'],
    queryFn: () => api<Profile>('/profile'),
    enabled,
    staleTime: 10_000,
  })
}

export function useConversations(enabled = true) {
  return useQuery({
    queryKey: ['conversations'],
    queryFn: () => api<Conversation[]>('/conversations'),
    enabled,
    staleTime: 10_000,
  })
}

export function useProjects(enabled = true) {
  return useQuery({
    queryKey: ['projects'],
    queryFn: () => api<Project[]>('/projects'),
    enabled,
    staleTime: 10_000,
  })
}

export function useImageCosts() {
  return useQuery({
    queryKey: ['image-costs'],
    queryFn: () => api<{ costs: Record<string, number> }>('/image-costs').then((r) => r.costs),
    staleTime: 30_000,
  })
}

export function useImageOptions() {
  return useQuery({
    queryKey: ['image-options'],
    queryFn: () =>
      api<{ models: ImageModelOption[]; categories: [string, string][]; costs: Record<string, number> }>('/image-options'),
    staleTime: 30_000,
  })
}

export function useVideoCosts() {
  return useQuery({
    queryKey: ['video-costs'],
    queryFn: () => api<{ costs: Record<string, number> }>('/video-costs').then((r) => r.costs),
    staleTime: 30_000,
  })
}

export function useVideoOptions() {
  return useQuery({
    queryKey: ['video-options'],
    queryFn: () =>
      api<{ models: VideoModelOption[]; categories: [string, string][]; costs: Record<string, number> }>('/video-options'),
    staleTime: 30_000,
  })
}

export function useVideos() {
  return useQuery({
    queryKey: ['videos'],
    queryFn: () => api<VideoItem[]>('/videos'),
    staleTime: 2_000,
    // Enquanto houver vídeo em geração, atualiza a lista a cada 3 segundos.
    refetchInterval: (query) => (query.state.data?.some((video) => video.status === 'processing') ? 3_000 : false),
  })
}

export function usePixSettings() {
  return useQuery({
    queryKey: ['pix-settings'],
    queryFn: () => api<PixSettings>('/pix-settings'),
    staleTime: 30_000,
  })
}

export function useImages() {
  return useQuery({
    queryKey: ['images'],
    queryFn: () => api<ImageItem[]>('/images'),
    staleTime: 5_000,
  })
}
