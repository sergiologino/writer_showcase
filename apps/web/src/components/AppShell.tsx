import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, apiFetch, clearSession, isTemporaryApiError } from '../api/client'
import type { MeResponse } from '../api/types'
import { useEffect, useMemo } from 'react'
import { PublisherWordmark } from './PublisherWordmark'
import { ThemeToggleButton } from './ThemeToggleButton'
import { UserAvatarMenu } from './UserAvatarMenu'
import { syncPendingDrafts } from '../lib/draftSync'

export function AppShell() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const location = useLocation()
  const isEditorRoute = location.pathname.startsWith('/app/posts/')

  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => apiFetch<MeResponse>('/api/me'),
    retry: false,
    refetchInterval: (query) => isTemporaryApiError(query.state.error) ? 10_000 : false,
  })

  useEffect(() => {
    if (!me.isError || !me.error) {
      return
    }
    const status = me.error instanceof ApiError ? me.error.status : 0
    if (status === 401 || status === 403) {
      clearSession()
      navigate('/login', { replace: true })
    }
  }, [me.isError, me.error, navigate])

  useEffect(() => {
    if (isEditorRoute || !me.data) return
    const id = localStorage.getItem('workspaceId')
    const workspace = me.data.workspaces.find((item) => String(item.id) === id)
    if (!workspace || !id) return
    const retry = () => {
      void syncPendingDrafts(id, workspace.slug)
        .then(() => qc.invalidateQueries({ queryKey: ['posts'] }))
        .catch(() => { /* локальный исходник остаётся для следующего повтора */ })
    }
    retry()
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [isEditorRoute, location.pathname, me.data, qc])

  const workspaceSlug = useMemo(() => {
    const list = me.data?.workspaces
    if (!list?.length) {
      return undefined
    }
    const id = localStorage.getItem('workspaceId')
    if (id) {
      const hit = list.find((w) => String(w.id) === id)
      if (hit) {
        return hit.slug
      }
    }
    return list[0].slug
  }, [me.data])

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--surface)]/90 backdrop-blur-md">
        <div className={`mx-auto flex items-center justify-between gap-4 px-4 py-3 ${isEditorRoute ? 'max-w-[90rem]' : 'max-w-5xl'}`}>
          <div className="flex min-w-0 items-center gap-6">
            <PublisherWordmark to="/app/feed" size="md" />
            <nav className="hidden gap-4 text-sm text-[var(--muted)] sm:flex">
              <Link className="hover:text-[var(--text)]" to="/app/feed">
                Лента
              </Link>
              <Link className="hover:text-[var(--text)]" to="/app/posts/new">
                Новый материал
              </Link>
              <Link className="hover:text-[var(--text)]" to="/app/media">
                Медиа
              </Link>
              {workspaceSlug ? (
                <Link className="hover:text-[var(--text)]" to={`/blog/${workspaceSlug}`}>
                  Публичный блог
                </Link>
              ) : null}
            </nav>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <ThemeToggleButton />
            {me.isSuccess ? (
              <UserAvatarMenu
                displayName={me.data.user.displayName}
                email={me.data.user.email}
                avatarUrl={me.data.user.avatarUrl ?? null}
              />
            ) : me.isPending ? (
              <span className="text-xs text-[var(--muted)]">Проверка сессии…</span>
            ) : null}
          </div>
        </div>
      </header>
      <main className={`mx-auto px-4 py-6 sm:py-8 ${isEditorRoute ? 'max-w-[90rem]' : 'max-w-5xl'}`}>
        <Outlet />
      </main>
    </div>
  )
}
