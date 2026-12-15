import { pagination } from '../pagination.ts'
import { id } from '../records/common.ts'
import { catchSource } from '../records/catch-query.ts'

// Apply the marker and the originating object before ranking, counting or
// paging. A legacy direct link associates an object with a marker only.
export function mapCatalogScope(params:URLSearchParams,kind:'equipment'|'rig') {
  const args:unknown[]=[]
  const scoped=['equipment_id','rig_id','preset_species_id'].some(key=>params.has(key))
  if(!scoped&&!params.has('marker_id'))return {sql:'',args}
  const {source,choice}=catchSource(params,args)
  source.push(choice('preset_species_id','c.preset_species_id'))
  const [key,usage,direct]=kind==='equipment'
    ? ['equipment_id','catch_equipment_usage','group_equipment']
    : ['technique_id','catch_rigs','group_techniques']
  const legacy=scoped?'':`UNION SELECT u.${key} FROM ${direct} u JOIN markers m ON m.id=u.marker_id
    WHERE m.removed_at IS NULL AND ${choice('marker_id','m.id')}`
  const trailLinks=scoped?'':'UNION SELECT g.'+(kind==='equipment'?'equipment_id':'list_id')+
    ' FROM '+(kind==='equipment'?'trail_gear':'trail_lists')+' g JOIN trail_markers l ON l.trail_id=g.trail_id JOIN markers m ON m.id=l.marker_id WHERE m.removed_at IS NULL AND '+choice('marker_id','m.id')
  const sql=`AND id IN (
    SELECT r.${key} FROM ${usage} r JOIN catches c ON c.id=r.catch_id
    LEFT JOIN markers m ON m.id=coalesce(c.marker_id,c.spot_id)
    WHERE ${source.join(' AND ')} ${legacy} ${trailLinks}
  )`
  return {sql,args}
}

export function choices(params:URLSearchParams, field:string) {
  return new Set(params.getAll(field).filter(v=>v!=='all').map(id))
}

export type SearchFields = {
  exact: string[]
  prefix: string[]
  details: string[]
}

function normalize(text:string) {
  return text.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu,' ')
}

// Evaluate the complete query before slicing. Only IDs on the requested page
// need full photo metadata, history, owner names or version information.
export function catalogPage<T extends {id:string}>(
  request:Request, rows:T[], filters:Record<string,Set<string>>,
  facets:(row:T)=>Record<string,string>, fields:(row:T)=>SearchFields,
  group?:(row:T)=>string
) {
  const {limit,offset}=pagination(request)
  const query=normalize(new URL(request.url).searchParams.get('q')??'')
  const words=query.split(' ')
  const categories=Object.keys(filters)
  const counts:Record<string,Record<string,number>>=Object.fromEntries(categories.map(k=>[k,Object.create(null)]))
  const ranked:T[][]=[[],[],[],[]]
  const suggestions = new Map<string,string>()
  for(const row of rows) {
    let rank=0
    let terms:string[]=[]
    if(query) {
      const {exact,prefix,details}=fields(row)
      const names=exact.map(normalize), direct=names.concat(prefix.map(normalize))
      if(names.includes(query))rank=0
      else if(words.every(w=>direct.some(s=>s.startsWith(w))))rank=1
      else if(words.every(w=>direct.some(s=>s.includes(w))))rank=2
      else {
        const all=direct.concat(details.map(normalize))
        if(!words.every(w=>all.some(s=>s.includes(w))))continue
        rank=3
      }
      terms=[...exact,...prefix,...details]
    }
    const values=facets(row)
    const failed=categories.filter(k=>filters[k].size&&!filters[k].has(values[k]))
    // Counts apply all conditions except the option's own category.
    for(const key of categories) {
      if(failed.length && (failed.length>1 || failed[0]!==key))continue
      const value=values[key]
      counts[key][value]=(counts[key][value]??0)+1
    }
    if(failed.length)continue
    ranked[rank].push(row)
    for(const term of terms) {
      if(suggestions.size>=8)break
      const suggestion=normalize(term)
      if(suggestion!==query&&words.every(w=>suggestion.includes(w)))suggestions.set(suggestion,term)
    }
  }
  let matches=ranked.flat()
  if(group) {
    const families=new Map<string,T>()
    for(const row of matches) {
      const family=group(row)
      if(!families.has(family)||row.id===family)families.set(family,row)
    }
    matches=[...families.values()]
  }
  const items=matches.slice(offset,offset+limit)
  const next_offset=offset+items.length
  return {items,matches,info:{counts,total:matches.length,has_more:next_offset<matches.length,next_offset,suggestions:[...suggestions.values()]}}
}
