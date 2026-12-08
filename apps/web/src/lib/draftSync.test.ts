import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { uploadMedia } from '../api/media'
import { createPost, fetchPost, updatePost } from '../api/posts'
import {
  archiveServerConflict, completeLocalSync, getPostFolder, listLocalPosts, loadLocalPost, readLocalMedia,
  saveLocalPost, setLocalSyncProblem, type LocalPost,
} from './localPosts'
import { syncPendingDrafts } from './draftSync'

vi.mock('../api/media', () => ({ uploadMedia: vi.fn() }))
vi.mock('../api/posts', () => ({ createPost: vi.fn(), fetchPost: vi.fn(), updatePost: vi.fn() }))
vi.mock('./localPosts', () => ({
  archiveServerConflict: vi.fn(), completeLocalSync: vi.fn(), getPostFolder: vi.fn(), listLocalPosts: vi.fn(), loadLocalPost: vi.fn(),
  readLocalMedia: vi.fn(), saveLocalPost: vi.fn(), setLocalSyncProblem: vi.fn(),
}))

const draft: LocalPost = {
  key: '7:local-uuid', localId: 'local-uuid', serverId: null, serverRevision: null,
  savedAt: '2026-12-08T10:00:00Z', editId: 'edit-1', syncState: 'pending',
  payload: {
    title: 'Черновик', slug: '', excerpt: '', bodySource: 'Текст', bodyHtml: '<p>Текст</p>',
    visibility: 'PRIVATE', status: 'DRAFT', categoryId: null, tagIds: [], aiGenerated: false,
    mediaAssetIds: [], socialPublishEnabled: true, publishChannels: null, scheduledPublishAt: null,
  },
  media: [],
}

describe('background draft sync', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getPostFolder).mockResolvedValue({ queryPermission: vi.fn().mockResolvedValue('granted') } as never)
    vi.mocked(listLocalPosts).mockResolvedValue([draft])
    vi.mocked(loadLocalPost).mockResolvedValue(draft)
    vi.mocked(createPost).mockResolvedValue({ id: 10, contentRevision: 0 } as never)
    vi.mocked(completeLocalSync).mockResolvedValue({ ...draft, key: '7:10', serverId: 10, syncState: 'synced' })
  })

  it('retries a saved draft using its stable local ID', async () => {
    await syncPendingDrafts('7', 'author')
    expect(createPost).toHaveBeenCalledWith(draft.payload, draft.localId)
    expect(completeLocalSync).toHaveBeenCalledWith(draft, expect.objectContaining({ id: 10 }), 'author')
  })

  it('does not publish a pending post or send without folder permission', async () => {
    vi.mocked(loadLocalPost).mockResolvedValue({ ...draft, payload: { ...draft.payload, status: 'PUBLISHED' } })
    await syncPendingDrafts('7')
    expect(createPost).not.toHaveBeenCalled()
    vi.mocked(loadLocalPost).mockResolvedValue(draft)
    vi.mocked(getPostFolder).mockResolvedValue({ queryPermission: vi.fn().mockResolvedValue('prompt') } as never)
    await syncPendingDrafts('7')
    expect(createPost).not.toHaveBeenCalled()
  })

  it('keeps a stale server edit local and marks a conflict', async () => {
    const existing = { ...draft, key: '7:10', serverId: 10, serverRevision: 2 }
    vi.mocked(listLocalPosts).mockResolvedValue([existing])
    vi.mocked(loadLocalPost).mockResolvedValue(existing)
    vi.mocked(updatePost).mockRejectedValue(new ApiError(409, 'Conflict'))
    vi.mocked(fetchPost).mockResolvedValue({ id: 10, contentRevision: 3 } as never)
    await syncPendingDrafts('7')
    expect(updatePost).toHaveBeenCalledWith(10, existing.payload, 2)
    expect(archiveServerConflict).toHaveBeenCalledWith(existing, expect.objectContaining({ contentRevision: 3 }))
    expect(setLocalSyncProblem).toHaveBeenCalledWith(existing, 'conflict', expect.any(String))
  })

  it('records uploaded media IDs before creating the post', async () => {
    const withMedia = { ...draft, media: [{ fileName: 'photo.png', mimeType: 'image/png', serverId: null, originalName: 'photo.png' }] }
    vi.mocked(listLocalPosts).mockResolvedValue([withMedia])
    vi.mocked(loadLocalPost).mockResolvedValue(withMedia)
    vi.mocked(readLocalMedia).mockResolvedValue(new File(['image'], 'photo.png', { type: 'image/png' }))
    vi.mocked(uploadMedia).mockResolvedValue({ id: 22, mimeType: 'image/png' } as never)
    await syncPendingDrafts('7')
    expect(saveLocalPost).toHaveBeenCalledWith(expect.objectContaining({
      payload: expect.objectContaining({ mediaAssetIds: [22] }),
    }))
    expect(vi.mocked(saveLocalPost).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(createPost).mock.invocationCallOrder[0])
  })
})
