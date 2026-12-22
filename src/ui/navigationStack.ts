export const rootTabs = ['records', 'map', 'trails', 'equipment'] as const
export const demoTabs = ['trails','outings','records','map','equipment'] as const
export type RootTab = typeof demoTabs[number]
export type NavModule = RootTab | 'rigs'

export const homeTab:RootTab = import.meta.env?.MODE==='demo'?'trails':rootTabs[0]

export function moduleFromHash(hash: string): NavModule {
  const id = hash.replace(/^#/, '')
  if (id === 'rigs') return id
  if(id==='outings' && import.meta.env?.MODE==='demo')return id
  return rootTabs.find(tab => tab === id) ?? homeTab
}

export function tabHash(tab: RootTab): string {
  return tab === homeTab ? '' : '#' + tab
}

export const navModuleLabels: Record<NavModule, string> = {
  map: '地图',
  equipment: '装备',
  trails: '路线',
  rigs: '装备清单',
  records: '回忆', outings: '出行',
}

export interface NavFrame {
  module: NavModule
  scrolls: number[]
}

export interface NavState {
  current: NavModule
  stack: NavFrame[]
  restoredScrolls: number[] | null
}

export function createNavState(initial: NavModule): NavState {
  return { current: initial, stack: [], restoredScrolls: null }
}

export function pushNav(state: NavState, next: NavModule, scrolls: number[] = []): NavState {
  if (next === state.current) return state
  // Avoid unbounded loops by capping stack depth at 12
  const stack = [...state.stack, { module: state.current, scrolls }].slice(-12)
  return { current: next, stack, restoredScrolls: null }
}

export function popNav(state: NavState): NavState {
  if (!state.stack.length) return state
  const stack = state.stack.slice(0, -1)
  const previous = state.stack[state.stack.length - 1]!
  return { current: previous.module, stack, restoredScrolls: previous.scrolls }
}

export function replaceRootNav(next: NavModule): NavState {
  return { current: next, stack: [], restoredScrolls: null }
}

export function backNavLabel(state: NavState): string {
  if (!state.stack.length) return ''
  const prev = state.stack[state.stack.length - 1]!
  return `返回${navModuleLabels[prev.module]}`
}
