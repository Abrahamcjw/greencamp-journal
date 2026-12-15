import { test } from 'node:test'
import assert from 'node:assert/strict'
import { selectionSignature } from '../../shared/media-identity.ts'
import { api } from '../../src/api/client.ts'
import { readExif, inspectOriginal } from '../../src/map/exif.ts'
import { uploadPhotos } from '../../src/map/api.ts'
import { equipmentMedia, importPhoto, inspectSelection, mediaIds, normalizeRoles, preparePhoto, previewPhoto, selectionIndex, uploadDraft } from '../../src/ui/media.ts'

const expected = {
  exif_uid: '0123456789abcdef0123456789abcdef',
  exif_original: '2024-02-29T08:30:45', exif_offset: '+08:00', exif_subsec: '006',
  exif_make: 'Maker', exif_model: 'Camera A', exif_serial: 'Camera-0037', time: '2024-02-29T08:30:45+08:00'
}

function original(little) {
  const bytes = Buffer.alloc(256)
  const u16 = (p, n) => little ? bytes.writeUInt16LE(n, p) : bytes.writeUInt16BE(n, p)
  const u32 = (p, n) => little ? bytes.writeUInt32LE(n, p) : bytes.writeUInt32BE(n, p)
  function tag(p, id, text, offset) {
    u16(p, id); u16(p+2, 2); u32(p+4, text.length+1)
    if (text.length < 4) bytes.write(text, p+8)
    else { u32(p+8, offset); bytes.write(text, offset) }
  }
  u16(0, little ? 0x4949 : 0x4d4d); u16(2, 42); u32(4, 8)
  u16(8, 3)
  tag(10, 0x010f, expected.exif_make, 120)
  tag(22, 0x0110, expected.exif_model, 127)
  u16(34, 0x8769); u16(36, 4); u32(38, 1); u32(42, 52)
  u16(52, 5)
  tag(54, 0x9003, '2024:02:29 08:30:45', 140)
  tag(66, 0x9011, expected.exif_offset, 160)
  tag(78, 0x9291, expected.exif_subsec)
  tag(90, 0xa420, expected.exif_uid.toUpperCase(), 170)
  tag(102, 0xa431, expected.exif_serial, 205)
  return bytes
}

test('original TIFF, JPEG, WebP and PNG retain EXIF identifiers and subsecond leading zeros', () => {
  for (const little of [true, false]) {
    const tiff = original(little)
    const jpeg = Buffer.concat([Buffer.from('ffd8ffe10108457869660000', 'hex'), tiff])
    const webp = Buffer.concat([Buffer.from('RIFF\x0c\x01\0\0WEBPEXIF\0\x01\0\0'), tiff])
    const png = Buffer.concat([Buffer.from('89504e470d0a1a0a0000010065584966','hex'), tiff, Buffer.alloc(4)])
    for (const data of [tiff, jpeg, webp, png]) {
      const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.length)
      assert.deepEqual(readExif(buffer), expected)
      assert.deepEqual(readExif(buffer.slice(0, 20)), {})
    }
  }
})

test('selection compares original bytes across renames and keeps different files with matching names, sizes and dates', async () => {
  const inspect = (bytes, name, lastModified) => inspectSelection(new File([bytes], name, { type: 'image/jpeg', lastModified }))
  const first = await inspect('abcd', 'one.jpg', 1000)
  const renamed = await inspect('abcd', 'copy.jpg', 2000)
  const other = await inspect('abce', 'one.jpg', 1000)
  assert.equal(typeof first.selectionHash, 'string')
  assert.ok(first.selectionHash.length)
  assert.equal(renamed.selectionHash, first.selectionHash)
  assert.notEqual(other.selectionHash, first.selectionHash)
  assert.equal(renamed.metadata.time, new Date(2000).toISOString())

  const originalPhoto = { key: 'original', ...first }
  const appended = { key: 'appended', ...other }
  const index = selectionIndex([originalPhoto])
  assert.equal(index.find(renamed), originalPhoto)
  assert.equal(index.find(other), undefined)
  index.add(appended)
  assert.equal(index.find(other), appended)
  const afterRemoval = selectionIndex([appended])
  assert.equal(afterRemoval.find(renamed), undefined)
  assert.equal(afterRemoval.find(other), appended)
})

test('selection recognizes existing and newly picked library IDs, and releases removed items', () => {
  const first = { key: 'existing', media_id: 'a' }
  const second = { key: 'picked', media_id: 'b' }
  const index = selectionIndex([first])
  assert.equal(index.find({ media_id: 'a' }), first)
  assert.equal(index.find({ media_id: 'b' }), undefined)
  index.add(second)
  assert.equal(index.find({ media_id: 'b' }), second)
  assert.equal(selectionIndex([first]).find({ media_id: 'b' }), undefined)
})

