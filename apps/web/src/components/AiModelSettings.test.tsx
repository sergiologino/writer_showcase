import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { fetchStudioModels, readStudioModel } from '../api/aiModels'
import { AiModelSettings } from './AiModelSettings'

vi.mock('../api/aiModels', async (original) => ({
  ...await original<typeof import('../api/aiModels')>(),
  fetchStudioModels: vi.fn(),
}))

it('filters the live catalog by task and stores the choice for the signed-in user', async () => {
  localStorage.clear()
  vi.mocked(fetchStudioModels).mockResolvedValue([
    { name: 'text-net', displayName: 'Текстовая', networkType: 'chat', modelName: 'text-v2' },
    { name: 'image-net', displayName: 'Графическая', networkType: 'image_generation', modelName: '' },
  ])
  render(<QueryClientProvider client={new QueryClient()}>
    <AiModelSettings userId={7} />
  </QueryClientProvider>)
  const textModel = screen.getByLabelText('Текст')
  await within(textModel).findByRole('option', { name: 'Текстовая · text-v2' })
  expect(within(textModel).queryByRole('option', { name: 'Графическая' })).toBeNull()
  fireEvent.change(textModel, { target: { value: 'text-net' } })
  expect(readStudioModel(7, 'chat')).toBe('text-net')
  expect(readStudioModel(8, 'chat')).toBe('')
  fireEvent.change(textModel, { target: { value: '' } })
  expect(readStudioModel(7, 'chat')).toBe('')
})
