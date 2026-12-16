import { Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  LogIn,
  MailCheck,
  ShieldCheck,
  UserPlus,
} from 'lucide-react'
import { useState, type FormEvent } from 'react'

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

function PasswordInput({
  id,
  value,
  onChange,
  placeholder,
  autoComplete,
  locale,
  invalid = false,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  placeholder: string
  autoComplete: string
  locale: Locale
  invalid?: boolean
}) {
  const [visible, setVisible] = useState(false)
  const mk = locale === 'mk'
  return (
    <div className="relative">
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${id}-error` : undefined}
        className={cn(accountInputClass, 'pr-12')}
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-label={
          visible
            ? mk
              ? 'Скрий ја лозинката'
              : 'Hide password'
            : mk
              ? 'Прикажи ја лозинката'
              : 'Show password'
        }
        title={
          visible
            ? mk
              ? 'Скрий лозинка'
              : 'Hide password'
            : mk
              ? 'Прикажи лозинка'
              : 'Show password'
        }
        className="text-muted hover:text-ink focus-visible:outline-cobalt absolute top-1/2 right-2.5 grid size-8 -translate-y-1/2 place-items-center rounded-full transition-colors focus-visible:outline-2"
      >
        {visible ? (
          <EyeOff aria-hidden="true" className="size-4" />
        ) : (
          <Eye aria-hidden="true" className="size-4" />
        )}
      </button>
    </div>
  )
}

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

  function switchMode(next: AuthMode) {
    setMode(next)
    setLoginError('')
    setRegisterError('')
    setForgotError('')
    setLoginFieldErrors({})
    setRegisterFieldErrors({})
    setForgotFieldErrors({})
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
        onError: (error) => {
          const code = accountErrorCode(error)
          if (code === 'VALIDATION_ERROR') {
            setRegisterError(accountErrorMessage(code, locale))
          } else setRegisterError(accountErrorMessage(code, locale))
        },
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
    if (!isValidAccountEmail(resendEmail)) {
      setResendError(mk ? 'Внеси валидна е-пошта.' : 'Enter a valid email.')
      return
    }
    setResendError('')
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
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
      <section className="border-ink bg-surface shadow-card overflow-hidden rounded-[28px] border-2">
        <div className="border-line bg-canvas/70 flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4 sm:px-7">
          <div className="flex items-center gap-3">
            <AccountAvatar name={mk ? 'Профил' : 'Account'} size="md" />
            <div>
              <h1 className="font-display text-xl leading-tight font-extrabold tracking-[-0.03em] sm:text-2xl">
                {mk ? 'Твојот профил на reklama55' : 'Your reklama55 account'}
              </h1>
              <p className="text-muted mt-0.5 text-xs font-semibold">
                {mk
                  ? 'Најава преку безбеден сервер кон Reklama5. Лозинката не се чува овде.'
                  : 'Sign-in runs through a secure server to Reklama5. Your password is never stored here.'}
              </p>
            </div>
          </div>
          <span className="border-success/30 bg-mintblock/60 text-ink inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-extrabold tracking-[0.06em] uppercase">
            <ShieldCheck aria-hidden="true" className="text-success size-3.5" />
            {mk ? 'Заштитено' : 'Protected'}
          </span>
        </div>

        <div className="px-5 py-5 sm:px-7 sm:py-7">
          {mode !== 'forgot' ? (
            <div
              role="tablist"
              aria-label={mk ? 'Најава или регистрација' : 'Sign in or register'}
              className="border-line bg-canvas/70 grid grid-cols-2 gap-1 rounded-full border p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                className={cn(
                  'inline-flex h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-extrabold transition-colors focus-visible:outline-offset-2',
                  mode === 'login'
                    ? 'bg-cobalt text-surface shadow-tag'
                    : 'text-muted hover:text-ink',
                )}
              >
                <LogIn aria-hidden="true" className="size-4" />
                {copy.login}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => switchMode('register')}
                className={cn(
                  'inline-flex h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-extrabold transition-colors focus-visible:outline-offset-2',
                  mode === 'register'
                    ? 'bg-cobalt text-surface shadow-tag'
                    : 'text-muted hover:text-ink',
                )}
              >
                <UserPlus aria-hidden="true" className="size-4" />
                {copy.register}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="text-cobalt hover:text-cobalt-deep inline-flex items-center gap-1.5 text-sm font-extrabold focus-visible:outline-offset-2"
            >
              <ArrowLeft aria-hidden="true" className="size-4" />
              {mk ? 'Назад кон најава' : 'Back to sign in'}
            </button>
          )}

          {registeredEmail && mode === 'login' && (
            <FormBanner tone="success" className="mt-5">
              {mk
                ? `Сметката за ${registeredEmail} е регистрирана. Провери ја е-поштата за верификација, па најави се.`
                : `Account ${registeredEmail} was registered. Check your email for verification, then sign in.`}
            </FormBanner>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} noValidate className="mt-6 flex flex-col gap-4">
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
                  aria-invalid={Boolean(loginFieldErrors.email) || undefined}
                  aria-describedby={loginFieldErrors.email ? 'login-email-error' : undefined}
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
                />
              </FormField>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="text-cobalt hover:text-cobalt-deep inline-flex items-center gap-1.5 text-sm font-bold underline-offset-2 hover:underline focus-visible:outline-offset-2"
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
                    setResendMessage('')
                  }}
                  aria-expanded={resendOpen}
                  className="text-muted hover:text-ink text-xs font-bold underline-offset-2 hover:underline focus-visible:outline-offset-2"
                >
                  <MailCheck aria-hidden="true" className="mr-1 inline size-3.5" />
                  {mk ? 'Нема верификациска е-пошта?' : 'No verification email?'}
                </button>
              </div>
              <button
                type="submit"
                disabled={loginMutation.isPending}
                className={cn(accountPrimaryButtonClass, 'mt-2 w-full')}
              >
                <LogIn aria-hidden="true" className="size-4" />
                {loginMutation.isPending ? (mk ? 'Се најавувам…' : 'Signing in…') : copy.login}
                {!loginMutation.isPending && <ArrowRight aria-hidden="true" className="size-4" />}
              </button>
            </form>
          )}

          {mode === 'login' && resendOpen && (
            <form
              onSubmit={handleResend}
              noValidate
              className="border-line bg-canvas/60 mt-4 flex flex-col gap-3 rounded-2xl border p-4"
            >
              <FormField
                id="resend-email"
                label={mk ? 'Е-пошта за верификација' : 'Verification email'}
                required
              >
                <input
                  id="resend-email"
                  type="email"
                  value={resendEmail}
                  onChange={(event) => setResendEmail(event.target.value)}
                  placeholder="ime@primer.mk"
                  autoComplete="email"
                  className={accountInputClass}
                />
              </FormField>
              {resendError && <FormBanner tone="error">{resendError}</FormBanner>}
              {resendMessage && <FormBanner tone="success">{resendMessage}</FormBanner>}
              <button
                type="submit"
                disabled={resendMutation.isPending}
                className={cn(accountSecondaryButtonClass, 'h-10 self-start px-4 text-xs')}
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

          {mode === 'register' && (
            <form onSubmit={handleRegister} noValidate className="mt-6 flex flex-col gap-4">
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
                  hint={
                    mk
                      ? `Најмалку ${ACCOUNT_PASSWORD_MIN} знаци.`
                      : `At least ${ACCOUNT_PASSWORD_MIN} characters.`
                  }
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
                  />
                </FormField>
              </div>
              <p className="text-muted flex items-start gap-2 text-xs leading-relaxed font-semibold">
                <LockKeyhole aria-hidden="true" className="text-cobalt mt-0.5 size-3.5 shrink-0" />
                {mk
                  ? 'Податоците се испраќаат само до Reklama5 преку нашиот сервер и не се зачувуваат овде. Регистрацијата создава профил на Reklama5.'
                  : 'Details are sent only to Reklama5 through our server and are not stored here. Registering creates a Reklama5 profile.'}
              </p>
              <button
                type="submit"
                disabled={registerMutation.isPending}
                className={cn(accountPrimaryButtonClass, 'mt-1 w-full')}
              >
                <UserPlus aria-hidden="true" className="size-4" />
                {registerMutation.isPending
                  ? mk
                    ? 'Се регистрира…'
                    : 'Registering…'
                  : copy.register}
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <div className="mt-6">
              <h2 className="font-display text-xl font-extrabold tracking-[-0.03em]">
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
                    className={accountPrimaryButtonClass}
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
                      className={accountInputClass}
                    />
                  </FormField>
                  <button
                    type="submit"
                    disabled={forgotMutation.isPending}
                    className={accountPrimaryButtonClass}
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
            </div>
          )}
        </div>
      </section>

      <aside className="flex flex-col gap-4">
        <section className="border-ink bg-butter/70 rounded-[24px] border-2 p-5">
          <h2 className="text-base font-extrabold tracking-[-0.02em]">
            {mk ? 'Што отвора сметката' : 'What an account unlocks'}
          </h2>
          <ul className="mt-3 space-y-2.5 text-sm leading-snug font-semibold">
            <li>
              {mk
                ? 'Синхронизирани зачувани огласи и пребарувања'
                : 'Synced saved ads and searches'}
            </li>
            <li>{mk ? 'Пораки до огласувачи и разговори' : 'Messages with advertisers'}</li>
            <li>
              {mk
                ? 'Објавување, уредување и бришење огласи со слики'
                : 'Post, edit and delete ads with photos'}
            </li>
            <li>{mk ? 'Профил и промена на лозинка' : 'Profile and password change'}</li>
          </ul>
          <p className="text-ink/75 mt-4 text-xs leading-relaxed font-semibold">
            {mk
              ? 'Без сметка и понатаму можеш да пребаруваш, зачувуваш локално и споредуваш огласи.'
              : 'Browsing, local saving and comparing still work without an account.'}
          </p>
          <Link
            to="/$locale/saved"
            params={{ locale }}
            className="text-ink mt-3 inline-flex items-center gap-1.5 text-sm font-extrabold underline underline-offset-2"
          >
            {mk ? 'Отвори зачувано на уредов' : 'Open local saved items'}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </section>
        <section className="border-line bg-surface rounded-[24px] border p-5">
          <h2 className="text-sm font-extrabold tracking-[-0.01em]">
            {mk ? 'Безбедност' : 'Security'}
          </h2>
          <p className="text-muted mt-2 text-xs leading-relaxed font-semibold">
            {mk
              ? 'reklama55 не ја зачувува твојата лозинка. По најава, токенот од Reklama5 се чува шифриран во безбедна серверска сесија (HttpOnly cookie). За бришење сметка и плаќања користи го официјалниот сајт.'
              : 'reklama55 never stores your password. After sign-in, the Reklama5 token is kept encrypted in a secure server-side session (HttpOnly cookie). Use the official site for account deletion and payments.'}
          </p>
          <a
            href="https://reklama5.mk/"
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="text-cobalt mt-3 inline-flex items-center gap-1.5 text-xs font-extrabold underline underline-offset-2"
          >
            reklama5.mk
          </a>
        </section>
      </aside>
    </div>
  )
}