test('mixed selections compare either order using only selected library IDs, including saved photos', async t => {
  const library = { key: 'library', media_id: 'selected' }
  const original = { key: 'original', selectionHash: 'local-only', metadata: expected }
  const changed = { key: 'burst', selectionHash: 'different-file', metadata: { ...expected, exif_subsec: '007' } }
  const query = t.mock.method(api, 'request', async (path, options) => {
    assert.equal(path, '/media/selection')
    assert.deepEqual(options, { method: 'POST', body: { media_ids: ['selected'] } })
    const salt = crypto.randomUUID()
    return { salt, items: [{ id: 'selected', signature: await selectionSignature(expected, salt) }] }
  })
  const stored = selectionIndex([library])
  assert.equal(await stored.duplicate(library), true)
  assert.equal(await stored.duplicate({ metadata: { time: expected.time } }), false)
  assert.equal(await selectionIndex([]).duplicate(original), false)
  assert.equal(await selectionIndex([original]).duplicate(changed), false)
  assert.equal(query.mock.callCount(), 0)
  assert.equal(await stored.duplicate(original), true)
  assert.equal(await stored.duplicate(changed), false)
  assert.equal(await stored.duplicate({ metadata: { ...expected, exif_uid: undefined } }), true)
  assert.equal(query.mock.callCount(), 1)
  assert.equal(await selectionIndex([original]).duplicate(library), true)
  assert.equal(await selectionIndex([changed]).duplicate(library), false)
  assert.equal(await selectionIndex([]).duplicate(library), false)
  assert.equal(query.mock.callCount(), 3)

  // A partial local capture could belong to either source. Keep it if the two UIDs conflict.
  const mixed = selectionIndex([library, {
    key: 'other', selectionHash: 'other-file', metadata: { ...expected, exif_uid: 'fedcba9876543210fedcba9876543210' }
  }])
  assert.equal(await mixed.duplicate({ metadata: { ...expected, exif_uid: undefined } }), false)
  assert.equal(await mixed.duplicate(original), true)
  assert.equal(await mixed.duplicate({ selectionHash: 'other-file' }), true)
})

test('selection recognizes a capture from original EXIF across different bytes and rejects conflicting metadata', async () => {
  const inspect = little => inspectSelection(new File([original(little)], 'photo.tif', { type: 'image/tiff' }))
  const first = { key: 'first', ...await inspect(true) }
  const edited = await inspect(false)
  assert.deepEqual(first.metadata, expected)
  assert.notEqual(first.selectionHash, edited.selectionHash)
  const index = selectionIndex([])
  index.add(first)
  assert.equal(index.find(edited), first)
  assert.equal(index.find({ metadata: { exif_uid: expected.exif_uid } }), first)
  for (const changed of [
    { exif_uid: 'fedcba9876543210fedcba9876543210' }, { exif_original: '2024-02-29T08:30:46' },
    { exif_subsec: '007' }, { exif_serial: 'Camera-0038' }, { exif_offset: '+07:00' }
  ]) {
    assert.equal(index.find({ metadata: { ...expected, ...changed } }), undefined)
  }
})

test('selection keeps photos without reliable identity and rejects ambiguous camera or GPS matches', () => {
  const { exif_uid, ...camera } = expected
  const weak = { filename: 'same.jpg', time: expected.time, lat: 31, lon: 120, exif_model: expected.exif_model }
  for (const metadata of [{}, weak, { ...camera, exif_serial: undefined }, { ...camera, exif_subsec: '00' }]) {
    const index = selectionIndex([{ key: 'unknown', metadata }])
    assert.equal(index.find({ metadata: { ...metadata } }), undefined)
  }
  const first = { key: 'first', metadata: { ...expected, lat: 31, lon: 120 } }
  const index = selectionIndex([first])
  assert.equal(index.find({ metadata: { ...camera, exif_subsec: '0060' } }), first)
  index.add({ key: 'other-capture', metadata: { ...camera, exif_uid: 'fedcba9876543210fedcba9876543210' } })
  assert.equal(index.find({ metadata: camera }), undefined)
  assert.equal(index.find({ metadata: { ...expected, lat: 32, lon: 120 } }), undefined)
  const elsewhere = { key: 'elsewhere', metadata: { ...expected, lat: 32, lon: 120 } }
  index.add(elsewhere)
  assert.equal(index.find({ metadata: { exif_uid } }), undefined)
  assert.equal(index.find({ metadata: elsewhere.metadata }), elsewhere)
})

