import { catchPageSize, catchStamp, validCatchOffset, type CatchPage, type CatchRecord } from '../../shared/catches.ts'
import { presetSpecies, rankedSpecies } from '../../shared/species.ts'
import { validDate } from '../../shared/time.ts'
import type { DatabaseSession } from '../env.ts'
import { json } from '../errors.ts'
import { equipmentCover, rigCover } from '../media-links.ts'
import { pagination } from '../pagination.ts'
import { id, invalid, missing } from './common.ts'

const labels = new Map(presetSpecies.map(s => [s.id, s.name]))

// Hydrate only the requested page. The original catalog, marker snapshot and combo version stay intact.
const records = `SELECT c.id,c.group_id,c.name raw_name,c.species_id,c.preset_species_id,c.owner_id,o.name owner_name,
  c.length_cm,c.weight_g,c.spot_id,c.spot_snapshot,c.note,c.loadout_version_id,
  c.occurred_at,c.ended_at,c.created_at,c.cover_media_id,
  m.id marker_id,m.name marker_name,m.kind marker_kind,m.color marker_color,m.lat marker_lat,m.lon marker_lon,
  m.removed_at marker_removed_at,m.group_id marker_group_id,g.name group_name,
  (SELECT json_group_array(json_object('id',id,'filename',filename,'time',time,'width',width,
    'height',height,'lat',lat,'lon',lon)) FROM (
      SELECT f.* FROM media_links l JOIN media f ON f.id=l.media_id WHERE l.catch_id=c.id ORDER BY l.position,l.id
  )) photos,
  (SELECT json_group_array(json_object('id',id,'name',name,'rig_type',rig_type,'notes',notes,
    'removed_at',removed_at,'cover_media_id',cover_media_id)) FROM (
      SELECT t.*,${rigCover('t.id')} cover_media_id
      FROM catch_rigs r JOIN techniques t ON t.id=r.technique_id WHERE r.catch_id=c.id ORDER BY r.position
  )) rigs,
  (SELECT json_group_array(json_object('id',id,'title',title,'equipment_type',equipment_type,
    'removed_at',removed_at,'main_media_id',main_media_id)) FROM (
      SELECT e.id,e.title,e.equipment_type,e.removed_at,
        ${equipmentCover('e.id')} main_media_id
      FROM catch_equipment u JOIN equipment e ON e.id=u.equipment_id WHERE u.catch_id=c.id ORDER BY u.position
  )) equipment
  FROM catches c
  LEFT JOIN equipment_owners o ON o.id=c.owner_id
  LEFT JOIN markers m ON m.id=coalesce(c.marker_id,c.spot_id)
  LEFT JOIN groups g ON g.id=m.group_id AND g.deleted_at IS NULL`

type Row = Omit<CatchRecord, 'photos'|'rigs'|'equipment'|'spot_snapshot'|'name'|'media_ids'|'rig_ids'|'equipment_ids'|'technique_id'|'technique_name'|'technique_rig_type'> &
  { photos:string; rigs:string; equipment:string; spot_snapshot:string|null }

function deviceOffset(params: URLSearchParams) {
  if (!params.has('offset_minutes')) return null
  const offset = Number(params.get('offset_minutes'))
  if (!validCatchOffset(offset)) invalid('时区偏移无效')
  return offset
}

function present(row: Row, offset: number | null): CatchRecord {
  const photos: CatchRecord['photos'] = JSON.parse(row.photos)
  const rigs: CatchRecord['rigs'] = JSON.parse(row.rigs)
  const equipment: CatchRecord['equipment'] = JSON.parse(row.equipment)
  const media_ids = photos.map(p => p.id)
  const cover = row.cover_media_id
  // Some older mixed EXIF/file ranges have reversed endpoints. Keep the stored strings intact.
  let { occurred_at, ended_at } = row
  if (offset !== null && occurred_at && ended_at && occurred_at !== ended_at) {
    const start = catchStamp(occurred_at, offset), end = catchStamp(ended_at, offset)
    if (start && end && end.ms < start.ms) [occurred_at, ended_at] = [ended_at, occurred_at]
  }
  return {
    ...row, occurred_at, ended_at, name: (row.preset_species_id && labels.get(row.preset_species_id)) || row.raw_name || '未命名渔获',
    spot_snapshot: row.spot_snapshot ? JSON.parse(row.spot_snapshot) : null,
    photos, media_ids, cover_media_id: cover && media_ids.includes(cover) ? cover : media_ids[0] ?? null,
    rigs, rig_ids: rigs.map(r => r.id), equipment, equipment_ids: equipment.map(e => e.id),
    technique_id: rigs[0]?.id ?? null, technique_name: rigs[0]?.name ?? null, technique_rig_type: rigs[0]?.rig_type ?? null
  }
}

