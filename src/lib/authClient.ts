import { createAuthClient } from '@neondatabase/auth'
import { BetterAuthReactAdapter } from '@neondatabase/auth/react/adapters'
import { AUTH_DISABLED, DEV_USER } from './devAuth'

// Neon Auth (managed Better Auth). The browser talks to the Neon Auth URL directly;
// our Express API only verifies the JWTs it issues (see server/src/auth).
export const authClient = createAuthClient(import.meta.env.VITE_NEON_AUTH_URL, {
  adapter: BetterAuthReactAdapter(),
})

type AuthSession = {
  data: { user: { id: string; email: string; name: string } } | null
  isPending: boolean
}

const DEV_SESSION: AuthSession = { data: { user: DEV_USER }, isPending: false }

function useDevSession(): AuthSession {
  return DEV_SESSION
}

function useNeonSession(): AuthSession {
  const { data, isPending } = authClient.useSession()
  return { data, isPending }
}

// Use this instead of authClient.useSession() so the dev auth bypass applies.
export const useAuthSession = AUTH_DISABLED ? useDevSession : useNeonSession

export type AuthResult = { ok: true } | { ok: false; error: string }

type AuthError = { code?: string; message?: string; status?: number } | null

const ERROR_MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'Invalid email or password',
  USER_ALREADY_EXISTS: 'An account with this email already exists',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'An account with this email already exists',
  INVALID_TOKEN: 'This reset link is invalid or has expired. Request a new one.',
  PASSWORD_TOO_SHORT: 'Password must be at least 8 characters',
}

export function toAuthResult(error: AuthError): AuthResult {
  if (!error) return { ok: true }
  if (error.status === 429) {
    return { ok: false, error: 'Too many attempts. Please try again later.' }
  }
  const message = (error.code && ERROR_MESSAGES[error.code]) || error.message
  return { ok: false, error: message || 'Something went wrong. Please try again.' }
}

export async function signIn(email: string, password: string): Promise<AuthResult> {
  if (AUTH_DISABLED) return { ok: true }
  const { error } = await authClient.signIn.email({ email, password })
  return toAuthResult(error)
}

export async function signUp(email: string, password: string): Promise<AuthResult> {
  if (AUTH_DISABLED) return { ok: true }
  // The register form has no name field; Better Auth requires one.
  const name = email.split('@')[0]
  const { error } = await authClient.signUp.email({ email, password, name })
  return toAuthResult(error)
}

export async function signOut(): Promise<AuthResult> {
  if (AUTH_DISABLED) return { ok: true }
  const { error } = await authClient.signOut()
  return toAuthResult(error)
}

// The name shown on the profile. Better Auth refreshes the session itself after /update-user, so
// useAuthSession picks the new name up without a reload.
export async function updateName(name: string): Promise<AuthResult> {
  if (AUTH_DISABLED) return { ok: true }
  const { error } = await authClient.updateUser({ name })
  return toAuthResult(error)
}

// Neon Auth emails the reset link (sender configured in Neon Console, not here). The link opens
// Neon's endpoint, which redirects to redirectTo with ?token=... or ?error=INVALID_TOKEN.
// Neon returns success for unknown emails too, so this never reveals whether an account exists.
export async function requestPasswordReset(email: string, redirectTo: string): Promise<AuthResult> {
  if (AUTH_DISABLED) return { ok: true }
  const { error } = await authClient.requestPasswordReset({ email, redirectTo })
  return toAuthResult(error)
}

export async function resetPassword(token: string, newPassword: string): Promise<AuthResult> {
  if (AUTH_DISABLED) return { ok: true }
  const { error } = await authClient.resetPassword({ newPassword, token })
  return toAuthResult(error)
}

// Short-lived (15 min) JWT for authenticating requests to our own API.
// With auth disabled the server's requireAuth accepts token-less requests.
// Neon Auth puts the JWT on session.token (from the set-auth-jwt header). Its token() call is
// served from the session cache once useSession has run, so it returns { session, user } and
// has no top-level token; read the session the same way the SDK's own getJWTToken does.
export async function getApiToken(): Promise<string | null> {
  if (AUTH_DISABLED) return null
  const { data } = await authClient.getSession()
  return data?.session?.token ?? null
}
