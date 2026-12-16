import { Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ExternalLink,
  KeyRound,
  LogIn,
  MailCheck,
  ShieldCheck,
  UserPlus,
} from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'

import { ACCOUNT_PASSWORD_MIN, accountErrorMessage, isValidAccountEmail } from '#/lib/account'
import { accountErrorCode } from '#/lib/account-client'
import { safeAccountReturnPath } from '#/lib/account-return'
import { rootCities } from '#/lib/categories'
import { cn } from '#/lib/cn'
import type { Locale, Taxonomy } from '#/lib/domain'

import {
  AccountAvatar,
  FormBanner,
  FormField,
  PasswordInput,
  accountFieldDescribedBy,
  accountInputClass,
  accountPrimaryButtonClass,
  accountSecondaryButtonClass,
} from './AccountUi'
import {
  useForgotPasswordMutation,
  useLoginMutation,
  useRegisterMutation,
  useResendVerificationMutation,
} from './use-account'

export type AuthMode = 'login' | 'register' | 'forgot'

export function AuthPanel({
  locale,
  taxonomy,
  initialMode = 'login',
  returnTo,
}: {
  locale: Locale
  taxonomy: Taxonomy
  initialMode?: AuthMode
  returnTo?: string
}) {
  const mk = locale === 'mk'
  const navigate = useNavigate()
  const safeReturnTo = returnTo ? safeAccountReturnPath(returnTo, locale) : null
  const [mode, setMode] = useState<AuthMode>(initialMode)
  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [loginFieldErrors, setLoginFieldErrors] = useState<Record<string, string>>({})

  const [registerName, setRegisterName] = useState('')
  const [registerEmail, setRegisterEmail] = useState('')
  const [registerPhone, setRegisterPhone] = useState('')
  const [registerCity, setRegisterCity] = useState('')
  const [registerPassword, setRegisterPassword] = useState('')
  const [registerConfirm, setRegisterConfirm] = useState('')
  const [registerError, setRegisterError] = useState('')
  const [registerFieldErrors, setRegisterFieldErrors] = useState<Record<string, string>>({})
  const [registeredEmail, setRegisteredEmail] = useState('')

  const [forgotEmail, setForgotEmail] = useState('')
  const [forgotError, setForgotError] = useState('')
  const [forgotFieldErrors, setForgotFieldErrors] = useState<Record<string, string>>({})
  const [forgotSent, setForgotSent] = useState(false)

  const [resendOpen, setResendOpen] = useState(false)
  const [resendEmail, setResendEmail] = useState('')
  const [resendMessage, setResendMessage] = useState('')
  const [resendError, setResendError] = useState('')
  const [resendFieldError, setResendFieldError] = useState('')

  const loginTabRef = useRef<HTMLButtonElement>(null)
  const registerTabRef = useRef<HTMLButtonElement>(null)
  const forgotHeadingRef = useRef<HTMLHeadingElement>(null)
  const previousModeRef = useRef<AuthMode>(initialMode)

  const loginMutation = useLoginMutation()
  const registerMutation = useRegisterMutation()
  const forgotMutation = useForgotPasswordMutation()
  const resendMutation = useResendVerificationMutation()

  const cities = rootCities(taxonomy)
  const copy = {
    login: mk ? 'Најави се' : 'Sign in',
    register: mk ? 'Регистрирај се' : 'Register',
    forgot: mk ? 'Заборавена лозинка' : 'Forgot password',
  }
  const passwordHint = mk
    ? `Најмалку ${ACCOUNT_PASSWORD_MIN} знаци.`
    : `At least ${ACCOUNT_PASSWORD_MIN} characters.`
  const benefits = mk
    ? [
        'Синхронизирани зачувани огласи и пребарувања',
        'Пораки до огласувачи и разговори',
        'Објавување, уредување и бришење огласи со слики',
        'Профил и промена на лозинка',
      ]
    : [
        'Synced saved ads and searches',
        'Messages with advertisers',
        'Post, edit and delete ads with photos',
        'Profile and password change',
      ]

  useEffect(() => {
    if (mode === 'forgot') {
      forgotHeadingRef.current?.focus()
    } else if (previousModeRef.current === 'forgot' && mode === 'login') {
      loginTabRef.current?.focus()
    }
    previousModeRef.current = mode
  }, [mode])

  function switchMode(next: AuthMode) {
    setMode(next)
    setLoginError('')
    setRegisterError('')
    setForgotError('')
    setLoginFieldErrors({})
    setRegisterFieldErrors({})
    setForgotFieldErrors({})
    setResendOpen(false)
    setResendMessage('')
    setResendError('')
    setResendFieldError('')
    setForgotSent(false)
    if (next !== 'login') setRegisteredEmail('')
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    current: 'login' | 'register',
  ) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    let next: 'login' | 'register' | null = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = current === 'login' ? 'register' : 'login'
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = current === 'login' ? 'register' : 'login'
    } else if (event.key === 'Home') {
      next = 'login'
    } else if (event.key === 'End') {
      next = 'register'
    }
    if (!next) return
    event.preventDefault()
    if (next !== current) switchMode(next)
    ;(next === 'login' ? loginTabRef : registerTabRef).current?.focus()
  }

  function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (loginMutation.isPending) return
    const errors: Record<string, string> = {}
    if (!isValidAccountEmail(loginEmail)) {
      errors.email = mk ? 'Внеси валидна е-пошта.' : 'Enter a valid email.'
    }
    if (!loginPassword) {
      errors.password = mk ? 'Внеси ја лозинката.' : 'Enter your password.'
    }
    setLoginFieldErrors(errors)
    setLoginError('')
    if (Object.keys(errors).length > 0) return
    loginMutation.mutate(
      { email: loginEmail.trim(), password: loginPassword },
      {
        onSuccess: () => {
          setLoginPassword('')
          if (safeReturnTo) {
            void navigate({ href: safeReturnTo, replace: true, resetScroll: false })
          }
        },
        onError: (error) => setLoginError(accountErrorMessage(accountErrorCode(error), locale)),
      },
    )
  }

  function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (registerMutation.isPending) return
    const errors: Record<string, string> = {}
    if (registerName.trim().length < 2) {
      errors.name = mk
        ? 'Внеси име (најмалку 2 знаци).'
        : 'Enter your name (at least 2 characters).'
    }
    if (!isValidAccountEmail(registerEmail)) {
      errors.email = mk ? 'Внеси валидна е-пошта.' : 'Enter a valid email.'
    }
    if (registerPhone.trim().length < 5) {
      errors.telephone = mk ? 'Внеси валиден телефон.' : 'Enter a valid phone number.'
    }
    if (!registerCity) {
      errors.city = mk ? 'Избери град.' : 'Choose a city.'
    }
    if (registerPassword.length < ACCOUNT_PASSWORD_MIN) {
      errors.password = mk
        ? `Лозинката треба да има најмалку ${ACCOUNT_PASSWORD_MIN} знаци.`
        : `Password must be at least ${ACCOUNT_PASSWORD_MIN} characters.`
    } else if (registerPassword !== registerConfirm) {
      errors.rePassword = mk ? 'Лозинките не се совпаѓаат.' : 'Passwords do not match.'
    }
    setRegisterFieldErrors(errors)
    setRegisterError('')
    if (Object.keys(errors).length > 0) return
    registerMutation.mutate(
      {
        name: registerName.trim(),
        email: registerEmail.trim(),
        telephone: registerPhone.trim(),
        city: Number(registerCity),
        password: registerPassword,
        rePassword: registerConfirm,
      },
      {
        onSuccess: () => {
          setRegisteredEmail(registerEmail.trim())
          setLoginEmail(registerEmail.trim())
          setRegisterPassword('')
          setRegisterConfirm('')
          setMode('login')
        },
        onError: (error) => setRegisterError(accountErrorMessage(accountErrorCode(error), locale)),
      },
    )
  }

  function handleForgot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (forgotMutation.isPending) return
    const errors: Record<string, string> = {}
    if (!isValidAccountEmail(forgotEmail)) {
      errors.email = mk ? 'Внеси валидна е-пошта.' : 'Enter a valid email.'
    }
    setForgotFieldErrors(errors)
    setForgotError('')
    if (Object.keys(errors).length > 0) return
    forgotMutation.mutate(forgotEmail.trim(), {
      onSuccess: () => setForgotSent(true),
      onError: (error) => setForgotError(accountErrorMessage(accountErrorCode(error), locale)),
    })
  }

  function handleResend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (resendMutation.isPending) return
    setResendError('')
    setResendMessage('')
    if (!isValidAccountEmail(resendEmail)) {
      setResendFieldError(mk ? 'Внеси валидна е-пошта.' : 'Enter a valid email.')
      return
    }
    setResendFieldError('')
    resendMutation.mutate(resendEmail.trim(), {
      onSuccess: () => {
        setResendMessage(
          mk
            ? 'Ако сметката постои, Reklama5 ќе испрати нова порака за верификација.'
            : 'If the account exists, Reklama5 will send a new verification email.',
        )
      },
      onError: (error) => setResendError(accountErrorMessage(accountErrorCode(error), locale)),
    })
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-6">
      <section className="border-ink bg-surface shadow-card overflow-hidden rounded-[24px] border-2 sm:rounded-[28px]">
        <div className="border-line bg-canvas/60 flex items-center gap-3 border-b px-4 py-4 sm:px-7 sm:py-5">
          <AccountAvatar name={mk ? 'Профил' : 'Account'} size="md" />
          <div className="min-w-0">
            <h1 className="font-display text-xl leading-tight font-extrabold tracking-[-0.03em] text-balance sm:text-2xl">
              {mk ? 'Твојот профил на reklama55' : 'Your reklama55 account'}
            </h1>
            <p className="text-muted mt-1 text-xs leading-relaxed font-semibold">
              {mk
                ? 'Најави се или регистрирај се преку Reklama5.'
                : 'Sign in or register through Reklama5.'}
            </p>
          </div>
        </div>

        <div className="px-4 py-5 sm:px-7 sm:py-7">
          {mode !== 'forgot' ? (
            <div
              role="tablist"
              aria-label={mk ? 'Најава или регистрација' : 'Sign in or register'}
              className="border-line bg-canvas/70 grid grid-cols-2 gap-1 rounded-full border p-1"
            >
              <button
                ref={loginTabRef}
                type="button"
                role="tab"
                id="auth-tab-login"
                aria-selected={mode === 'login'}
                aria-controls={mode === 'login' ? 'auth-panel-login' : undefined}
                tabIndex={mode === 'login' ? 0 : -1}
                onClick={() => switchMode('login')}
                onKeyDown={(event) => handleTabKeyDown(event, 'login')}
                className={cn(
                  'inline-flex h-11 items-center justify-center gap-1.5 rounded-full px-2 text-xs font-extrabold transition-colors focus-visible:outline-offset-2 sm:gap-2 sm:px-4 sm:text-sm',
                  mode === 'login'
                    ? 'bg-cobalt text-surface shadow-tag'
                    : 'text-muted hover:text-ink',
                )}
              >
                <LogIn aria-hidden="true" className="hidden size-4 shrink-0 sm:block" />
                {copy.login}
              </button>
              <button
                ref={registerTabRef}
                type="button"
                role="tab"
                id="auth-tab-register"
                aria-selected={mode === 'register'}
                aria-controls={mode === 'register' ? 'auth-panel-register' : undefined}
                tabIndex={mode === 'register' ? 0 : -1}
                onClick={() => switchMode('register')}
                onKeyDown={(event) => handleTabKeyDown(event, 'register')}
                className={cn(
                  'inline-flex h-11 items-center justify-center gap-1.5 rounded-full px-2 text-xs font-extrabold transition-colors focus-visible:outline-offset-2 sm:gap-2 sm:px-4 sm:text-sm',
                  mode === 'register'
                    ? 'bg-cobalt text-surface shadow-tag'
                    : 'text-muted hover:text-ink',
                )}
              >
                <UserPlus aria-hidden="true" className="hidden size-4 shrink-0 sm:block" />
                {copy.register}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="text-cobalt hover:text-cobalt-deep inline-flex min-h-11 items-center gap-1.5 text-sm font-extrabold focus-visible:outline-offset-2"
            >
              <ArrowLeft aria-hidden="true" className="size-4" />
              {mk ? 'Назад кон најава' : 'Back to sign in'}
            </button>
          )}

          {mode === 'login' && (
            <div
              role="tabpanel"
              id="auth-panel-login"
              aria-labelledby="auth-tab-login"
              tabIndex={-1}
              className="mt-5 flex flex-col gap-4 sm:mt-6"
            >
              {registeredEmail && (
                <FormBanner tone="success">
                  {mk
                    ? `Сметката за ${registeredEmail} е регистрирана. Провери ја е-поштата за верификација, па најави се.`
                    : `Account ${registeredEmail} was registered. Check your email for verification, then sign in.`}
                </FormBanner>
              )}
              <form onSubmit={handleLogin} noValidate className="flex flex-col gap-4">
                {loginError && <FormBanner tone="error">{loginError}</FormBanner>}
                <FormField
                  id="login-email"
                  label={mk ? 'Е-пошта' : 'Email'}
                  error={loginFieldErrors.email}
                  required
                >
                  <input
                    id="login-email"
                    type="email"
                    value={loginEmail}
                    onChange={(event) => setLoginEmail(event.target.value)}
                    placeholder="ime@primer.mk"
                    autoComplete="email"
                    inputMode="email"
                    required
                    aria-invalid={Boolean(loginFieldErrors.email) || undefined}
                    aria-describedby={accountFieldDescribedBy('login-email', {
                      error: loginFieldErrors.email,
                    })}
                    className={accountInputClass}
                  />
                </FormField>
                <FormField
                  id="login-password"
                  label={mk ? 'Лозинка' : 'Password'}
                  error={loginFieldErrors.password}
                  required
                >
                  <PasswordInput
                    id="login-password"
                    value={loginPassword}
                    onChange={setLoginPassword}
                    placeholder={mk ? 'Твојата лозинка' : 'Your password'}
                    autoComplete="current-password"
                    locale={locale}
                    invalid={Boolean(loginFieldErrors.password)}
                    describedBy={accountFieldDescribedBy('login-password', {
                      error: loginFieldErrors.password,
                    })}
                    required
                  />
                </FormField>
                <div className="flex flex-wrap items-center justify-between gap-x-3">
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-cobalt hover:text-cobalt-deep inline-flex min-h-11 items-center gap-1.5 text-sm font-bold underline-offset-2 hover:underline focus-visible:outline-offset-2"
                  >
                    <KeyRound aria-hidden="true" className="size-4" />
                    {mk ? 'Заборавена лозинка?' : 'Forgot password?'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setResendOpen((open) => !open)
                      setResendEmail(loginEmail)
                      setResendError('')
                      setResendFieldError('')
                      setResendMessage('')
                    }}
                    aria-expanded={resendOpen}
                    aria-controls={resendOpen ? 'resend-form' : undefined}
                    className="text-muted hover:text-ink inline-flex min-h-11 items-center gap-1.5 text-xs font-bold underline-offset-2 hover:underline focus-visible:outline-offset-2"
                  >
                    <MailCheck aria-hidden="true" className="size-3.5" />
                    {mk ? 'Нема верификациска е-пошта?' : 'No verification email?'}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={loginMutation.isPending}
                  className={cn(accountPrimaryButtonClass, 'w-full')}
                >
                  <LogIn aria-hidden="true" className="size-4" />
                  {loginMutation.isPending ? (mk ? 'Се најавувам…' : 'Signing in…') : copy.login}
                  {!loginMutation.isPending && <ArrowRight aria-hidden="true" className="size-4" />}
                </button>
              </form>

              {resendOpen && (
                <form
                  id="resend-form"
                  onSubmit={handleResend}
                  noValidate
                  className="border-line bg-canvas/60 flex flex-col gap-3 rounded-2xl border p-4"
                >
                  <FormField
                    id="resend-email"
                    label={mk ? 'Е-пошта за верификација' : 'Verification email'}
                    error={resendFieldError}
                    required
                  >
                    <input
                      id="resend-email"
                      type="email"
                      value={resendEmail}
                      onChange={(event) => {
                        setResendEmail(event.target.value)
                        setResendFieldError('')
                      }}
                      placeholder="ime@primer.mk"
                      autoComplete="email"
                      inputMode="email"
                      required
                      aria-invalid={Boolean(resendFieldError) || undefined}
                      aria-describedby={accountFieldDescribedBy('resend-email', {
                        error: resendFieldError,
                      })}
                      className={accountInputClass}
                    />
                  </FormField>
                  {resendError && <FormBanner tone="error">{resendError}</FormBanner>}
                  {resendMessage && <FormBanner tone="success">{resendMessage}</FormBanner>}
                  <button
                    type="submit"
                    disabled={resendMutation.isPending}
                    className={cn(accountSecondaryButtonClass, 'self-start px-4 text-xs')}
                  >
                    {resendMutation.isPending
                      ? mk
                        ? 'Се испраќа…'
                        : 'Sending…'
                      : mk
                        ? 'Испрати верификација'
                        : 'Send verification'}
                  </button>
                </form>
              )}
            </div>
          )}

          {mode === 'register' && (
            <div
              role="tabpanel"
              id="auth-panel-register"
              aria-labelledby="auth-tab-register"
              tabIndex={-1}
              className="mt-5 sm:mt-6"
            >
              <form onSubmit={handleRegister} noValidate className="flex flex-col gap-4">
                {registerError && <FormBanner tone="error">{registerError}</FormBanner>}
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    id="register-name"
                    label={mk ? 'Име и презиме' : 'Full name'}
                    error={registerFieldErrors.name}
                    required
                  >
                    <input
                      id="register-name"
                      type="text"
                      value={registerName}
                      onChange={(event) => setRegisterName(event.target.value)}
                      placeholder={mk ? 'Пр. Ана Стојанова' : 'e.g. Ana Stojanova'}
                      autoComplete="name"
                      required
                      aria-invalid={Boolean(registerFieldErrors.name) || undefined}
                      aria-describedby={accountFieldDescribedBy('register-name', {
                        error: registerFieldErrors.name,
                      })}
                      className={accountInputClass}
                    />
                  </FormField>
                  <FormField
                    id="register-email"
                    label={mk ? 'Е-пошта' : 'Email'}
                    error={registerFieldErrors.email}
                    required
                  >
                    <input
                      id="register-email"
                      type="email"
                      value={registerEmail}
                      onChange={(event) => setRegisterEmail(event.target.value)}
                      placeholder="ime@primer.mk"
                      autoComplete="email"
                      inputMode="email"
                      required
                      aria-invalid={Boolean(registerFieldErrors.email) || undefined}
                      aria-describedby={accountFieldDescribedBy('register-email', {
                        error: registerFieldErrors.email,
                      })}
                      className={accountInputClass}
                    />
                  </FormField>
                  <FormField
                    id="register-phone"
                    label={mk ? 'Телефон' : 'Phone'}
                    error={registerFieldErrors.telephone}
                    required
                  >
                    <input
                      id="register-phone"
                      type="tel"
                      value={registerPhone}
                      onChange={(event) => setRegisterPhone(event.target.value)}
                      placeholder="07x xxx xxx"
                      autoComplete="tel"
                      inputMode="tel"
                      required
                      aria-invalid={Boolean(registerFieldErrors.telephone) || undefined}
                      aria-describedby={accountFieldDescribedBy('register-phone', {
                        error: registerFieldErrors.telephone,
                      })}
                      className={accountInputClass}
                    />
                  </FormField>
                  <FormField
                    id="register-city"
                    label={mk ? 'Град' : 'City'}
                    error={registerFieldErrors.city}
                    required
                  >
                    <select
                      id="register-city"
                      value={registerCity}
                      onChange={(event) => setRegisterCity(event.target.value)}
                      required
                      aria-invalid={Boolean(registerFieldErrors.city) || undefined}
                      aria-describedby={accountFieldDescribedBy('register-city', {
                        error: registerFieldErrors.city,
                      })}
                      className={accountInputClass}
                    >
                      <option value="">{mk ? 'Избери град' : 'Choose a city'}</option>
                      {cities.map((city) => (
                        <option key={city.id} value={city.id}>
                          {city.name}
                        </option>
                      ))}
                    </select>
                  </FormField>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    id="register-password"
                    label={mk ? 'Лозинка' : 'Password'}
                    error={registerFieldErrors.password}
                    hint={passwordHint}
                    required
                  >
                    <PasswordInput
                      id="register-password"
                      value={registerPassword}
                      onChange={setRegisterPassword}
                      placeholder={mk ? 'Избери лозинка' : 'Choose a password'}
                      autoComplete="new-password"
                      locale={locale}
                      invalid={Boolean(registerFieldErrors.password)}
                      describedBy={accountFieldDescribedBy('register-password', {
                        error: registerFieldErrors.password,
                        hint: passwordHint,
                      })}
                      required
                      minLength={ACCOUNT_PASSWORD_MIN}
                    />
                  </FormField>
                  <FormField
                    id="register-confirm"
                    label={mk ? 'Потврди лозинка' : 'Confirm password'}
                    error={registerFieldErrors.rePassword}
                    required
                  >
                    <PasswordInput
                      id="register-confirm"
                      value={registerConfirm}
                      onChange={setRegisterConfirm}
                      placeholder={mk ? 'Повтори лозинката' : 'Repeat the password'}
                      autoComplete="new-password"
                      locale={locale}
                      invalid={Boolean(registerFieldErrors.rePassword)}
                      describedBy={accountFieldDescribedBy('register-confirm', {
                        error: registerFieldErrors.rePassword,
                      })}
                      required
                    />
                  </FormField>
                </div>
                <button
                  type="submit"
                  disabled={registerMutation.isPending}
                  className={cn(accountPrimaryButtonClass, 'w-full')}
                >
                  <UserPlus aria-hidden="true" className="size-4" />
                  {registerMutation.isPending
                    ? mk
                      ? 'Се регистрира…'
                      : 'Registering…'
                    : copy.register}
                  {!registerMutation.isPending && (
                    <ArrowRight aria-hidden="true" className="size-4" />
                  )}
                </button>
              </form>
            </div>
          )}

          {mode === 'forgot' && (
            <section aria-labelledby="auth-forgot-heading" className="mt-3 sm:mt-4">
              <h2
                ref={forgotHeadingRef}
                id="auth-forgot-heading"
                tabIndex={-1}
                className="font-display text-xl font-extrabold tracking-[-0.03em] focus-visible:outline-offset-4"
              >
                {mk ? 'Нова лозинка по е-пошта' : 'New password by email'}
              </h2>
              <p className="text-muted mt-1.5 text-sm leading-relaxed">
                {mk
                  ? 'Reklama5 не испраќа линк за ресетирање — на е-поштата ти испраќа нова лозинка. Внеси ја адресата на сметката.'
                  : 'Reklama5 does not send a reset link — it emails a new password. Enter the address of your account.'}
              </p>
              {forgotSent ? (
                <div className="mt-5 flex flex-col gap-4">
                  <FormBanner tone="success">
                    {mk
                      ? 'Ако постои сметка со таа е-пошта, Reklama5 испрати нова лозинка. Провери го сандачето и најави се со новата лозинка.'
                      : 'If an account exists for that email, Reklama5 sent a new password. Check your inbox and sign in with the new password.'}
                  </FormBanner>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotSent(false)
                      switchMode('login')
                    }}
                    className={cn(accountPrimaryButtonClass, 'w-full sm:w-auto sm:self-start')}
                  >
                    <LogIn aria-hidden="true" className="size-4" />
                    {mk ? 'Назад кон најава' : 'Back to sign in'}
                  </button>
                </div>
              ) : (
                <form onSubmit={handleForgot} noValidate className="mt-5 flex flex-col gap-4">
                  {forgotError && <FormBanner tone="error">{forgotError}</FormBanner>}
                  <FormField
                    id="forgot-email"
                    label={mk ? 'Е-пошта' : 'Email'}
                    error={forgotFieldErrors.email}
                    required
                  >
                    <input
                      id="forgot-email"
                      type="email"
                      value={forgotEmail}
                      onChange={(event) => setForgotEmail(event.target.value)}
                      placeholder="ime@primer.mk"
                      autoComplete="email"
                      inputMode="email"
                      required
                      aria-invalid={Boolean(forgotFieldErrors.email) || undefined}
                      aria-describedby={accountFieldDescribedBy('forgot-email', {
                        error: forgotFieldErrors.email,
                      })}
                      className={accountInputClass}
                    />
                  </FormField>
                  <button
                    type="submit"
                    disabled={forgotMutation.isPending}
                    className={cn(accountPrimaryButtonClass, 'w-full sm:w-auto sm:self-start')}
                  >
                    <KeyRound aria-hidden="true" className="size-4" />
                    {forgotMutation.isPending
                      ? mk
                        ? 'Се испраќа…'
                        : 'Sending…'
                      : mk
                        ? 'Испрати нова лозинка'
                        : 'Send new password'}
                  </button>
                </form>
              )}
            </section>
          )}
        </div>

        <div className="border-line bg-canvas/50 text-muted flex flex-col gap-2 border-t px-4 py-4 text-xs leading-relaxed font-semibold sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-7">
          <p className="flex items-start gap-2">
            <ShieldCheck aria-hidden="true" className="text-success mt-0.5 size-4 shrink-0" />
            <span>
              {mk
                ? 'Лозинката се испраќа еднаш до Reklama5 и не се чува овде. По најава, токенот од Reklama5 се чува шифриран во безбедна серверска сесија (HttpOnly cookie). Бришење сметка и плаќања се на официјалниот сајт.'
                : 'Your password is sent once to Reklama5 and never stored here. After sign-in, the Reklama5 token stays encrypted in a secure server-side session (HttpOnly cookie). Use the official site for account deletion and payments.'}
            </span>
          </p>
          <a
            href="https://reklama5.mk/"
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="text-cobalt hover:text-cobalt-deep inline-flex min-h-11 shrink-0 items-center gap-1.5 self-start font-extrabold underline underline-offset-2 sm:self-auto"
          >
            reklama5.mk
            <ExternalLink aria-hidden="true" className="size-3.5" />
          </a>
        </div>
      </section>

      <aside className="lg:sticky lg:top-24">
        <section className="border-line bg-surface shadow-card rounded-[24px] border p-5">
          <div className="flex items-center gap-3">
            <span className="border-ink bg-butter grid size-10 shrink-0 place-items-center rounded-xl border-2">
              <UserPlus aria-hidden="true" className="size-4" />
            </span>
            <h2 className="text-base font-extrabold tracking-[-0.02em]">
              {mk ? 'Што отвора сметката' : 'What an account unlocks'}
            </h2>
          </div>
          <ul className="text-ink mt-4 flex flex-col gap-2.5 text-sm leading-snug font-semibold">
            {benefits.map((benefit) => (
              <li key={benefit} className="flex items-start gap-2.5">
                <Check aria-hidden="true" className="text-success mt-0.5 size-4 shrink-0" />
                <span>{benefit}</span>
              </li>
            ))}
          </ul>
          <div className="border-line mt-4 border-t pt-3">
            <p className="text-muted text-xs leading-relaxed font-semibold">
              {mk
                ? 'Без сметка и понатаму можеш да пребаруваш, зачувуваш локално и споредуваш огласи.'
                : 'Browsing, local saving and comparing still work without an account.'}
            </p>
            <Link
              to="/$locale/saved"
              params={{ locale }}
              className="text-ink hover:text-cobalt mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-extrabold underline underline-offset-2"
            >
              {mk ? 'Отвори зачувано на уредов' : 'Open local saved items'}
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </section>
      </aside>
    </div>
  )
}
