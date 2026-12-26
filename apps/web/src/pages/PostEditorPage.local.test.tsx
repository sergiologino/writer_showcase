import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { studioInvoke } from '../api/aiStudio'
import { uploadMedia } from '../api/media'
import { createPost, fetchPost, updatePost } from '../api/posts'
import { acceptServerPost, archiveServerConflict, cacheServerPost, choosePostFolder, completeLocalSync, ensurePostFolderWriteAccess, loadLocalPost, saveLocalPost, saveSelectedMedia } from '../lib/localPosts'
import { PostEditorPage } from './PostEditorPage'

vi.mock('../api/categories', () => ({ fetchCategories: vi.fn().mockResolvedValue([]), createCategory: vi.fn() }))
vi.mock('../api/channels', () => ({ fetchWorkspaceChannels: vi.fn().mockResolvedValue([]) }))
vi.mock('../api/posts', () => ({ createPost: vi.fn(), updatePost: vi.fn(), fetchPost: vi.fn() }))
vi.mock('../api/aiStudio', () => ({ studioInvoke: vi.fn() }))
vi.mock('../api/media', () => ({ uploadMedia: vi.fn() }))
vi.mock('../components/LocalMediaThumb', () => ({ LocalMediaThumb: () => <span>Локальное превью</span> }))
vi.mock('../lib/localPosts', () => ({
  localPostKey: (workspace: string, id: number | string) => `${workspace}:${id}`,
  getPostFolder: vi.fn().mockResolvedValue(undefined),
  archiveServerConflict: vi.fn().mockResolvedValue(undefined),
  acceptServerPost: vi.fn(),
  cacheServerPost: vi.fn().mockResolvedValue(false),
  loadLocalPost: vi.fn().mockResolvedValue(undefined),
  publicationFromResponse: vi.fn().mockReturnValue({ publishedAt: null, publicUrl: null, channels: [] }),
  saveLocalPost: vi.fn(),
  saveSelectedMedia: vi.fn(),
  completeLocalSync: vi.fn(),
  setLocalSyncProblem: vi.fn(),
  choosePostFolder: vi.fn(),
  ensurePostFolderWriteAccess: vi.fn(),
  folderPickerAvailable: vi.fn().mockReturnValue(true),
}))

