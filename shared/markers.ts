export const markerKinds = {
  pin: { label: '主标注', color: '#2C5601', keywords: ['标点', '地点', '位置', '点位', '标记', 'pin'] },
  fish: { label: '钓点', color: '#f39a32', keywords: ['钓鱼', '钓位', '路亚', '垂钓', '野钓', '黑坑', '鱼塘', '鱼', '老黑', '翘嘴', '鲈鱼', '掉点', '调点', 'fish'] },
  parking: { label: '停车点', color: '#258ad6', keywords: ['停车', '停车场', '车位', '泊车', 'parking'] },
  camp: { label: '露营', color: '#b78b63', keywords: ['营地', '露营地', '扎营', '帐篷', '野营', '过夜', 'camp'] },
  waves: { label: '水域', color: '#338eac', keywords: ['水库', '湖', '河', '江', '溪', '湾', '塘', '湿地', '水边', '湖泊', 'water'] },
  mountain: { label: '爬山', color: '#748b59', keywords: ['山地', '山', '登高', '山顶', '登山', '观景', 'mountain'] },
  hike: { label: '徒步', color: '#5DE372', keywords: ['远足', '越野', '步道', '林道', '穿越', 'hike'] },
  walk: { label: '步行', color: '#429443', keywords: ['步行入口', '入口', '散步', '走路', '小路', '下水口', 'walk'] },
  car: { label: '驾车', color: '#258ad6', keywords: ['自驾', '开车', '公路', '路边', '车行', 'car'] },
  dog: { label: '遛狗', color: '#b78b63', keywords: ['狗', '宠物', '犬', '汪', '草坪', 'dog'] },
  home: { label: '家', color: '#142800', keywords: ['家里', '住处', '住宅', '回家', '住所', 'home'] },
  office: { label: '公司', color: '#338eac', keywords: ['办公', '上班', '单位', '写字楼', 'office'] },
  shop: { label: '商店', color: '#41721B', keywords: ['便利店', '超市', '小卖部', '补给', '购物', '买水', '户外店', 'shop', 'store'] },
  restaurant: { label: '餐馆', color: '#FF9500', keywords: ['饭店', '餐厅', '美食', '吃饭', '小吃', '烧烤', '馆子', '干饭', '早饭', '晚饭', '补给', 'restaurant'] },
  toilet: { label: '厕所', color: '#14b8a6', keywords: ['公厕', '卫生间', '洗手间', '茅房', 'wc', 'toilet'] },
  gas: { label: '加油站', color: '#FF9500', keywords: ['加油', '油站', '中石油', '中石化', '补油', 'gas'] },
  charge: { label: '充电桩', color: '#5DE372', keywords: ['充电', '快充', '超充', '电车', '补电', '补能', 'charge'] },
  hospital: { label: '医院', color: '#ef5350', keywords: ['诊所', '药店', '急救', '医疗', '卫生院', 'hospital'] },
  camera: { label: '拍照', color: '#142800', keywords: ['打卡', '机位', '摄影', '风景', '出片', '照片', 'camera'] },
  coffee: { label: '咖啡店', color: '#b78b63', keywords: ['咖啡', '茶饮', '奶茶', '休息', 'cafe', 'coffee'] },
  hotel: { label: '酒店', color: '#2C5601', keywords: ['宾馆', '大酒店', '住宿', '开房', 'hotel'] },
  inn: { label: '旅馆', color: '#d89b31', keywords: ['民宿', '客栈', '农家乐', '青旅', '住宿', 'inn'] },
  thumbup: { label: '好评', color: '#5DE372', keywords: ['推荐', '不错', '赞', '宝藏', '必去', '风景好'] },
  thumbdown: { label: '差评', color: '#ef5350', keywords: ['避雷', '坑', '不好', '踩坑', '环境差', '拉胯'] },
  flag: { label: '旗标', color: '#FF2D55', keywords: ['目标', '重点', '集合', 'flag'] },
  star: { label: '星标', color: '#d89b31', keywords: ['收藏', '最爱', '常去', '精选', 'star'] },
} as const

export type MarkerKind = keyof typeof markerKinds

