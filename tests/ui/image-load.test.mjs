import assert from 'node:assert/strict'
import test from 'node:test'
import { vImageSrc } from '../../src/ui/imageLoad.ts'

test('图片在接近视口时才下载，切换来源和离开视口时取消旧图的升级', async t => {
  const observers = []
  const original = globalThis.IntersectionObserver
  t.after(() => {
    if (original) globalThis.IntersectionObserver = original
    else delete globalThis.IntersectionObserver
  })
  globalThis.IntersectionObserver = class {
    targets = new Set()
    constructor(callback) { this.callback = callback; observers.push(this) }
    observe(img) { this.targets.add(img) }
    unobserve(img) { this.targets.delete(img) }
    emit(target, isIntersecting) {
      if (this.targets.has(target)) this.callback([{ target, isIntersecting }])
    }
  }
  const img = {
    isConnected: true,
    getAttribute(name) { return this[name] ?? null },
    removeAttribute(name) { delete this[name] }
  }
  const first = { src: '/media/1', preview: '/media/1?v=thumb' }
  const next = { src: '/media/2', preview: '/media/2?v=thumb' }
  vImageSrc.mounted(img, { value: first })
  const [near] = observers
  near.emit(img, false)
  assert.equal(img.src, undefined)
  near.emit(img, true)
  assert.equal(img.src, first.preview)
  const visible = observers[1]
  visible.emit(img, true)
  vImageSrc.updated(img, { value: next, oldValue: first })
  assert.equal(img.src, undefined)
  near.emit(img, true)
  visible.emit(img, true)
  visible.emit(img, false)
  await new Promise(resolve => setTimeout(resolve, 180))
  assert.equal(img.src, next.preview)
  visible.emit(img, true)
  await new Promise(resolve => setTimeout(resolve, 180))
  assert.equal(img.src, next.src)
  vImageSrc.updated(img, { value: first, oldValue: next })
  vImageSrc.beforeUnmount(img)
  assert.ok(observers.every(observer => !observer.targets.has(img)))
})
