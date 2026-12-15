import { api, ApiError } from '../api/client.ts'
import { inspectOriginal as inspectPhoto } from '../map/exif.ts'
import { sha256 } from '../../shared/digest.ts'
import { cameraKey, captureExif, captureSignature, matchCapture, selectionSignature, type Capture, type CaptureExif, type CaptureSignature } from '../../shared/media-identity.ts'

export const mediaRoles = { main: '主图', angle: '多角度', detail: '局部细节' } as const
export type MediaRole = keyof typeof mediaRoles
export interface PhotoItem {
  key: string
  media_id?: string
  src?: string
  filename?: string | null
  role?: MediaRole
  caption?: string | null
}
export interface MediaMetadata extends CaptureExif {
  filename?: string
  width?: number
  height?: number
  time?: string
  lat?: number
  lon?: number
}
export interface MediaDraft extends PhotoItem {
  file?: File
  thumbFile?: File
  local?: { file: File; prepare: () => Promise<MediaDraft> }
  metadata?: MediaMetadata
  requestKey?: string
  // Local to this selection. Only metadata is sent with the upload.
  selectionHash?: string
}
export interface EquipmentMediaInput { media_id: string; role: MediaRole; caption: string }
export function normalizeRoles<T extends PhotoItem>(items: readonly T[]): T[] {
  const main = items.findIndex(p => p.role === 'main')
  return items.map((p,i)=>({...p, role: i === (main < 0 ? 0 : main) ? 'main' : p.role === 'detail' ? 'detail' : 'angle'}))
}
export function chooseMain<T extends PhotoItem>(items: readonly T[], key: string): T[] {
  if (!items.some(p=>p.key===key)) return [...items]
  return normalizeRoles(items.map(p=>({...p,role:p.key===key?'main':p.role==='main'?'angle':p.role})))
}
// Keep the next image as the cover when the current cover is removed.
export function removeDraft<T extends PhotoItem>(items: readonly T[], key: string, equipment: boolean): T[] {
  const index = items.findIndex(p=>p.key===key)
  if(index<0) return [...items]
  const rest=items.filter(p=>p.key!==key)
  if(!equipment || !rest.length) return rest
  if(items[index].role==='main') return chooseMain(rest,rest[index%rest.length].key)
  return normalizeRoles(rest)
}
export function changeRole<T extends PhotoItem>(items: readonly T[], key: string, role: MediaRole): T[] {
  const index=items.findIndex(p=>p.key===key)
  if(index<0)return [...items]
  if(role==='main')return chooseMain(items,key)
  if(items[index].role==='main' && items.length===1)return normalizeRoles(items)
  const next=items.map(p=>p.key===key?{...p,role}:p)
  if(items[index].role==='main')return chooseMain(next,items[(index+1)%items.length].key)
  return normalizeRoles(next)
}
// Read once before compression. The filename and file modification time are outside the digest.
export async function inspectSelection(file: File) {
  if (!file.type.startsWith('image/')) throw new Error('请选择图片文件')
  const bytes = await file.arrayBuffer()
  const metadata = await inspectPhoto(file, bytes)
  const selectionHash = await sha256(bytes)
  return { selectionHash, metadata }
}

type SelectionPhoto = Pick<MediaDraft, 'media_id' | 'selectionHash' | 'metadata'>

function selectionCapture({ metadata }: SelectionPhoto): Capture {
  const capture: Capture = captureExif(metadata ?? {})
  if (metadata?.lat != null && metadata.lon != null) {
    capture.lat = metadata.lat
    capture.lon = metadata.lon
  }
  return capture
}

interface StoredSelections {
  salt: string
  items: { id: string; signature: CaptureSignature }[]
}

function storedSelections(media_ids: string[]) {
  return api.request<StoredSelections>('/media/selection', { method: 'POST', body: { media_ids } })
}

async function matchesMixed(photo: Capture, stored: StoredSelections, local: Capture[] = []) {
  if (!stored.items.length && !local.length) return false
  // Compare all candidates together so incomplete EXIF cannot bridge two different UIDs.
  const [signature, ...candidates] = await Promise.all(
    [photo, ...local].map(item => selectionSignature(item, stored.salt))
  )
  for (const item of stored.items) candidates.push(item.signature)
  return !!matchCapture(signature, candidates, item => item)
}

