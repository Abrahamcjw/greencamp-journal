import { computed, reactive } from 'vue'
import { mediaError } from './media.ts'
import { publishMemory, type MemoryDraft } from './memoryComposer.ts'

interface Failure {
  draft: MemoryDraft
  message: string
}

// 发布由应用管理，切换页面或回收缓存页面时继续上传。
export function createMemoryPublisher(publish = publishMemory) {
  const state = reactive({
    pending: [] as MemoryDraft[],
    failed: [] as Failure[],
    revision: 0
  })
  let controller: AbortController | undefined
  const progress = computed(() => {
    const photos = state.pending[0]?.photos
    if (!photos) return
    return { uploaded: photos.filter(photo => photo.media_id).length, photos: photos.length }
  })

  async function run() {
    if (controller) return
    const current = new AbortController()
    controller = current
    while (state.pending.length) {
      const draft = state.pending[0]
      try {
        await publish(draft, undefined, undefined, current.signal)
        if (!current.signal.aborted) state.revision++
      } catch (error) {
        if (current.signal.aborted) return
        state.failed.push({ draft, message: mediaError(error) })
      }
      if (current.signal.aborted) return
      state.pending.shift()
    }
    controller = undefined
  }

  function enqueue(draft: MemoryDraft) {
    if (!draft.photos.length || state.pending.includes(draft)) return
    state.pending.push(draft)
    void run()
  }
  function takeFailed(failure: Failure) {
    const index = state.failed.indexOf(failure)
    if (index >= 0) return state.failed.splice(index, 1)[0].draft
  }
  function retry(failure: Failure) {
    const draft = takeFailed(failure)
    if (draft) enqueue(draft)
  }
  function clear() {
    controller?.abort()
    controller = undefined
    state.pending.length = state.failed.length = 0
  }
  return { state, progress, enqueue, retry, takeFailed, clear }
}

export type MemoryPublisher = ReturnType<typeof createMemoryPublisher>
