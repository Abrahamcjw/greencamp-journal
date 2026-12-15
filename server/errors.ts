export class AppError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}
export function json(value: unknown, status = 200, headers?: HeadersInit): Response {
  const h = new Headers(headers)
  h.set('Cache-Control', 'no-store')
  return Response.json(value, { status, headers: h })
}
export function errorResponse(error: unknown): Response {
  if (error instanceof AppError) return json({ error: { code: error.code, message: error.message } }, error.status)
  return json({ error: { code: 'INTERNAL_ERROR', message: '服务暂时不可用' } }, 500)
}
