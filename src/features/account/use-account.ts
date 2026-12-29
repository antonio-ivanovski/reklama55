import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

import type { AccountSessionState } from '#/lib/account'
import {
  accountKeys,
  changePasswordRequest,
  createAdRequest,
  deleteAdRequest,
  deleteConversationRequest,
  fetchAccountSession,
  fetchAdEditRequest,
  fetchAdFormRequest,
  fetchMessagesRequest,
  fetchMyAdsRequest,
  fetchNotificationsRequest,
  fetchProfileIndexingRequest,
  loginAccountRequest,
  logoutAccountRequest,
  markAlertsReadRequest,
  markConversationReadRequest,
  registerAccountRequest,
  removeAlertRequest,
  replyToMessageRequest,
  requestPasswordResetRequest,
  resendVerificationRequest,
  setProfileIndexingRequest,
  subscribeAlertRequest,
  updateAdRequest,
  updateAlertPreferencesRequest,
  updateProfileRequest,
  uploadAdImageRequest,
  type RegisterPayload,
  type SaveAdPayload,
} from '#/lib/account-client'
import type { Locale } from '#/lib/domain'
import { detachAccountSavedState, getLocalSnapshot } from '#/lib/local-store'
import type { AlertInput, AlertPreferences, AlertState } from '#/lib/notifications'

import { setActiveSavedSyncAccount } from './sync'

export const GUEST_SESSION: AccountSessionState = { authenticated: false, user: null }

function subscribeHydration(): () => void {
  return () => undefined
}

function getClientHydration(): boolean {
  return true
}

function getServerHydration(): boolean {
  return false
}

/** True after client hydration; prevents account fetches during SSR. */
export function useIsClient(): boolean {
  return useSyncExternalStore(subscribeHydration, getClientHydration, getServerHydration)
}

export function useAccountSession(refreshForPosting = false) {
  const isClient = useIsClient()
  return useQuery({
    queryKey: accountKeys.session,
    queryFn: fetchAccountSession,
    enabled: isClient,
    staleTime: refreshForPosting ? 0 : 30_000,
    ...(refreshForPosting ? { refetchOnWindowFocus: true } : {}),
    retry: false,
  })
}

export function useLoginMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: loginAccountRequest,
    onSuccess: (session) => {
      queryClient.setQueryData(accountKeys.session, session)
      const rawId = session.authenticated ? session.user?.id : null
      const accountId =
        typeof rawId === 'number' && Number.isSafeInteger(rawId) && rawId > 0 ? rawId : null
      if (accountId !== null) {
        const linkedAccountId = getLocalSnapshot().linkedAccountId
        if (linkedAccountId !== null && linkedAccountId !== accountId) {
          detachAccountSavedState()
        }
        setActiveSavedSyncAccount(accountId)
      } else {
        setActiveSavedSyncAccount(null)
      }
      void queryClient.invalidateQueries({ queryKey: accountKeys.messages })
      void queryClient.invalidateQueries({ queryKey: accountKeys.notificationsRoot })
    },
  })
}

export function useRegisterMutation() {
  return useMutation({
    mutationFn: (payload: RegisterPayload) => registerAccountRequest(payload),
  })
}

export function useForgotPasswordMutation() {
  return useMutation({
    mutationFn: (email: string) => requestPasswordResetRequest(email),
  })
}

export function useResendVerificationMutation() {
  return useMutation({
    mutationFn: (email: string) => resendVerificationRequest(email),
  })
}

export function useLogoutMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: logoutAccountRequest,
    onSuccess: () => {
      queryClient.setQueryData(accountKeys.session, GUEST_SESSION)
      queryClient.removeQueries({ queryKey: accountKeys.messages })
      queryClient.removeQueries({ queryKey: accountKeys.notificationsRoot })
      queryClient.removeQueries({ queryKey: accountKeys.adsRoot })
      queryClient.removeQueries({ queryKey: accountKeys.profileIndexing })
      detachAccountSavedState()
      setActiveSavedSyncAccount(null)
    },
  })
}

export function useUpdateProfileMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: Record<string, unknown>) => updateProfileRequest(payload),
    onSuccess: (data) => {
      queryClient.setQueryData<AccountSessionState>(accountKeys.session, {
        authenticated: true,
        user: data.user,
      })
    },
  })
}

export function useChangePasswordMutation() {
  return useMutation({
    mutationFn: (payload: { oldPassword: string; newPassword: string; reNewPassword: string }) =>
      changePasswordRequest(payload),
  })
}

export function useAccountMessagesQuery(enabled: boolean) {
  const isClient = useIsClient()
  return useQuery({
    queryKey: accountKeys.messages,
    queryFn: fetchMessagesRequest,
    enabled: isClient && enabled,
    staleTime: 10_000,
    refetchOnWindowFocus: true,
  })
}

function notificationAccountId(session: AccountSessionState | undefined): number | null {
  if (!session?.authenticated) return null
  const id = session.user?.id
  return typeof id === 'number' && Number.isSafeInteger(id) ? id : null
}

