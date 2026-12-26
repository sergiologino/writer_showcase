import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { fetchStudioModels, readStudioModel, saveStudioModel, studioModelTypes, type StudioModelType } from '../api/aiModels'

const modelTypes = Object.keys(studioModelTypes) as StudioModelType[]

export function AiModelSettings({ userId }: { userId: number }) {
  const models = useQuery({ queryKey: ['ai', 'studio-models', userId], queryFn: fetchStudioModels, retry: false })
  const [choices, setChoices] = useState(() =>
    Object.fromEntries(modelTypes.map((type) => [type, readStudioModel(userId, type)])))

  return (
    <section className="ui-card space-y-3 p-6">
      <h2 className="text-lg font-semibold">Модели AI-мастера</h2>
      <p className="text-sm text-[var(--muted)]">
        Выбор сохраняется в этом браузере. «Автовыбор» использует настройки администратора.
      </p>
      {models.isPending ? <p role="status">Загружаем модели…</p> : null}
      {models.isError ? <div role="alert" className="text-sm">
        Список моделей недоступен.{' '}
        <button type="button" className="underline" onClick={() => void models.refetch()}>Повторить</button>
      </div> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        {modelTypes.map((type) => {
          const selected = choices[type] ?? ''
          const available = models.data?.filter((model) => model.networkType === type) ?? []
          return <label key={type} className="grid gap-1 text-sm">
            {studioModelTypes[type]}
            <select className="ui-input min-w-0" value={selected} onChange={(event) => {
              const name = event.target.value
              saveStudioModel(userId, type, name)
              setChoices((previous) => ({ ...previous, [type]: name }))
            }}>
              <option value="">Автовыбор</option>
              {selected && !available.some((model) => model.name === selected) ? (
                <option value={selected}>{selected}{models.isSuccess ? ' (недоступна)' : ''}</option>
              ) : null}
              {available.map((model) => (
                <option key={model.name} value={model.name}>
                  {model.displayName || model.name}{model.modelName ? ` · ${model.modelName}` : ''}
                </option>
              ))}
            </select>
          </label>
        })}
      </div>
    </section>
  )
}
