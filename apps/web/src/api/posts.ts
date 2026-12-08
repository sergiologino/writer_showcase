import { apiFetch } from './client'
import type { ChannelType, PageDto, PostResponse, PostStatus, PostVisibility } from './types'

export function fetchPostPage(params: {
  status?: PostStatus
  q?: string
  page?: number
  size?: number
}): Promise<PageDto<PostResponse>> {
  const sp = new URLSearchParams()
  if (params.status) {
    sp.set('status', params.status)
  }
  if (params.q) {
    sp.set('q', params.q)
  }
  sp.set('page', String(params.page ?? 0))
  sp.set('size', String(params.size ?? 20))
  return apiFetch<PageDto<PostResponse>>(`/api/posts?${sp.toString()}`)
}

export function fetchPost(id: number): Promise<PostResponse> {
  return apiFetch<PostResponse>(`/api/posts/${id}`)
}

export interface PostPayload {
  title: string
  slug: string
  excerpt: string
  bodySource: string
  bodyHtml: string
  visibility: PostVisibility
  status: PostStatus
  categoryId: number | null
  tagIds: number[]
  aiGenerated: boolean
  mediaAssetIds: number[]
  socialPublishEnabled?: boolean
  /** Явный список каналов; при включённой соцпубликации пустой массив = все каналы workspace. */
  publishChannels?: ChannelType[] | null
  /** План публикации; null — не задано (при create) или оставить как есть (если бэкенд не меняет при null). */
  scheduledPublishAt?: string | null
}

export function createPost(payload: PostPayload, localId?: string): Promise<PostResponse> {
  return apiFetch<PostResponse>('/api/posts', {
    method: 'POST',
    headers: localId ? { 'X-Local-Post-Id': localId } : undefined,
    body: JSON.stringify(payload),
  })
}

export function updatePost(id: number, payload: PostPayload, contentRevision?: number | null): Promise<PostResponse> {
  return apiFetch<PostResponse>(`/api/posts/${id}`, {
    method: 'PUT',
    headers: contentRevision == null ? undefined : { 'X-Post-Revision': String(contentRevision) },
    body: JSON.stringify(payload),
  })
}

export function unpublishPost(id: number, workspaceId: number): Promise<PostResponse> {
  return apiFetch<PostResponse>(`/api/posts/${id}/unpublish`, {
    method: 'PATCH',
    headers: { 'X-Workspace-Id': String(workspaceId) },
  })
}

export function fetchPublicPosts(
  workspaceSlug: string,
  page: number
): Promise<PageDto<import('./types').PublicPostSummary>> {
  const sp = new URLSearchParams({ page: String(page), size: '20' })
  return apiFetch(`/api/public/w/${encodeURIComponent(workspaceSlug)}/posts?${sp}`)
}

export function fetchPublicPost(workspaceSlug: string, postSlug: string) {
  return apiFetch<import('./types').PublicPostDetail>(
    `/api/public/w/${encodeURIComponent(workspaceSlug)}/posts/${encodeURIComponent(postSlug)}`
  )
}