export async function readCatch(db: DatabaseSession, key: string, request?: Request) {
  const offset = request ? deviceOffset(new URL(request.url).searchParams) : null
  const row = await db.prepare(records+' WHERE c.id=?').bind(key).first<Row>()
  return row ? json(present(row,offset)) : missing('渔获不存在')
}

export const lastOwner = 'SELECT id owner_id FROM equipment_owners WHERE last_catch_owner=1'

function instant(column: 'occurred_at' | 'ended_at') {
  // Older EXIF values may still use YYYY:MM:DD HH:mm:ss. Match catchStamp without changing the record.
  return `julianday(CASE WHEN c.${column} GLOB '????:??:?? *'
      THEN replace(substr(c.${column},1,10),':','-')||substr(c.${column},11) ELSE c.${column} END,
    CASE WHEN c.${column} LIKE '%Z' OR c.${column} GLOB '*[+-]??:??' THEN '0 minutes' ELSE ? END)`
}

// Scope map projections to the same catches as the source object's usage list.
// Historical catches remain readable after a marker is removed, but that
// marker is no longer a target for a map drill-down.
export function catchSource(params:URLSearchParams,args:unknown[]) {
  function choice(key:string, column:string) {
    const ids = params.getAll(key).map(id)
    if (!ids.length) return '1'
    args.push(JSON.stringify(ids))
    return column + ' IN (SELECT value FROM json_each(?))'
  }
  const source = [choice('marker_id','m.id')]
  if (params.has('marker_id')) source.push('m.removed_at IS NULL')
  if (params.has('equipment_id')) source.push(`c.id IN (SELECT catch_id FROM catch_equipment_usage WHERE ${choice('equipment_id','equipment_id')})`)
  if (params.has('rig_id')) source.push(`c.id IN (SELECT catch_id FROM catch_rigs WHERE ${choice('rig_id','technique_id')})`)
  return {source,choice}
}

