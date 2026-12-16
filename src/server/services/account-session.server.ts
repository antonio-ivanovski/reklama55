import {
  AccountConfigError,
  buildClearedSessionCookie,
  buildSessionCookie,
  decryptSessionToken,
  encryptSessionToken,
  getSessionIdFromRequest,
  hashSessionId,
  randomSessionId,
  SESSION_TTL_SECONDS,
  shouldRenewSession,
} from '#/server/account-crypto.server'

interface SessionRow {
  id_hash: string
  user_id: number
  token_ciphertext: string
  created_at: number
  expires_at: number
  last_seen_at: number
}

export interface AccountSession {
  sessionId: string
  idHash: string
  userId: number
  token: string
  expiresAt: number
}

export interface CreatedAccountSession {
  sessionId: string
  idHash: string
  expiresAt: number
  setCookie: string
}

function requireAccountsDb(env: Env): D1Database {
  const db = env.DB
  if (!db) throw new AccountConfigError('D1 DB binding is not configured')
  return db
}

export async function createAccountSession(
  env: Env,
  input: { userId: number; token: string },
): Promise<CreatedAccountSession> {
  const db = requireAccountsDb(env)
  const sessionId = randomSessionId()
  const idHash = await hashSessionId(sessionId)
  const tokenCiphertext = await encryptSessionToken(input.token, env)
  const now = Date.now()
  const expiresAt = now + SESSION_TTL_SECONDS * 1000
  try {
    await db.prepare('DELETE FROM sessions WHERE expires_at <= ?1').bind(now).run()
  } catch {
    // Opportunistic cleanup must never block creating a session.
  }
  await db
    .prepare(
      'INSERT INTO sessions (id_hash, user_id, token_ciphertext, created_at, expires_at, last_seen_at) VALUES (?1, ?2, ?3, ?4, ?5, ?4)',
    )
    .bind(idHash, input.userId, tokenCiphertext, now, expiresAt)
    .run()
  return {
    sessionId,
    idHash,
    expiresAt,
    setCookie: buildSessionCookie(sessionId),
  }
}

export async function readAccountSession(
  env: Env,
  request: Request,
): Promise<AccountSession | null> {
  const sessionId = getSessionIdFromRequest(request)
  if (!sessionId) return null
  const db = requireAccountsDb(env)
  const idHash = await hashSessionId(sessionId)
  const row = await db
    .prepare(
      'SELECT id_hash, user_id, token_ciphertext, created_at, expires_at, last_seen_at FROM sessions WHERE id_hash = ?1',
    )
    .bind(idHash)
    .first<SessionRow>()
  if (!row) return null
  const now = Date.now()
  if (row.expires_at <= now) {
    await deleteSessionByHash(env, idHash)
    return null
  }
  const token = await decryptSessionToken(row.token_ciphertext, env)
  if (!token) {
    await deleteSessionByHash(env, idHash)
    return null
  }
  let expiresAt = row.expires_at
  if (shouldRenewSession(expiresAt, now)) {
    expiresAt = now + SESSION_TTL_SECONDS * 1000
    try {
      await db
        .prepare('UPDATE sessions SET expires_at = ?1, last_seen_at = ?2 WHERE id_hash = ?3')
        .bind(expiresAt, now, idHash)
        .run()
    } catch {
      // Sliding renewal is best-effort; the existing expiry remains valid.
    }
  }
  return {
    sessionId,
    idHash,
    userId: row.user_id,
    token,
    expiresAt,
  }
}

export async function deleteAccountSessionByHash(env: Env, idHash: string): Promise<void> {
  await deleteSessionByHash(env, idHash)
}

export async function deleteAccountSessionFromRequest(env: Env, request: Request): Promise<void> {
  const sessionId = getSessionIdFromRequest(request)
  if (!sessionId) return
  await deleteSessionByHash(env, await hashSessionId(sessionId))
}

async function deleteSessionByHash(env: Env, idHash: string): Promise<void> {
  const db = requireAccountsDb(env)
  await db.prepare('DELETE FROM sessions WHERE id_hash = ?1').bind(idHash).run()
}

export function clearedSessionCookie(): string {
  return buildClearedSessionCookie()
}
