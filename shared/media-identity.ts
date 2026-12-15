import { sha256 } from './digest.ts'
import { validDate } from './time.ts'

export const exifFields = [
  'exif_uid', 'exif_original', 'exif_offset', 'exif_subsec', 'exif_serial', 'exif_make', 'exif_model'
] as const
export type CaptureExif = Partial<Record<typeof exifFields[number], string>>
export type Capture = CaptureExif & { lat?: number | null; lon?: number | null }

// Only DateTimeOriginal goes here. The public media time may instead be the file's modification time.
export function captureExif(source: CaptureExif): CaptureExif {
  const result: CaptureExif = {}
  for (const field of exifFields) {
    const value = source[field]?.trim()
    if (!value || !/^[\x20-\x7e]{1,128}$/.test(value)) continue
    switch (field) {
      case 'exif_uid':
        if (/^[0-9a-f]{32}$/i.test(value) && !/^(.)\1+$/i.test(value)) result[field] = value.toLowerCase()
        break
      case 'exif_original':
        if (validDate(value.slice(0, 10)) && /^T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(value.slice(10))) result[field] = value
        break
      case 'exif_offset':
        if (/^[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00)$/.test(value)) result[field] = value
        break
      case 'exif_subsec':
        if (/^\d{1,9}$/.test(value)) result[field] = value
        break
      default:
        if (!/[a-z0-9]/i.test(value) || /^(?:unknown|none|null|undefined|n\/?a|not available|not specified|default)$/i.test(value)) break
        if (field === 'exif_serial' && /^(.)\1+$/i.test(value)) break
        result[field] = value
    }
  }
  return result
}

export function cameraKey(exif: CaptureExif): string | null {
  const { exif_original, exif_subsec, exif_serial, exif_make, exif_model } = exif
  if (!exif_original || !exif_subsec || exif_subsec.length < 3 || /^0+$/.test(exif_subsec)
    || !exif_serial || exif_serial.length < 4 || !exif_make || !exif_model) return null
  return JSON.stringify([exif_original, exif_subsec.padEnd(9, '0'), exif_serial, exif_make, exif_model])
}

export interface CaptureSignature {
  uid: string | null
  camera: string | null
  fields: (string | null)[]
}

export function captureSignature(photo: Capture): CaptureSignature {
  const fields = ([...exifFields, 'lat', 'lon'] as const).map(key => {
    const value = photo[key]
    if (value == null) return null
    return key === 'exif_subsec' ? String(value).padEnd(9, '0') : String(value)
  })
  return { uid: photo.exif_uid ?? null, camera: cameraKey(photo), fields }
}

// Mixed library and file selection compares per-request digests, never raw camera data.
export async function selectionSignature(photo: Capture, salt: string): Promise<CaptureSignature> {
  const { uid, camera, fields } = captureSignature(photo)
  const [maskedUid, maskedCamera, ...maskedFields] = await Promise.all(
    [uid, camera, ...fields].map((value, i) => value === null ? null : sha256(JSON.stringify([salt, i, value])))
  )
  return { uid: maskedUid, camera: maskedCamera, fields: maskedFields }
}

function conflict(left: CaptureSignature['fields'], right: CaptureSignature['fields']) {
  return left.some((value, i) => value !== null && right[i] !== null && value !== right[i])
}

// A partial capture must not connect two conflicting photos.
export function matchCapture<T>(photo: CaptureSignature, candidates: readonly T[], read: (row: T) => CaptureSignature): T | undefined {
  if (!photo.uid && !photo.camera) return
  const known = [...photo.fields]
  let first: T | undefined
  for (const row of candidates) {
    const prior = read(row)
    if (photo.uid ? prior.uid !== photo.uid : prior.camera !== photo.camera) continue
    if (conflict(photo.fields, prior.fields)) continue
    if (conflict(known, prior.fields)) return
    prior.fields.forEach((value, i) => { known[i] ??= value })
    first ??= row
  }
  return first
}
