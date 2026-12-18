/**
 * The only way screens talk to the backend (SRS 2.4: "Screens call only the documented
 * backend API"). Follows the contract in SRS 6.1:
 * - every route starts with /api, JSON over HTTP
 * - Authorization: Bearer <token> from POST /api/auth/login
 * - errors are always { "error": { "code", "message", "details" } }
 * - any GET list returns CSV with ?format=csv
 */

import { tokenStore } from './tokenStore'

const BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

/** Error codes the screens react to. The backend may send others; they show their message. */
export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'DUPLICATE'
  | 'CUSTOMER_EXISTS'
  | 'MODULE_OFF'
  | 'AI_OFF'
  | 'AI_BAD_ANSWER'
  | 'NETWORK'
  | (string & {})

export class ApiError extends Error {
  readonly status: number
  readonly code: ApiErrorCode
  readonly details: unknown

  constructor(status: number, code: ApiErrorCode, message: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

type Query = Record<string, string | number | boolean | undefined>

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  query?: Query
  body?: unknown
  signal?: AbortSignal
}

function buildUrl(path: string, query?: Query): string {
  const url = new URL(`${BASE_URL}${path}`, window.location.origin)
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value))
  }
  return url.toString()
}

async function send(path: string, options: RequestOptions, accept: string): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: accept,
    // The backend may answer in the officer's language (e.g. notes on approvals).
    'Accept-Language': document.documentElement.lang || 'en',
  }
  const token = tokenStore.get()
  if (token) headers.Authorization = `Bearer ${token}`
  // A Blob (for example recorded speech) goes as it is; anything else as JSON.
  const { body } = options
  if (body !== undefined) headers['Content-Type'] = body instanceof Blob ? body.type || 'application/octet-stream' : 'application/json'

  let response: Response
  try {
    response = await fetch(buildUrl(path, options.query), {
      method: options.method ?? 'GET',
      headers,
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
      signal: options.signal,
    })
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause
    throw new ApiError(0, 'NETWORK', 'The ERP server could not be reached.')
  }

  if (!response.ok) throw await toApiError(response)
  return response
}

async function toApiError(response: Response): Promise<ApiError> {
  let code: ApiErrorCode = response.status === 401 ? 'UNAUTHORIZED' : `HTTP_${response.status}`
  let message = response.statusText
  let details: unknown
  try {
    const body = (await response.json()) as { error?: { code?: string; message?: string; details?: unknown } }
    if (body.error) {
      code = body.error.code ?? code
      message = body.error.message ?? message
      details = body.error.details
    }
  } catch {
    // Not JSON (for example a proxy error page): keep the status-based code.
  }
  // A 401 means the session is over: drop the token so the app returns to the login page.
  if (response.status === 401) tokenStore.clear()
  return new ApiError(response.status, code, message, details)
}

/** JSON request. Resolves to the parsed body, or undefined for 204 No Content. */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await send(path, options, 'application/json')
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

/**
 * Downloads any GET list as CSV (?format=csv). The backend checks reports.export and
 * records the export in the activity log (FR-PLT-11).
 */
export async function downloadCsv(path: string, fileName: string, query?: Query): Promise<void> {
  const response = await send(path, { query: { ...query, format: 'csv' } }, 'text/csv')
  const url = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`
  link.click()
  URL.revokeObjectURL(url)
}
