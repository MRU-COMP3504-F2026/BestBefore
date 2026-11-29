import { getApiToken, signOut } from './authClient'

// status is the HTTP status. serverMessage is the API's own { error } text, when it sent one.
export class ApiError extends Error {
  status: number
  serverMessage?: string

  constructor(status: number, serverMessage?: string) {
    super(`API request failed: ${status}`)
    this.status = status
    this.serverMessage = serverMessage
  }
}

async function readErrorMessage(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.json()) as { error?: unknown } | null
    return typeof body?.error === 'string' ? body.error : undefined
  } catch {
    return undefined
  }
}

// Every request to our API goes through here, so it always carries the signed-in user's token. A 401
// means the server no longer accepts this session: it expired, or the user changed their password on
// another device. Signing out clears the session in the auth client too, and RequireAuth then sends
// the user to log in, instead of every page showing a generic error it can't recover from.
export async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getApiToken()
  const response = await fetch(`/api${path}`, {
    ...init,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
  })
  if (response.status === 401) void signOut()
  return response
}

export async function apiFetch<T>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  const response = await authFetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options?.headers },
  })

  if (!response.ok) {
    throw new ApiError(response.status, await readErrorMessage(response))
  }

  return response.json() as Promise<T>
}
