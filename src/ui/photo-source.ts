import { api } from '../api/client.ts'

type Entry = { refs: number; url?: string; pending: Promise<string> }
const pool = new Map<string, Entry>()
export function acquirePhoto(mediaId: string) {
  let entry = pool.get(mediaId)
  if (!entry) {
    const fresh: Entry = { refs: 0, pending: Promise.resolve('') }
    fresh.pending = api.request<Blob>('/media/'+encodeURIComponent(mediaId),{binary:true}).then(blob=>{
      if (!blob.type.startsWith('image/')) throw new Error('图片格式无效')
      if (fresh.refs === 0) return ''
      fresh.url = URL.createObjectURL(blob)
      return fresh.url
    }).catch(error=>{
      if (pool.get(mediaId)===fresh) pool.delete(mediaId)
      throw error
    })
    entry = fresh
    pool.set(mediaId,entry)
  }
  const held = entry
  held.refs++
  let released = false
  return { ready: held.pending, release() {
    if (released) return
    released = true
    if (--held.refs === 0) {
      if (pool.get(mediaId)===held) pool.delete(mediaId)
      if (held.url) URL.revokeObjectURL(held.url)
    }
  }}
}