export const FISHING_MARKER_KINDS: readonly MarkerKind[] = ['fish', 'waves'] as const
export function isFishingMarkerKind(kind: string): boolean {
  return kind === 'fish' || kind === 'waves'
}

export const markerColors = [
  '#142800',
  '#2C5601',
  '#41721B',
  '#FF2D55',
  '#ef5350',
  '#FF9500',
  '#f39a32',
  '#d89b31',
  '#5DE372',
  '#429443',
  '#14b8a6',
  '#338eac',
  '#258ad6',
  '#b78b63',
] as const

const TYPO_EQUIV: readonly [RegExp, string][] = [
  [/掉(?=点|位|鱼|竿|具|场)/g, '钓'],
  [/调(?=点|位|鱼)/g, '钓'],
  [/路营/g, '露营'],
  [/餐管/g, '餐馆'],
  [/饭管/g, '饭馆'],
  [/停彻/g, '停车'],
  [/充点/g, '充电'],
]

export function normalizeSearchText(input: string): string {
  let s = input.trim().toLocaleLowerCase()
  for (const [pattern, replacement] of TYPO_EQUIV) s = s.replace(pattern, replacement)
  return s
}

export function scoreMarkerQuery(
  marker: { name: string; kind: MarkerKind },
  groupName: string | undefined,
  rawQuery: string,
): number {
  const normalized = normalizeSearchText(rawQuery)
  if (!normalized) return 1
  const tokens = normalized.split(/[\s,，、·/|]+/).filter(Boolean)
  if (!tokens.length) return 1

  const meta = markerKinds[marker.kind]
  const nameNorm = normalizeSearchText(marker.name)
  const groupNorm = groupName ? normalizeSearchText(groupName) : ''
  const tags = [meta.label, ...meta.keywords].map(normalizeSearchText)

  let total = 0
  for (const tok of tokens) {
    let score = 0
    if (nameNorm === tok) score = 100
    else if (nameNorm.startsWith(tok)) score = 85
    else if (nameNorm.includes(tok)) score = 70
    else if (groupNorm && groupNorm.includes(tok)) score = 60
    else if (tags.some(tag => tag === tok)) score = 55
    else if (tags.some(tag => tag.startsWith(tok) || tag.includes(tok) || (tok.length >= 2 && tag.length >= 2 && tok.includes(tag)))) score = 40
    if (score === 0) return 0
    total += score
  }
  return total
}

export function matchMarkerQuery(
  marker: { name: string; kind: MarkerKind },
  groupName: string | undefined,
  rawQuery: string,
): boolean {
  return scoreMarkerQuery(marker, groupName, rawQuery) > 0
}

export function matchingMarkerKinds(rawQuery: string): MarkerKind[] {
  const normalized = normalizeSearchText(rawQuery)
  if (!normalized) return []
  const tokens = normalized.split(/[\s,，、·/|]+/).filter(Boolean)
  if (!tokens.length) return []
  return (Object.keys(markerKinds) as MarkerKind[]).filter(kind => {
    const meta = markerKinds[kind]
    const tags = [meta.label, ...meta.keywords].map(normalizeSearchText)
    return tokens.some(tok =>
      tags.some(tag => tag === tok || tag.startsWith(tok) || tag.includes(tok) || (tok.length >= 2 && tag.length >= 2 && tok.includes(tag)))
    )
  })
}

export type VisitOverride = 0 | 1 | null
export function isVisitOverride(value: unknown): value is VisitOverride { return value === null || value === 0 || value === 1 }
export interface MarkerActivity {
  visited: 0 | 1
  visited_override: VisitOverride
  visit_count: number
  catch_count: number
  active_months: number[]
}


// Preserve saved marker values when editing unrelated fields.
export function markerDisplayColor(color: string): string {
  switch (color.toLowerCase()) {
    case '#155d43': return '#142800'
    case '#197553': return '#2C5601'
    case '#298964': return '#41721B'
    case '#34c759': return '#5DE372'
    case '#43ac67': return '#429443'
    case '#7960b7': return '#2C5601'
    case '#5e5ce6': return '#142800'
    case '#af52de': return '#41721B'
    default: return color
  }
}
