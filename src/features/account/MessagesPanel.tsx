import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  CheckCheck,
  Inbox,
  Mail,
  MessageSquare,
  Paperclip,
  RefreshCw,
  Reply,
  Send,
  Trash2,
} from 'lucide-react'
import { useState, type FormEvent } from 'react'

import { AdThumbnail } from '#/components/gallery/AdThumbnail'
import { ACCOUNT_MESSAGE_MAX, accountErrorMessage } from '#/lib/account'
import type { AccountConversation } from '#/lib/account'
import { accountErrorCode } from '#/lib/account-client'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { imageSetFromUrl } from '#/lib/images'

import { AccountPanelEmpty, AccountPanelError, AccountPanelLoading } from './AccountPanelStates'
import {
  FormBanner,
  accountDangerButtonClass,
  accountPrimaryButtonClass,
  accountTextareaClass,
} from './AccountUi'
import {
  useAccountMessagesQuery,
  useDeleteConversationMutation,
  useMarkConversationReadMutation,
  useReplyToMessageMutation,
} from './use-account'

type MessagesTab = 'received' | 'posted'

export function MessagesPanel({ locale }: { locale: Locale }) {
  const mk = locale === 'mk'
  const query = useAccountMessagesQuery(true)
  const replyMutation = useReplyToMessageMutation()
  const markReadMutation = useMarkConversationReadMutation()
  const deleteMutation = useDeleteConversationMutation()

  const [tab, setTab] = useState<MessagesTab>('received')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [replyErrors, setReplyErrors] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const data = query.data
  const list: AccountConversation[] =
    tab === 'received' ? (data?.received ?? []) : (data?.posted ?? [])
  const conversation =
    list.find((item) => item.conversationId === selectedId) ??
    data?.received.find((item) => item.conversationId === selectedId) ??
    data?.posted.find((item) => item.conversationId === selectedId) ??
    null
  const activeDraft = conversation ? (drafts[conversation.conversationId] ?? '') : ''
  const activeReplyError = conversation ? (replyErrors[conversation.conversationId] ?? '') : ''
  const pendingReplyId = replyMutation.isPending
    ? (replyMutation.variables?.conversationId ?? null)
    : null
  const sendingThisThread = conversation !== null && pendingReplyId === conversation.conversationId

  function updateReplyDraft(conversationId: string, value: string) {
    const next = value.slice(0, ACCOUNT_MESSAGE_MAX)
    setDrafts((current) => {
      if (next.length === 0) {
        if (!(conversationId in current)) return current
        const copy = { ...current }
        delete copy[conversationId]
        return copy
      }
      if (current[conversationId] === next) return current
      return { ...current, [conversationId]: next }
    })
    setReplyErrors((current) => {
      if (!(conversationId in current)) return current
      const copy = { ...current }
      delete copy[conversationId]
      return copy
    })
  }

  function selectConversation(item: AccountConversation) {
    setSelectedId(item.conversationId)
    setNotice('')
    setActionError('')
    setConfirmDeleteId(null)
    if (item.haveUnread || item.messages.some((message) => message.isUnread)) {
      markReadMutation.mutate(item.conversationId, {
        onError: (error) => setActionError(accountErrorMessage(accountErrorCode(error), locale)),
      })
    }
  }

  function changeFolder(next: MessagesTab) {
    setTab(next)
    setSelectedId(null)
    setActionError('')
    setNotice('')
    setConfirmDeleteId(null)
  }

  function handleReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!conversation || conversation.adId == null) return
    const conversationId = conversation.conversationId
    const text = activeDraft.trim()
    if (!text || replyMutation.isPending) return
    setActionError('')
    setNotice('')
    setReplyErrors((current) => {
      if (!(conversationId in current)) return current
      const copy = { ...current }
      delete copy[conversationId]
      return copy
    })
    replyMutation.mutate(
      { conversationId, adId: conversation.adId, message: text },
      {
        onSuccess: () => {
          setDrafts((current) => {
            if (!(conversationId in current)) return current
            const copy = { ...current }
            delete copy[conversationId]
            return copy
          })
          setNotice(mk ? 'Пораката е испратена.' : 'Message sent.')
        },
        onError: (error) =>
          setReplyErrors((current) => ({
            ...current,
            [conversationId]: accountErrorMessage(accountErrorCode(error), locale),
          })),
      },
    )
  }

  function handleDelete(conversationId: string) {
    if (deleteMutation.isPending) return
    setActionError('')
    deleteMutation.mutate(conversationId, {
      onSuccess: () => {
        setConfirmDeleteId(null)
        setSelectedId(null)
        setDrafts((current) => {
          if (!(conversationId in current)) return current
          const copy = { ...current }
          delete copy[conversationId]
          return copy
        })
        setReplyErrors((current) => {
          if (!(conversationId in current)) return current
          const copy = { ...current }
          delete copy[conversationId]
          return copy
        })
        setNotice(mk ? 'Разговорот е избришан.' : 'Conversation deleted.')
      },
      onError: (error) => {
        setConfirmDeleteId(null)
        setActionError(accountErrorMessage(accountErrorCode(error), locale))
      },
    })
  }

  const counts = data?.counts
  const totalUnread = counts?.total ?? 0
  const replyFieldId = conversation
    ? `reply-message-${conversation.conversationId}`
    : 'reply-message'
  const replyHelpId = `${replyFieldId}-count`
  const replyErrorId = `${replyFieldId}-error`

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label={mk ? 'Папки со пораки' : 'Message folders'}
          className="border-line bg-surface grid w-full grid-cols-2 gap-1 rounded-full border p-1 sm:inline-flex sm:w-auto"
        >
          {(
            [
              {
                id: 'received' as const,
                label: mk ? 'За мои огласи' : 'For my ads',
                icon: Inbox,
                unread: counts?.received ?? 0,
              },
              {
                id: 'posted' as const,
                label: mk ? 'Контактирани огласи' : 'Contacted ads',
                icon: Send,
                unread: counts?.posted ?? 0,
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => changeFolder(item.id)}
                className={cn(
                  'inline-flex h-10 items-center justify-center gap-2 rounded-full px-3.5 text-xs font-extrabold transition-colors focus-visible:outline-offset-2 sm:px-4 sm:text-sm',
                  active ? 'bg-ink text-surface shadow-tag' : 'text-muted hover:text-ink',
                )}
              >
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                {item.label}
                {item.unread > 0 && (
                  <span
                    className={cn(
                      'grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-extrabold tabular-nums',
                      active ? 'bg-butter text-ink' : 'bg-coral text-ink',
                    )}
                  >
                    {item.unread}
                  </span>
                )}
              </button>
            )
          })}
        </div>
        <div className="flex items-center justify-between gap-2 sm:justify-end">
          {totalUnread > 0 && (
            <span className="border-coral/40 bg-peachblock/60 text-ink inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-extrabold">
              <Mail aria-hidden="true" className="size-3.5 shrink-0" />
              {totalUnread} {mk ? 'непрочитани' : 'unread'}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              void query.refetch()
            }}
            disabled={query.isFetching}
            aria-label={mk ? 'Освежи пораки' : 'Refresh messages'}
            className="border-line bg-surface text-ink hover:border-ink hover:bg-butter/40 inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-extrabold transition-colors focus-visible:outline-offset-2 disabled:opacity-60"
          >
            <RefreshCw
              aria-hidden="true"
              className={cn('size-3.5', query.isFetching && 'animate-spin')}
            />
            {mk ? 'Освежи' : 'Refresh'}
          </button>
        </div>
      </div>

      {notice && <FormBanner tone="success">{notice}</FormBanner>}
      {actionError && <FormBanner tone="error">{actionError}</FormBanner>}

      {query.isPending ? (
        <AccountPanelLoading label={mk ? 'Се вчитуваат пораките…' : 'Loading messages…'} rows={2} />
      ) : query.isError ? (
        <AccountPanelError
          message={accountErrorMessage(accountErrorCode(query.error), locale)}
          retryLabel={mk ? 'Пробај повторно' : 'Try again'}
          onRetry={() => {
            void query.refetch()
          }}
          retrying={query.isFetching}
        />
      ) : (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)] lg:items-start">
          <div className={cn('min-w-0 flex-col gap-3', conversation ? 'hidden lg:flex' : 'flex')}>
            {list.length === 0 ? (
              <AccountPanelEmpty
                compact
                icon={MessageSquare}
                title={
                  tab === 'received'
                    ? mk
                      ? 'Нема пораки за твоите огласи'
                      : 'No messages for your ads yet'
                    : mk
                      ? 'Сè уште нема контактирани огласи'
                      : 'No contacted ads yet'
                }
                description={
                  tab === 'received'
                    ? mk
                      ? 'Кога некој ќе ти пише за оглас, разговорот ќе се појави тука.'
                      : 'When someone writes about one of your ads, the conversation appears here.'
                    : mk
                      ? 'Кога ќе контактираш огласувач преку Reklama5, разговорот ќе се појави тука.'
                      : 'When you contact an advertiser via Reklama5, the thread appears here.'
                }
              />
            ) : (
              <ul className="flex flex-col gap-2.5">
                {list.map((item) => {
                  const active = selectedId === item.conversationId
                  const unread = item.haveUnread || item.unreadCount > 0
                  const draftText = drafts[item.conversationId]?.trim() ?? ''
                  return (
                    <li key={item.conversationId}>
                      <button
                        type="button"
                        onClick={() => selectConversation(item)}
                        aria-current={active ? 'true' : undefined}
                        className={cn(
                          'rounded-card border-line bg-surface hover:border-ink flex w-full items-start gap-3 border-2 p-3 text-left transition-colors focus-visible:outline-offset-2',
                          active && 'border-ink bg-skyblock/35 shadow-tag',
                        )}
                      >
                        <AdThumbnail
                          image={imageSetFromUrl(item.adImageUrl, 'medium')}
                          locale={locale}
                          className="border-line bg-canvas size-16 shrink-0 rounded-xl border"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-2">
                            <span className="line-clamp-2 text-sm leading-snug font-extrabold tracking-[-0.01em]">
                              {item.adTitle}
                            </span>
                            {unread && (
                              <span
                                aria-label={
                                  mk
                                    ? `${Math.max(1, item.unreadCount)} непрочитани`
                                    : `${Math.max(1, item.unreadCount)} unread`
                                }
                                className="bg-coral border-ink mt-0.5 grid h-5 min-w-5 shrink-0 place-items-center rounded-full border px-1 text-[10px] font-extrabold"
                              >
                                {Math.max(1, item.unreadCount)}
                              </span>
                            )}
                          </span>
                          <span className="text-muted mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold">
                            {item.adUserName && <span>{item.adUserName}</span>}
                            {item.adPriceLabel && <span>{item.adPriceLabel}</span>}
                            {item.dateLabel && <span>{item.dateLabel}</span>}
                          </span>
                          {item.previewText && (
                            <span className="text-ink/75 mt-1 line-clamp-2 block text-xs leading-snug font-medium">
                              {item.previewText}
                            </span>
                          )}
                          {draftText && (
                            <span className="text-cobalt mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold">
                              <Reply aria-hidden="true" className="size-3 shrink-0" />
                              {mk ? 'Има нацрт одговор' : 'Reply draft saved'}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          {conversation ? (
            <section
              aria-label={mk ? 'Разговор' : 'Conversation'}
              className="rounded-card border-ink bg-surface shadow-card flex min-h-[360px] min-w-0 flex-col overflow-hidden border-2 sm:min-h-[420px]"
            >
              <header className="border-line bg-canvas/70 flex flex-col gap-3 border-b px-4 py-3.5 sm:px-5">
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    className="text-cobalt hover:text-cobalt-deep inline-flex h-10 items-center gap-1.5 text-xs font-extrabold focus-visible:outline-offset-2 lg:hidden"
                  >
                    <ArrowLeft aria-hidden="true" className="size-4" />
                    {mk ? 'Назад' : 'Back'}
                  </button>
                  {confirmDeleteId === conversation.conversationId ? (
                    <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                      <span className="text-muted text-xs font-bold">
                        {mk ? 'Избриши разговор?' : 'Delete conversation?'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDelete(conversation.conversationId)}
                        disabled={deleteMutation.isPending}
                        className={accountDangerButtonClass}
                      >
                        {deleteMutation.isPending
                          ? mk
                            ? 'Се брише…'
                            : 'Deleting…'
                          : mk
                            ? 'Избриши'
                            : 'Delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="border-line bg-surface text-ink hover:border-ink inline-flex h-10 items-center rounded-full border px-4 text-xs font-extrabold"
                      >
                        {mk ? 'Откажи' : 'Cancel'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(conversation.conversationId)}
                      aria-label={mk ? 'Избриши разговор' : 'Delete conversation'}
                      title={mk ? 'Избриши разговор' : 'Delete conversation'}
                      className="border-line bg-surface text-danger hover:border-danger hover:bg-peachblock/50 ml-auto grid size-11 place-items-center rounded-full border transition-colors focus-visible:outline-offset-2"
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                    </button>
                  )}
                </div>
                <div className="flex items-start gap-3">
                  <AdThumbnail
                    image={imageSetFromUrl(conversation.adImageUrl, 'medium')}
                    locale={locale}
                    className="border-line bg-canvas size-14 shrink-0 rounded-xl border"
                  />
                  <div className="min-w-0 flex-1">
                    <h2 className="line-clamp-2 text-base leading-snug font-extrabold tracking-[-0.02em]">
                      {conversation.adTitle}
                    </h2>
                    <div className="text-muted mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-semibold">
                      {conversation.adPriceLabel && (
                        <span className="text-ink font-extrabold">{conversation.adPriceLabel}</span>
                      )}
                      {conversation.adCity && <span>{conversation.adCity}</span>}
                      {conversation.adUserName && (
                        <span>
                          {mk ? 'До:' : 'To:'} {conversation.adUserName}
                        </span>
                      )}
                    </div>
                    {conversation.adId != null && (
                      <Link
                        to="/$locale/ad/$adId"
                        params={{ locale, adId: String(conversation.adId) }}
                        className="text-cobalt hover:text-cobalt-deep mt-1.5 inline-flex items-center gap-1 text-xs font-extrabold underline-offset-2 hover:underline"
                      >
                        {mk ? 'Отвори оглас' : 'Open listing'}
                        <ArrowRight aria-hidden="true" className="size-3.5" />
                      </Link>
                    )}
                  </div>
                </div>
              </header>

              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-[var(--color-canvas)]/40 px-4 py-4 sm:px-5">
                {conversation.messages.length === 0 ? (
                  <p className="text-muted py-8 text-center text-sm font-semibold">
                    {mk ? 'Нема пораки во разговорот.' : 'No messages in this conversation.'}
                  </p>
                ) : (
                  conversation.messages.map((message) => (
                    <div
                      key={message.id}
                      className={cn(
                        'flex flex-col gap-1',
                        message.isOwner ? 'items-end' : 'items-start',
                      )}
                    >
                      <div
                        className={cn(
                          'max-w-[88%] rounded-2xl border px-3.5 py-2.5 text-sm leading-relaxed break-words shadow-sm',
                          message.isOwner
                            ? 'border-cobalt/25 bg-skyblock/70 text-ink rounded-br-md'
                            : 'border-line bg-surface text-ink rounded-bl-md',
                        )}
                      >
                        <p className="whitespace-pre-line">{message.text}</p>
                        {message.suggestPriceText && (
                          <p className="border-ink/15 bg-butter/70 mt-2 inline-flex rounded-full border px-2.5 py-0.5 text-xs font-extrabold">
                            {message.suggestPriceText}
                          </p>
                        )}
                        {message.containsAttachments && message.attachmentLinks.length > 0 && (
                          <div className="border-ink/15 bg-surface/70 mt-2 rounded-xl border p-2 text-xs font-semibold">
                            <span className="text-muted inline-flex items-center gap-1">
                              <Paperclip aria-hidden="true" className="size-3.5" />
                              {mk ? 'Прилози' : 'Attachments'}
                            </span>
                            <ul className="mt-1 space-y-1">
                              {message.attachmentLinks.map((link) => (
                                <li key={link}>
                                  <a
                                    href={link}
                                    target="_blank"
                                    rel="noopener noreferrer nofollow"
                                    className="text-cobalt underline underline-offset-2"
                                  >
                                    {link}
                                  </a>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                      <span className="text-muted px-1 text-[11px] font-semibold">
                        {message.isOwner
                          ? mk
                            ? 'Ти'
                            : 'You'
                          : message.contactName || (mk ? 'Соговорник' : 'Contact')}
                        {message.dateLabel ? ` · ${message.dateLabel}` : ''}
                        {message.isUnread ? (mk ? ' · ново' : ' · new') : ''}
                      </span>
                    </div>
                  ))
                )}
              </div>

              <form
                onSubmit={handleReply}
                className="border-line bg-surface flex flex-col gap-2 border-t px-4 py-3 sm:px-5"
              >
                {conversation.adId == null ? (
                  <p className="text-muted text-xs font-semibold">
                    {mk
                      ? 'Огласот повеќе не е достапен, па не може да се одговори.'
                      : 'The listing is no longer available, so replies are disabled.'}
                  </p>
                ) : (
                  <>
                    {activeReplyError && (
                      <FormBanner id={replyErrorId} tone="error">
                        {activeReplyError}
                      </FormBanner>
                    )}
                    <label htmlFor={replyFieldId} className="sr-only">
                      {mk ? 'Твоја порака' : 'Your reply'}
                    </label>
                    <textarea
                      id={replyFieldId}
                      value={activeDraft}
                      onChange={(event) =>
                        updateReplyDraft(conversation.conversationId, event.target.value)
                      }
                      rows={2}
                      placeholder={mk ? 'Напиши порака…' : 'Write a message…'}
                      className={accountTextareaClass}
                      maxLength={ACCOUNT_MESSAGE_MAX}
                      disabled={sendingThisThread}
                      aria-invalid={activeReplyError ? true : undefined}
                      aria-describedby={
                        activeReplyError ? `${replyHelpId} ${replyErrorId}` : replyHelpId
                      }
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span
                        id={replyHelpId}
                        className="text-muted text-[11px] font-semibold tabular-nums"
                      >
                        {activeDraft.length}/{ACCOUNT_MESSAGE_MAX}
                      </span>
                      <button
                        type="submit"
                        disabled={!activeDraft.trim() || replyMutation.isPending}
                        className={cn(accountPrimaryButtonClass, 'h-10 px-4 text-xs')}
                      >
                        {sendingThisThread ? (
                          mk ? (
                            'Се испраќа…'
                          ) : (
                            'Sending…'
                          )
                        ) : (
                          <>
                            <Reply aria-hidden="true" className="size-4" />
                            {mk ? 'Одговори' : 'Reply'}
                          </>
                        )}
                      </button>
                    </div>
                  </>
                )}
              </form>
            </section>
          ) : (
            <section className="rounded-card border-line bg-canvas/40 hidden min-w-0 flex-col items-center justify-center gap-3 border border-dashed p-10 text-center lg:flex">
              <span className="border-ink bg-butter shadow-tag grid size-12 rotate-2 place-items-center rounded-2xl border-2">
                <CheckCheck aria-hidden="true" className="size-5" />
              </span>
              <h2 className="text-base font-extrabold tracking-[-0.02em]">
                {mk ? 'Избери разговор' : 'Choose a conversation'}
              </h2>
              <p className="text-muted max-w-xs text-xs leading-relaxed font-semibold">
                {mk
                  ? 'Отвори порака од листата за да го видиш целиот разговор и да одговориш.'
                  : 'Open a thread from the list to read the full conversation and reply.'}
              </p>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
