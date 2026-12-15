import type { DatabaseSession } from './env.ts'
import { json } from './errors.ts'

export function pagination(request?: Request) {
  const params = request ? new URL(request.url).searchParams : new URLSearchParams()
  const integer = (value: string | null, fallback: number) => value !== null && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : fallback
  return { limit: Math.max(1, Math.min(200, integer(params.get('limit'), 48))), offset: integer(params.get('offset'), 0) }
}
export async function listPage(db: DatabaseSession, sql: string, request?: Request) {
  const { limit, offset } = pagination(request)
  const result = await db.prepare(`SELECT *,count(*) OVER() page_total FROM (${sql}) LIMIT ? OFFSET ?`).bind(limit + 1,offset).all<Record<string,unknown>>()
  const total = result.results.length ? Number(result.results[0].page_total) : Number((await db.prepare(`SELECT count(*) n FROM (${sql})`).first<{n:number}>())?.n ?? 0)
  const items = result.results.slice(0,limit).map(({page_total,...row})=>row)
  return {items,total,has_more:offset+items.length<total,next_offset:offset+items.length}
}
export async function listResponse(db: DatabaseSession, sql: string, request?: Request) { return json(await listPage(db,sql,request)) }
