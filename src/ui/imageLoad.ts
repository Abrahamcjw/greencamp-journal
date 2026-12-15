import type { ObjectDirective } from 'vue'

type Source = string | { src: string; preview?: string }
type Pending = { src: string; preview?: string; timer?: ReturnType<typeof setTimeout> }
const pending = new WeakMap<HTMLImageElement, Pending>()
let nearby: IntersectionObserver | undefined
let visible: IntersectionObserver | undefined

function stop(img: HTMLImageElement) {
  nearby?.unobserve(img)
  visible?.unobserve(img)
  clearTimeout(pending.get(img)?.timer)
  pending.delete(img)
}

// 快速划过回忆时保留预览，停留后才请求清晰图。
function upgrade(entries: IntersectionObserverEntry[]) {
  for (const entry of entries) {
    const img = entry.target as HTMLImageElement
    const item = pending.get(img)
    if (!item?.preview) continue
    clearTimeout(item.timer)
    if (entry.isIntersecting) {
      item.timer = setTimeout(() => {
        if (pending.get(img) !== item || !img.isConnected) return
        img.src = item.src
        stop(img)
      }, 140)
    }
  }
}

function show(entries: IntersectionObserverEntry[]) {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue
    const img = entry.target as HTMLImageElement
    const item = pending.get(img)
    if (!item) continue
    nearby?.unobserve(img)
    img.src = item.preview || item.src
    if (item.preview) {
      visible ??= new IntersectionObserver(upgrade)
      visible.observe(img)
    } else pending.delete(img)
  }
}

function source(value: Source) {
  return typeof value === 'string' ? { src: value } : value
}

function start(img: HTMLImageElement, value: Source) {
  const { src, preview } = source(value)
  stop(img)
  const current = img.getAttribute('src')
  if (current === src) return
  if (typeof IntersectionObserver === 'undefined') {
    img.loading = 'lazy'
    img.src = src
    return
  }
  // 同图由小变大时保留当前画面，换成其他照片时清除旧图。
  if (current && img.naturalWidth && src === current + '?v=thumb') return
  if (current && (current === preview || current === src + '?v=thumb')) {
    img.src = src
    return
  }
  img.removeAttribute('src')
  pending.set(img, { src, preview })
  // 页面和弹窗都有独立滚动区域。允许提前准备约一行和少量横向预览。
  const options = { rootMargin: '80px 0px', scrollMargin: '240px 96px' }
  nearby ??= new IntersectionObserver(show, options)
  nearby.observe(img)
}

export const vImageSrc: ObjectDirective<HTMLImageElement, Source> = {
  mounted(img, { value }) { start(img, value) },
  updated(img, { value, oldValue }) {
    const next = source(value)
    const old = oldValue == null ? undefined : source(oldValue)
    if (next.src !== old?.src || next.preview !== old?.preview) start(img, value)
  },
  beforeUnmount: stop
}
