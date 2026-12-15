import { computed, nextTick, onBeforeUnmount, ref, type Ref } from 'vue'

export interface PinchGridOptions<T extends number> {
  levels: readonly T[]
  initial: T
  /** Minimum scale ratio (zoom-in) to commit a step to fewer columns (default 1.14) */
  zoomInThreshold?: number
  /** Maximum scale ratio (zoom-out) to commit a step to more columns (default 0.88) */
  zoomOutThreshold?: number
}

/**
 * Compute rubber-banded visual scale for a grid pinch gesture.
 * Within [minScale, maxScale] tracks finger ratio 1:1 so stopping fingers
 * holds cleanly at the exact zoom ratio; beyond bounds applies iOS rubber-band damping.
 */
export function computeRubberBandScale(rawRatio: number, minScale: number, maxScale: number): number {
  if (!Number.isFinite(rawRatio) || rawRatio <= 0) return 1
  if (rawRatio > maxScale) {
    const excess = rawRatio - maxScale
    return maxScale * (1 + 0.24 * (1 - Math.exp(-excess * 2.2)))
  }
  if (rawRatio < minScale) {
    const deficit = minScale - rawRatio
    return Math.max(0.45, minScale * (1 - 0.24 * (1 - Math.exp(-deficit * 2.2))))
  }
  return rawRatio
}

/**
 * Resolve target discrete column count from a pinch ratio.
 * Applies a small deadzone around 1.0 so accidental micro-pinches spring back,
 * while larger pinches can step 1 or multiple levels smoothly.
 */