test('default and explicit original inspection send the same EXIF without the local selection hash', async t => {
  const origImage = globalThis.Image, origDocument = globalThis.document
  t.after(() => { globalThis.Image = origImage; globalThis.document = origDocument })
  globalThis.Image = class { naturalWidth = 360; naturalHeight = 240; async decode() {} }
  globalThis.document = { createElement: () => ({
    getContext: () => ({ fillRect() {}, drawImage() {} }),
    toBlob: (done, type) => done(new Blob(['webp'], { type }))
  }) }
  const file = new File([original(true)], 'original.tif', { type: 'image/tiff', lastModified: 123456 })
  const { selectionHash } = await inspectSelection(file)
  t.mock.method(api, 'request', async (path, options) => {
    assert.equal(path, '/media')
    assert.equal(await options.body.get('file').text(), 'webp')
    assert.equal(options.body.get('filename'), file.name)
    assert.equal(options.body.has('selectionHash'), false)
    assert.equal(options.body.has('selection_hash'), false)
    assert.ok(![...options.body.values()].includes(selectionHash))
    for (const [k, v] of Object.entries(expected)) assert.equal(options.body.get(k), v)
    return { id: 'first' }
  })
  for (const reader of [undefined, inspectOriginal]) {
    const photo = await preparePhoto(file, reader)
    assert.equal(photo.file.lastModified, file.lastModified)
    assert.equal((await uploadDraft({ ...photo, selectionHash })).media_id, 'first')
  }
})

test('相册预览和编辑无需等待大图编码，上传复用压缩结果并保留拍摄资料', async t => {
  const origImage = globalThis.Image, origDocument = globalThis.document
  t.after(() => { globalThis.Image = origImage; globalThis.document = origDocument })
  globalThis.Image = class { naturalWidth = 4032; naturalHeight = 3024; async decode() {} }
  const started = Promise.withResolvers()
  const widths = []
  globalThis.document = { createElement: () => ({
    getContext: () => ({ fillRect() {}, drawImage() {} }),
    toBlob(done, type) {
      widths.push(this.width)
      if (this.width === 360) done(new Blob(['thumb'], { type }))
      else started.resolve(() => done(new Blob(['compressed'], { type })))
    }
  }) }
  const file = new File([original(true)], 'original.tif', { type: 'image/tiff', lastModified: 123456 })
  const draft = await previewPhoto(file, await inspectSelection(file))
  assert.deepEqual(widths, [360])
  assert.equal(await draft.thumbFile.text(), 'thumb')
  assert.equal(draft.local.file, file)
  const task = draft.local.prepare()
  const [copy] = normalizeRoles([draft])
  assert.equal(copy.local.prepare(), task)
  const release = await started.promise
  const send = t.mock.method(api, 'request', async (path, {body, requestKey}) => {
    assert.equal(path, '/media')
    assert.equal(requestKey, draft.requestKey)
    assert.equal(await body.get('file').text(), 'compressed')
    assert.equal(await body.get('thumb').text(), 'thumb')
    assert.equal(body.get('width'), '1600')
    assert.equal(body.get('height'), '1200')
    assert.equal(body.has('selectionHash'), false)
    for (const [k,v] of Object.entries(expected)) assert.equal(body.get(k), v)
    return { id: 'uploaded' }
  })
  const upload = uploadDraft(copy)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(send.mock.callCount(), 0)
  release()
  const saved = await upload
  assert.deepEqual(widths, [360, 1600])
  assert.equal(saved.media_id, 'uploaded')
  assert.equal(saved.role, 'main')
  assert.equal(saved.local, undefined)
  assert.equal(draft.local.file, saved.file)
})

test('file modification time remains separate from original EXIF even when importing from a URL', async t => {
  const stamp = Date.parse('2026-12-03T01:23:45Z')
  const file = new File(['image'], 'fallback.jpg', { lastModified: stamp })
  assert.deepEqual(await inspectOriginal(file), { time: new Date(stamp).toISOString() })
  t.mock.method(globalThis, 'fetch', async () => new Response(new Blob(['image'], { type: 'image/jpeg' })))
  assert.deepEqual(await inspectOriginal(await importPhoto('https://test.invalid/image.jpg')), {})
})

test('shared IDs are linked once per business and the chosen main photo stays selected', async () => {
  const photos = [{ key: 'a', media_id: 'shared', role: 'detail' }, { key: 'b', media_id: 'other' },
    { key: 'c', media_id: 'shared', role: 'main', caption: '主图', metadata: expected }]
  assert.deepEqual(mediaIds(photos), ['shared', 'other'])
  assert.deepEqual(await uploadPhotos(photos, () => {}), ['shared', 'other'])
  assert.deepEqual(equipmentMedia(photos), [
    { media_id: 'shared', role: 'main', caption: '主图' }, { media_id: 'other', role: 'angle', caption: '' }
  ])
})
