import { ref, type InjectionKey, type ComputedRef } from 'vue'
import type { TrailLink, TrackPoint } from '../../shared/trails.ts'

export const basemap = ref<'street'|'satellite'>('street')
export const onlineImagery = ref(true)
export type RoutePoint = { trailId:string; point:TrackPoint }
export const routeMap: InjectionKey<{
  markers: ComputedRef<TrailLink[]>
  readOnly: ComputedRef<boolean>
  create: (point:RoutePoint) => void
  open: (marker:TrailLink) => void
}> = Symbol('routeMap')
