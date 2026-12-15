import { matchingRigs } from './rigs.ts'
import { matchingEquipment } from '../equipment/service.ts'
import type { RigComponent } from '../../shared/rigs.ts'
import type { DatabaseSession } from '../env.ts'
import { json } from '../errors.ts'
import { pagination } from '../pagination.ts'
import { matchingMarkerKinds, normalizeSearchText, scoreMarkerQuery, type MarkerKind } from '../../shared/markers.ts'
import { matchPresetSpecies, matchingSpeciesTerms } from '../../shared/species.ts'

export interface TimelineItem {
  id: string
  type: 'record' | 'catch' | 'marker'
  occurred_at: string
  title: string
  subtitle: string
  marker_id: string | null
  marker_name: string | null
  marker_kind: string | null
  marker_color: string | null
  group_id: string
  group_name: string | null
  media_ids: string[]
  length_cm?: number | null
  weight_g?: number | null
  species_id?: string | null
  catch_id?: string
  rigs?: {id:string;name:string;rig_type:string}[]
}

export async function readSummary(db: DatabaseSession) {
  const row = await db.prepare(
    'SELECT ' +
    '(SELECT count(*) FROM markers WHERE removed_at IS NULL) markers,' +
    '(SELECT count(*) FROM trails) trails,' +
    '(SELECT count(*) FROM catches) catches,' +
    "(SELECT count(*) FROM markers m WHERE m.removed_at IS NULL AND (trim(m.notes)<>'' OR EXISTS(SELECT 1 FROM media_links l WHERE l.marker_id=m.id))) records," +
    '(SELECT count(*) FROM techniques WHERE removed_at IS NULL) rigs,' +
    '(SELECT count(*) FROM equipment WHERE removed_at IS NULL) equipment,' +
    '(SELECT count(*) FROM loadouts) loadouts'
  ).first<{ markers: number; trails:number; catches: number; records: number; rigs: number; equipment: number; loadouts: number }>()
  return json(row ?? { markers: 0, trails:0, catches: 0, records: 0, rigs: 0, equipment: 0, loadouts: 0 })
}

export async function listTimeline(request: Request, db: DatabaseSession) {
  const {limit,offset}=pagination(request)
  const row=await db.prepare(`WITH events AS (
    SELECT 'catch:'||c.id id,'catch' type,coalesce(c.occurred_at,c.created_at,g.date) occurred_at,
      c.group_id,coalesce(c.marker_id,c.spot_id) marker_id,c.id catch_id,
      json_object('catch_id',c.id,'title',CASE WHEN trim(c.name)='' THEN '未命名渔获' ELSE c.name END,
        'subtitle',c.note,'length_cm',c.length_cm,'weight_g',c.weight_g,'species_id',c.species_id,
        'media_ids',json((SELECT json_group_array(media_id) FROM (SELECT media_id FROM media_links WHERE catch_id=c.id ORDER BY position,id)))) payload
    FROM catches c JOIN groups g ON g.id=c.group_id
    UNION ALL
    SELECT 'marker:'||m.id,'marker',coalesce(m.created_at,g.date),m.group_id,m.id,NULL,
      json_object('title',m.name,'subtitle',CASE WHEN g.deleted_at IS NULL THEN '分组 · '||g.name ELSE '地图标点' END,
        'media_ids',json(CASE WHEN m.thumbnail_media_id IS NOT NULL THEN json_array(m.thumbnail_media_id) ELSE
          (SELECT json_group_array(media_id) FROM (SELECT media_id FROM media_links WHERE marker_id=m.id ORDER BY position,id LIMIT 1)) END))
    FROM markers m JOIN groups g ON g.id=m.group_id WHERE m.removed_at IS NULL
    UNION ALL
    SELECT 'record:'||m.id,'record',coalesce((SELECT max(coalesce(md.time,l.created_at)) FROM media_links l JOIN media md ON md.id=l.media_id WHERE l.marker_id=m.id),m.created_at,g.date),m.group_id,m.id,NULL,
      json_object('title',m.name,'subtitle',m.notes,'media_ids',json((SELECT json_group_array(media_id) FROM (SELECT media_id FROM media_links WHERE marker_id=m.id ORDER BY position,id))))
    FROM markers m JOIN groups g ON g.id=m.group_id WHERE m.removed_at IS NULL AND
      (trim(m.notes)<>'' OR EXISTS(SELECT 1 FROM media_links WHERE marker_id=m.id))
  ), page AS (SELECT * FROM events ORDER BY occurred_at DESC,id LIMIT ? OFFSET ?)
  SELECT (SELECT json_object('all',count(*),'catch',coalesce(sum(type='catch'),0),'record',coalesce(sum(type='record'),0),'marker',coalesce(sum(type='marker'),0),'rig',0) FROM events) counts,
    (SELECT json_group_array(json_set(json(p.payload),
      '$.id',p.id,'$.type',p.type,'$.occurred_at',p.occurred_at,'$.group_id',p.group_id,
      '$.group_name',CASE WHEN g.deleted_at IS NULL THEN g.name ELSE NULL END,
      '$.marker_id',CASE WHEN m.removed_at IS NULL THEN m.id ELSE NULL END,
      '$.marker_name',m.name,'$.marker_kind',m.kind,'$.marker_color',m.color,
      '$.rigs',json(CASE WHEN p.type='marker' THEN '[]' WHEN p.type='catch' THEN
        (SELECT json_group_array(json_object('id',id,'name',name,'rig_type',rig_type)) FROM (
          SELECT t.id,t.name,t.rig_type FROM catch_rigs r JOIN techniques t ON t.id=r.technique_id
          WHERE r.catch_id=p.catch_id ORDER BY r.position
        )) ELSE
        (SELECT json_group_array(json_object('id',t.id,'name',coalesce((SELECT gt.name FROM group_techniques gt WHERE gt.group_id=p.group_id AND gt.technique_id=t.id AND (gt.marker_id=p.marker_id OR gt.marker_id IS NULL) ORDER BY gt.id LIMIT 1),t.name),'rig_type',t.rig_type))
         FROM techniques t WHERE EXISTS(SELECT 1 FROM group_techniques gt WHERE gt.technique_id=t.id AND gt.group_id=p.group_id AND (gt.marker_id=p.marker_id OR gt.marker_id IS NULL))) END)
    )) FROM page p JOIN groups g ON g.id=p.group_id LEFT JOIN markers m ON m.id=p.marker_id) items`).bind(limit,offset).first<{counts:string;items:string}>()
  const counts=JSON.parse(row!.counts)
  const items: TimelineItem[]=JSON.parse(row!.items)
  for(const item of items){
    if(item.type==='catch')item.subtitle=[
      item.length_cm==null?'':`${item.length_cm}cm`,
      item.weight_g==null?'':`${item.weight_g}g`,item.subtitle.trim()
    ].filter(Boolean).join(' · ')
    if(item.type==='record'&&!item.subtitle.trim())item.subtitle=`${item.media_ids.length} 张现场照片`
  }
  return json({items,counts,total:counts.all,has_more:offset+items.length<counts.all,next_offset:offset+items.length})
}

