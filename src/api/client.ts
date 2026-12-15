export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly requestKey?: string
  constructor(status: number, code: string, message: string, requestKey?: string) {
    super(message); this.status = status; this.code = code; this.requestKey = requestKey
  }
}
interface Options { method?: string; body?: unknown; requestKey?: string; binary?: boolean; signal?: AbortSignal }
export function createApi(fetcher: typeof fetch = fetch) {
  let csrf = ''
  const pending = new Map<string, Promise<unknown>>()
  const forms = new WeakMap<FormData, string>()
  function request<T>(path: string, options: Options = {}): Promise<T> {
    if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return Promise.reject(new ApiError(400, 'INVALID_PATH', '请求地址无效'))
    const method = (options.method ?? 'GET').toUpperCase()
    const writing = !['GET', 'HEAD', 'OPTIONS'].includes(method)
    const auth = path === '/auth/login' || path === '/auth/logout'
    const form = options.body instanceof FormData ? options.body : undefined
    if (form && !forms.has(form)) forms.set(form, crypto.randomUUID())
    const data = form ?? (options.body === undefined ? undefined : JSON.stringify(options.body))
    const signature = JSON.stringify([method, path, options.requestKey ?? '', form ? forms.get(form) : data])
    if (writing && pending.has(signature)) return pending.get(signature) as Promise<T>
    const key = writing && !auth ? options.requestKey ?? crypto.randomUUID() : undefined
    const headers = new Headers()
    if (data !== undefined && !form) headers.set('Content-Type', 'application/json')
    if (writing && path !== '/auth/login' && csrf) headers.set('X-CSRF-Token', csrf)
    if (key) headers.set('X-Idempotency-Key', key)
    const work = (async () => {
      let response: Response
      const cacheMode: RequestCache = method === 'GET' && (path.startsWith('/map/geocode?') || path.startsWith('/map/nearby?') || path.startsWith('/media/')) ? 'default' : 'no-store'
      try { response = await fetcher(path, { method, body: data, headers, credentials: 'same-origin', cache: cacheMode, redirect: 'error', signal: options.signal }) }
      catch (err) {
        if (err instanceof Error && err.name === 'AbortError') throw err
        throw new ApiError(0, 'NETWORK_ERROR', '网络请求失败', key)
      }
      if (response.status === 401) csrf = ''
      if (!response.ok) {
        const payload = await response.json().catch(() => null)
        throw new ApiError(response.status, payload?.error?.code ?? 'HTTP_ERROR', payload?.error?.message ?? '请求失败', key)
      }
      if (options.binary) return await response.blob() as T
      const payload = await response.json()
      if (path.startsWith('/auth/')) csrf = payload.authenticated ? payload.csrf_token ?? '' : ''
      return payload as T
    })()
    if (writing) {
      pending.set(signature, work)
      void work.then(() => pending.delete(signature), () => pending.delete(signature))
    }
    return work
  }
  return { request }
}
export const api = createApi((import.meta as ImportMeta & {env?:{MODE:string}}).env?.MODE === 'demo'
  ? async (path,opts)=>(await import('../../preview/local.js')).localRequest(path,opts)
  : fetch)
