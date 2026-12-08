import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PostResponse } from '../api/types'
import { writeLocalConflictVersion, writeServerConflictVersion, type LocalPost } from './localPosts'

class MemoryDirectory {
  directories = new Map<string, MemoryDirectory>()
  files = new Map<string, Blob>()

  async getDirectoryHandle(name: string, options?: { create: boolean }): Promise<MemoryDirectory> {
    let child = this.directories.get(name)
    if (!child && options?.create) {
      child = new MemoryDirectory()
      this.directories.set(name, child)
    }
    if (!child) throw new DOMException('Missing directory', 'NotFoundError')
    return child
  }

  async getFileHandle(name: string, options?: { create: boolean }) {
    if (!this.files.has(name) && !options?.create) throw new DOMException('Missing file', 'NotFoundError')
    return {
      createWritable: async () => ({
        write: async (data: string | Blob) => { this.files.set(name, typeof data === 'string' ? new Blob([data]) : data) },
        close: async () => {},
      }),
      getFile: async () => new File([this.files.get(name)!], name),
    }
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('conflict archive', () => {
  it('keeps both readable texts and copies media into separate version folders', async () => {
    const root = new MemoryDirectory()
    const postDir = await (await root.getDirectoryHandle('publisher', { create: true }))
      .getDirectoryHandle('shared-uuid', { create: true })
    postDir.files.set('content.md', new Blob(['Локальный текст']))
    const localMedia = await postDir.getDirectoryHandle('media', { create: true })
    localMedia.files.set('photo.png', new Blob(['local image']))
    const local: LocalPost = {
      key: '1:12', localId: 'shared-uuid', serverId: 12, serverRevision: 1,
      savedAt: '2026-12-08T10:00:00Z', editId: 'edit-1', syncState: 'conflict',
      payload: {
        title: 'Локальный заголовок', slug: 'post', excerpt: '', bodySource: 'Локальный текст',
        bodyHtml: '<p>Локальный текст</p>', status: 'DRAFT', visibility: 'PRIVATE',
        categoryId: null, tagIds: [], aiGenerated: false, mediaAssetIds: [],
      },
      media: [{ fileName: 'photo.png', mimeType: 'image/png', serverId: null, originalName: 'photo.png' }],
    }
    const remote = {
      id: 12, localId: 'shared-uuid', contentRevision: 2, title: 'Серверный заголовок',
      slug: 'post', excerpt: '', bodySource: 'Серверный текст', bodyHtml: '<p>Серверный текст</p>',
      status: 'DRAFT', visibility: 'PRIVATE', categoryId: null, tags: [], aiGenerated: false,
      socialPublishEnabled: false, publishChannelTypes: [], scheduledPublishAt: null,
      updatedAt: '2026-12-08T11:00:00Z', publishedAt: null, outbound: [],
      media: [{ mediaAssetId: 9, mimeType: 'image/jpeg', sortOrder: 0, altText: null, caption: null }],
    } as unknown as PostResponse
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(['server image']) }))

    await writeServerConflictVersion(root as never, local, remote)
    await writeLocalConflictVersion(root as never, local)

    const versions = await postDir.getDirectoryHandle('conflicts')
    const server = await versions.getDirectoryHandle('server-r2')
    const savedLocal = await versions.getDirectoryHandle('local-edit-1')
    expect(await (await server.getFileHandle('content.md')).getFile().then((file) => file.text())).toBe('Серверный текст')
    expect(await (await savedLocal.getFileHandle('content.md')).getFile().then((file) => file.text())).toBe('Локальный текст')
    expect(JSON.parse(await (await server.getFileHandle('parameters.json')).getFile().then((file) => file.text())).payload.title)
      .toBe('Серверный заголовок')
    expect(await (await (await server.getDirectoryHandle('media')).getFileHandle('server-9.jpg')).getFile().then((file) => file.text()))
      .toBe('server image')
    expect(await (await (await savedLocal.getDirectoryHandle('media')).getFileHandle('photo.png')).getFile().then((file) => file.text()))
      .toBe('local image')
    expect(await (await postDir.getFileHandle('content.md')).getFile().then((file) => file.text())).toBe('Локальный текст')
  })
})
