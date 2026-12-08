import { ApiError } from '../api/client'
import { uploadMedia } from '../api/media'
import { createPost, fetchPost, updatePost } from '../api/posts'
import {
  archiveServerConflict, completeLocalSync, getPostFolder, listLocalPosts, loadLocalPost, readLocalMedia,
  saveLocalPost, setLocalSyncProblem, type LocalPost,
} from './localPosts'

const activeWorkspaces = new Set<string>()

function announceChange() {
  window.dispatchEvent(new Event('publisher-local-sync'))
}

async function uploadPendingMedia(post: LocalPost): Promise<LocalPost> {
  if (!post.media?.some((item) => item.serverId === null)) return post
  let current = post
  for (let index = 0; index < (current.media?.length ?? 0); index++) {
    const item = current.media![index]
    if (item.serverId !== null) continue
    const stored = await readLocalMedia(current.localId, item.fileName)
    const file = new File([stored], item.originalName || stored.name, { type: item.mimeType || stored.type })
    const asset = await uploadMedia(file)
    const media = [...current.media!]
    media[index] = { ...item, serverId: asset.id, mimeType: asset.mimeType }
    current = {
      ...current, media,
      payload: { ...current.payload, mediaAssetIds: media.map((entry) => entry.serverId)
        .filter((id): id is number => id !== null) },
    }
    // Save each uploaded ID so a later retry does not upload the same file again.
    await saveLocalPost(current)
  }
  return current
}

/** Retry locally saved drafts without turning an autosave into publication. */
export async function syncPendingDrafts(workspaceId: string, workspaceSlug?: string): Promise<void> {
  if (activeWorkspaces.has(workspaceId) || !navigator.onLine) return
  activeWorkspaces.add(workspaceId)
  try {
    const folder = await getPostFolder()
    if (!folder || await folder.queryPermission({ mode: 'readwrite' }) !== 'granted') return
    for (const queued of await listLocalPosts(workspaceId)) {
      let sent = await loadLocalPost(queued.key)
      if (!sent || sent.syncState !== 'pending' || sent.payload.status !== 'DRAFT') continue
      if (sent.serverId !== null && sent.serverRevision == null) {
        await setLocalSyncProblem(sent, 'conflict', 'Нет версии серверного поста. Откройте материал и проверьте редакцию.')
        announceChange()
        continue
      }
      try {
        sent = await uploadPendingMedia(sent)
        const response = sent.serverId === null
          ? await createPost(sent.payload, sent.localId)
          : await updatePost(sent.serverId, sent.payload, sent.serverRevision)
        const reconciled = await completeLocalSync(sent, response, workspaceSlug)
        if (reconciled.syncState === 'conflict') {
          try { await archiveServerConflict(reconciled, response) } catch { /* локальная версия остаётся сохранённой */ }
        }
      } catch (error) {
        const code = error instanceof ApiError ? error.status : 0
        const conflict = code === 409 || (code >= 400 && code < 500 && code !== 401 && code !== 403)
        let message = code === 409
          ? 'На сервере есть другая редакция. Локальный исходник сохранён.'
          : conflict ? 'Сервер отклонил черновик. Откройте его и проверьте данные.'
            : 'Черновик ожидает повторной отправки после восстановления связи.'
        if (code === 409 && sent.serverId !== null) {
          try { await archiveServerConflict(sent, await fetchPost(sent.serverId)) } catch {
            message += ' Серверную копию с медиа пока не удалось сохранить в папку.'
          }
        }
        try { await setLocalSyncProblem(sent, conflict ? 'conflict' : 'pending', message) } catch { /* IndexedDB already has the source */ }
      }
      announceChange()
    }
  } finally {
    activeWorkspaces.delete(workspaceId)
  }
}
