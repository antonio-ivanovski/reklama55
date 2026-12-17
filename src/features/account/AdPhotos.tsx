import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  GripVertical,
  ImagePlus,
  LoaderCircle,
  RotateCw,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'

import { AdThumbnail } from '#/components/gallery/AdThumbnail'
import { accountErrorMessage } from '#/lib/account'
import { accountErrorCode, uploadAdImageRequest } from '#/lib/account-client'
import { AD_IMAGE_NAME_PATTERN, AD_MAX_IMAGES, type AdFormImage } from '#/lib/ad-form'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { imageSetFromUrl } from '#/lib/images'

import { FormBanner } from './AccountUi'
import { AdPhotoError, adPhotoErrorMessage, type AdPhotoErrorCode } from './ad-photo-core'
import { prepareAdPhoto } from './ad-photo-process'

const PHOTO_INPUT_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif'

const photoIconButtonClass =
  'text-ink hover:bg-canvas focus-visible:outline-cobalt touch-manipulation grid size-11 shrink-0 place-items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-35'

interface AdPhotosCopy {
  addPhotos: string
  inProgress: (count: number) => string
  hint: string
  dropHint: string
  dropActive: string
  galleryLabel: string
  mainPhoto: string
  setMain: string
  moveLeft: string
  moveRight: string
  reorderPhoto: string
  removePhoto: string
  removeQueued: string
  retryUpload: string
  dismissError: string
  noPhotos: string
  queueHeading: string
  queued: string
  preparing: string
  uploadingStatus: string
  failed: string
  progressLabel: string
  tooMany: (remaining: number) => string
  limitReached: string
  moved: (position: number) => string
  reorderHint: string
}

function copyFor(locale: Locale): AdPhotosCopy {
  if (locale === 'mk') {
    return {
      addPhotos: 'Додај слики',
      inProgress: (count) => `${count} во подготовка`,
      hint: 'До 12 слики (JPG, PNG, WebP, HEIC, HEIF). HEIC/HEIF автоматски се претвораат во JPG, а големите слики се намалуваат под 6 MB. Секоја слика може да е најмногу 40 MB пред подготовка.',
      dropHint: 'Префрли слики овде или избери датотеки',
      dropActive: 'Префрли за да ги додадеш',
      galleryLabel: 'Слики за огласот',
      mainPhoto: 'Главна',
      setMain: 'Постави како главна слика',
      moveLeft: 'Премести слика лево',
      moveRight: 'Премести слика десно',
      reorderPhoto: 'Премести слика',
      removePhoto: 'Отстрани слика',
      removeQueued: 'Отстрани од редицата',
      retryUpload: 'Пробај повторно',
      dismissError: 'Отфрли',
      noPhotos: 'Сè уште нема слики. Додај слики или префрли ги овде за огласот да се истакне.',
      queueHeading: 'Слики во подготовка',
      queued: 'Се чека…',
      preparing: 'Се подготвува…',
      uploadingStatus: 'Се прикачува…',
      failed: 'Не успеа',
      progressLabel: 'Напредок за',
      tooMany: (remaining) =>
        `Можеш да додадеш уште ${remaining} ${remaining === 1 ? 'слика' : 'слики'}.`,
      limitReached: `Можеш да прикачиш најмногу ${AD_MAX_IMAGES} слики.`,
      moved: (position) => `Сликата е преместена на позиција ${position}.`,
      reorderHint:
        'За преместување на сликите користи ги копчињата лево и десно, влечи ја рачката или користи стрелки, Home и End на тастатурата.',
    }
  }
  return {
    addPhotos: 'Add photos',
    inProgress: (count) => `${count} in progress`,
    hint: 'Up to 12 photos (JPG, PNG, WebP, HEIC, HEIF). HEIC/HEIF photos are converted to JPG automatically and large photos are compressed under 6 MB. Each photo can be up to 40 MB before preparation.',
    dropHint: 'Drop photos here or choose files',
    dropActive: 'Drop to add photos',
    galleryLabel: 'Listing photos',
    mainPhoto: 'Main',
    setMain: 'Set as main photo',
    moveLeft: 'Move photo left',
    moveRight: 'Move photo right',
    reorderPhoto: 'Reorder photo',
    removePhoto: 'Remove photo',
    removeQueued: 'Remove from queue',
    retryUpload: 'Try again',
    dismissError: 'Dismiss',
    noPhotos: 'No photos yet. Add photos or drop them here to make your listing stand out.',
    queueHeading: 'Photos being prepared',
    queued: 'Queued…',
    preparing: 'Preparing…',
    uploadingStatus: 'Uploading…',
    failed: 'Failed',
    progressLabel: 'Progress for',
    tooMany: (remaining) =>
      `You can add ${remaining} more ${remaining === 1 ? 'photo' : 'photos'}.`,
    limitReached: `You can upload up to ${AD_MAX_IMAGES} photos.`,
    moved: (position) => `Photo moved to position ${position}.`,
    reorderHint:
      'To reorder photos use the left and right buttons, drag the handle, or use arrow keys, Home and End from the keyboard.',
  }
}

