// 输入框已完整显示时保持原位置。超高文本框由浏览器在框内滚动光标。
export function fieldScroll(top: number, bottom: number, height: number) {
  if (height <= 0 || (top >= 0 && bottom <= height)) return 0
  const gap = Math.max(0, Math.min(12, (height - (bottom - top)) / 2))
  if (top <= 0 && bottom >= height) return 0
  return top < 0 ? Math.floor(top - gap) : Math.ceil(bottom - height + gap)
}

export function trackKeyboard(onChange: (open: boolean) => void) {
  const root = document.documentElement
  const viewport = window.visualViewport
  const standalone = window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  let frame = 0

  // 聚焦、文本框长高或表单可用高度变化时检查。系统平移视口不触发表单滚动。
  const boxes: HTMLElement[] = []
  const observer = new ResizeObserver(() => {
    const field = document.activeElement
    if (!field) return
    for (const box of boxes) {
      if (box.scrollHeight <= box.clientHeight || !box.contains(field)) continue
      const rect = field.getBoundingClientRect()
      const top = box.getBoundingClientRect().top + box.clientTop
      const delta = fieldScroll(rect.top - top, rect.bottom - top, box.clientHeight)
      if (delta) box.scrollTop += delta
    }
  })
  function clearFocus() {
    observer.disconnect()
    boxes.length = 0
  }
  function focus() {
    clearFocus()
    const field = document.activeElement
    if (!(field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement)) return
    if (field.matches('[type=file],[type=checkbox],[type=radio],[type=hidden],[type=button],[type=submit]')) return
    observer.observe(field)
    for (let box = field.parentElement; box && box !== document.body; box = box.parentElement) {
      if (!/^(auto|scroll)$/.test(getComputedStyle(box).overflowY)) continue
      boxes.push(box)
      observer.observe(box)
    }
  }

  function sync() {
    frame = 0
    const height = window.innerHeight
    if (standalone) {
      const { width: w, height: h } = window.screen
      const screenHeight = height >= window.innerWidth ? Math.max(w, h) : Math.min(w, h)
      root.style.setProperty('--app-height', Math.max(height, screenHeight) + 'px')
    }
    const open = !!viewport && viewport.scale <= 1.05 && height - viewport.height > 100
    const visible = open ? Math.floor(viewport.height) : height
    root.toggleAttribute('data-keyboard', open)
    if (open) {
      root.style.setProperty('--viewport-height', visible + 'px')
      root.style.setProperty('--viewport-top', Math.max(0, viewport.offsetTop) + 'px')
    } else {
      root.style.removeProperty('--viewport-height')
      root.style.removeProperty('--viewport-top')
    }
    onChange(open)
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(sync)
  }
  const events = ['resize', 'orientationchange', 'pageshow']
  sync()
  focus()
  for (const event of events) window.addEventListener(event, schedule)
  viewport?.addEventListener('resize', schedule)
  viewport?.addEventListener('scroll', schedule)
  document.addEventListener('focusin', focus)
  document.addEventListener('focusout', clearFocus)
  return () => {
    cancelAnimationFrame(frame)
    for (const event of events) window.removeEventListener(event, schedule)
    viewport?.removeEventListener('resize', schedule)
    viewport?.removeEventListener('scroll', schedule)
    document.removeEventListener('focusin', focus)
    document.removeEventListener('focusout', clearFocus)
    clearFocus()
    root.removeAttribute('data-keyboard')
    for (const key of ['--viewport-height', '--viewport-top', '--app-height']) root.style.removeProperty(key)
  }
}
