import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { z } from 'zod'
import { fetchWorkspaceChannels } from '../api/channels'
import { ApiError } from '../api/client'
import { createCategory, fetchCategories } from '../api/categories'
import { uploadMedia } from '../api/media'
import { createPost, fetchPost, updatePost, type PostPayload } from '../api/posts'
import type { ChannelType, PostStatus, PostVisibility } from '../api/types'
import type { MeResponse } from '../api/types'
import { AiStudioModal, type StudioMode } from '../components/AiStudioModal'
import { AuthenticatedMediaThumb } from '../components/AuthenticatedMediaThumb'
import { LocalMediaThumb } from '../components/LocalMediaThumb'
import { Seo } from '../components/Seo'
import { channelFullName, deliveryStatusLabel, deliveryStatusTone } from '../lib/channelPublish'
import { articleHtmlForPublication, articleSourceToHtml } from '../lib/articleHtml'
import {
  acceptServerPost, archiveServerConflict, cacheServerPost, choosePostFolder, completeLocalSync,
  ensurePostFolderWriteAccess, folderPickerAvailable, getPostFolder,
  loadLocalPost, localPostKey, publicationFromResponse, readLocalMedia,
  saveLocalPost, saveSelectedMedia, setLocalSyncProblem, type LocalMedia, type LocalPost, type LocalPublication,
} from '../lib/localPosts'

function instantToDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) {
    return ''
  }
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) {
    return ''
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function datetimeLocalToIso(local: string): string | null {
  if (!local.trim()) {
    return null
  }
  const t = new Date(local).getTime()
  if (Number.isNaN(t)) {
    return null
  }
  return new Date(t).toISOString()
}

const schema = z.object({
  title: z.string().min(1, 'Заголовок обязателен').max(500),
  slug: z.string().max(500).optional(),
  excerpt: z.string().max(20_000).optional(),
  bodySource: z.string().max(200_000).optional(),
  bodyHtml: z.string().max(500_000).optional(),
  visibility: z.enum(['PUBLIC', 'PRIVATE', 'UNLISTED']),
  status: z.enum(['DRAFT', 'REVIEW', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED']),
  categoryId: z.number().nullable().optional(),
})

type FormValues = z.infer<typeof schema>

const defaults: FormValues = {
  title: '',
  slug: '',
  excerpt: '',
  bodySource: '',
  bodyHtml: '',
  visibility: 'PUBLIC',
  status: 'DRAFT',
  categoryId: null,
}

export function PostEditorPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const localRouteId = id?.startsWith('local-') ? id.slice('local-'.length) : null
  const isNew = !id || id === 'new' || !!localRouteId

  const existing = useQuery({
    queryKey: ['post', id],
    queryFn: () => fetchPost(Number(id)),
    enabled: !isNew,
  })

  const categoriesQ = useQuery({
    queryKey: ['categories'],
    queryFn: fetchCategories,
  })

  const channelsQ = useQuery({
    queryKey: ['channels'],
    queryFn: fetchWorkspaceChannels,
  })

  type MediaRow = LocalMedia & { id: number | null }
  const [mediaItems, setMediaItems] = useState<MediaRow[]>([])
  const [uploadBusy, setUploadBusy] = useState(false)
  const [uploadErr, setUploadErr] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [socialPublish, setSocialPublish] = useState(true)
  const [channelOn, setChannelOn] = useState<Record<string, boolean>>({})
  const [htmlAdvancedOpen, setHtmlAdvancedOpen] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [scheduledLocal, setScheduledLocal] = useState('')
  const [studioOpen, setStudioOpen] = useState(false)
  const [studioMode, setStudioMode] = useState<StudioMode>('text')
  const [aiGeneratedOverride, setAiGeneratedOverride] = useState<boolean | null>(null)
  const [folderName, setFolderName] = useState<string | null>(null)
  const [folderWritable, setFolderWritable] = useState(false)
  const [localMessage, setLocalMessage] = useState<string | null>(null)
  const [localError, setLocalError] = useState<string | null>(null)
  const [syncConflict, setSyncConflict] = useState(false)
  const [resolvingConflict, setResolvingConflict] = useState(false)
  const localIdRef = useRef<string>(localRouteId ?? crypto.randomUUID())
  const localLoadedRef = useRef(false)
  const localInitializedRef = useRef(false)
  const localPublishChannelsRef = useRef<ChannelType[] | null>(null)
  const localPublicationRef = useRef<LocalPublication | undefined>(undefined)
  const serverRevisionRef = useRef<number | null>(null)
  const localSaveQueue = useRef<Promise<void>>(Promise.resolve())
  const mediaDirtyRef = useRef(false)
  const workspaceId = localStorage.getItem('workspaceId') ?? 'default'
  const routeKey = `${workspaceId}:${id ?? 'new'}`
  const previousRouteRef = useRef(routeKey)
  if (previousRouteRef.current !== routeKey) {
    previousRouteRef.current = routeKey
    localInitializedRef.current = false
    localLoadedRef.current = false
    localPublishChannelsRef.current = null
    localPublicationRef.current = undefined
    serverRevisionRef.current = null
    mediaDirtyRef.current = false
    if (id === 'new' || localRouteId) localIdRef.current = localRouteId ?? crypto.randomUUID()
  }
  const localKey = localPostKey(workspaceId, isNew ? localIdRef.current : Number(id))

  useEffect(() => setSyncConflict(false), [routeKey])

  const enabledWorkspaceChannels = useMemo(
    () => (channelsQ.data ?? []).filter((c) => c.enabled),
    [channelsQ.data],
  )

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaults,
  })

  const { watch, setValue } = form
  const bodySourceWatch = watch('bodySource')
  const bodyHtmlWatch = watch('bodyHtml')
  const watchedValues = useWatch({ control: form.control })

  useEffect(() => {
    if (existing.data && !localLoadedRef.current) {
      const ed = existing.data
      form.reset({
        title: ed.title,
        slug: ed.slug,
        excerpt: ed.excerpt ?? '',
        bodySource: ed.bodySource ?? '',
        bodyHtml: ed.bodyHtml ?? '',
        visibility: ed.visibility,
        status: ed.status,
        categoryId: ed.categoryId ?? null,
      })
      const sorted = [...(ed.media ?? [])].sort((a, b) => a.sortOrder - b.sortOrder)
      setMediaItems(sorted.map((m) => ({
        id: m.mediaAssetId, serverId: m.mediaAssetId, mimeType: m.mimeType,
        fileName: '', originalName: null,
      })))
      const me = qc.getQueryData<MeResponse>(['me'])
      const slug = me?.workspaces.find((workspace) => String(workspace.id) === workspaceId)?.slug
        ?? me?.workspaces[0]?.slug
      localPublicationRef.current = publicationFromResponse(ed, slug)
      serverRevisionRef.current = ed.contentRevision ?? null
      const gen = articleSourceToHtml(ed.bodySource ?? '').trim()
      const stor = (ed.bodyHtml ?? '').trim()
      setHtmlAdvancedOpen(stor.length > 0 && stor !== gen)
      setScheduledLocal(instantToDatetimeLocalValue(ed.scheduledPublishAt))
      setAiGeneratedOverride(null)
    }
  }, [existing.data, form, qc, workspaceId])

  useEffect(() => {
    if (localInitializedRef.current || (!isNew && existing.isLoading)) return
    let cancelled = false
    void (async () => {
      try {
        const [local, folder] = await Promise.all([loadLocalPost(localKey), getPostFolder()])
        if (cancelled) return
        setFolderName(folder?.name ?? null)
        if (folder) {
          const permission = await folder.queryPermission({ mode: 'readwrite' })
          if (cancelled) return
          setFolderWritable(permission === 'granted')
        }
        if (local && (isNew || !existing.data || local.syncState === 'pending' ||
          local.syncState === 'conflict' || local.savedAt > existing.data.updatedAt)) {
          localIdRef.current = local.localId
          serverRevisionRef.current = local.serverRevision ?? existing.data?.contentRevision ?? null
          localLoadedRef.current = true
          const p = local.payload
          form.reset({
            title: p.title, slug: p.slug, excerpt: p.excerpt, bodySource: p.bodySource,
            bodyHtml: p.bodyHtml, visibility: p.visibility, status: p.status,
            categoryId: p.categoryId,
          })
          setScheduledLocal(instantToDatetimeLocalValue(p.scheduledPublishAt))
          setSocialPublish(p.socialPublishEnabled ?? false)
          setMediaItems((local.media ?? p.mediaAssetIds.map((mediaId) => ({
            serverId: mediaId, mimeType: null, fileName: '', originalName: null,
          }))).map((media) => ({ ...media, id: media.serverId })))
          if (existing.data) {
            const me = qc.getQueryData<MeResponse>(['me'])
            const slug = me?.workspaces.find((workspace) => String(workspace.id) === workspaceId)?.slug
              ?? me?.workspaces[0]?.slug
            localPublicationRef.current = publicationFromResponse(existing.data, slug)
          } else {
            localPublicationRef.current = local.publication
          }
          localPublishChannelsRef.current = p.publishChannels ?? null
          if (channelsQ.data) {
            setChannelOn(Object.fromEntries(channelsQ.data.filter((c) => c.enabled).map((c) => [
              c.channelType, !p.publishChannels?.length || p.publishChannels.includes(c.channelType),
            ])))
          }
          setHtmlAdvancedOpen(!!p.bodyHtml.trim() && p.bodyHtml.trim() !== articleSourceToHtml(p.bodySource).trim())
          setLocalMessage('Восстановлена локальная версия материала.')
          if (local.syncState === 'conflict') {
            setSyncConflict(true)
            setLocalError(local.syncError || 'На сервере есть другая редакция. Локальный исходник сохранён.')
            if (existing.data) {
              try { await archiveServerConflict(local, existing.data) } catch {
                if (!cancelled) setLocalError('Конфликт: серверную редакцию с медиа пока не удалось сохранить в архив. Проверьте папку.')
              }
            }
          }
        } else if (local) {
          localIdRef.current = local.localId
          serverRevisionRef.current = existing.data?.contentRevision ?? local.serverRevision ?? null
        } else if (existing.data?.localId) {
          localIdRef.current = existing.data.localId
          serverRevisionRef.current = existing.data.contentRevision ?? null
        }
        if (existing.data && !localLoadedRef.current) {
          const me = qc.getQueryData<MeResponse>(['me'])
          const slug = me?.workspaces.find((workspace) => String(workspace.id) === workspaceId)?.slug
            ?? me?.workspaces[0]?.slug
          try {
            const cached = await cacheServerPost(workspaceId, existing.data, slug)
            if (!cached && !local && !cancelled) {
              setLocalError('Серверный материал пока не сохранён на этом устройстве. Проверьте доступ к папке материалов.')
            }
          } catch {
            if (!cancelled) setLocalError('Не удалось сохранить серверный материал с медиа в локальную папку.')
          }
        }
        if (cancelled) return
        localInitializedRef.current = true
      } catch {
        if (!cancelled) setLocalError('Локальная база недоступна. Проверьте настройки браузера.')
      }
    })()
    return () => { cancelled = true }
  }, [channelsQ.data, existing.data, existing.isLoading, form, isNew, localKey, qc, workspaceId])

  useEffect(() => {
    if (!channelsQ.data) {
      return
    }
    const enabled = channelsQ.data.filter((c) => c.enabled)
    if (localLoadedRef.current) {
      const selected = localPublishChannelsRef.current
      setChannelOn(Object.fromEntries(enabled.map((c) => [
        c.channelType, !selected?.length || selected.includes(c.channelType),
      ])))
      return
    }
    if (!isNew && existing.data && !localLoadedRef.current) {
      setSocialPublish(existing.data.socialPublishEnabled ?? true)
      const pub = existing.data.publishChannelTypes ?? []
      const o: Record<string, boolean> = {}
      for (const c of enabled) {
        o[c.channelType] = pub.length === 0 ? true : pub.includes(c.channelType)
      }
      setChannelOn(o)
      return
    }
    if (isNew && !localLoadedRef.current) {
      setSocialPublish(true)
      const o: Record<string, boolean> = {}
      for (const c of enabled) {
        o[c.channelType] = true
      }
      setChannelOn(o)
    }
  }, [channelsQ.data, existing.data, isNew])

  const createCategoryMut = useMutation({
    mutationFn: (name: string) => createCategory({ name }),
    onSuccess: (cat) => {
      void qc.invalidateQueries({ queryKey: ['categories'] })
      setValue('categoryId', cat.id, { shouldDirty: true })
      setNewCategoryName('')
    },
  })

  const buildPayload = useCallback((values: FormValues): PostPayload => {
      const orderedMedia = mediaItems.map((m) => m.id).filter((mediaId): mediaId is number => mediaId !== null)

      let socialPublishEnabled = socialPublish
      let publishChannels: ChannelType[] | null = null
      const enList = enabledWorkspaceChannels
      if (!socialPublish) {
        socialPublishEnabled = false
        publishChannels = null
      } else {
        socialPublishEnabled = true
        const selected = enList.filter((c) => channelOn[c.channelType])
        if (enList.length > 0 && selected.length === 0) {
          socialPublishEnabled = false
          publishChannels = null
        } else if (enList.length === 0 || selected.length === enList.length) {
          publishChannels = []
        } else {
          publishChannels = selected.map((c) => c.channelType)
        }
      }

      const bodyHtml = articleHtmlForPublication(values.bodySource ?? '', values.bodyHtml ?? '', htmlAdvancedOpen)

      const scheduledIso = datetimeLocalToIso(scheduledLocal)
      return {
        title: values.title,
        slug: values.slug?.trim() ?? '',
        excerpt: values.excerpt ?? '',
        bodySource: values.bodySource ?? '',
        bodyHtml,
        visibility: values.visibility as PostVisibility,
        status: values.status as PostStatus,
        categoryId: values.categoryId ?? null,
        tagIds: [],
        aiGenerated:
          aiGeneratedOverride !== null
            ? aiGeneratedOverride
            : isNew
              ? false
              : (existing.data?.aiGenerated ?? false),
        mediaAssetIds: orderedMedia,
        socialPublishEnabled,
        publishChannels,
        scheduledPublishAt: scheduledIso,
      }
  }, [mediaItems, socialPublish, enabledWorkspaceChannels, channelOn, htmlAdvancedOpen,
    scheduledLocal, aiGeneratedOverride, isNew, existing.data])

  const persistLocal = useCallback((payload: PostPayload, rows = mediaItems): Promise<LocalPost> => {
    const post: LocalPost = {
      key: localKey, localId: localIdRef.current, serverId: isNew ? null : Number(id),
      savedAt: new Date().toISOString(), payload,
      serverRevision: serverRevisionRef.current,
      editId: crypto.randomUUID(), syncState: 'pending', syncError: null,
      media: rows.map(({ fileName, mimeType, serverId, originalName }) => ({
        fileName, mimeType, serverId, originalName,
      })),
      publication: localPublicationRef.current,
    }
    const next = localSaveQueue.current.then(() => saveLocalPost(post))
    localSaveQueue.current = next.catch(() => {})
    return next.then(() => post)
  }, [id, isNew, localKey, mediaItems])

  const mutation = useMutation({
    mutationFn: async (intent: { values: FormValues; status: 'DRAFT' | 'PUBLISHED' | 'SCHEDULED'; date: string | null }) => {
      let payload = {
        ...buildPayload(intent.values),
        status: intent.status,
        scheduledPublishAt: intent.date,
        visibility: intent.status === 'DRAFT' ? intent.values.visibility : 'PUBLIC' as const,
      }
      let local = await persistLocal(payload)
      const uploadedRows = await Promise.all(mediaItems.map(async (row) => {
        if (row.id !== null) return row
        const stored = await readLocalMedia(localIdRef.current, row.fileName)
        const file = new File([stored], row.originalName || stored.name, {
          type: row.mimeType || stored.type,
        })
        const asset = await uploadMedia(file)
        return { ...row, id: asset.id, serverId: asset.id, mimeType: asset.mimeType }
      }))
      if (uploadedRows.some((row, index) => row.id !== mediaItems[index].id)) {
        setMediaItems(uploadedRows)
        payload = { ...payload, mediaAssetIds: uploadedRows.map((row) => row.id).filter((mediaId): mediaId is number => mediaId !== null) }
        local = await persistLocal(payload, uploadedRows)
      }
      let post
      try {
        post = isNew ? await createPost(payload, localIdRef.current)
          : await updatePost(Number(id), payload, serverRevisionRef.current)
      } catch (error) {
        const conflict = error instanceof ApiError && error.status === 409
        const permanent = error instanceof ApiError && error.status >= 400 && error.status < 500
          && error.status !== 401 && error.status !== 403
        let message = conflict ? 'На сервере есть другая редакция. Локальная копия сохранена; автоматическая отправка остановлена.'
          : permanent ? 'Сервер отклонил материал. Исправьте его перед повторной отправкой.'
            : 'Не удалось отправить. Локальная копия ждёт восстановления связи.'
        try { await setLocalSyncProblem(local, permanent ? 'conflict' : 'pending', message) } catch { /* исходник уже записан */ }
        if (conflict && !isNew) {
          try {
            const latest = await fetchPost(Number(id))
            await archiveServerConflict(local, latest)
            qc.setQueryData(['post', id], latest)
          } catch {
            message += ' Серверную копию пока не удалось сохранить в локальный архив.'
          }
        }
        if (permanent) setSyncConflict(true)
        setLocalError(message)
        throw error
      }
      serverRevisionRef.current = post.contentRevision ?? null
      const me = qc.getQueryData<MeResponse>(['me'])
      const slug = me?.workspaces.find((workspace) => String(workspace.id) === workspaceId)?.slug
        ?? me?.workspaces[0]?.slug
      localPublicationRef.current = publicationFromResponse(post, slug)
      let syncConflict = false
      let serverCopyArchived = true
      try {
        const reconciled = await completeLocalSync(local, post, slug)
        syncConflict = reconciled.syncState === 'conflict'
        if (syncConflict) {
          try { await archiveServerConflict(reconciled, post) } catch { serverCopyArchived = false }
        }
        if (!syncConflict) {
          setSyncConflict(false)
          setLocalMessage('Материал синхронизирован с сервером.')
          setLocalError(null)
        }
      } catch {
        setLocalError('Пост отправлен на сервер, но локальные параметры не обновились. Проверьте доступ к папке.')
      }
      if (syncConflict) {
        const message = serverCopyArchived
          ? 'Сервер хранит другую редакцию. Обе версии сохранены; сравните их перед отправкой.'
          : 'Сервер хранит другую редакцию. Локальный исходник сохранён, но серверную копию с медиа пока не удалось записать в папку.'
        setSyncConflict(true)
        setLocalError(message)
        if (isNew) return post
        throw new Error(message)
      }
      return post
    },
    onSuccess: async (post) => {
      setAiGeneratedOverride(null)
      form.reset({ ...form.getValues(), status: post.status, visibility: post.visibility })
      setScheduledLocal(instantToDatetimeLocalValue(post.scheduledPublishAt))
      mediaDirtyRef.current = false
      await qc.invalidateQueries({ queryKey: ['posts'] })
      await qc.refetchQueries({ queryKey: ['posts'] })
      await qc.invalidateQueries({ queryKey: ['post', String(post.id)] })
      navigate(`/app/posts/${post.id}`)
    },
  })

  useEffect(() => {
    if (!localInitializedRef.current || mutation.isPending || form.formState.isSubmitting) return
    if (!form.formState.isDirty && !mediaDirtyRef.current) return
    const values = watchedValues as FormValues
    if (!values.title?.trim() && !values.bodySource?.trim() && mediaItems.length === 0) return
    const timer = window.setTimeout(() => {
      void persistLocal(buildPayload(values)).then(() => {
        setLocalError(null)
        setLocalMessage('Локальная копия сохранена.')
        if (id === 'new') navigate(`/app/posts/local-${localIdRef.current}`, { replace: true })
      }).catch((error: unknown) => {
        setLocalError(error instanceof Error ? error.message : 'Не удалось сохранить локальную копию.')
      })
    }, 900)
    return () => window.clearTimeout(timer)
  }, [watchedValues, buildPayload, persistLocal, mediaItems, id, navigate, form.formState.isDirty,
    form.formState.isSubmitting, mutation.isPending])

  const useServerVersion = async () => {
    if (isNew) return
    setResolvingConflict(true)
    try {
      const latest = await fetchPost(Number(id))
      const me = qc.getQueryData<MeResponse>(['me'])
      const slug = me?.workspaces.find((workspace) => String(workspace.id) === workspaceId)?.slug
        ?? me?.workspaces[0]?.slug
      const accepted = await acceptServerPost(workspaceId, latest, slug)
      qc.setQueryData(['post', id], latest)
      form.reset({
        title: latest.title, slug: latest.slug, excerpt: latest.excerpt ?? '',
        bodySource: latest.bodySource ?? '', bodyHtml: latest.bodyHtml ?? '',
        visibility: latest.visibility, status: latest.status, categoryId: latest.categoryId,
      })
      setMediaItems(accepted.media?.map((item) => ({ ...item, id: item.serverId })) ?? [])
      setScheduledLocal(instantToDatetimeLocalValue(latest.scheduledPublishAt))
      setSocialPublish(latest.socialPublishEnabled)
      setChannelOn(Object.fromEntries((channelsQ.data ?? []).filter((channel) => channel.enabled).map((channel) => [
        channel.channelType, !latest.publishChannelTypes.length || latest.publishChannelTypes.includes(channel.channelType),
      ])))
      setHtmlAdvancedOpen(!!latest.bodyHtml?.trim() &&
        latest.bodyHtml.trim() !== articleSourceToHtml(latest.bodySource ?? '').trim())
      setAiGeneratedOverride(null)
      serverRevisionRef.current = latest.contentRevision
      localPublicationRef.current = accepted.publication
      mediaDirtyRef.current = false
      setSyncConflict(false)
      setLocalError(null)
      setLocalMessage('Серверная редакция принята. Прежняя локальная версия сохранена в папке conflicts.')
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Не удалось сохранить обе редакции в локальную папку.')
    } finally {
      setResolvingConflict(false)
    }
  }

  const manualPreview = htmlAdvancedOpen && !!bodyHtmlWatch?.trim()
  const previewHtml = useMemo(
    () => articleHtmlForPublication(bodySourceWatch ?? '', bodyHtmlWatch ?? '', htmlAdvancedOpen),
    [bodySourceWatch, bodyHtmlWatch, htmlAdvancedOpen],
  )
  const openStudio = (mode: StudioMode) => {
    setStudioMode(mode)
    setStudioOpen(true)
  }

  return (
    <div className="space-y-6">
      <Seo
        title={isNew ? 'Новый материал' : 'Редактирование материала'}
        description="Редактор Altacod Publisher для подготовки статьи, медиа, SEO-описания, расписания и публикации в каналы."
        keywords="редактор статьи, редактор блога, AI студия, публикация в Telegram, расписание публикации"
        canonicalPath={isNew ? '/app/posts/new' : `/app/posts/${id}`}
        noIndex
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-editorial text-2xl font-semibold tracking-tight sm:text-3xl">{isNew ? 'Новый материал' : 'Редактирование'}</h1>
          {!isNew && existing.data ? (
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Токены ИИ (по статье):{' '}
              <span className="tabular-nums text-[var(--text)]">{existing.data.aiTokensTotal ?? 0}</span>
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="ui-button ui-button--secondary"
            onClick={() => openStudio('text')}
          >
            AI-студия
          </button>
          <Link
            to="/app/feed"
            className="text-sm text-[var(--muted)] hover:text-[var(--text)] hover:underline"
          >
            ← к ленте
          </Link>
        </div>
      </div>

      <AiStudioModal
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        initialMode={studioMode}
        canStoreImage={!!folderName}
        onChooseImageFolder={async () => {
          const name = await choosePostFolder()
          setFolderName(name)
          setLocalError(null)
        }}
        onEnsureImageStorage={async () => {
          const name = await ensurePostFolderWriteAccess()
          setFolderName(name)
          setLocalError(null)
        }}
        originalBody={bodySourceWatch ?? ''}
        postId={isNew ? null : Number(id)}
        articleTokensTotal={!isNew ? (existing.data?.aiTokensTotal ?? 0) : 0}
        onApplyToArticle={(md) => {
          setValue('bodySource', md, { shouldDirty: true })
          setAiGeneratedOverride(true)
          setStudioOpen(false)
        }}
        onApplyImage={async (file) => {
          setUploadBusy(true)
          setUploadErr(null)
          try {
            const localMedia = await saveSelectedMedia(localIdRef.current, file)
            const row: MediaRow = { ...localMedia, id: null }
            mediaDirtyRef.current = true
            setMediaItems((prev) => [...prev, row])
            setAiGeneratedOverride(true)
            try {
              const asset = await uploadMedia(file)
              setMediaItems((prev) => prev.map((item) => item.fileName === row.fileName
                ? { ...row, id: asset.id, serverId: asset.id, mimeType: asset.mimeType } : item))
            } catch {
              setUploadErr('Изображение сохранено локально. Загрузка на сервер повторится при синхронизации черновика или сохранении материала.')
            }
          } finally {
            setUploadBusy(false)
          }
        }}
      />

      {!isNew && existing.isLoading ? (
        <p className="text-sm text-[var(--muted)]">Загрузка…</p>
      ) : (
        <form
          className="space-y-5"
          onSubmit={form.handleSubmit(async (v, event) => {
            const button = (event?.nativeEvent as SubmitEvent | undefined)?.submitter as HTMLButtonElement | null
            const status = button?.value === 'PUBLISHED' || button?.value === 'SCHEDULED' ? button.value : 'DRAFT'
            const date = status === 'SCHEDULED' ? datetimeLocalToIso(scheduledLocal) : null
            if (status === 'SCHEDULED' && (!date || Date.parse(date) <= Date.now())) {
              setLocalError('Укажите будущую дату и время публикации.')
              return
            }
            if (existing.data?.status === 'PUBLISHED' && status !== 'PUBLISHED'
                && !window.confirm('Материал будет снят с публикации в блоге. Продолжить?')) return
            if (status !== 'DRAFT' && v.visibility !== 'PUBLIC'
                && !window.confirm('Материал станет публичным. Продолжить?')) return
            if (syncConflict) {
              try {
                const local = await loadLocalPost(localKey)
                if (!local || isNew) throw new Error('Локальная редакция не найдена.')
                const latest = await fetchPost(Number(id))
                await archiveServerConflict(local, latest)
                qc.setQueryData(['post', id], latest)
                if (!window.confirm('Серверная редакция сохранена в папке conflicts. Заменить её текущим локальным текстом и медиа?')) return
                serverRevisionRef.current = latest.contentRevision
              } catch (error) {
                setLocalError(error instanceof Error ? error.message : 'Не удалось сохранить серверную редакцию в локальный архив.')
                return
              }
            }
            mutation.mutate({ values: v, status, date })
          })}
        >
          {syncConflict ? <p className="ui-notice text-sm text-[var(--danger)]" role="alert">
            Локальная и серверная редакции различаются. Проверьте обе версии, затем сохраните локальную редакцию, объедините их вручную или примите серверную. Обе версии останутся в папке материала.
          </p> : null}
          {syncConflict && existing.data ? <details className="ui-card p-4 text-sm">
            <summary className="cursor-pointer font-medium">Посмотреть серверную редакцию</summary>
            <p className="mt-3 font-medium">{existing.data.title}</p>
            <p className="mt-1 text-[var(--muted)]">Ревизия {existing.data.contentRevision}; медиа: {existing.data.media.length}</p>
            {existing.data.excerpt ? <p className="mt-2">{existing.data.excerpt}</p> : null}
            <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap text-xs">{existing.data.bodySource ?? ''}</pre>
          </details> : null}
          {syncConflict && existing.data ? <button className="ui-button-secondary" type="button"
            disabled={resolvingConflict} onClick={() => void useServerVersion()}>
            Принять серверную редакцию
          </button> : null}
          {mutation.isError ? (
            <p className="ui-notice text-sm text-[var(--danger)]" role="alert">
              {mutation.error instanceof Error ? mutation.error.message : 'Не удалось сохранить материал.'}
            </p>
          ) : null}
          {!isNew && existing.data?.channelSyndicationBlocked ? (
            <div
              className="rounded-lg border border-amber-500/50 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-100"
              role="status"
            >
              Плановая публикация в каналах пропущена (синхронизация с сервера наступила после времени). Автопост
              не выполнялся. Внесите правки и сохраните снова — тогда публикация в соцсети сможет пойти в обычном
              порядке (если включены каналы и статус «Опубликован» + публичная видимость).
            </div>
          ) : null}
          <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-6">
          <div className="ui-card min-w-0 space-y-5 p-4 sm:p-6">
          <label className="block text-sm font-medium">
            Заголовок
            <input
              className="ui-field mt-1 w-full font-editorial text-lg"
              {...form.register('title')}
            />
          </label>
          {form.formState.errors.title ? (
            <p className="text-xs text-[var(--danger)]">{form.formState.errors.title.message}</p>
          ) : null}

          <label className="block text-sm font-medium">
            Slug (необязательно, сгенерируется из заголовка)
            <input
              className="ui-field mt-1 w-full text-sm"
              {...form.register('slug')}
            />
          </label>

          <label className="block text-sm font-medium">
            Краткое описание
            <textarea
              rows={2}
              className="ui-field mt-1 w-full text-sm"
              {...form.register('excerpt')}
            />
          </label>

          <div className="space-y-2">
            <span className="block text-sm font-medium">Категория</span>
            {categoriesQ.isLoading ? (
              <p className="text-xs text-[var(--muted)]">Загрузка категорий…</p>
            ) : (
              <>
                <select
                  aria-label="Категория"
                  className="ui-field w-full text-sm"
                  value={watch('categoryId') ?? ''}
                  onChange={(e) => {
                    const v = e.target.value
                    setValue('categoryId', v === '' ? null : Number(v), { shouldDirty: true })
                  }}
                >
                  <option value="">Без категории</option>
                  {(categoriesQ.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="block min-w-0 flex-1 text-xs text-[var(--muted)] sm:min-w-[12rem]">
                    Новая категория
                    <input
                      type="text"
                      className="ui-field mt-1 w-full text-sm"
                      placeholder="Название"
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!newCategoryName.trim() || createCategoryMut.isPending}
                    className="ui-button ui-button--secondary"
                    onClick={() => createCategoryMut.mutate(newCategoryName.trim())}
                  >
                    {createCategoryMut.isPending ? 'Создание…' : 'Создать и выбрать'}
                  </button>
                </div>
                {createCategoryMut.isError ? (
                  <p className="text-xs text-[var(--danger)]">Не удалось создать категорию</p>
                ) : null}
              </>
            )}
          </div>

          <section className="min-w-0 space-y-3" aria-label="Текст материала">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="post-body-source" className="text-sm font-medium">Текст статьи (Markdown)</label>
              <button
                type="button"
                className="ui-button ui-button--secondary"
                onClick={() => openStudio('text')}
              >
                Улучшить текст
              </button>
            </div>
            <textarea
              id="post-body-source"
              rows={20}
              className="ui-field font-editor min-h-[24rem] w-full resize-y bg-[var(--surface)] p-4 text-[0.9375rem] leading-7 sm:p-5"
              {...form.register('bodySource')}
            />
            <span className="mt-1 block text-xs text-[var(--muted)]">
              Заголовки, списки, ссылки, код — в формате Markdown. Для сайта HTML собирается автоматически.
            </span>
          </section>

          <section className="min-w-0 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface-muted)] p-4 sm:p-5" aria-label="Предпросмотр статьи">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
              <h2 className="font-editorial text-lg font-semibold">Предпросмотр на сайте</h2>
              <span className="ui-badge">{manualPreview ? 'HTML публикации' : 'Из Markdown'}</span>
            </div>
            {previewHtml ? (
              <div className="article-prose min-w-0 rounded-[var(--radius-control)] bg-[var(--surface)] p-4 sm:p-6"
                dangerouslySetInnerHTML={{ __html: previewHtml }} />
            ) : (
              <p className="text-sm text-[var(--muted)]">Здесь появится оформление материала после ввода текста.</p>
            )}
          </section>

          <section className="space-y-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-4" aria-label="Медиа к материалу">
            <h2 className="font-editorial text-lg font-semibold">Медиа к материалу</h2>
            <p className="text-xs text-[var(--muted)]">
              Добавьте изображения, видео или аудио. Файлы сначала сохраняются в папке материала, а порядок в списке
              определяет их порядок в статье. Для видео рекомендуем MP4 (H.264) или WebM, до 50 МБ на файл.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              aria-label="Файлы к материалу"
              className="hidden"
              accept="image/*,video/*,audio/*"
              multiple
              onChange={(e) => {
                void (async () => {
                  const list = e.target.files
                  if (!list?.length) {
                    return
                  }
                  setUploadErr(null)
                  setUploadBusy(true)
                  try {
                    const oversizedVideos: string[] = []
                    let uploadPending = false
                    for (let i = 0; i < list.length; i++) {
                      const f = list[i]
                      if (f.type.startsWith('video/') && f.size > 50 * 1024 * 1024) {
                        oversizedVideos.push(f.name)
                        continue
                      }
                      const localMedia = await saveSelectedMedia(localIdRef.current, f)
                      let row: MediaRow = { ...localMedia, id: null }
                      mediaDirtyRef.current = true
                      setMediaItems((prev) => [...prev, row])
                      try {
                        const asset = await uploadMedia(f)
                        row = { ...row, id: asset.id, serverId: asset.id, mimeType: asset.mimeType }
                        setMediaItems((prev) => prev.map((item) => item.fileName === row.fileName ? row : item))
                      } catch {
                        uploadPending = true
                      }
                    }
                    const messages = [
                      oversizedVideos.length ? `Видео больше 50 МБ: ${oversizedVideos.join(', ')}. Выберите файл меньшего размера.` : '',
                      uploadPending ? 'Часть файлов сохранена локально и ждёт отправки на сервер.' : '',
                    ].filter(Boolean)
                    setUploadErr(messages.join(' ') || null)
                  } catch {
                    setUploadErr('Не удалось сохранить файл в локальной папке. Выберите папку и повторите попытку.')
                  } finally {
                    setUploadBusy(false)
                    e.target.value = ''
                  }
                })()
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={uploadBusy}
                className="ui-button ui-button--secondary"
                onClick={() => fileInputRef.current?.click()}
              >
                {uploadBusy ? 'Загрузка…' : 'Добавить фото, видео или аудио'}
              </button>
              <button
                type="button"
                className="ui-button ui-button--secondary"
                onClick={() => openStudio('image')}
              >
                Создать изображение
              </button>
            </div>
            {uploadErr ? <p className="text-xs text-[var(--danger)]">{uploadErr}</p> : null}
            {mediaItems.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">Пока нет вложений.</p>
            ) : (
              <ul className="max-h-96 space-y-3 overflow-y-auto">
                {mediaItems.map((m, idx) => (
                  <li key={m.fileName || m.id}>
                    <div className="flex gap-3 rounded-lg border border-[var(--border)] p-2">
                      {m.fileName ? (
                        <LocalMediaThumb localId={localIdRef.current} fileName={m.fileName} mimeType={m.mimeType} />
                      ) : m.id !== null ? (
                        <AuthenticatedMediaThumb mediaId={m.id} mimeType={m.mimeType} />
                      ) : null}
                      <div className="min-w-0 flex-1 text-sm">
                        <span className="font-mono text-xs text-[var(--muted)]">{m.id ? `#${m.id}` : 'локально'}</span>
                        <p className="truncate text-[var(--text)]">{m.originalName || m.mimeType || 'Файл'}</p>
                      </div>
                      <div className="flex shrink-0 flex-col gap-1">
                        <button
                          type="button"
                          className="rounded border border-[var(--border)] px-2 py-0.5 text-xs hover:bg-[var(--surface)] disabled:opacity-40"
                          disabled={idx === 0}
                          onClick={() => {
                            mediaDirtyRef.current = true
                            setMediaItems((prev) => {
                              const copy = [...prev]
                              ;[copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]]
                              return copy
                            })
                          }}
                          aria-label="Выше"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="rounded border border-[var(--border)] px-2 py-0.5 text-xs hover:bg-[var(--surface)] disabled:opacity-40"
                          disabled={idx >= mediaItems.length - 1}
                          onClick={() => {
                            mediaDirtyRef.current = true
                            setMediaItems((prev) => {
                              const copy = [...prev]
                              ;[copy[idx], copy[idx + 1]] = [copy[idx + 1], copy[idx]]
                              return copy
                            })
                          }}
                          aria-label="Ниже"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="rounded border border-[var(--border)] px-2 py-0.5 text-xs text-[var(--danger)] hover:bg-[var(--surface)]"
                          onClick={() => {
                            mediaDirtyRef.current = true
                            setMediaItems((prev) => prev.filter((_, i) => i !== idx))
                          }}
                        >
                          Убрать
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <details
            className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-4"
            open={htmlAdvancedOpen}
            onToggle={(e) => {
              const open = (e.target as HTMLDetailsElement).open
              setHtmlAdvancedOpen(open)
              if (open && !(form.getValues('bodyHtml') ?? '').trim()) {
                setValue('bodyHtml', articleSourceToHtml(form.getValues('bodySource') ?? ''), {
                  shouldDirty: false,
                })
              }
            }}
          >
            <summary className="cursor-pointer text-sm font-medium text-[var(--text)]">
              HTML для публикации (дополнительно)
            </summary>
            <p className="mt-2 text-xs text-[var(--muted)]">
              Обычно не нужно: HTML генерируется из поля «Текст статьи». Откройте блок, только если хотите вручную
              подправить разметку (опытные авторы).
            </p>
            <textarea
              rows={8}
              className="ui-field font-editor mt-3 min-h-48 w-full text-sm leading-6"
              {...form.register('bodyHtml')}
            />
          </details>
          </div>
          <aside className="ui-card min-w-0 space-y-5 break-words p-4 sm:p-5" aria-label="Настройки публикации">
            <div className="border-b border-[var(--border)] pb-4">
              <h2 className="font-editorial text-xl font-semibold">Публикация</h2>
              {existing.data?.status === 'SCHEDULED' && existing.data.scheduledPublishAt ? (
                <p className="mt-1 text-sm font-medium">
                  Запланировано на {new Date(existing.data.scheduledPublishAt).toLocaleString('ru-RU')}
                </p>
              ) : existing.data?.status === 'PUBLISHED' ? <p className="mt-1 text-sm font-medium">Опубликован</p> : null}
              <p className="mt-1 text-xs text-[var(--muted)]">«Опубликовать» выпускает пост в блог сейчас. «Запланировать» — в выбранное время. Для обоих действий можно выбрать каналы ниже.</p>
            </div>
            <div className="space-y-4">
              <label className="block text-sm font-medium">
                Видимость
                <select className="ui-field mt-1 w-full text-sm" {...form.register('visibility')}>
                  <option value="PUBLIC">Публичная</option>
                  <option value="PRIVATE">Приватная</option>
                  <option value="UNLISTED">По ссылке</option>
                </select>
              </label>
              <p className="text-xs text-[var(--muted)]">
                Видимость применяется к черновику. При выпуске пост становится публичным.
              </p>
            </div>
            <label className="block text-sm font-medium">
              Плановая публикация (локальное время)
              <input
                type="datetime-local"
                className="ui-field mt-1 w-full min-w-0 text-sm"
                value={scheduledLocal}
                onChange={(e) => setScheduledLocal(e.target.value)}
              />
            </label>
          <div className="space-y-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-4">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={socialPublish}
                onChange={(e) => setSocialPublish(e.target.checked)}
              />
              Публиковать в подключённые соцсети при выпуске (ВК, ОК, Telegram…)
            </label>
            {channelsQ.isLoading ? (
              <p className="text-xs text-[var(--muted)]">Каналы workspace…</p>
            ) : enabledWorkspaceChannels.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">
                В workspace пока нет включённых каналов. Настройте их в разделе{' '}
                <Link className="text-[var(--accent)] hover:underline" to="/app/channels">
                  «Каналы публикации»
                </Link>{' '}
                (пошаговые инструкции и поля без JSON).
              </p>
            ) : (
              <ul className="space-y-2 text-sm">
                {enabledWorkspaceChannels.map((c) => (
                  <li key={c.channelType}>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        disabled={!socialPublish}
                        checked={!!channelOn[c.channelType]}
                        onChange={(e) => {
                          setChannelOn((prev) => ({
                            ...prev,
                            [c.channelType]: e.target.checked,
                          }))
                        }}
                      />
                      {channelFullName(c.channelType)}
                      {c.label ? (
                        <span className="text-xs text-[var(--muted)]">({c.label})</span>
                      ) : null}
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-[var(--muted)]">
              Снятые каналы не получают материал даже при статусе «Опубликован» и публичной видимости. Пустой выбор при
              включённом пункте выше трактуется как «все каналы». Кросс-пост выполняется один раз при первом переводе в
              опубликованный публичный пост. Ниже — фактический статус по каждому выбранному каналу и метрики.
            </p>
            {!isNew && existing.data && (existing.data.outbound?.length ?? 0) > 0 ? (
              <div className="mt-2 border-t border-[var(--border)] pt-3">
                <p className="text-sm font-medium">Статус публикации на площадках</p>
                <ul className="mt-2 space-y-2 text-xs">
                  {(existing.data.outbound ?? []).map((o) => {
                    const tone = deliveryStatusTone(o.deliveryStatus)
                    const border =
                      tone === 'ok'
                        ? 'border-emerald-500/35'
                        : tone === 'bad'
                          ? 'border-red-400/40'
                          : tone === 'warn'
                            ? 'border-amber-500/40'
                            : 'border-[var(--border)]'
                    return (
                      <li
                        key={o.channelType}
                        className={`rounded-md border bg-[var(--surface)] p-2 ${border}`}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{channelFullName(o.channelType)}</span>
                          <span
                            className={
                              tone === 'ok'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : tone === 'bad'
                                  ? 'text-red-600 dark:text-red-400'
                                  : tone === 'warn'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-[var(--muted)]'
                            }
                          >
                            {deliveryStatusLabel(o.deliveryStatus)}
                          </span>
                          {o.externalUrl && o.deliveryStatus === 'SENT' ? (
                            <a
                              className="text-[var(--accent)] hover:underline"
                              href={o.externalUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Открыть
                            </a>
                          ) : null}
                        </div>
                        {o.lastError && (o.deliveryStatus === 'FAILED' || o.deliveryStatus === 'REJECTED') ? (
                          <p className="mt-1 text-red-600 dark:text-red-400">{o.lastError}</p>
                        ) : null}
                        {o.deliveryStatus === 'SENT' ? (
                          <p className="mt-1 text-[var(--muted)]">
                            Лайки {o.likes} · Репосты {o.reposts} · Просмотры {o.views}
                            {o.comments > 0 ? ` · Комментарии ${o.comments}` : ''}
                            {o.shares > 0 && o.shares !== o.reposts ? ` · Шары ${o.shares}` : ''}
                            {o.metricsFetchedAt ? (
                              <span className="block opacity-80">
                                метрики: {new Date(o.metricsFetchedAt).toLocaleString()}
                              </span>
                            ) : (
                              <span className="block opacity-80">метрики обновляются автоматически (ВК)</span>
                            )}
                          </p>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              </div>
            ) : null}
          </div>

          <div className="grid gap-2 border-t border-[var(--border)] pt-4">
            <button type="submit" value="DRAFT" disabled={mutation.isPending || uploadBusy}
              className="ui-button ui-button--secondary w-full">Сохранить черновик</button>
            <button type="submit" value="PUBLISHED" disabled={mutation.isPending || uploadBusy}
              className="ui-button ui-button--accent w-full">Опубликовать</button>
            <button type="submit" value="SCHEDULED" disabled={mutation.isPending || uploadBusy || existing.data?.status === 'PUBLISHED'}
              className="ui-button ui-button--secondary w-full">Запланировать</button>
          </div>
          <div className="ui-notice text-sm">
            <p className="font-medium">Локальный исходник</p>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Выберите место для папки publisher. Текст, параметры публикации и вложения сохраняются в ней. Черновики и медиа
              отправляются после восстановления связи и доступа к папке; публикация требует явного сохранения.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {!folderWritable && <button
                type="button"
                className="ui-button ui-button--secondary"
                onClick={() => {
                  void choosePostFolder().then((name) => {
                    setFolderName(name)
                    setFolderWritable(true)
                    setLocalError(null)
                    const values = form.getValues()
                    if (values.title.trim() || (values.bodySource ?? '').trim()) {
                      return persistLocal(buildPayload(values)).then(() => setLocalMessage('Локальная копия сохранена.'))
                    }
                  }).catch((error: unknown) => {
                    if (error instanceof DOMException && error.name === 'AbortError') return
                    setLocalError(error instanceof Error ? error.message : 'Не удалось выбрать папку.')
                  })
                }}
                disabled={!folderPickerAvailable()}
              >
                {folderName ? 'Восстановить доступ' : 'Выбрать папку'}
              </button>}
              <span className="text-xs text-[var(--muted)]">
                {folderName ? `Папка: ${folderName}/publisher` : 'Папка не выбрана'}
              </span>
            </div>
            <Link to="/app/profile" className="text-xs text-[var(--accent)] hover:underline">Настройки папки</Link>
            {!folderPickerAvailable() ? (
              <p className="mt-2 text-xs text-[var(--warning)]">Браузер не поддерживает выбор папки для записи.</p>
            ) : null}
            {localMessage ? <p className="mt-2 text-xs text-[var(--success)]" role="status">{localMessage}</p> : null}
            {localError ? <p className="mt-2 text-xs text-[var(--danger)]" role="alert">{localError}</p> : null}
          </div>
          </aside>
          </div>
        </form>
      )}
    </div>
  )
}