function useNotificationAccountId(): number | null {
  const session = useAccountSession()
  return notificationAccountId(session.data)
}

function useNotificationQueryKey() {
  return accountKeys.notifications(useNotificationAccountId())
}

export function useNotificationsQuery(enabled: boolean) {
  const isClient = useIsClient()
  const session = useAccountSession()
  const authenticated = Boolean(session.data?.authenticated)
  const userId = notificationAccountId(session.data)
  return useQuery({
    queryKey: accountKeys.notifications(userId),
    queryFn: fetchNotificationsRequest,
    enabled: isClient && enabled && authenticated,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  })
}

export function useSubscribeAlertMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: { input: AlertInput; locale: Locale }) => subscribeAlertRequest(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.notificationsRoot })
    },
  })
}

export function useRemoveAlertMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => removeAlertRequest(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.notificationsRoot })
    },
  })
}

export function useUpdateAlertPreferencesMutation() {
  const queryClient = useQueryClient()
  const queryKey = useNotificationQueryKey()
  return useMutation({
    mutationFn: (payload: { preferences: AlertPreferences; locale: Locale }) =>
      updateAlertPreferencesRequest(payload),
    onMutate: async ({ preferences }) => {
      await queryClient.cancelQueries({ queryKey })
      const previous = queryClient.getQueryData<AlertState>(queryKey)
      if (previous) {
        queryClient.setQueryData<AlertState>(queryKey, {
          ...previous,
          preferences,
        })
      }
      return { previous }
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKey, context.previous)
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.notificationsRoot })
    },
  })
}

export function useMarkAlertsReadMutation() {
  const queryClient = useQueryClient()
  const queryKey = useNotificationQueryKey()
  return useMutation({
    mutationFn: (variables: { id?: string }) => markAlertsReadRequest(variables.id),
    onMutate: async ({ id }) => {
      await queryClient.cancelQueries({ queryKey })
      const previous = queryClient.getQueryData<AlertState>(queryKey)
      if (previous) {
        queryClient.setQueryData<AlertState>(queryKey, {
          ...previous,
          events: previous.events.map((event) =>
            event.read || (id !== undefined && event.id !== id) ? event : { ...event, read: true },
          ),
        })
      }
      return { previous }
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKey, context.previous)
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.notificationsRoot })
    },
  })
}

export function useReplyToMessageMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: { conversationId: string; adId: number; message: string }) =>
      replyToMessageRequest(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.messages })
    },
  })
}

export function useMarkConversationReadMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (conversationId: string) => markConversationReadRequest(conversationId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.messages })
    },
  })
}

export function useDeleteConversationMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (conversationId: string) => deleteConversationRequest(conversationId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.messages })
    },
  })
}

export function useMyAdsQuery(page: number, enabled: boolean) {
  const isClient = useIsClient()
  return useQuery({
    queryKey: accountKeys.ads(page),
    queryFn: () => fetchMyAdsRequest(page),
    enabled: isClient && enabled,
  })
}

export function useDeleteAdMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (adId: number) => deleteAdRequest(adId),
    onSuccess: (_data, adId) => {
      queryClient.removeQueries({ queryKey: accountKeys.adEdit(adId) })
      void queryClient.invalidateQueries({ queryKey: accountKeys.adsRoot })
    },
  })
}

export function useProfileIndexingQuery(enabled = true) {
  const isClient = useIsClient()
  return useQuery({
    queryKey: accountKeys.profileIndexing,
    queryFn: fetchProfileIndexingRequest,
    enabled: isClient && enabled,
  })
}

export function useSetProfileIndexingMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (enabled: boolean) => setProfileIndexingRequest(enabled),
    onSuccess: (data) => {
      queryClient.setQueryData(accountKeys.profileIndexing, data)
    },
  })
}

export function useAdFormQuery(categoryId: number, enabled: boolean) {
  const isClient = useIsClient()
  return useQuery({
    queryKey: accountKeys.adForm(categoryId),
    queryFn: () => fetchAdFormRequest(categoryId),
    enabled: isClient && enabled && categoryId > 0,
    staleTime: 60 * 60 * 1000,
    retry: false,
  })
}

export function useAdEditQuery(adId: number, enabled: boolean) {
  const isClient = useIsClient()
  return useQuery({
    queryKey: accountKeys.adEdit(adId),
    queryFn: () => fetchAdEditRequest(adId),
    enabled: isClient && enabled && adId > 0,
    staleTime: 0,
    retry: false,
  })
}

export function useSaveAdMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { adId?: number; payload: SaveAdPayload }) =>
      input.adId != null
        ? updateAdRequest(input.adId, input.payload)
        : createAdRequest(input.payload),
    onSuccess: (data, input) => {
      if (input.adId != null)
        queryClient.removeQueries({ queryKey: accountKeys.adEdit(input.adId) })
      void queryClient.invalidateQueries({ queryKey: accountKeys.adsRoot })
      return data
    },
  })
}

export function useUploadAdImageMutation() {
  return useMutation({
    mutationFn: (file: File) => uploadAdImageRequest(file),
  })
}