function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, ch => '\\' + ch)
}

function scoreText(fields: (string | null | undefined)[], query: string): number {
  const q = query.trim().toLowerCase()
  if (!q) return 0
  let best = 0
  fields.forEach((raw, idx) => {
    const s = (raw ?? '').trim().toLowerCase()
    if (!s) return
    const weight = idx === 0 ? 1 : 0.6
    if (s === q) best = Math.max(best, 100 * weight)
    else if (s.startsWith(q)) best = Math.max(best, 80 * weight)
    else if (s.includes(q)) best = Math.max(best, 55 * weight)
  })
  return best
}

export async function globalSearch(request: Request, db: DatabaseSession) {
  const q = (new URL(request.url).searchParams.get('q') ?? '').trim()
  if (!q) return json({ query: '', markers: [], posts: [], trails: [], catches: [], rigs: [], equipment: [], records: [] })

  const norm = normalizeSearchText(q)
  const likeRaw = '%' + escapeLike(q.toLowerCase()) + '%'
  const likeNorm = '%' + escapeLike(norm) + '%'
  const matchedKinds = matchingMarkerKinds(q)
  const speciesTerms = matchingSpeciesTerms(q)

  // Share the current configuration and ranking with the equipment library.
  // The legacy global search additionally matches notes.
  const url = new URL(request.url)
  url.search = new URLSearchParams({ q, limit:'8' }).toString()
  const catalog = new Request(url)
  const markerConds = [
    "lower(m.name) LIKE ? ESCAPE '\\'",
    "lower(m.notes) LIKE ? ESCAPE '\\'",
    "(g.deleted_at IS NULL AND lower(g.name) LIKE ? ESCAPE '\\')"
  ]
  const markerArgs: unknown[] = [likeRaw, likeRaw, likeRaw]
  if (likeNorm !== likeRaw) {
    markerConds.push("lower(m.name) LIKE ? ESCAPE '\\'")
    markerArgs.push(likeNorm)
  }
  if (matchedKinds.length) {
    markerConds.push(`m.kind IN (${matchedKinds.map(() => '?').join(',')})`)
    markerArgs.push(...matchedKinds)
  }

  const catchConds = [
    "lower(c.name) LIKE ? ESCAPE '\\'",
    "lower(c.note) LIKE ? ESCAPE '\\'",
    "lower(COALESCE(m.name,'')) LIKE ? ESCAPE '\\'"
  ]
  const catchArgs: unknown[] = [likeRaw, likeRaw, likeRaw]
  if (speciesTerms.length) {
    catchConds.push(`c.name IN (${speciesTerms.map(() => '?').join(',')})`)
    catchArgs.push(...speciesTerms)
  }

  const [markerRes, catchRes, rigRes, equipRes] = await Promise.all([
    db.prepare(
      "SELECT m.id,m.group_id,m.name,m.kind,m.color,m.notes,COALESCE(m.created_at,g.date) created_at," +
      "CASE WHEN g.deleted_at IS NULL THEN g.name ELSE NULL END group_name " +
      `FROM markers m JOIN groups g ON g.id=m.group_id WHERE m.removed_at IS NULL AND (${markerConds.join(' OR ')}) ` +
      'ORDER BY COALESCE(m.created_at,g.date) DESC LIMIT 40'
    ).bind(...markerArgs).all<Record<string, unknown>>(),
    db.prepare(
      "SELECT c.id,c.group_id,CASE WHEN m.removed_at IS NULL THEN COALESCE(c.marker_id,c.spot_id) ELSE NULL END active_marker_id,CASE WHEN trim(c.name)='' THEN '未命名渔获' ELSE c.name END name,c.length_cm,c.weight_g,c.note," +
      "COALESCE(c.occurred_at,c.created_at,g.date) occurred_at,m.name marker_name,m.color marker_color," +
      "(SELECT media_id FROM media_links WHERE catch_id=c.id ORDER BY position,id LIMIT 1) media_id " +
      `FROM catches c JOIN groups g ON g.id=c.group_id LEFT JOIN markers m ON m.id=COALESCE(c.marker_id,c.spot_id) WHERE ${catchConds.join(' OR ')} ` +
      'ORDER BY COALESCE(c.occurred_at,c.created_at,g.date) DESC LIMIT 40'
    ).bind(...catchArgs).all<Record<string, unknown>>(),
    matchingRigs(db,catalog,true),
    matchingEquipment(catalog,db,true)
  ])

  const markers = markerRes.results
    .map(m => ({
      m,
      score: scoreMarkerQuery(
        { name: String(m.name), kind: String(m.kind) as MarkerKind },
        m.group_name ? String(m.group_name) : undefined,
        q
      )
    }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map(({ m }) => ({
      id: String(m.id),
      group_id: String(m.group_id),
      name: String(m.name),
      kind: String(m.kind),
      color: String(m.color),
      group_name: m.group_name ? String(m.group_name) : null
    }))

  const records = markerRes.results
    .filter(m => typeof m.notes === 'string' && m.notes.trim().length > 0)
    .map(m => ({ m, score: scoreText([String(m.notes), String(m.name)], q) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map(({ m }) => ({
      marker_id: String(m.id),
      group_id: String(m.group_id),
      marker_name: String(m.name),
      marker_color: String(m.color),
      notes: String(m.notes),
      created_at: String(m.created_at ?? '')
    }))

  const catches = catchRes.results
    .map(c => {
      const preset = matchPresetSpecies(String(c.name))
      const fields = [
        String(c.name),
        String(c.note ?? ''),
        String(c.marker_name ?? ''),
        ...(preset ? [preset.name, preset.latin, ...preset.aliases] : [])
      ]
      return { c, score: scoreText(fields, q) }
    })
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map(({ c }) => ({
      id: String(c.id),
      name: String(c.name),
      group_id: String(c.group_id),
      marker_id: c.active_marker_id ? String(c.active_marker_id) : null,
      marker_name: c.marker_name ? String(c.marker_name) : null,
      occurred_at: String(c.occurred_at ?? ''),
      media_id: c.media_id ? String(c.media_id) : null
    }))

  const rigs = rigRes.items.map(r => {
    const parts = JSON.parse(r.components) as RigComponent[]
    const subtitle = parts.map(p=>p.title||p.manual_text).filter(Boolean).join(' · ')
    return { id:r.id, name:r.name, subtitle }
  })
  const equipment = equipRes.items.map(({id,title,equipment_type,brand,status})=>({id,title,equipment_type,brand,status}))

  const trails = await db.prepare("SELECT id,name FROM trails WHERE instr(lower(name || ' ' || location || ' ' || notes),lower(?))>0 ORDER BY sort_order,id LIMIT 8").bind(q).all()
  const posts=await db.prepare('SELECT id,date,substr(body,1,72) body FROM memory_posts WHERE instr(lower(body),lower(?))>0 ORDER BY date DESC,created_at DESC LIMIT 8').bind(q).all()
  return json({ query: q, markers, posts:posts.results, trails:trails.results, catches, rigs, equipment, records })
}