export function resolveTargetCols<T extends number>(
  startCols: T,
  rawRatio: number,
  levels: readonly T[],
  zoomInThreshold = 1.14,
  zoomOutThreshold = 0.88
): T {
  const sorted = [...levels].sort((a, b) => a - b)
  const startIdx = sorted.indexOf(startCols)
  if (startIdx === -1) return startCols
  if (!Number.isFinite(rawRatio) || rawRatio <= 0) return startCols

  // Deadzone: stay on current level and spring back to 1.0
  if (rawRatio > zoomOutThreshold && rawRatio < zoomInThreshold) {
    return startCols
  }

  const continuousCols = startCols / rawRatio
  // Pick closest level in log-space (scale ratios are multiplicative)
  let best = sorted[0]
  let bestDist = Infinity
  for (const lv of sorted) {
    const d = Math.abs(Math.log(continuousCols / lv))
    if (d < bestDist) {
      bestDist = d
      best = lv
    }
  }

  // If threshold was crossed, ensure we move at least 1 step in the pinch direction when available
  if (rawRatio >= zoomInThreshold && best >= startCols && startIdx > 0) {
    return sorted[startIdx - 1]
  }
  if (rawRatio <= zoomOutThreshold && best <= startCols && startIdx < sorted.length - 1) {
    return sorted[startIdx + 1]
  }
  return best
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function touchDist(a: Touch, b: Touch): number {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
}

export function usePinchGridZoom<T extends number>(options: PinchGridOptions<T>) {
  const levels = [...options.levels].sort((a, b) => a - b) as T[]
  const minCols = levels[0]
  const maxCols = levels[levels.length - 1]
  const zoomInThreshold = options.zoomInThreshold ?? 1.14
  const zoomOutThreshold = options.zoomOutThreshold ?? 0.88

  const cols = ref<T>(options.initial) as Ref<T>
  const isPinching = ref(false)
  const isSettling = ref(false)
  const liveScale = ref(1)
  const originX = ref(50) // percentage 0..100
  const originY = ref(0) // pixels from container top (or null -> 50%)
  const hasOriginY = ref(false)
  const previewCols = ref<T>(options.initial) as Ref<T>

  let activeContainer: HTMLElement | null = null
  let startDist = 0
  let startCols: T = options.initial
  let currentRawRatio = 1
  let anchorCard: HTMLElement | null = null
  let anchorBeforeTop = 0
  let settleTimer: ReturnType<typeof setTimeout> | undefined
  let wheelTimer: ReturnType<typeof setTimeout> | undefined
  let wheelRatio = 1

  function clearTimers() {
    if (settleTimer) { clearTimeout(settleTimer); settleTimer = undefined }
    if (wheelTimer) { clearTimeout(wheelTimer); wheelTimer = undefined }
  }

  function findScrollParent(el: HTMLElement | null): HTMLElement | null {
    let node = el?.parentElement ?? null
    while (node) {
      const style = window.getComputedStyle(node)
      if (/(auto|scroll)/.test(style.overflowY)) return node
      node = node.parentElement
    }
    return null
  }

  function findAnchorCard(container: HTMLElement, clientX: number, clientY: number): HTMLElement | null {
    const cards = container.querySelectorAll<HTMLElement>('.photo-tile, .story-card, .atlas-card')
    let closest: HTMLElement | null = null
    let bestDist = Infinity
    for (const card of cards) {
      const r = card.getBoundingClientRect()
      if (r.bottom < 0 || r.top > window.innerHeight) continue
      const cx = r.left + r.width / 2
      const cy = r.top + r.height / 2
      const d = Math.hypot(cx - clientX, cy - clientY)
      if (d < bestDist) {
        bestDist = d
        closest = card
      }
    }
    return closest
  }

  function finishSettle() {
    if (settleTimer) { clearTimeout(settleTimer); settleTimer = undefined }
    isSettling.value = false
    liveScale.value = 1
    hasOriginY.value = false
    anchorCard = null
  }

  async function commitWithTransition(
    container: HTMLElement | null,
    fromCols: T,
    toCols: T,
    currentVisualScale: number
  ) {
    isPinching.value = false
    const scrollParent = findScrollParent(container)

    if (reducedMotion()) {
      cols.value = toCols
      previewCols.value = toCols
      finishSettle()
      return
    }

    if (fromCols !== toCols) {
      // Compute inverted scale so the newly laid-out grid starts at the exact visual size under the user's fingers
      const layoutRatio = fromCols / toCols
      const invertedScale = clamp(currentVisualScale / layoutRatio, 0.52, 1.85)
      isSettling.value = false
      cols.value = toCols
      previewCols.value = toCols
      liveScale.value = invertedScale

      await nextTick()

      // Preserve vertical anchor position of the card under the pinch midpoint
      if (scrollParent && anchorCard && anchorCard.isConnected) {
        const afterTop = anchorCard.getBoundingClientRect().top
        const deltaY = afterTop - anchorBeforeTop
        if (Math.abs(deltaY) > 0.5) {
          scrollParent.scrollTop += deltaY
        }
      }
      if (container && hasOriginY.value) {
        const rect = container.getBoundingClientRect()
        const midViewportY = anchorCard && anchorCard.isConnected
          ? anchorCard.getBoundingClientRect().top + anchorCard.getBoundingClientRect().height / 2
          : window.innerHeight * 0.45
        originY.value = clamp(midViewportY - rect.top, 0, Math.max(1, rect.height))
      }

      // Force style flush then animate smoothly to scale(1)
      void container?.offsetHeight
      requestAnimationFrame(() => {
        isSettling.value = true
        liveScale.value = 1
        settleTimer = setTimeout(finishSettle, 360)
      })
    } else {
      // Same column count: spring back smoothly to 1.0
      if (Math.abs(currentVisualScale - 1) < 0.005) {
        finishSettle()
        return
      }
      isSettling.value = true
      requestAnimationFrame(() => {
        liveScale.value = 1
        settleTimer = setTimeout(finishSettle, 340)
      })
    }
  }

  function onTouchStart(e: TouchEvent) {
    if (e.touches.length !== 2) return
    clearTimers()
    const container = e.currentTarget as HTMLElement | null
    activeContainer = container
    const a = e.touches[0], b = e.touches[1]
    const dist = touchDist(a, b)
    if (dist < 10) return

    startDist = dist
    startCols = cols.value
    previewCols.value = cols.value
    currentRawRatio = 1
    isPinching.value = true
    isSettling.value = false
    liveScale.value = 1

    if (container) {
      const rect = container.getBoundingClientRect()
      const midX = (a.clientX + b.clientX) / 2
      const midY = (a.clientY + b.clientY) / 2
      originX.value = rect.width > 0 ? clamp(((midX - rect.left) / rect.width) * 100, 18, 82) : 50
      originY.value = clamp(midY - rect.top, 0, Math.max(1, rect.height))
      hasOriginY.value = true
      anchorCard = findAnchorCard(container, midX, midY)
      anchorBeforeTop = anchorCard ? anchorCard.getBoundingClientRect().top : 0
    }
  }

  function onTouchMove(e: TouchEvent) {
    if (!isPinching.value || e.touches.length !== 2 || !startDist) return
    if (e.cancelable) e.preventDefault()

    const a = e.touches[0], b = e.touches[1]
    const dist = touchDist(a, b)
    const rawRatio = dist / startDist
    currentRawRatio = rawRatio

    const minScale = startCols / maxCols
    const maxScale = startCols / minCols
    liveScale.value = computeRubberBandScale(rawRatio, minScale, maxScale)
    previewCols.value = resolveTargetCols(startCols, rawRatio, levels, zoomInThreshold, zoomOutThreshold)
  }

  function onTouchEnd(e: TouchEvent) {
    if (!isPinching.value) return
    if (e.touches.length >= 2) return
    const target = resolveTargetCols(startCols, currentRawRatio, levels, zoomInThreshold, zoomOutThreshold)
    const visualScale = liveScale.value
    const container = activeContainer
    startDist = 0
    void commitWithTransition(container, startCols, target, visualScale)
  }

  function onTouchCancel() {
    if (!isPinching.value) return
    const visualScale = liveScale.value
    const container = activeContainer
    startDist = 0
    void commitWithTransition(container, startCols, startCols, visualScale)
  }

  function onWheel(e: WheelEvent) {
    if (!e.ctrlKey) return
    e.preventDefault()
    const container = e.currentTarget as HTMLElement | null
    if (!isPinching.value) {
      clearTimers()
      activeContainer = container
      startCols = cols.value
      wheelRatio = 1
      isPinching.value = true
      isSettling.value = false
      if (container) {
        const rect = container.getBoundingClientRect()
        originX.value = rect.width > 0 ? clamp(((e.clientX - rect.left) / rect.width) * 100, 18, 82) : 50
        originY.value = clamp(e.clientY - rect.top, 0, Math.max(1, rect.height))
        hasOriginY.value = true
        anchorCard = findAnchorCard(container, e.clientX, e.clientY)
        anchorBeforeTop = anchorCard ? anchorCard.getBoundingClientRect().top : 0
      }
    }
    wheelRatio = clamp(wheelRatio * Math.exp(-e.deltaY * 0.008), 0.35, 3.5)
    currentRawRatio = wheelRatio
    const minScale = startCols / maxCols
    const maxScale = startCols / minCols
    liveScale.value = computeRubberBandScale(wheelRatio, minScale, maxScale)
    previewCols.value = resolveTargetCols(startCols, wheelRatio, levels, zoomInThreshold, zoomOutThreshold)

    if (wheelTimer) clearTimeout(wheelTimer)
    wheelTimer = setTimeout(() => {
      const target = resolveTargetCols(startCols, currentRawRatio, levels, zoomInThreshold, zoomOutThreshold)
      const visualScale = liveScale.value
      wheelRatio = 1
      void commitWithTransition(activeContainer, startCols, target, visualScale)
    }, 150)
  }

  function setCols(next: T, container?: HTMLElement | null) {
    if (next === cols.value || !levels.includes(next)) return
    clearTimers()
    const from = cols.value
    const targetEl = container ?? activeContainer
    if (targetEl) {
      const rect = targetEl.getBoundingClientRect()
      const midY = window.innerHeight * 0.42
      originX.value = 50
      originY.value = clamp(midY - rect.top, 0, Math.max(1, rect.height))
      hasOriginY.value = true
      anchorCard = findAnchorCard(targetEl, rect.left + rect.width / 2, midY)
      anchorBeforeTop = anchorCard ? anchorCard.getBoundingClientRect().top : 0
    } else {
      originX.value = 50
      hasOriginY.value = false
      anchorCard = null
    }
    void commitWithTransition(targetEl, from, next, 1)
  }

  function cycleCols(container?: HTMLElement | null) {
    const idx = levels.indexOf(cols.value)
    const next = levels[(idx + 1) % levels.length]
    setCols(next, container)
  }

  const gridStyle = computed(() => {
    if (!isPinching.value && !isSettling.value && Math.abs(liveScale.value - 1) < 0.001) {
      return undefined
    }
    const oy = hasOriginY.value ? `${Math.round(originY.value)}px` : '50%'
    return {
      transform: `scale3d(${liveScale.value.toFixed(4)}, ${liveScale.value.toFixed(4)}, 1)`,
      transformOrigin: `${originX.value.toFixed(1)}% ${oy}`
    }
  })

  const gridClasses = computed(() => ({
    'is-pinching': isPinching.value,
    'is-settling': isSettling.value
  }))

  onBeforeUnmount(clearTimers)

  return {
    cols,
    previewCols,
    isPinching,
    isSettling,
    liveScale,
    gridStyle,
    gridClasses,
    setCols,
    cycleCols,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
    onWheel
  }
}
