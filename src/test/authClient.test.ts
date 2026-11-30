// Error handling in src/lib/authClient.ts with auth turned on. The Neon Auth SDK is faked.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { changePassword, signIn, updateName } from '../lib/authClient'

const sdk = vi.hoisted(() => ({
  signIn: { email: vi.fn() },
  updateUser: vi.fn(),
  changePassword: vi.fn(),
}))

vi.mock('@neondatabase/auth', () => ({ createAuthClient: () => sdk }))
vi.mock('@neondatabase/auth/react/adapters', () => ({ BetterAuthReactAdapter: () => ({}) }))
vi.mock('../lib/devAuth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/devAuth')>()),
  AUTH_DISABLED: false,
}))

// What @neondatabase/auth 0.6 throws for a 4xx: an AuthApiError with its own snake_case code.
function apiError(status: number, code: string, message: string) {
  return Object.assign(new Error(message), { name: 'AuthApiError', status, code })
}

describe('authClient errors', () => {
  afterEach(() => vi.clearAllMocks())

  it('turns a thrown wrong-credentials error into a sign-in message', async () => {
    sdk.signIn.email.mockRejectedValue(apiError(401, 'invalid_credentials', 'Invalid email or password'))

    await expect(signIn('a@b.com', 'wrong-pass')).resolves.toEqual({ ok: false, error: 'Invalid email or password' })
  })

  it('says the current password is wrong when changing it fails on credentials', async () => {
    sdk.changePassword.mockRejectedValue(apiError(401, 'invalid_credentials', 'Invalid email or password'))

    await expect(changePassword('wrong-pass', 'new-password-1')).resolves.toEqual({
      ok: false,
      error: 'Your current password is incorrect',
    })
    expect(sdk.changePassword).toHaveBeenCalledWith({
      currentPassword: 'wrong-pass',
      newPassword: 'new-password-1',
      revokeOtherSessions: true,
    })
  })

  it('reports rate limiting and falls back to the server message', async () => {
    sdk.signIn.email.mockRejectedValue(apiError(429, 'over_request_rate_limit', 'Too many requests'))
    sdk.updateUser.mockRejectedValue(apiError(400, 'validation_failed', 'Name rejected'))

    await expect(signIn('a@b.com', 'pw')).resolves.toEqual({
      ok: false,
      error: 'Too many attempts. Please try again later.',
    })
    await expect(updateName('X')).resolves.toEqual({ ok: false, error: 'Name rejected' })
  })

  it('still handles an SDK that returns the error instead of throwing', async () => {
    sdk.updateUser.mockResolvedValue({ error: null })
    sdk.signIn.email.mockResolvedValue({ error: { code: 'INVALID_EMAIL_OR_PASSWORD', status: 401 } })

    await expect(updateName('Brian')).resolves.toEqual({ ok: true })
    await expect(signIn('a@b.com', 'pw')).resolves.toEqual({ ok: false, error: 'Invalid email or password' })
  })
})
