import { isFishingMarkerKind } from '../../shared/markers.ts'

export { isFishingMarkerKind }

export interface LastCatchContext {
  markerId?: string
  rigId?: string
  loadoutVersionId?: string
  savedAt?: number
}

const LAST_CATCH_KEY = 'greencamp-last-catch-ctx-v1'

export function loadLastCatchContext(): LastCatchContext {
  try {
    if (typeof localStorage === 'undefined') return {}
    const raw = localStorage.getItem(LAST_CATCH_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return {}
    return {
      markerId: typeof parsed.markerId === 'string' ? parsed.markerId : undefined,
      rigId: typeof parsed.rigId === 'string' ? parsed.rigId : undefined,
      loadoutVersionId: typeof parsed.loadoutVersionId === 'string' ? parsed.loadoutVersionId : undefined,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : undefined
    }
  } catch {
    return {}
  }
}

export function saveLastCatchContext(patch: Partial<LastCatchContext>): void {
  try {
    if (typeof localStorage === 'undefined') return
    const next: LastCatchContext = { ...loadLastCatchContext(), ...patch, savedAt: Date.now() }
    localStorage.setItem(LAST_CATCH_KEY, JSON.stringify(next))
  } catch {}
}

export function rankMarkersForPicker<T extends { id: string; kind: string; name: string; created_at?: string | null; catch_count?: number; visit_count?: number }>(
  markers: readonly T[],
  lastMarkerId?: string
): T[] {
  return [...markers].sort((a, b) => {
    if (lastMarkerId && a.id === lastMarkerId && b.id !== lastMarkerId) return -1
    if (lastMarkerId && b.id === lastMarkerId && a.id !== lastMarkerId) return 1
    const aFish = isFishingMarkerKind(a.kind) ? 1 : 0
    const bFish = isFishingMarkerKind(b.kind) ? 1 : 0
    if (aFish !== bFish) return bFish - aFish
    const aScore = (a.catch_count ?? 0) * 2 + (a.visit_count ?? 0)
    const bScore = (b.catch_count ?? 0) * 2 + (b.visit_count ?? 0)
    if (aScore !== bScore) return bScore - aScore
    return (b.created_at ?? '').localeCompare(a.created_at ?? '') || a.name.localeCompare(b.name)
  })
}

export function rankRigsForPicker<T extends { id: string; name: string; usage_count?: number; catch_count?: number; last_used_at?: string | null; spots?: readonly { marker_id: string }[] }>(
  rigs: readonly T[],
  markerId?: string | null,
  lastRigId?: string
): T[] {
  return [...rigs].sort((a, b) => {
    if (lastRigId && a.id === lastRigId && b.id !== lastRigId) return -1
    if (lastRigId && b.id === lastRigId && a.id !== lastRigId) return 1
    if (markerId) {
      const aAt = a.spots?.some(s => s.marker_id === markerId) ? 1 : 0
      const bAt = b.spots?.some(s => s.marker_id === markerId) ? 1 : 0
      if (aAt !== bAt) return bAt - aAt
    }
    const aTime = a.last_used_at ?? ''
    const bTime = b.last_used_at ?? ''
    if (aTime !== bTime) return bTime.localeCompare(aTime)
    const aScore = (a.catch_count ?? 0) * 2 + (a.usage_count ?? 0)
    const bScore = (b.catch_count ?? 0) * 2 + (b.usage_count ?? 0)
    if (aScore !== bScore) return bScore - aScore
    return a.name.localeCompare(b.name)
  })
}

export function rankSpeciesForPicker(
  catches: readonly { name: string; marker_id?: string | null; spot_id?: string | null }[],
  markerId?: string | null,
  limit = 6
): string[] {
  const spotCounts = new Map<string, number>()
  const totalCounts = new Map<string, number>()
  for (const c of catches) {
    const n = (c.name || '').trim()
    if (!n || n === '未命名渔获') continue
    totalCounts.set(n, (totalCounts.get(n) ?? 0) + 1)
    if (markerId && (c.marker_id === markerId || c.spot_id === markerId)) {
      spotCounts.set(n, (spotCounts.get(n) ?? 0) + 1)
    }
  }
  return [...totalCounts.keys()]
    .sort((a, b) => {
      const sa = spotCounts.get(a) ?? 0
      const sb = spotCounts.get(b) ?? 0
      if (sa !== sb) return sb - sa
      const ta = totalCounts.get(a) ?? 0
      const tb = totalCounts.get(b) ?? 0
      if (ta !== tb) return tb - ta
      return a.localeCompare(b)
    })
    .slice(0, limit)
}

export function extractKnownBrands(items: readonly { brand?: string | null }[], limit = 8): string[] {
  const counts = new Map<string, number>()
  for (const it of items) {
    const b = (it.brand ?? '').trim()
    if (!b) continue
    counts.set(b, (counts.get(b) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([b]) => b)
}
