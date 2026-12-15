import { nextTick, watch, type Ref } from 'vue'

export function clampIndex(index: number, count: number): number {
  return Math.max(0, Math.min(count-1, index))
}
export function swipeStep(dx: number, dy: number): -1|0|1 {
  return Math.abs(dx)>40 && Math.abs(dx)>Math.abs(dy)*1.3 ? (dx<0?1:-1) : 0
}

export function pageCount(total: number, pageSize: number) {
  return Math.max(1, Math.ceil(total / pageSize))
}

export const pageTrayHeight = 44

export function pageScroll(scroll: Ref<HTMLElement | undefined>, isOpen: () => boolean | undefined, onTray: (open: boolean) => void) {
  let lastTop = 0
  // 在列表末尾收展分页时，让末行跟随底栏。布局引起的滚动不触发反向收展。
  watch(isOpen, async open => {
    const el = scroll.value
    if (!el?.clientHeight) return
    const atEnd = el.scrollHeight - el.clientHeight - el.scrollTop <= 1
    await nextTick()
    if (el !== scroll.value || !el.clientHeight) return
    if (open && atEnd) el.scrollTop = el.scrollHeight
    lastTop = el.scrollTop
  })
  return {
    get style() {
      return { '--page-space': isOpen() ? pageTrayHeight + 'px' : '0px' }
    },
    toTop() {
      lastTop = 0
      if (scroll.value) scroll.value.scrollTop = 0
    },
    track() {
      const y = Math.max(0, scroll.value?.scrollTop ?? 0)
      if (Math.abs(y - lastTop) < 8) return
      onTray(y < lastTop)
      lastTop = y
    }
  }
}

export function pageStep(width: number, pages: number) {
  // 页数增加时将相邻数字略向两侧移动，给中央的总页数留出空间。
  const extra = pages >= 100 ? 3 : pages >= 10 ? 2 : 0
  return Math.max(1, Math.round(width / 3) + extra)
}
