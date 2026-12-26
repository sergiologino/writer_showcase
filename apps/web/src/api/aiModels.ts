import { apiFetch } from './client'

export const studioModelTypes = {
  chat: 'Текст',
  image_generation: 'Иллюстрации',
  image_edit: 'Изображения по референсу',
  video_generation: 'Видео',
} as const

export type StudioModelType = keyof typeof studioModelTypes

export interface StudioModel {
  name: string
  displayName: string
  networkType: string
  modelName: string
}

export function fetchStudioModels(): Promise<StudioModel[]> {
  return apiFetch('/api/ai/studio/models')
}

export function readStudioModel(userId: number, type: StudioModelType): string {
  return localStorage.getItem(`publisher.ai.model.${userId}.${type}`) ?? ''
}

export function saveStudioModel(userId: number, type: StudioModelType, name: string): void {
  const key = `publisher.ai.model.${userId}.${type}`
  if (name) localStorage.setItem(key, name)
  else localStorage.removeItem(key)
}