describe('local-first save in the editor', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(loadLocalPost).mockResolvedValue(undefined)
    vi.mocked(completeLocalSync).mockResolvedValue({ syncState: 'synced' } as Awaited<ReturnType<typeof completeLocalSync>>)
    localStorage.setItem('workspaceId', '1')
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('does not send a post to the API when the local source cannot be written', async () => {
    vi.mocked(saveLocalPost).mockRejectedValue(new Error('Нет доступа к папке'))
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/app/posts/new']}>
          <Routes><Route path="/app/posts/new" element={<PostEditorPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    fireEvent.change(screen.getByLabelText('Заголовок'), { target: { value: 'Локальная статья' } })
    fireEvent.click(screen.getByRole('button', { name: /^Сохранить черновик$/ }))
    await waitFor(() => expect(screen.getByText('Нет доступа к папке')).toBeInTheDocument())
    expect(createPost).not.toHaveBeenCalled()
  })

  it('writes the local source before creating a server post', async () => {
    vi.mocked(saveLocalPost).mockResolvedValue(undefined)
    vi.mocked(createPost).mockResolvedValue({ id: 17 } as Awaited<ReturnType<typeof createPost>>)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/app/posts/new']}>
          <Routes><Route path="/app/posts/new" element={<PostEditorPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    fireEvent.change(screen.getByLabelText('Заголовок'), { target: { value: 'Сначала файл' } })
    fireEvent.click(screen.getByRole('button', { name: /^Сохранить черновик$/ }))
    await waitFor(() => expect(createPost).toHaveBeenCalledTimes(1))
    expect(vi.mocked(saveLocalPost).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(createPost).mock.invocationCallOrder[0])
    const saved = vi.mocked(saveLocalPost).mock.calls[0][0]
    expect(createPost).toHaveBeenCalledWith(expect.any(Object), saved.localId)
  })

  it('keeps a conflicting local edit visible and asks before replacing the server version', async () => {
    const server: Awaited<ReturnType<typeof fetchPost>> = {
      id: 7, localId: 'stable-local-id', contentRevision: 2,
      title: 'Версия сервера', slug: 'post', excerpt: '', bodySource: 'Серверный текст', bodyHtml: '<p>Серверный текст</p>',
      status: 'DRAFT', visibility: 'PRIVATE', categoryId: null, media: [], updatedAt: '2026-12-08T12:00:00Z',
      createdAt: '2026-12-08T10:00:00Z', publishedAt: null, tags: [], outbound: [],
      scheduleMissed: false, lateScheduleReleased: true, channelSyndicationBlocked: false,
      socialPublishEnabled: false, publishChannelTypes: [], aiGenerated: false, aiTokensTotal: 0, scheduledPublishAt: null,
    }
    vi.mocked(fetchPost).mockResolvedValue(server)
    vi.mocked(loadLocalPost).mockResolvedValue({
      key: '1:7', localId: 'stable-local-id', serverId: 7, serverRevision: 1,
      savedAt: '2026-12-08T11:00:00Z', syncState: 'conflict', syncError: 'Разные редакции',
      payload: {
        title: 'Локальная версия', slug: 'post', excerpt: '', bodySource: 'Локальный текст', bodyHtml: '<p>Локальный текст</p>',
        status: 'DRAFT', visibility: 'PRIVATE', categoryId: null, tagIds: [], aiGenerated: false,
        mediaAssetIds: [], socialPublishEnabled: false, publishChannels: null, scheduledPublishAt: null,
      },
    })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/posts/7']}><Routes>
        <Route path="/app/posts/:id" element={<PostEditorPage />} />
      </Routes></MemoryRouter>
    </QueryClientProvider>)
    expect(await screen.findByDisplayValue('Локальный текст')).toBeInTheDocument()
    expect(screen.getByText('Посмотреть серверную редакцию')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Сохранить черновик$/ }))
    await waitFor(() => expect(confirm).toHaveBeenCalled())
    expect(updatePost).not.toHaveBeenCalled()
    expect(cacheServerPost).not.toHaveBeenCalled()
    expect(archiveServerConflict).toHaveBeenCalledWith(expect.objectContaining({ syncState: 'conflict' }), server)
    confirm.mockRestore()
    vi.mocked(acceptServerPost).mockResolvedValue({
      key: '1:7', localId: 'stable-local-id', serverId: 7, serverRevision: 2,
      savedAt: server.updatedAt, syncState: 'synced',
      payload: {
        title: server.title, slug: server.slug, excerpt: '', bodySource: server.bodySource ?? '',
        bodyHtml: server.bodyHtml ?? '', status: 'DRAFT', visibility: 'PRIVATE', categoryId: null,
        tagIds: [], aiGenerated: false, mediaAssetIds: [], socialPublishEnabled: false,
      }, media: [],
    })
    fireEvent.click(screen.getByRole('button', { name: 'Принять серверную редакцию' }))
    await waitFor(() => expect(acceptServerPost).toHaveBeenCalledWith('1', server, undefined))
    expect(await screen.findByDisplayValue('Серверный текст')).toBeInTheDocument()
    expect(screen.getByText(/Прежняя локальная версия сохранена/)).toBeInTheDocument()
  })

  it('caches a server post when it is first opened on this device', async () => {
    const server = {
      id: 9, localId: 'shared-uuid', contentRevision: 2, title: 'Удалённая статья',
      slug: 'remote', excerpt: '', bodySource: 'Текст', bodyHtml: '<p>Текст</p>',
      status: 'DRAFT', visibility: 'PRIVATE', categoryId: null, media: [],
      updatedAt: '2026-12-08T12:00:00Z', createdAt: '2026-12-08T10:00:00Z',
      publishedAt: null, tags: [], outbound: [], scheduleMissed: false, lateScheduleReleased: true,
      channelSyndicationBlocked: false, socialPublishEnabled: false, publishChannelTypes: [],
      aiGenerated: false, aiTokensTotal: 0, scheduledPublishAt: null,
    } as Awaited<ReturnType<typeof fetchPost>>
    vi.mocked(fetchPost).mockResolvedValue(server)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/posts/9']}><Routes>
        <Route path="/app/posts/:id" element={<PostEditorPage />} />
      </Routes></MemoryRouter>
    </QueryClientProvider>)
    await waitFor(() => expect(cacheServerPost).toHaveBeenCalledWith('1', server, undefined))
    expect(screen.getByDisplayValue('Текст')).toBeInTheDocument()
  })

  it('previews the HTML that will be saved when manual HTML is enabled', async () => {
    vi.mocked(saveLocalPost).mockResolvedValue(undefined)
    vi.mocked(createPost).mockResolvedValue({ id: 18 } as Awaited<ReturnType<typeof createPost>>)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const { container } = render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/app/posts/new']}>
          <Routes><Route path="/app/posts/new" element={<PostEditorPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    fireEvent.change(screen.getByLabelText('Заголовок'), { target: { value: 'Материал' } })
    fireEvent.change(screen.getByLabelText('Текст статьи (Markdown)'), { target: { value: '## Из Markdown' } })
    const publishingPanel = screen.getByRole('complementary', { name: 'Настройки публикации' })
    expect(within(publishingPanel).getByRole('button', { name: 'Сохранить черновик' })).toBeInTheDocument()
    const preview = screen.getByRole('region', { name: 'Предпросмотр статьи' })
    expect(within(preview).getByRole('heading', { name: 'Из Markdown' })).toBeInTheDocument()

    const details = container.querySelector('details')!
    act(() => {
      details.open = true
      fireEvent(details, new Event('toggle', { bubbles: true }))
    })
    const htmlField = within(details).getByRole('textbox')
    fireEvent.change(htmlField, { target: { value: '<h2>Ручная версия</h2>' } })
    expect(within(preview).getByRole('heading', { name: 'Ручная версия' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^Сохранить черновик$/ }))
    await waitFor(() => expect(createPost).toHaveBeenCalledTimes(1))
    expect(vi.mocked(createPost).mock.calls[0][0]).toMatchObject({
      bodySource: '## Из Markdown', bodyHtml: '<h2>Ручная версия</h2>', status: 'DRAFT',
    })
  })

  it('schedules a post without publishing it immediately', async () => {
    vi.mocked(saveLocalPost).mockResolvedValue(undefined)
    vi.mocked(createPost).mockResolvedValue({ id: 19 } as Awaited<ReturnType<typeof createPost>>)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/app/posts/new']}>
          <Routes><Route path="/app/posts/new" element={<PostEditorPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const panel = screen.getByRole('complementary', { name: 'Настройки публикации' })
    fireEvent.change(screen.getByLabelText('Заголовок'), { target: { value: 'Закрытый материал' } })
    fireEvent.change(within(panel).getByLabelText(/Плановая публикация/), {
      target: { value: '2099-10-20T12:30' },
    })
    fireEvent.click(within(panel).getByRole('button', { name: 'Запланировать' }))
    await waitFor(() => expect(createPost).toHaveBeenCalledTimes(1))
    expect(vi.mocked(createPost).mock.calls[0][0]).toMatchObject({
      status: 'SCHEDULED', visibility: 'PUBLIC', scheduledPublishAt: expect.any(String),
    })
  })

  it('writes the selected video locally before uploading it', async () => {
    const clip = new File(['video'], 'clip.mp4', { type: 'video/mp4' })
    vi.mocked(saveSelectedMedia).mockResolvedValue({
      fileName: 'stored.mp4', mimeType: 'video/mp4', serverId: null, originalName: clip.name,
    })
    vi.mocked(uploadMedia).mockResolvedValue({
      id: 12, type: 'VIDEO', sourceType: 'UPLOAD', mimeType: 'video/mp4', sizeBytes: clip.size,
      altText: null, createdAt: '2026-12-08T10:00:00Z',
    })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/posts/new']}>
        <Routes><Route path="/app/posts/new" element={<PostEditorPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>)

    fireEvent.change(screen.getByLabelText('Файлы к материалу'), { target: { files: [clip] } })
    expect(await screen.findByText('#12')).toBeInTheDocument()
    expect(screen.getByText('clip.mp4')).toBeInTheDocument()
    expect(saveSelectedMedia).toHaveBeenCalledWith(expect.any(String), clip)
    expect(uploadMedia).toHaveBeenCalledWith(clip)
    expect(vi.mocked(saveSelectedMedia).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(uploadMedia).mock.invocationCallOrder[0])
  })

  it('adds a generated image to local post media before uploading it', async () => {
    vi.mocked(saveLocalPost).mockResolvedValue(undefined)
    vi.mocked(choosePostFolder).mockResolvedValue('Documents')
    vi.mocked(ensurePostFolderWriteAccess).mockResolvedValue('Documents')
    vi.mocked(saveSelectedMedia).mockResolvedValue({
      fileName: 'generated.png', mimeType: 'image/png', serverId: null, originalName: 'generated.png',
    })
    vi.mocked(uploadMedia).mockResolvedValue({
      id: 9, type: 'IMAGE', sourceType: 'UPLOAD', mimeType: 'image/png', sizeBytes: 4,
      altText: null, createdAt: '2026-10-08T10:00:00Z',
    })
    vi.mocked(studioInvoke).mockResolvedValue({
      ok: true, output: 'Изображение готово', imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      errorCode: null, tokensUsed: null, postTokensTotal: null,
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      blob: async () => new Blob(['image'], { type: 'image/png' }),
    }))
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/posts/new']}>
        <Routes><Route path="/app/posts/new" element={<PostEditorPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>)

    fireEvent.click(screen.getByRole('button', { name: 'Создать изображение' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Выбрать папку' }))
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Создать изображение' })).toBeEnabled())
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Создать изображение' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Готово — добавить в медиа поста' }))
    await waitFor(() => expect(uploadMedia).toHaveBeenCalledTimes(1))
    expect(saveSelectedMedia).toHaveBeenCalledWith(expect.any(String), expect.any(File))
    expect(vi.mocked(saveSelectedMedia).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(uploadMedia).mock.invocationCallOrder[0])
    expect(await screen.findByText('#9')).toBeInTheDocument()
  })
})