type UploadError = { source: 'photo'; code: AdPhotoErrorCode } | { source: 'upload'; code: string }

interface UploadTask {
  id: string
  file: File
  phase: 'queued' | 'preparing' | 'uploading' | 'error'
  progress: number
  error: UploadError | null
  retryable: boolean
}

function isRetryablePhotoError(code: AdPhotoErrorCode): boolean {
  return code === 'encode_failed' || code === 'heic_decode_failed'
}

function uploadErrorMessage(error: UploadError, locale: Locale): string {
  if (error.source === 'photo') return adPhotoErrorMessage(error.code, locale)
  if (error.code === 'NETWORK_ERROR') {
    return locale === 'mk'
      ? 'Нема врска. Провери ја интернет конекцијата и пробај повторно.'
      : 'No connection. Check your internet connection and try again.'
  }
  return accountErrorMessage(error.code, locale)
}

function formatFileSize(bytes: number, locale: Locale): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`
  }
  const mb = bytes / (1024 * 1024)
  const formatted = locale === 'mk' ? mb.toFixed(1).replace('.', ',') : mb.toFixed(1)
  return `${formatted} MB`
}

function isFileDrag(event: ReactDragEvent<HTMLDivElement>): boolean {
  const types = event.dataTransfer?.types
  if (!types) return false
  return Array.from(types).includes('Files')
}

export interface AdPhotosProps {
  locale: Locale
  images: AdFormImage[]
  headfile: string | null
  onAdd: (image: AdFormImage, thumbnail: File | null) => void
  onRemove: (index: number) => void
  onMove: (from: number, to: number) => void
  onMain: (name: string) => void
  onBusy: (busy: boolean) => void
  disabled: boolean
}

/**
 * Post-ad photo gallery and upload queue. Prepares every photo into a
 * metadata-free JPEG (converting HEIC/HEIF and compressing under 6 MiB), uploads
 * it sequentially with per-item progress/retry, and hands a separate <= 512 KiB
 * metadata-free JPEG thumbnail to `onAdd` for AI drafting.
 */
export function AdPhotos({
  locale,
  images,
  headfile,
  onAdd,
  onRemove,
  onMove,
  onMain,
  onBusy,
  disabled,
}: AdPhotosProps) {
  const copy = copyFor(locale)
  const [tasks, setTasks] = useState<UploadTask[]>([])
  const [selectionError, setSelectionError] = useState('')
  const [dragActive, setDragActive] = useState(false)
  const [dragImageIndex, setDragImageIndex] = useState<number | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)
  const [announcement, setAnnouncement] = useState<number | null>(null)

  const tasksRef = useRef<UploadTask[]>([])
  const dragDepthRef = useRef(0)
  const dragOverRef = useRef<number | null>(null)
  const pointerDragRef = useRef<{ index: number; pointerId: number } | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const pumpingRef = useRef(false)
  const cancelledRef = useRef<Set<string>>(new Set())
  const taskIdRef = useRef(0)
  const disabledRef = useRef(disabled)
  const callbacksRef = useRef({ onAdd, onRemove, onMove, onMain, onBusy })

  const commitTasks = useCallback((updater: (previous: UploadTask[]) => UploadTask[]) => {
    const next = updater(tasksRef.current)
    tasksRef.current = next
    setTasks(next)
  }, [])

  const updateTask = useCallback(
    (taskId: string, patch: Partial<UploadTask>) => {
      commitTasks((previous) => {
        const index = previous.findIndex((task) => task.id === taskId)
        if (index < 0) return previous
        const current = previous[index]
        if (!current) return previous
        const next = [...previous]
        next[index] = { ...current, ...patch }
        return next
      })
    },
    [commitTasks],
  )

  const processTask = useCallback(
    async (taskId: string) => {
      const initial = tasksRef.current.find((task) => task.id === taskId)
      if (!initial) return
      const isCancelled = () => cancelledRef.current.has(taskId)
      try {
        updateTask(taskId, { phase: 'preparing', progress: 10, error: null, retryable: false })
        const prepared = await prepareAdPhoto(initial.file, {
          onProgress: (value) => {
            if (isCancelled()) return
            updateTask(taskId, { progress: Math.max(10, Math.min(88, Math.round(value))) })
          },
        })
        if (isCancelled()) return
        updateTask(taskId, { phase: 'uploading', progress: 90 })
        const uploaded = await uploadAdImageRequest(prepared.uploadFile)
        if (isCancelled()) return
        if (!AD_IMAGE_NAME_PATTERN.test(uploaded.name)) {
          updateTask(taskId, {
            phase: 'error',
            progress: 100,
            error: { source: 'upload', code: 'UPLOAD_FAILED' },
            retryable: true,
          })
          return
        }
        callbacksRef.current.onAdd(
          { name: uploaded.name, previewUrl: uploaded.previewUrl, existing: false },
          prepared.thumbnailFile,
        )
        commitTasks((previous) => previous.filter((task) => task.id !== taskId))
      } catch (error) {
        if (isCancelled()) return
        if (error instanceof AdPhotoError) {
          updateTask(taskId, {
            phase: 'error',
            progress: 100,
            error: { source: 'photo', code: error.code },
            retryable: isRetryablePhotoError(error.code),
          })
        } else {
          updateTask(taskId, {
            phase: 'error',
            progress: 100,
            error: { source: 'upload', code: accountErrorCode(error) },
            retryable: true,
          })
        }
      } finally {
        cancelledRef.current.delete(taskId)
      }
    },
    [commitTasks, updateTask],
  )

  const pumpQueue = useCallback(
    async function pump() {
      if (pumpingRef.current) return
      pumpingRef.current = true
      try {
        while (!disabledRef.current) {
          const next = tasksRef.current.find((task) => task.phase === 'queued')
          if (!next) break
          // oxlint-disable-next-line eslint/no-await-in-loop -- uploads stay strictly sequential to bound memory and upload pacing
          await processTask(next.id)
        }
      } finally {
        pumpingRef.current = false
        if (!disabledRef.current && tasksRef.current.some((task) => task.phase === 'queued')) {
          queueMicrotask(() => {
            void pump()
          })
        }
      }
    },
    [processTask],
  )

  useEffect(() => {
    callbacksRef.current = { onAdd, onRemove, onMove, onMain, onBusy }
  }, [onAdd, onRemove, onMove, onMain, onBusy])

  useEffect(() => {
    disabledRef.current = disabled
    if (disabled) dragDepthRef.current = 0
  }, [disabled])

  useEffect(() => {
    if (!disabled) void pumpQueue()
  }, [disabled, pumpQueue])

  const busy = tasks.some((task) => task.phase !== 'error')
  useEffect(() => {
    callbacksRef.current.onBusy(busy)
  }, [busy])

  const cancelPendingOnUnmount = useCallback(() => {
    for (const task of tasksRef.current) cancelledRef.current.add(task.id)
    callbacksRef.current.onBusy(false)
  }, [])
  useEffect(() => cancelPendingOnUnmount, [cancelPendingOnUnmount])

  function addFiles(incoming: File[]) {
    if (disabledRef.current || incoming.length === 0) return
    setSelectionError('')
    const remaining = Math.max(0, AD_MAX_IMAGES - images.length - tasksRef.current.length)
    if (remaining <= 0) {
      setSelectionError(copy.limitReached)
      return
    }
    if (incoming.length > remaining) setSelectionError(copy.tooMany(remaining))
    const accepted = incoming.slice(0, remaining)
    const newTasks: UploadTask[] = accepted.map((file) => {
      taskIdRef.current += 1
      return {
        id: `photo-task-${taskIdRef.current}`,
        file,
        phase: 'queued',
        progress: 0,
        error: null,
        retryable: false,
      }
    })
    commitTasks((previous) => [...previous, ...newTasks])
    void pumpQueue()
  }

  function retryTask(taskId: string) {
    if (disabledRef.current) return
    cancelledRef.current.delete(taskId)
    updateTask(taskId, { phase: 'queued', progress: 0, error: null, retryable: false })
    void pumpQueue()
  }

  function removeTask(taskId: string) {
    const target = tasksRef.current.find((task) => task.id === taskId)
    if (target && (target.phase === 'preparing' || target.phase === 'uploading')) {
      cancelledRef.current.add(taskId)
    }
    commitTasks((previous) => previous.filter((task) => task.id !== taskId))
  }

  function requestMove(from: number, to: number) {
    if (disabledRef.current) return
    if (from < 0 || from >= images.length) return
    const target = Math.min(Math.max(0, to), images.length - 1)
    if (target === from) return
    callbacksRef.current.onMove(from, target)
    setAnnouncement(target)
  }

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files ? Array.from(event.target.files) : []
    event.target.value = ''
    addFiles(selected)
  }

  function handleDragEnter(event: ReactDragEvent<HTMLDivElement>) {
    if (disabled || !isFileDrag(event)) return
    event.preventDefault()
    dragDepthRef.current += 1
    setDragActive(true)
  }

  function handleDragOver(event: ReactDragEvent<HTMLDivElement>) {
    if (disabled || !isFileDrag(event)) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    if (!dragActive) setDragActive(true)
  }

  function handleDragLeave(event: ReactDragEvent<HTMLDivElement>) {
    if (!isFileDrag(event)) return
    event.preventDefault()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) setDragActive(false)
  }

  function handleDrop(event: ReactDragEvent<HTMLDivElement>) {
    event.preventDefault()
    dragDepthRef.current = 0
    setDragActive(false)
    if (disabled || disabledRef.current) return
    const dropped = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : []
    addFiles(dropped)
  }

  function reorderIndexAtPoint(clientX: number, clientY: number): number | null {
    if (typeof document.elementFromPoint !== 'function') return null
    const element = document.elementFromPoint(clientX, clientY)
    const card = element?.closest('[data-photo-index]') ?? null
    if (!(card instanceof HTMLElement)) return null
    const raw = card.dataset.photoIndex
    if (raw == null) return null
    const index = Number(raw)
    return Number.isInteger(index) && index >= 0 && index < images.length ? index : null
  }

  function startPointerReorder(event: ReactPointerEvent<HTMLButtonElement>, index: number) {
    if (disabled || images.length < 2) return
    if (event.button !== 0) return
    event.preventDefault()
    pointerDragRef.current = { index, pointerId: event.pointerId }
    dragOverRef.current = index
    setDragImageIndex(index)
    setDragOverIndex(index)
    const target = event.currentTarget
    if (typeof target.setPointerCapture === 'function') {
      try {
        target.setPointerCapture(event.pointerId)
      } catch {
        // Pointer capture is an enhancement; reorder still works with elementFromPoint.
      }
    }
  }

  function movePointerReorder(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = pointerDragRef.current
    if (!drag) return
    if (typeof event.pointerId === 'number' && drag.pointerId !== event.pointerId) return
    const target = reorderIndexAtPoint(event.clientX, event.clientY)
    if (target !== null && target !== dragOverRef.current) {
      dragOverRef.current = target
      setDragOverIndex(target)
    }
  }

  function finishPointerReorder(event: ReactPointerEvent<HTMLButtonElement>, cancel: boolean) {
    const drag = pointerDragRef.current
    if (!drag) return
    if (typeof event.pointerId === 'number' && drag.pointerId !== event.pointerId) return
    pointerDragRef.current = null
    const target = cancel
      ? drag.index
      : (reorderIndexAtPoint(event.clientX, event.clientY) ?? dragOverRef.current ?? drag.index)
    dragOverRef.current = null
    setDragImageIndex(null)
    setDragOverIndex(null)
    const targetButton = event.currentTarget
    if (typeof targetButton.releasePointerCapture === 'function') {
      try {
        targetButton.releasePointerCapture(event.pointerId)
      } catch {
        // Capture may already be released if the pointer was cancelled.
      }
    }
    if (!cancel && target !== null) requestMove(drag.index, target)
  }

  function handleReorderKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, index: number) {
    let target: number | null = null
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowUp':
        target = index - 1
        break
      case 'ArrowRight':
      case 'ArrowDown':
        target = index + 1
        break
      case 'Home':
        target = 0
        break
      case 'End':
        target = images.length - 1
        break
      default:
        return
    }
    event.preventDefault()
    if (target !== null) requestMove(index, target)
  }

  const activeMain =
    headfile && images.some((image) => image.name === headfile)
      ? headfile
      : (images[0]?.name ?? null)
  const totalCount = images.length + tasks.length
  const remaining = Math.max(0, AD_MAX_IMAGES - totalCount)
  const activeUploads = tasks.filter((task) => task.phase !== 'error').length
  const addDisabled = disabled || remaining <= 0
  const dragHighlight = dragActive && !disabled

  return (
    <div className="flex flex-col gap-3">
      <div
        data-ad-photos-dropzone=""
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'border-ink/20 bg-canvas/50 rounded-2xl border-2 border-dashed p-3 transition-colors sm:p-4',
          dragHighlight && 'border-cobalt bg-skyblock/45',
          disabled && 'opacity-60',
        )}
      >
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <input
            ref={fileInputRef}
            id="ad-photos-input"
            type="file"
            name="ad-photos"
            accept={PHOTO_INPUT_ACCEPT}
            autoComplete="off"
            multiple
            tabIndex={-1}
            aria-label={copy.addPhotos}
            onChange={handleFileInputChange}
            disabled={addDisabled}
            className="sr-only"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={addDisabled}
            title={remaining <= 0 ? copy.limitReached : undefined}
            className="border-ink bg-surface text-ink hover:bg-butter focus-visible:outline-cobalt inline-flex h-11 touch-manipulation items-center justify-center gap-2 rounded-full border-2 px-4 text-xs font-extrabold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-55"
          >
            <ImagePlus aria-hidden="true" className="size-4" />
            {copy.addPhotos}
          </button>
          <span className="text-ink text-xs font-extrabold tabular-nums">
            {totalCount}/{AD_MAX_IMAGES}
          </span>
          {activeUploads > 0 && (
            <span
              aria-live="polite"
              className="text-muted inline-flex items-center gap-1.5 text-xs font-semibold"
            >
              <LoaderCircle
                aria-hidden="true"
                className="size-3.5 animate-spin motion-reduce:animate-none"
              />
              {copy.inProgress(activeUploads)}
            </span>
          )}
          <span className="text-muted ml-auto hidden text-xs font-semibold lg:inline">
            {dragHighlight ? copy.dropActive : copy.dropHint}
          </span>
        </div>
        <p className="text-muted mt-2 text-xs leading-relaxed font-semibold">{copy.hint}</p>
        {dragHighlight && (
          <p className="text-cobalt mt-1 text-xs font-extrabold lg:hidden">{copy.dropActive}</p>
        )}
      </div>

      {selectionError && (
        <FormBanner tone="error" className="text-sm">
          {selectionError}
        </FormBanner>
      )}

      {tasks.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-ink text-xs font-extrabold tracking-[0.08em] uppercase">
            {copy.queueHeading}
          </h3>
          <ul aria-label={copy.queueHeading} className="flex flex-col gap-2">
            {tasks.map((task) => {
              const errorText = task.error ? uploadErrorMessage(task.error, locale) : ''
              const statusText =
                task.phase === 'queued'
                  ? copy.queued
                  : task.phase === 'preparing'
                    ? copy.preparing
                    : task.phase === 'uploading'
                      ? copy.uploadingStatus
                      : copy.failed
              return (
                <li
                  key={task.id}
                  className={cn(
                    'border-line bg-surface flex items-start gap-2.5 rounded-2xl border-2 p-2.5',
                    task.phase === 'error' && 'border-danger/35 bg-peachblock/35',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="border-line bg-canvas text-muted mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl border"
                  >
                    {task.phase === 'error' ? (
                      <CircleAlert className="text-danger size-4" />
                    ) : (
                      <ImagePlus className="size-4" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <p className="text-ink min-w-0 truncate text-xs font-extrabold">
                        {task.file.name || 'photo'}
                      </p>
                      <span className="text-muted text-[11px] font-bold tabular-nums">
                        {formatFileSize(task.file.size, locale)}
                      </span>
                    </div>
                    {task.phase === 'error' ? (
                      <p role="alert" className="text-danger mt-0.5 text-xs leading-snug font-bold">
                        {errorText}
                      </p>
                    ) : (
                      <div className="mt-1.5 flex items-center gap-2">
                        <progress
                          value={task.progress}
                          max={100}
                          aria-valuetext={`${task.progress}% — ${statusText}`}
                          aria-label={`${copy.progressLabel} ${task.file.name || 'photo'}`}
                          className={cn(
                            'bg-line/70 [&::-webkit-progress-bar]:bg-line/70 block h-1.5 min-w-0 flex-1 appearance-none overflow-hidden rounded-full [&::-moz-progress-bar]:rounded-full [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:rounded-full',
                            task.phase === 'uploading'
                              ? '[&::-moz-progress-bar]:bg-success [&::-webkit-progress-value]:bg-success'
                              : '[&::-moz-progress-bar]:bg-cobalt [&::-webkit-progress-value]:bg-cobalt',
                          )}
                        />
                        <span className="text-muted shrink-0 text-[11px] font-bold tabular-nums">
                          {task.progress}%
                        </span>
                      </div>
                    )}
                    <p className="text-muted mt-0.5 text-[11px] font-semibold">
                      {task.phase === 'error' ? copy.failed : statusText}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {task.phase === 'error' && task.retryable && (
                      <button
                        type="button"
                        onClick={() => retryTask(task.id)}
                        disabled={disabled}
                        aria-label={`${copy.retryUpload}: ${task.file.name || 'photo'}`}
                        title={copy.retryUpload}
                        className={photoIconButtonClass}
                      >
                        <RotateCw aria-hidden="true" className="size-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => removeTask(task.id)}
                      disabled={disabled}
                      aria-label={`${task.phase === 'error' ? copy.dismissError : copy.removeQueued}: ${task.file.name || 'photo'}`}
                      title={task.phase === 'error' ? copy.dismissError : copy.removeQueued}
                      className={cn(photoIconButtonClass, 'text-muted hover:text-ink')}
                    >
                      <X aria-hidden="true" className="size-4" />
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {images.length === 0 && tasks.length === 0 ? (
        <p className="border-ink/20 bg-canvas/50 text-muted rounded-2xl border border-dashed px-4 py-6 text-center text-sm font-semibold">
          {copy.noPhotos}
        </p>
      ) : null}

      {images.length > 0 && (
        <>
          <p id="ad-photos-reorder-hint" className="sr-only">
            {copy.reorderHint}
          </p>
          <ul
            aria-label={copy.galleryLabel}
            className={cn(
              'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4',
              dragImageIndex !== null && 'select-none',
            )}
          >
            {images.map((image, index) => {
              const isMain = image.name === activeMain
              const isDragging = dragImageIndex === index
              const isDropTarget =
                dragImageIndex !== null && dragOverIndex === index && dragImageIndex !== index
              return (
                <li
                  key={image.name}
                  data-photo-index={index}
                  className={cn(
                    'bg-canvas relative rounded-2xl border-2 transition-[border-color,box-shadow,opacity]',
                    isMain ? 'border-ink shadow-tag' : 'border-line',
                    isDragging && 'opacity-60',
                    isDropTarget && 'border-cobalt bg-skyblock/35',
                  )}
                >
                  <div className="bg-canvas relative aspect-[4/3] overflow-hidden rounded-t-[14px]">
                    <AdThumbnail
                      image={imageSetFromUrl(image.previewUrl)}
                      className="size-full"
                      sizes="(max-width: 640px) 50vw, 240px"
                    />
                    {isMain && (
                      <span className="border-ink bg-butter text-ink absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-extrabold">
                        <Star aria-hidden="true" className="size-3 fill-current" />
                        {copy.mainPhoto}
                      </span>
                    )}
                    <button
                      type="button"
                      aria-label={`${copy.reorderPhoto} ${index + 1}`}
                      aria-describedby="ad-photos-reorder-hint"
                      title={copy.reorderPhoto}
                      disabled={disabled || images.length < 2}
                      onPointerDown={(event) => startPointerReorder(event, index)}
                      onPointerMove={movePointerReorder}
                      onPointerUp={(event) => finishPointerReorder(event, false)}
                      onPointerCancel={(event) => finishPointerReorder(event, true)}
                      onKeyDown={(event) => handleReorderKeyDown(event, index)}
                      className="border-ink/15 bg-surface/95 text-ink hover:bg-butter focus-visible:outline-cobalt absolute top-2 right-2 grid size-11 touch-none place-items-center rounded-full border shadow-sm transition-colors select-none focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <GripVertical aria-hidden="true" className="size-4" />
                    </button>
                  </div>
                  <div className="border-line bg-surface/95 flex flex-wrap items-center justify-between gap-0.5 rounded-b-[14px] border-t p-1">
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => requestMove(index, index - 1)}
                        disabled={disabled || index === 0}
                        aria-label={copy.moveLeft}
                        title={copy.moveLeft}
                        className={photoIconButtonClass}
                      >
                        <ChevronLeft aria-hidden="true" className="size-5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => requestMove(index, index + 1)}
                        disabled={disabled || index === images.length - 1}
                        aria-label={copy.moveRight}
                        title={copy.moveRight}
                        className={photoIconButtonClass}
                      >
                        <ChevronRight aria-hidden="true" className="size-5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-0.5">
                      {!isMain && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!disabledRef.current) callbacksRef.current.onMain(image.name)
                          }}
                          disabled={disabled}
                          aria-label={copy.setMain}
                          title={copy.setMain}
                          className={cn(photoIconButtonClass, 'hover:bg-butter/60')}
                        >
                          <Star aria-hidden="true" className="size-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (disabledRef.current) return
                          setAnnouncement(null)
                          callbacksRef.current.onRemove(index)
                        }}
                        disabled={disabled}
                        aria-label={copy.removePhoto}
                        title={copy.removePhoto}
                        className={cn(photoIconButtonClass, 'text-danger hover:bg-peachblock/60')}
                      >
                        <Trash2 aria-hidden="true" className="size-4" />
                      </button>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        </>
      )}

      <output className="sr-only" aria-live="polite">
        {announcement !== null ? copy.moved(announcement + 1) : ''}
      </output>
    </div>
  )
}