export function selectionIndex(photos: readonly MediaDraft[]) {
  const media = new Map<string, MediaDraft>()
  const files = new Map<string, MediaDraft>()
  const captures = new Map<string, { photo: MediaDraft; signature: CaptureSignature }[]>()
  const local: Capture[] = []
  let stored: Promise<StoredSelections> | undefined
  function add(photo: MediaDraft) {
    if (photo.media_id && !media.has(photo.media_id)) {
      media.set(photo.media_id, photo)
      stored = undefined
    }
    if (photo.selectionHash && !files.has(photo.selectionHash)) files.set(photo.selectionHash, photo)
    const capture = selectionCapture(photo)
    const signature = captureSignature(capture)
    if (!photo.media_id && (signature.uid || signature.camera)) local.push(capture)
    for (const key of [signature.uid, signature.camera]) {
      if (!key) continue
      const rows = captures.get(key) ?? []
      rows.push({ photo, signature })
      captures.set(key, rows)
    }
  }
  function find(photo: SelectionPhoto) {
    if (photo.media_id && media.has(photo.media_id)) return media.get(photo.media_id)
    if (photo.selectionHash && files.has(photo.selectionHash)) return files.get(photo.selectionHash)
    const capture = selectionCapture(photo)
    const key = capture.exif_uid ?? cameraKey(capture)
    if (!key) return
    return matchCapture(captureSignature(capture), captures.get(key) ?? [], row => row.signature)?.photo
  }
  async function duplicate(photo: SelectionPhoto) {
    // Only mixed selections need a read. No local file or EXIF leaves the browser.
    if (photo.media_id) {
      if (media.has(photo.media_id)) return true
      if (!local.length) return false
      const candidate = await storedSelections([photo.media_id])
      for (const capture of local) if (await matchesMixed(capture, candidate)) return true
      return false
    }
    if (!media.size) return !!find(photo)
    if (photo.selectionHash && files.has(photo.selectionHash)) return true
    const capture = selectionCapture(photo)
    const key = capture.exif_uid ?? cameraKey(capture)
    if (!key) return false
    stored ??= storedSelections([...media.keys()])
    const candidates = captures.get(key)?.map(row => selectionCapture(row.photo))
    return matchesMixed(capture, await stored, candidates)
  }
  photos.forEach(add)
  return { add, find, duplicate }
}

function resize(source: HTMLImageElement | HTMLCanvasElement, limit: number) {
  const width = 'naturalWidth' in source ? source.naturalWidth : source.width
  const height = 'naturalHeight' in source ? source.naturalHeight : source.height
  const scale = Math.min(1, limit / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('图片处理失败')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

async function drawFile(file: File, limit: number) {
  const source = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = source
    await image.decode()
    return resize(image, limit)
  } finally { URL.revokeObjectURL(source) }
}

async function encodePhoto(canvas: HTMLCanvasElement, file: File, thumb: boolean) {
  const encode = (type: string, quality: number) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality))
  let blob = await encode('image/webp', thumb ? .74 : .80)
  if (blob?.type !== 'image/webp') blob = await encode('image/jpeg', thumb ? .76 : .82)
  if (!blob) throw new Error('图片处理失败')
  const base = thumb ? 'thumb-img' : file.name.replace(/\.[^.]+$/, '')
  return new File([blob], base + (blob.type === 'image/webp' ? '.webp' : '.jpg'), {
    type: blob.type, lastModified: file.lastModified
  })
}

async function thumbnail(file: File, source?: HTMLCanvasElement) {
  const canvas = source ? resize(source, 360) : await drawFile(file, 360)
  try { return await encodePhoto(canvas, file, true) }
  finally { canvas.width = canvas.height = 0 }
}

export async function preparePhoto(file: File, inspectOriginal?: (file: File)=>Promise<MediaMetadata>, preview?: File): Promise<MediaDraft> {
  if (!file.type.startsWith('image/')) throw new Error('请选择图片文件')
  const metadata = await (inspectOriginal ?? inspectPhoto)(file)
  const canvas = await drawFile(file, 1600)
  const { width, height } = canvas
  try {
    const compressed = await encodePhoto(canvas, file, false)
    let thumbFile: File | undefined
    if (Math.max(width, height) > 420) {
      const thumb = preview ?? await thumbnail(file, canvas).catch(() => undefined)
      if (thumb && thumb.size < compressed.size) thumbFile = thumb
    }
    return { key: crypto.randomUUID(), file: compressed, thumbFile, filename: file.name,
      metadata: { ...metadata, filename: file.name, width, height }, requestKey: crypto.randomUUID() }
  } finally { canvas.width = canvas.height = 0 }
}