export async function listCatches(request: Request, db: DatabaseSession) {
  const params = new URL(request.url).searchParams
  const page = pagination(request)
  const limit = params.has('limit') ? page.limit : catchPageSize
  const order = params.get('order') === 'asc' ? 'ASC' : 'DESC'
  const from = params.get('from'), to = params.get('to')
  if ((from !== null && !validDate(from)) || (to !== null && !validDate(to)) || (from && to && from > to)) invalid('日期范围无效')
  const offset = deviceOffset(params)

  // UTC file times need the local offset for calendar days. Unzoned capture times need
  // the inverse for ordering by instant. Explicit EXIF offsets already define both.
  const shift = -(offset ?? 0) + ' minutes'
  const args: unknown[] = [shift, offset === null ? 0 : 1, shift]
  const {source,choice}=catchSource(params,args)
  const q = params.get('q')?.trim().toLowerCase()
  if (q) {
    const species = rankedSpecies(q)
    source.push(`(instr(lower(c.name),?) OR instr(lower(c.note),?) OR instr(lower(m.name),?)
      OR EXISTS(SELECT 1 FROM catch_rigs r JOIN techniques t ON t.id=r.technique_id
        WHERE r.catch_id=c.id AND instr(lower(t.name),?))
      OR EXISTS(SELECT 1 FROM loadout_versions v WHERE v.id=c.loadout_version_id AND instr(lower(v.title_snapshot),?))
      OR c.preset_species_id IN (SELECT value FROM json_each(?)))`)
    args.push(q,q,q,q,q,JSON.stringify(species.map(s => s.id)))
  }
  args.push((offset ?? 0) + ' minutes')
  const owner = choice('owner_id','owner')
  const species = choice('preset_species_id','species')
  const group = choice('group_id','group_key')
  const dates: string[] = []
  if (from) { dates.push('day>=?'); args.push(from) }
  if (to) { dates.push('day<=?'); args.push(to) }

  // Materialize the endpoint comparisons once per query before filtering and sorting.
  // Each option count applies all the other conditions. A cross-linked marker can match
  // several groups but only contributes one row to the resulting page and its total.
  const base = `WITH locations AS (
      SELECT m.id marker_id,g.id gid FROM markers m JOIN groups g ON g.id=m.group_id AND g.deleted_at IS NULL
      UNION SELECT l.marker_id,l.group_id FROM group_location_links l JOIN groups g ON g.id=l.group_id AND g.deleted_at IS NULL
    ), timed AS MATERIALIZED (
      SELECT c.id,coalesce(c.owner_id,'unassigned') owner,c.preset_species_id species,m.id marker,
        c.occurred_at,c.ended_at,c.created_at,${instant('occurred_at')} start_stamp,
        CASE WHEN ? AND c.ended_at<>c.occurred_at THEN ${instant('ended_at')} END end_stamp
      FROM catches c LEFT JOIN markers m ON m.id=coalesce(c.marker_id,c.spot_id)
      WHERE ${source.join(' AND ')}
    ), ordered AS (
      SELECT id,owner,species,marker,created_at,
        CASE WHEN end_stamp<start_stamp THEN ended_at ELSE occurred_at END first_time,
        CASE WHEN end_stamp<start_stamp THEN end_stamp ELSE start_stamp END stamp FROM timed
    ), scoped AS (
      SELECT *,CASE WHEN first_time LIKE '%Z' THEN date(stamp,?)
        WHEN stamp IS NOT NULL THEN replace(substr(first_time,1,10),':','-') END day FROM ordered
    ), memberships AS (
      SELECT s.id,CASE WHEN s.marker IS NULL THEN 'unlinked' ELSE coalesce(l.gid,'ungrouped') END group_key
      FROM scoped s LEFT JOIN locations l ON l.marker_id=s.marker
    ), checked AS (
      SELECT *,(${owner}) owner_ok,(${species}) species_ok,
        id IN (SELECT id FROM memberships WHERE ${group}) group_ok,(${dates.join(' AND ') || '1'}) day_ok
      FROM scoped
    ), matches AS (SELECT * FROM checked WHERE owner_ok AND species_ok AND group_ok AND day_ok)`
  const sort = `stamp IS NULL,stamp ${order},created_at ${order},id ${order}`
  const list = `${base}, page AS (SELECT * FROM matches ORDER BY ${sort} LIMIT ? OFFSET ?)
    ${records} JOIN page p ON p.id=c.id ORDER BY p.stamp IS NULL,p.stamp ${order},p.created_at ${order},p.id ${order}`
  const stats = `${base}
    SELECT 'total' field,(${lastOwner}) value,count(*) n FROM matches
    UNION ALL SELECT 'owner_id',owner,count(*) FROM checked WHERE species_ok AND group_ok AND day_ok GROUP BY owner
    UNION ALL SELECT 'preset_species_id',species,count(*) FROM checked WHERE owner_ok AND group_ok AND day_ok AND species IS NOT NULL GROUP BY species
    UNION ALL SELECT 'group_id',group_key,count(*) FROM checked JOIN memberships USING(id) WHERE owner_ok AND species_ok AND day_ok GROUP BY group_key
    UNION ALL SELECT 'date',day,count(*) FROM checked WHERE owner_ok AND species_ok AND group_ok AND day IS NOT NULL GROUP BY day`
  const [rows, totals] = await Promise.all([
    db.prepare(list).bind(...args,limit,page.offset).all<Row>(),
    db.prepare(stats).bind(...args).all<{field:keyof CatchPage['counts']|'date'|'total'; value:string|null; n:number}>()
  ])
  const counts: CatchPage['counts'] = {owner_id:{},preset_species_id:{},group_id:{}}
  const result: CatchPage = {items:rows.results.map(row=>present(row,offset)),total:0,next_offset:page.offset+rows.results.length,
    has_more:false,counts,dates:[],last_owner_id:null}
  for (const {field,value,n} of totals.results) {
    if (field === 'total') { result.total=n; result.last_owner_id=value }
    else if (value !== null && field === 'date') result.dates.push(value)
    else if (value !== null && field !== 'date') counts[field][value]=n
  }
  result.has_more = result.next_offset < result.total
  return json(result)
}
