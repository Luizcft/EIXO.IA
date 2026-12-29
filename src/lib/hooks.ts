import { useCallback, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { NITRO_MODEL, NITRO_MODEL_NAME, NITRO_DESCRIPTION, type ImageModelOption } from '@shared/providers'
import type { Conversation, ImageItem, ModelInfo, PixSettings, Profile, Project } from '@shared/types'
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
  isNitro: true,
}

export function useModels() {
  return useQuery({
    queryKey: ['models'],
    queryFn: () => api<ModelInfo[]>('/models'),
    staleTime: 60_000,
  })
}

/** Modelos que o Eixo Nitro pode escolher (todos os habilitados; prefere os que não são :free). */
export function nitroCandidates(models: ModelInfo[]): ModelInfo[] {
  const paid = models.filter((m) => !m.id.endsWith(':free'))
  return paid.length ? paid : models
}

/** Seleção global de modelo (compartilhada entre header, home, chat, agentes). */
export function useModelSelection() {
  const { data: models = [] } = useModels()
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
