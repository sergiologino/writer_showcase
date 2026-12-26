import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { apiFetch } from '../api/client'
import type { ChannelType, PageDto } from '../api/types'
import { channelFullName } from '../lib/channelPublish'

type Candidate = { id: number; title: string }

function currentLocalTime(): string {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export function ChannelDeliveryPanel({ channels }: { channels: ChannelType[] }) {
  const qc = useQueryClient()
  const [channel, setChannel] = useState<ChannelType | ''>('')
  const [page, setPage] = useState(0)
  const [selection, setSelection] = useState<Record<number, string>>({})
  const path = `/api/posts/channel-delivery/${channel}`
  const candidates = useQuery({
    queryKey: ['channel-delivery', channel, page],
    queryFn: () => apiFetch<PageDto<Candidate>>(`${path}?page=${page}`),
    enabled: !!channel,
  })
  const submit = useMutation({
    mutationFn: () => apiFetch<void>(path, {
      method: 'POST',
      body: JSON.stringify({ posts: Object.entries(selection).map(([id, date]) => ({
        postId: Number(id), date: date ? new Date(date).toISOString() : null,
      })) }),
    }),
    onSuccess: async () => {
      setSelection({})
      setPage(0)
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['channel-delivery', channel] }),
        qc.invalidateQueries({ queryKey: ['posts'] }),
      ])
    },
  })
  if (!channels.length) return null
  return <section className="ui-card space-y-4 p-5">
    <h2 className="text-lg font-semibold">Отправить опубликованные материалы</h2>
    <label className="block text-sm">
      Канал для отправки
      <select className="ui-field ml-2" value={channel} disabled={submit.isPending} onChange={(event) => {
        setChannel(event.target.value as ChannelType | '')
        setPage(0)
        setSelection({})
        submit.reset()
      }}>
        <option value="">Выберите канал</option>
        {channels.map((item) => <option key={item} value={item}>{channelFullName(item)}</option>)}
      </select>
    </label>
    {channel && <>
      <p className="text-sm text-[var(--muted)]">Отметьте нужные материалы и при необходимости измените время отправки. По умолчанию отправка ставится в ближайшую очередь.</p>
      {candidates.isPending && <p role="status">Загрузка материалов…</p>}
      {candidates.isError && <p role="alert">Не удалось загрузить материалы.</p>}
      {candidates.data?.content.length === 0 && <p>Нет материалов для отправки на этой странице.</p>}
      <ul className="space-y-2">
        {candidates.data?.content.map(({ id, title }) => <li key={id} className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={id in selection} disabled={submit.isPending} onChange={(event) => {
              const checked = event.target.checked
              setSelection((current) => {
                if (checked) return { ...current, [id]: currentLocalTime() }
                const next = { ...current }
                delete next[id]
                return next
              })
            }} />
            {title}
          </label>
          {id in selection && <input type="datetime-local" className="ui-field" aria-label={`Дата и время отправки: ${title}`}
            disabled={submit.isPending} value={selection[id]}
            onChange={(event) => setSelection((current) => ({ ...current, [id]: event.target.value }))} />}
        </li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        {page > 0 && <button type="button" className="ui-button ui-button--secondary" onClick={() => setPage(page - 1)}>Назад</button>}
        {candidates.data && !candidates.data.last && <button type="button" className="ui-button ui-button--secondary" onClick={() => setPage(page + 1)}>Далее</button>}
        <button type="button" className="ui-button ui-button--accent"
          disabled={!Object.keys(selection).length || Object.keys(selection).length > 100 || submit.isPending}
          onClick={() => submit.mutate()}>Отправить выбранные ({Object.keys(selection).length})</button>
      </div>
      {Object.keys(selection).length > 100 && <p role="alert">В одной отправке можно выбрать до 100 материалов.</p>}
      {submit.isSuccess && <p role="status">Материалы поставлены в очередь.</p>}
      {submit.isError && <p role="alert">{submit.error.message}</p>}
    </>}
  </section>
}