// 预览完成后逐张处理大图。切换页面或复制装备草稿时仍共用同一次压缩。
let compression = Promise.resolve()
export async function previewPhoto(file: File, original: Awaited<ReturnType<typeof inspectSelection>>): Promise<MediaDraft> {
  const preview = await thumbnail(file)
  let task: Promise<MediaDraft> | undefined
  const local = {
    file,
    prepare(): Promise<MediaDraft> {
      if (!task) {
        task = compression.then(() => preparePhoto(local.file, async () => original.metadata, preview))
        compression = task.then(result => { local.file = result.file! }, () => { task = undefined })
      }
      return task
    }
  }
  return { key: crypto.randomUUID(), filename: file.name, thumbFile: preview, local,
    metadata: original.metadata, selectionHash: original.selectionHash, requestKey: crypto.randomUUID() }
}

// Import an external image only after the user enters an HTTP(S) URL.
// Browser CORS restrictions apply; no proxy or server-side URL fetch is added.
export async function importPhoto(url: string, signal?: AbortSignal): Promise<File> {
  let target: URL
  try { target = new URL(url) } catch { throw new Error('图片链接无效') }
  if (!['http:','https:'].includes(target.protocol) || target.username || target.password) throw new Error('请使用 HTTP(S) 图片链接')
  const response = await fetch(target,{signal,credentials:'omit',referrerPolicy:'no-referrer',mode:'cors'})
  if (!response.ok) throw new Error('链接读取失败，请选择本地图片')
  const declared = Number(response.headers.get('content-length')??0)
  if(declared > 20*1024*1024) throw new Error('请选择 20 MiB 以内的图片')
  const blob = await response.blob()
  if (!blob.type.startsWith('image/') || blob.size > 20*1024*1024) throw new Error('请选择 20 MiB 以内的图片')
  const modified = Date.parse(response.headers.get('last-modified') ?? '')
  return new File([blob], target.pathname.split('/').pop() || 'photo', {type:blob.type,lastModified:Number.isFinite(modified)?modified:0})
}
// Uploading and saving references are separate operations. Keep this request key
// with the draft so an interrupted upload can be retried without duplication.
export async function uploadDraft(draft: MediaDraft, signal?: AbortSignal): Promise<MediaDraft> {
  if (draft.media_id) return draft
  if (draft.local) {
    const { file, thumbFile, metadata } = await draft.local.prepare()
    signal?.throwIfAborted()
    draft = { ...draft, local: undefined, file, thumbFile, metadata }
  }
  if (!draft.file || !draft.requestKey) throw new Error('待上传图片资料无效')
  const form = new FormData()
  form.set('file',draft.file)
  if(draft.thumbFile)form.set('thumb',draft.thumbFile)
  for (const [key,value] of Object.entries(draft.metadata??{})) if(value!==undefined) form.set(key,String(value))
  const {id} = await api.request<{id:string}>('/media',{method:'POST',body:form,requestKey:draft.requestKey,signal})
  return {...draft,media_id:id}
}
export function equipmentMedia(items: readonly MediaDraft[]): EquipmentMediaInput[] {
  const photos = new Map<string,MediaDraft>()
  for (const p of items) {
    if(!p.media_id) throw new Error('请先上传图片')
    if (!photos.has(p.media_id) || p.role === 'main') photos.set(p.media_id,p)
  }
  return normalizeRoles([...photos.values()]).map(p=>({media_id:p.media_id!,role:p.role??'angle',caption:p.caption??''}))
}
export function mediaIds(items: readonly MediaDraft[]): string[] {
  return [...new Set(items.map(p=>{if(!p.media_id)throw new Error('请先上传图片');return p.media_id}))]
}
export function mediaError(error: unknown): string {
  return error instanceof ApiError || error instanceof Error ? error.message : '图片处理失败'
}
