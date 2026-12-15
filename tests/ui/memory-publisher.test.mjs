import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { publishMemory } from '../../src/ui/memoryComposer.ts'
import { createMemoryPublisher } from '../../src/ui/memoryPublisher.ts'

function draft(key) {
  return { key, date: null, body: key, photos: [{ key }] }
}

test('连续发布按顺序执行，重复点击不重复提交，上传完成后等待帖子保存', async () => {
  const upload = Promise.withResolvers()
  const save = Promise.withResolvers()
  const calls = []
  const queue = createMemoryPublisher(item => publishMemory(item, async photo => {
    calls.push(photo.key)
    await upload.promise
    return { ...photo, media_id: photo.key }
  }, { request: () => save.promise }))
  const first = draft('a')
  first.photos.push({key:'b'})
  queue.enqueue(first)
  queue.enqueue(first)
  queue.enqueue(draft('c'))
  assert.deepEqual(calls, ['a'])
  assert.deepEqual(queue.progress.value, { photos: 2, uploaded: 0 })
  upload.resolve()
  await flush()
  assert.equal(queue.progress.value.uploaded, 2)
  assert.equal(queue.state.revision, 0)
  save.resolve()
  await flush()
  assert.deepEqual(calls, ['a', 'b', 'c'])
  assert.equal(queue.progress.value, undefined)
  assert.equal(queue.state.revision, 2)
})

test('部分成功后重试只提交剩余帖子，复用图片和请求编号', async () => {
  const calls = [], uploads = []
  const queue = createMemoryPublisher(item => publishMemory(item, async photo => {
    uploads.push(photo.key)
    return { ...photo, media_id: photo.key }
  }, { async request(_, options) {
    calls.push(options)
    if (calls.length === 2) throw new Error('连接中断')
  }}))
  for (const key of ['a','b','c']) queue.enqueue(draft(key))
  await flush()
  assert.equal(queue.state.revision, 2)
  const [failure] = queue.state.failed
  assert.equal(failure.message, '连接中断')
  assert.equal(failure.draft.key, 'b')
  queue.retry(failure)
  queue.retry(failure)
  await flush()
  assert.deepEqual(uploads, ['a', 'b', 'c'])
  assert.deepEqual(calls.map(o => o.body.body), ['a', 'b', 'c', 'b'])
  assert.equal(calls[1].requestKey, calls[3].requestKey)
  assert.equal(queue.state.failed.length, 0)
})

test('退出登录后停止剩余上传，旧请求的结果不改变新任务', async () => {
  const wait = Promise.withResolvers()
  const uploads = []
  const queue = createMemoryPublisher((item, _upload, _client, signal) => publishMemory(item, async photo => {
    uploads.push(photo.key)
    if (photo.key === 'old') await wait.promise
    return { ...photo, media_id: photo.key }
  }, { async request(_, options) { assert.equal(options.body.body, 'new') } }, signal))
  queue.enqueue(draft('old'))
  queue.enqueue(draft('later'))
  queue.clear()
  queue.enqueue(draft('new'))
  wait.resolve()
  await flush()
  assert.deepEqual(uploads, ['old', 'new'])
  assert.equal(queue.state.revision, 1)
  assert.equal(queue.state.failed.length, 0)
  assert.equal(queue.state.pending.length, 0)
})
