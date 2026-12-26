import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, apiFetch } from '../api/client'
import type { MeResponse } from '../api/types'
import { ProfilePage } from './ProfilePage'

vi.mock('../api/client', async (original) => ({
  ...await original<typeof import('../api/client')>(),
  apiFetch: vi.fn(),
}))
vi.mock('../components/AiAdminSection', () => ({ AiAdminSection: () => null }))
vi.mock('../components/AiModelSettings', () => ({ AiModelSettings: () => null }))
vi.mock('../components/LocalFolderSettings', () => ({ LocalFolderSettings: () => null }))

const profile: MeResponse = {
  user: {
    id: 1, email: 'author@example.test', displayName: 'Автор', locale: null,
    timezone: null, theme: null, isAdmin: false, avatarUrl: null, profilePhotos: [],
  },
  workspaces: [{ id: 1, name: 'Блог', slug: 'author', role: 'OWNER' }],
}

describe('profile after an API restart', () => {
  beforeEach(() => vi.clearAllMocks())

  it('keeps the session and lets the author retry a temporary 502', async () => {
    vi.mocked(apiFetch).mockRejectedValueOnce(new ApiError(502, 'Bad Gateway')).mockResolvedValue(profile)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={client}>
      <MemoryRouter><ProfilePage /></MemoryRouter>
    </QueryClientProvider>)
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить профиль')
    fireEvent.click(screen.getByRole('button', { name: 'Повторить сейчас' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Профиль' })).toBeInTheDocument())
    expect(apiFetch).toHaveBeenCalledTimes(2)
  })

  it('recovers automatically when the API finishes starting', async () => {
    vi.mocked(apiFetch).mockRejectedValueOnce(new ApiError(502, 'Bad Gateway')).mockResolvedValue(profile)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={client}>
      <MemoryRouter><ProfilePage /></MemoryRouter>
    </QueryClientProvider>)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Профиль' })).toBeInTheDocument(), { timeout: 12_000 })
    expect(apiFetch).toHaveBeenCalledTimes(2)
  }, 15_000)
})
