import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { apiFetch } from '../api/client'
import { ChannelDeliveryPanel } from './ChannelDeliveryPanel'

vi.mock('../api/client', () => ({ apiFetch: vi.fn() }))

it('sends selected materials only to the chosen channel with a separate date for each', async () => {
  vi.mocked(apiFetch).mockImplementation(async (_path, init) => {
    if (init?.method === 'POST') return undefined as never
    return { content: [{ id: 1, title: 'Первая' }, { id: 2, title: 'Вторая' }, { id: 3, title: 'Третья' }], last: true } as never
  })
  render(<QueryClientProvider client={new QueryClient()}>
    <ChannelDeliveryPanel channels={['MAX', 'VK']} />
  </QueryClientProvider>)
  fireEvent.change(screen.getByLabelText('Канал для отправки'), { target: { value: 'MAX' } })
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Первая' }))
  const firstDate = screen.getByLabelText('Дата и время отправки: Первая') as HTMLInputElement
  expect(firstDate.value).not.toBe('')
  const immediate = new Date(firstDate.value).toISOString()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Вторая' }))
  fireEvent.change(screen.getByLabelText('Дата и время отправки: Вторая'), { target: { value: '2099-01-02T12:30' } })
  fireEvent.click(screen.getByRole('button', { name: 'Отправить выбранные (2)' }))
  await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('/api/posts/channel-delivery/MAX', {
    method: 'POST',
    body: JSON.stringify({ posts: [
      { postId: 1, date: immediate },
      { postId: 2, date: new Date('2099-01-02T12:30').toISOString() },
    ] }),
  }))
})
