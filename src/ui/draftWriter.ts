import { ApiError } from '../api/client.ts'

export interface DraftReceipt {
  pendingCreate?: string
  createdId?: string
}

type Write = <T>(path: string, method: string, body?: unknown) => Promise<T>

// One resource and writer per draft. Replay the original request after a lost
// response, then apply any subsequent edits to the recovered record.
export function editorWriter(write: Write, receipt: DraftReceipt = {}): Write {
  return async function save<T>(path: string, method: string, body?: unknown): Promise<T> {
    if (method !== 'POST') return write<T>(path, method, body)
    if (!receipt.createdId) {
      const changes = JSON.stringify(body)
      const first = receipt.pendingCreate ?? changes
      let result: T & { id: string }
      try {
        result = await write<T & { id: string }>(path, method, JSON.parse(first))
      } catch (error) {
        receipt.pendingCreate = error instanceof ApiError && error.status >= 400 && error.status < 500 ? undefined : first
        throw error
      }
      receipt.pendingCreate = undefined
      receipt.createdId = result.id
      if (changes === first) return result
    }
    return write<T>(path + '/' + encodeURIComponent(receipt.createdId), 'PATCH', body)
  }
}
