import { describe, expect, it } from 'vitest'
import type { PostResponse } from '../api/types'
import { deserializePost, localPostKey, serializePost, serverPostToLocal, shouldCacheServerPost, type LocalPost } from './localPosts'

describe('portable post source', () => {
  it('keeps identity, publishing metadata and readable Markdown text', () => {
    const post: LocalPost = {
      key: localPostKey('42', 'a1b2c3'),
      localId: 'a1b2c3',
      serverId: null,
      serverRevision: null,
      savedAt: '2026-10-07T10:00:00.000Z',
      payload: {
        title: 'Заметка: «кавычки»', slug: 'note', excerpt: 'Кратко',
        bodySource: '# Заголовок\n\nТекст на русском.', bodyHtml: '<h1>Заголовок</h1>',
        status: 'DRAFT', visibility: 'PRIVATE', categoryId: null, tagIds: [],
        aiGenerated: false, mediaAssetIds: [], socialPublishEnabled: false,
        publishChannels: null, scheduledPublishAt: null,
      },
    }
    const source = serializePost(post)
    expect(source).toContain('local_id: "a1b2c3"')
    expect(source).toContain('title: "Заметка: «кавычки»"')
    expect(source).toContain('status: "DRAFT"')
    expect(source).toContain('\n---\n\n# Заголовок\n\nТекст на русском.\n')
    expect(deserializePost(source)).toEqual(post)
    expect(localPostKey('42', 7)).toBe('42:7')
  })
})

describe('server post on another device', () => {
  it('uses the stable ID and includes ordered media in a readable local source', () => {
    const response = {
      id: 27, localId: 'shared-uuid', contentRevision: 3, title: 'Удалённая статья', slug: 'remote',
      excerpt: 'Аннотация', bodySource: '# Текст', bodyHtml: '<h1>Текст</h1>',
      status: 'DRAFT', visibility: 'PRIVATE', categoryId: null, tags: [], aiGenerated: false,
      socialPublishEnabled: false, publishChannelTypes: [], scheduledPublishAt: null,
      createdAt: '2026-12-08T10:00:00Z', updatedAt: '2026-12-08T12:00:00Z',
      publishedAt: null, outbound: [], aiTokensTotal: 0, scheduleMissed: false,
      lateScheduleReleased: true, channelSyndicationBlocked: false,
      media: [
        { mediaAssetId: 8, mimeType: 'image/png', sortOrder: 2, altText: null, caption: null },
        { mediaAssetId: 5, mimeType: 'image/jpeg', sortOrder: 1, altText: null, caption: null },
      ],
    } satisfies PostResponse
    const local = serverPostToLocal('7', response, 'author')
    expect(local).toMatchObject({
      key: '7:27', localId: 'shared-uuid', serverRevision: 3, syncState: 'synced',
      payload: { title: 'Удалённая статья', bodySource: '# Текст', mediaAssetIds: [5, 8] },
      media: [{ fileName: 'server-5.jpg', serverId: 5 }, { fileName: 'server-8.png', serverId: 8 }],
    })
    expect(serializePost(local)).toContain('\n---\n\n# Текст\n')
    expect(shouldCacheServerPost(undefined, response)).toBe(true)
    expect(shouldCacheServerPost(local, response)).toBe(false)
    expect(shouldCacheServerPost({ ...local, syncState: 'pending', serverRevision: 1 }, response)).toBe(false)
    expect(shouldCacheServerPost({ ...local, syncState: 'conflict', serverRevision: 1 }, response)).toBe(false)
    expect(shouldCacheServerPost({ ...local, serverRevision: 1 }, response)).toBe(true)
  })
})
