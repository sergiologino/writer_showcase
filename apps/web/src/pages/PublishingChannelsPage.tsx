import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError, apiFetch } from '../api/client'
import { fetchWorkspaceChannels, upsertWorkspaceChannel } from '../api/channels'
import type { ChannelType } from '../api/types'
import { Seo } from '../components/Seo'
import { ChannelDeliveryPanel } from '../components/ChannelDeliveryPanel'

function displayValue(v: unknown): string {
  if (v === null || v === undefined) {
    return ''
  }
  const s = String(v)
  return s === '***' ? '' : s
}

function parseConfig(configMasked: string): Record<string, string> {
  try {
    const o = JSON.parse(configMasked) as Record<string, unknown>
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(o)) {
      out[k] = displayValue(v)
    }
    return out
  } catch {
    return {}
  }
}

export function PublishingChannelsPage() {
  const qc = useQueryClient()
  const channelsQ = useQuery({
    queryKey: ['channels'],
    queryFn: fetchWorkspaceChannels,
  })

  const [tgEnabled, setTgEnabled] = useState(false)
  const [tgLabel, setTgLabel] = useState('')
  const [tgBotToken, setTgBotToken] = useState('')
  const [tgChatId, setTgChatId] = useState('')

  const [vkEnabled, setVkEnabled] = useState(false)
  const [vkLabel, setVkLabel] = useState('')
  const [vkToken, setVkToken] = useState('')
  const [vkGroupId, setVkGroupId] = useState('')

  const [okEnabled, setOkEnabled] = useState(false)
  const [okLabel, setOkLabel] = useState('')
  const [okAppKey, setOkAppKey] = useState('')
  const [okAppSecret, setOkAppSecret] = useState('')
  const [okToken, setOkToken] = useState('')
  const [okGroupId, setOkGroupId] = useState('')

  const [maxEnabled, setMaxEnabled] = useState(false)
  const [maxLabel, setMaxLabel] = useState('')
  const [maxAccessToken, setMaxAccessToken] = useState('')
  const [maxChatId, setMaxChatId] = useState('')

  const [fbEnabled, setFbEnabled] = useState(false)
  const [fbLabel, setFbLabel] = useState('')
  const [fbAccessToken, setFbAccessToken] = useState('')
  const [fbPageId, setFbPageId] = useState('')

  const [xEnabled, setXEnabled] = useState(false)
  const [xLabel, setXLabel] = useState('')
  const [xBearer, setXBearer] = useState('')

  useEffect(() => {
    if (!channelsQ.data) {
      return
    }
    const apply = (type: ChannelType) => {
      const row = channelsQ.data!.find((c) => c.channelType === type)
      const cfg = row ? parseConfig(row.configMasked) : {}
      return { row, cfg }
    }
    {
      const { row, cfg } = apply('TELEGRAM')
      setTgEnabled(row?.enabled ?? false)
      setTgLabel(row?.label ?? '')
      setTgBotToken(cfg.botToken ?? '')
      setTgChatId(cfg.chatId ?? '')
    }
    {
      const { row, cfg } = apply('VK')
      setVkEnabled(row?.enabled ?? false)
      setVkLabel(row?.label ?? '')
      setVkToken(cfg.accessToken ?? '')
      setVkGroupId(cfg.groupId ?? '')
    }
    {
      const { row, cfg } = apply('ODNOKLASSNIKI')
      setOkEnabled(row?.enabled ?? false)
      setOkLabel(row?.label ?? '')
      setOkAppKey(cfg.applicationKey ?? '')
      setOkAppSecret(cfg.applicationSecretKey ?? '')
      setOkToken(cfg.accessToken ?? '')
      setOkGroupId(cfg.groupId ?? '')
    }
    {
      const { row, cfg } = apply('MAX')
      setMaxEnabled(row?.enabled ?? false)
      setMaxLabel(row?.label ?? '')
      setMaxAccessToken(cfg.accessToken ?? '')
      setMaxChatId(cfg.chatId ?? '')
    }
    {
      const { row, cfg } = apply('FACEBOOK')
      setFbEnabled(row?.enabled ?? false)
      setFbLabel(row?.label ?? '')
      setFbAccessToken(cfg.accessToken ?? '')
      setFbPageId(cfg.pageId ?? '')
    }
    {
      const { row, cfg } = apply('X')
      setXEnabled(row?.enabled ?? false)
      setXLabel(row?.label ?? '')
      setXBearer(cfg.bearerToken ?? '')
    }
  }, [channelsQ.data])

  const save = useMutation({
    mutationFn: (args: {
      type: ChannelType
      enabled: boolean
      label: string
      configJson: string
    }) => upsertWorkspaceChannel(args.type, args.enabled, args.label, args.configJson),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['channels'] }),
  })

  const err = save.error instanceof ApiError ? save.error.message : save.error ? 'Ошибка сохранения' : null
  const maxCheck = useMutation({
    mutationFn: () => apiFetch<{ botName: string; chatTitle: string; chatId: string }>('/api/channels/MAX/check', {
      method: 'POST',
      body: JSON.stringify({
        enabled: maxEnabled,
        configJson: JSON.stringify({ accessToken: maxAccessToken.trim(), chatId: maxChatId.trim() }),
      }),
    }),
  })

  return (
    <div className="space-y-10">
      <Seo
        title="Каналы публикации"
        description="Настройки каналов публикации Altacod Publisher: Telegram, VK, Одноклассники, MAX, Facebook и X."
        keywords="каналы публикации, публикация в Telegram, публикация во ВКонтакте, кросспостинг, POSSE"
        canonicalPath="/app/channels"
        noIndex
      />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Каналы публикации</h1>
        <p className="mt-2 text-sm text-[var(--muted)]">
          Здесь настраивается автоматическая отправка материалов в соцсети при публикации поста (статус «Опубликован» и
          публичная видимость). Поля ниже — всё, что нужно ввести; технический JSON собирается сам. Секреты (токены),
          которые уже сохранены, можно не вводить повторно — оставьте поле пустым. Посты в{' '}
          <strong>Telegram</strong>, <strong>Facebook</strong> и <strong>X</strong> отправляются через специальный
          промежуточный сервис для гарантированной доставки.
        </p>
        <p className="mt-2 text-sm">
          <Link className="text-[var(--accent)] hover:underline" to="/app/profile">
            ← Назад в профиль
          </Link>
        </p>
      </div>

      <ChannelDeliveryPanel channels={(channelsQ.data ?? []).filter((row) => row.enabled).map((row) => row.channelType)} />
      {err ? (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          {err}
        </p>
      ) : null}

      {channelsQ.isLoading ? <p className="text-sm text-[var(--muted)]">Загрузка…</p> : null}

      {/* Telegram */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
        <h2 className="text-lg font-semibold">Telegram</h2>
        <details className="mt-3 text-sm text-[var(--muted)]">
          <summary className="cursor-pointer font-medium text-[var(--text)]">Как подключить (пошагово)</summary>
          <ol className="mt-3 list-decimal space-y-2 pl-5">
            <li>Откройте Telegram и найдите бота @BotFather.</li>
            <li>
              Отправьте команду <code className="rounded bg-[var(--bg)] px-1">/newbot</code> и следуйте вопросам — в
              конце BotFather пришлёт <strong>токен бота</strong> (длинная строка). Скопируйте её в поле «Токен бота»
              ниже.
            </li>
            <li>
              Создайте канал или группу, куда будут уходить посты. Добавьте своего бота в этот канал/группу{' '}
              <strong>администратором</strong> (права на отправку сообщений).
            </li>
            <li>
              Узнать <strong>chat id</strong>: проще всего написать боту @userinfobot или переслать сообщение из канала
              боту @getidsbot — в ответе будет числовой id (для каналов часто начинается с{' '}
              <code className="rounded bg-[var(--bg)] px-1">-100</code>). Вставьте его в поле «Chat id».
            </li>
            <li>Сохраните настройки здесь и включите канал переключателем.</li>
          </ol>
        </details>

        <div className="mt-4 space-y-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={tgEnabled} onChange={(e) => setTgEnabled(e.target.checked)} />
            Канал включён
          </label>
          <label className="block text-sm font-medium">
            Подпись (для себя, необязательно)
            <input
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2"
              value={tgLabel}
              onChange={(e) => setTgLabel(e.target.value)}
              placeholder="Например: мой канал"
            />
          </label>
          <label className="block text-sm font-medium">
            Токен бота
            <input
              type="password"
              autoComplete="off"
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm"
              value={tgBotToken}
              onChange={(e) => setTgBotToken(e.target.value)}
              placeholder="Оставьте пустым, если токен уже сохранён"
            />
          </label>
          <label className="block text-sm font-medium">
            Chat id
            <input
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm"
              value={tgChatId}
              onChange={(e) => setTgChatId(e.target.value)}
              placeholder="-100xxxxxxxxxx"
            />
          </label>
          <button
            type="button"
            disabled={save.isPending}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
            onClick={() =>
              save.mutate({
                type: 'TELEGRAM',
                enabled: tgEnabled,
                label: tgLabel.trim() || '',
                configJson: JSON.stringify({
                  botToken: tgBotToken.trim(),
                  chatId: tgChatId.trim(),
                }),
              })
            }
          >
            {save.isPending ? 'Сохранение…' : 'Сохранить Telegram'}
          </button>
        </div>
      </section>

      {/* VK */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
        <h2 className="text-lg font-semibold">ВКонтакте</h2>
        <details className="mt-3 text-sm text-[var(--muted)]">
          <summary className="cursor-pointer font-medium text-[var(--text)]">Как подключить (пошагово)</summary>
          <ol className="mt-3 list-decimal space-y-2 pl-5">
            <li>
              Создайте сообщество ВК или откройте существующее, от имени которого будут идти посты (вы — редактор или
              администратор).
            </li>
            <li>
              Нужен <strong>числовой id группы</strong>: откройте сообщество → «Управление» → «Адрес страницы» или
              посмотрите ссылку вида <code className="rounded bg-[var(--bg)] px-1">club123456789</code> — число после{' '}
              <code className="rounded bg-[var(--bg)] px-1">club</code> и есть id (только цифры, без минуса).
            </li>
            <li>
              Нужен <strong>ключ доступа пользователя</strong> (access token) с правами на публикацию записей от имени
              сообщества. Обычно это делается через создание приложения ВК (тип «Веб-сайт» или «Standalone») и
              авторизацию пользователя с нужными scope (в т.ч. доступ к стене группы). Подробные шаги зависят от
              интерфейса ВК; при необходимости воспользуйтесь официальной справкой «Работа с API» в настройках
              сообщества.
            </li>
            <li>Вставьте токен и id группы в поля ниже и сохраните.</li>
          </ol>
        </details>

        <div className="mt-4 space-y-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={vkEnabled} onChange={(e) => setVkEnabled(e.target.checked)} />
            Канал включён
          </label>
          <label className="block text-sm font-medium">
            Подпись (необязательно)
            <input
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2"
              value={vkLabel}
              onChange={(e) => setVkLabel(e.target.value)}
            />
          </label>
          <label className="block text-sm font-medium">
            Ключ доступа (access token)
            <input
              type="password"
              autoComplete="off"
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm"
              value={vkToken}
              onChange={(e) => setVkToken(e.target.value)}
              placeholder="Оставьте пустым, если уже сохранён"
            />
          </label>
          <label className="block text-sm font-medium">
            ID группы (только цифры)
            <input
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm"
              value={vkGroupId}
              onChange={(e) => setVkGroupId(e.target.value.replace(/\D/g, ''))}
              placeholder="123456789"
            />
          </label>
          <button
            type="button"
            disabled={save.isPending}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
            onClick={() =>
              save.mutate({
                type: 'VK',
                enabled: vkEnabled,
                label: vkLabel.trim() || '',
                configJson: JSON.stringify({
                  accessToken: vkToken.trim(),
                  groupId: vkGroupId.trim(),
                }),
              })
            }
          >
            {save.isPending ? 'Сохранение…' : 'Сохранить ВКонтакте'}
          </button>
        </div>
      </section>

      {/* OK */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
        <h2 className="text-lg font-semibold">Одноклассники</h2>
        <details className="mt-3 text-sm text-[var(--muted)]">
          <summary className="cursor-pointer font-medium text-[var(--text)]">Как подключить (пошагово)</summary>
          <ol className="mt-3 list-decimal space-y-2 pl-5">
            <li>
              Зарегистрируйте приложение в{' '}
              <a className="text-[var(--accent)] hover:underline" href="https://ok.ru/devaccess" target="_blank" rel="noreferrer">
                разделе для разработчиков OK
              </a>
              . После модерации вам будут доступны публичный ключ приложения и секретный ключ.
            </li>
            <li>
              Получите <strong>токен доступа</strong> (access token) для пользователя, который может публиковать от
              имени нужной группы (OAuth; набор прав зависит от типа приложения).
            </li>
            <li>
              <strong>ID группы</strong> — из адреса группы в Одноклассниках (числовой идентификатор в URL или в
              настройках группы).
            </li>
            <li>Введите четыре значения ниже и сохраните. Публикация возможна только если приложение OK одобрено для
              нужных методов API.
            </li>
          </ol>
        </details>

        <div className="mt-4 space-y-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={okEnabled} onChange={(e) => setOkEnabled(e.target.checked)} />
            Канал включён
          </label>
          <label className="block text-sm font-medium">
            Подпись (необязательно)
            <input
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2"
              value={okLabel}
              onChange={(e) => setOkLabel(e.target.value)}
            />
          </label>
          <label className="block text-sm font-medium">
            Публичный ключ приложения (application key)
            <input
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm"
              value={okAppKey}
              onChange={(e) => setOkAppKey(e.target.value)}
            />
          </label>
          <label className="block text-sm font-medium">
            Секретный ключ приложения (application secret)
            <input
              type="password"
              autoComplete="off"
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm"
              value={okAppSecret}
              onChange={(e) => setOkAppSecret(e.target.value)}
              placeholder="Оставьте пустым, если уже сохранён"
            />
          </label>
          <label className="block text-sm font-medium">
            Токен доступа (access token)
            <input
              type="password"
              autoComplete="off"
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm"
              value={okToken}
              onChange={(e) => setOkToken(e.target.value)}
              placeholder="Оставьте пустым, если уже сохранён"
            />
          </label>
          <label className="block text-sm font-medium">
            ID группы
            <input
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm"
              value={okGroupId}
              onChange={(e) => setOkGroupId(e.target.value.trim())}
            />
          </label>
          <button
            type="button"
            disabled={save.isPending}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
            onClick={() =>
              save.mutate({
                type: 'ODNOKLASSNIKI',
                enabled: okEnabled,
                label: okLabel.trim() || '',
                configJson: JSON.stringify({
                  applicationKey: okAppKey.trim(),
                  applicationSecretKey: okAppSecret.trim(),
                  accessToken: okToken.trim(),
                  groupId: okGroupId.trim(),
                }),
              })
            }
          >
            {save.isPending ? 'Сохранение…' : 'Сохранить Одноклассники'}
          </button>
        </div>
      </section>

      {/* Facebook */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
        <h2 className="text-lg font-semibold">Facebook (страница)</h2>
        <details className="mt-3 text-sm text-[var(--muted)]">
          <summary className="cursor-pointer font-medium text-[var(--text)]">Как подключить (пошагово)</summary>
          <ol className="mt-3 list-decimal space-y-2 pl-5">
            <li>Создайте страницу Facebook или откройте существующую, которой можете управлять и публиковать записи.</li>
            <li>
              Создайте приложение в кабинете{' '}
              <a className="text-[var(--accent)] hover:underline" href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer">
                Meta for Developers
              </a>
              . В{' '}
              <a className="text-[var(--accent)] hover:underline" href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noreferrer">
                Graph API Explorer
              </a>{' '}
              выберите его и получите токен пользователя с правами{' '}
              <code className="rounded bg-[var(--bg)] px-1">pages_show_list</code>,{' '}
              <code className="rounded bg-[var(--bg)] px-1">pages_read_engagement</code> и{' '}
              <code className="rounded bg-[var(--bg)] px-1">pages_manage_posts</code>.
            </li>
            <li>
              Запросите <code className="rounded bg-[var(--bg)] px-1">/me/accounts</code> в Graph API Explorer. В ответе
              найдите нужную страницу: её <strong>id</strong> вставьте в поле «ID страницы», а её{' '}
              <strong>access_token</strong> (токен страницы, не пользователя) — в поле «Access token (страницы)».
            </li>
            <li>Включите канал и сохраните настройки. Если токен истечёт или будет отозван, получите новый токен страницы.</li>
          </ol>
        </details>
        <div className="mt-4 space-y-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={fbEnabled} onChange={(e) => setFbEnabled(e.target.checked)} />
            Канал включён
          </label>
          <label className="block text-sm font-medium">
            Подпись (необязательно)
            <input
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2"
              value={fbLabel}
              onChange={(e) => setFbLabel(e.target.value)}
            />
          </label>
          <label className="block text-sm font-medium">
            Access token (страницы)
            <input
              type="password"
              autoComplete="off"
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm"
              value={fbAccessToken}
              onChange={(e) => setFbAccessToken(e.target.value)}
              placeholder="Оставьте пустым, если уже сохранён"
            />
          </label>
          <label className="block text-sm font-medium">
            ID страницы (page id)
            <input
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm"
              value={fbPageId}
              onChange={(e) => setFbPageId(e.target.value.trim())}
            />
          </label>
          <button
            type="button"
            disabled={save.isPending}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
            onClick={() =>
              save.mutate({
                type: 'FACEBOOK',
                enabled: fbEnabled,
                label: fbLabel.trim() || '',
                configJson: JSON.stringify({
                  accessToken: fbAccessToken.trim(),
                  pageId: fbPageId.trim(),
                }),
              })
            }
          >
            {save.isPending ? 'Сохранение…' : 'Сохранить Facebook'}
          </button>
        </div>
      </section>

      {/* X (Twitter) */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
        <h2 className="text-lg font-semibold">X (Twitter)</h2>
        <details className="mt-3 text-sm text-[var(--muted)]">
          <summary className="cursor-pointer font-medium text-[var(--text)]">Как подключить (пошагово)</summary>
          <ol className="mt-3 list-decimal space-y-2 pl-5">
            <li>
              В{' '}
              <a className="text-[var(--accent)] hover:underline" href="https://developer.x.com/en/portal/dashboard" target="_blank" rel="noreferrer">
                кабинете разработчика X
              </a>{' '}
              создайте проект и приложение с доступом к API публикации записей.
            </li>
            <li>
              Настройте OAuth 2.0 с доступом на чтение и запись. Авторизуйте аккаунт, от имени которого будут идти
              посты, с правами <code className="rounded bg-[var(--bg)] px-1">tweet.read</code>,{' '}
              <code className="rounded bg-[var(--bg)] px-1">users.read</code> и{' '}
              <code className="rounded bg-[var(--bg)] px-1">tweet.write</code>. Подробнее — в{' '}
              <a className="text-[var(--accent)] hover:underline" href="https://docs.x.com/x-api/posts/manage-tweets/introduction" target="_blank" rel="noreferrer">
                документации X
              </a>
              .
            </li>
            <li>
              Скопируйте <strong>токен доступа пользователя</strong> OAuth 2.0 в поле «Bearer token (OAuth 2.0)».
              Токен приложения без авторизации пользователя для публикации не подходит.
            </li>
            <li>Включите канал и сохраните настройки. После истечения срока действия токена обновите его здесь.</li>
          </ol>
        </details>
        <div className="mt-4 space-y-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={xEnabled} onChange={(e) => setXEnabled(e.target.checked)} />
            Канал включён
          </label>
          <label className="block text-sm font-medium">
            Подпись (необязательно)
            <input
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2"
              value={xLabel}
              onChange={(e) => setXLabel(e.target.value)}
            />
          </label>
          <label className="block text-sm font-medium">
            Bearer token (OAuth 2.0)
            <input
              type="password"
              autoComplete="off"
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm"
              value={xBearer}
              onChange={(e) => setXBearer(e.target.value)}
              placeholder="Оставьте пустым, если уже сохранён"
            />
          </label>
          <button
            type="button"
            disabled={save.isPending}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
            onClick={() =>
              save.mutate({
                type: 'X',
                enabled: xEnabled,
                label: xLabel.trim() || '',
                configJson: JSON.stringify({
                  bearerToken: xBearer.trim(),
                }),
              })
            }
          >
            {save.isPending ? 'Сохранение…' : 'Сохранить X'}
          </button>
        </div>
      </section>

      {/* МАКС (MAX) */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
        <h2 className="text-lg font-semibold">Мессенджер МАКС</h2>
        <details className="mt-3 text-sm text-[var(--muted)]">
          <summary className="cursor-pointer font-medium text-[var(--text)]">Как подключить (пошагово)</summary>
          <ol className="mt-3 list-decimal space-y-2 pl-5">
            <li>
              В{' '}
              <a
                className="text-[var(--accent)] hover:underline"
                href="https://business.max.ru/self"
                target="_blank"
                rel="noreferrer"
              >
                кабинете MAX для бизнеса
              </a>{' '}
              создайте чат-бота и получите токен: раздел <strong>Чат-боты → Интеграция</strong> (см.{' '}
              <a
                className="text-[var(--accent)] hover:underline"
                href="https://dev.max.ru/docs-api"
                target="_blank"
                rel="noreferrer"
              >
                документацию API
              </a>
              ).
            </li>
            <li>
              Добавьте того же бота в нужный чат. Для канала назначьте его администратором с правом публикации постов.
            </li>
            <li>
              Скопируйте <a className="underline" href="https://dev.max.ru/docs-api/methods/GET/chats"
                target="_blank" rel="noreferrer">числовой chat_id из события МАКС</a>, например `bot_added`.
              Если ID отрицательный, сохраните знак минус.
            </li>
            <li>Нажмите «Проверить подключение», убедитесь, что найден нужный чат, затем сохраните настройки и включите канал.</li>
          </ol>
        </details>

        <div className="mt-4 space-y-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={maxEnabled} onChange={(e) => setMaxEnabled(e.target.checked)} />
            Канал включён
          </label>
          <label className="block text-sm font-medium">
            Подпись (необязательно)
            <input
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2"
              value={maxLabel}
              onChange={(e) => setMaxLabel(e.target.value)}
              placeholder="Например: анонс в МАКС"
            />
          </label>
          <label className="block text-sm font-medium">
            Токен бота (access token)
            <input
              type="password"
              autoComplete="off"
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm"
              value={maxAccessToken}
              onChange={(e) => { setMaxAccessToken(e.target.value); maxCheck.reset() }}
              placeholder="Оставьте пустым, если уже сохранён"
            />
          </label>
          <label className="block text-sm font-medium">
            Chat id
            <input
              className="mt-1 w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm"
              value={maxChatId}
              onChange={(e) => { setMaxChatId(e.target.value); maxCheck.reset() }}
              placeholder="Числовой chat_id из события МАКС"
            />
          </label>
          <button
            type="button"
            disabled={save.isPending}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
            onClick={() =>
              save.mutate({
                type: 'MAX',
                enabled: maxEnabled,
                label: maxLabel.trim() || '',
                configJson: JSON.stringify({
                  accessToken: maxAccessToken.trim(),
                  chatId: maxChatId.trim(),
                }),
              })
            }
          >
            {save.isPending ? 'Сохранение…' : 'Сохранить МАКС'}
          </button>
          <button type="button" className="ui-button ui-button--secondary ml-2"
            disabled={maxCheck.isPending || save.isPending} onClick={() => maxCheck.mutate()}>
            {maxCheck.isPending ? 'Проверяем…' : 'Проверить подключение'}
          </button>
          {maxCheck.isError && <p role="alert" className="text-sm text-[var(--danger)]">{maxCheck.error.message}</p>}
          {maxCheck.data && <p role="status" className="text-sm">
            Бот {maxCheck.data.botName || 'МАКС'} имеет доступ к чату {maxCheck.data.chatTitle || maxCheck.data.chatId}.
          </p>}
        </div>
      </section>

    </div>
  )
}
