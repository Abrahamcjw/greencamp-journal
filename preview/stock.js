import { catalogPage, choices, mapCatalogScope } from '../server/equipment/catalog.ts'
import { equipmentTerms, publicRow } from '../server/equipment/service.ts'
import { equipmentCover } from '../server/media-links.ts'

// Existing previews may already contain user-created products and trips.
export function installStock(db) {
  db.run(`CREATE TABLE IF NOT EXISTS preview_stock (
    product TEXT NOT NULL REFERENCES equipment(id), spec TEXT NOT NULL,
    owner TEXT NOT NULL, qty INTEGER NOT NULL CHECK(qty>0), price INTEGER CHECK(price>=0),
    PRIMARY KEY(product,spec,owner)
  ) STRICT`)
  db.run(`INSERT OR IGNORE INTO equipment(id,title,brand,model,equipment_type,owner_id,price_minor,notes,created_at)
    SELECT 'demo-mh500','山地徒步背包','迪卡侬','MH500','pack',id,37200,'按容量选规格。个人装备和红色营地样品分别登记。','2026-11-21T08:00:00.000Z'
    FROM equipment_owners WHERE id='owner0'`)
  db.run(`INSERT OR IGNORE INTO equipment(id,title,equipment_type,owner_id,price_minor,created_at)
    SELECT 'demo-lamp','便携营地灯','lighting',id,13900,'2026-11-21T08:00:00.000Z'
    FROM equipment_owners WHERE id='owner2'`)
  const samples=[
    ['demo-lamp','TL-01','owner2',1,13900],['demo-lamp','TL-01','owner0',2,12900],
    ['demo-lamp','TL-02','owner3',4,18900],['demo-lamp','TL-02','owner2',1,19900],
    ['demo-mh500','25L','owner0',1,37200],['demo-mh500','25L','owner1',2,35900],
    ['demo-mh500','35L','owner0',2,43900],['demo-mh500','35L','owner2',1,42900],
    ['demo-mh500','50L','owner1',1,59900],['demo-mh500','50L','owner3',3,54900],
    ['item0','双人款','owner3',2,89900],['item0','双人款','owner0',1,85900],
    ['item0','三人款','owner1',1,109900],['item0','三人款','owner3',1,99900]
  ]
  const tent=db.exec("SELECT id FROM equipment WHERE id='item0' AND title='轻量双人帐' AND owner_id='owner3' AND price_minor=89900")
  for(const row of samples){
    if(row[0]==='item0'&&!tent.length)continue
    db.run(`INSERT OR IGNORE INTO preview_stock
    SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM equipment WHERE id=? AND removed_at IS NULL)
      AND EXISTS(SELECT 1 FROM equipment_owners WHERE id=?)`,[...row,row[0],row[2]])
  }
}

export function holdings(prepare,id) {
  return prepare(`SELECT s.spec,s.owner,s.qty,s.price,coalesce(o.name,'佚名') name
    FROM (SELECT spec,owner,qty,price,rowid pos FROM preview_stock WHERE product=?
      UNION ALL SELECT coalesce(nullif(variant_name,''),'标准款'),coalesce(owner_id,'unassigned'),1,price_minor,0
      FROM equipment WHERE id=? AND NOT EXISTS(SELECT 1 FROM preview_stock WHERE product=?)) s
    LEFT JOIN equipment_owners o ON o.id=s.owner ORDER BY s.pos`).bind(id,id,id).all().results
}

export function browseStock(req,prepare) {
  const q=new URL(req.url).searchParams
  const scope=mapCatalogScope(q,'equipment')
  const rows=prepare(`SELECT e.*, ${equipmentCover('e.id')} main_media_id FROM equipment e
    WHERE removed_at IS NULL ${scope.sql} ORDER BY id='demo-mh500' DESC,id='demo-lamp' DESC,id='item0' DESC,title,id`).bind(...scope.args).all().results
  const selected=choices(q,'owner_id')
  const filters={equipment_type:choices(q,'equipment_type'),status:choices(q,'status')}
  const facets=r=>({equipment_type:r.equipment_type,status:r.status})
  const terms=r=>{const t=equipmentTerms(r);t.details.push(...r.stock.flatMap(s=>[s.spec,s.name]));return t}
  const all=rows.map(r=>({...r,stock:holdings(prepare,r.id)}))
  const counts={}
  for(const r of catalogPage(req,all,filters,facets,terms).matches){
    for(const id of new Set(r.stock.map(s=>s.owner)))counts[id]=(counts[id]??0)+1
  }
  const visible=selected.size?all.map(r=>({...r,stock:r.stock.filter(s=>selected.has(s.owner))})).filter(r=>r.stock.length):all
  const {items,info}=catalogPage(req,visible,filters,facets,terms)
  return Response.json({...info,counts:{...info.counts,owner_id:counts},items:items.map(r=>({...publicRow(r),owner_name:r.stock[0].name}))})
}

export async function saveStock(req,DB) {
  const {id,spec,rows}=await req.json()
  const current=holdings(DB.prepare,id)
  const owners=new Set(DB.prepare('SELECT id FROM equipment_owners').all().results.map(r=>r.id))
  owners.add('unassigned')
  if(!spec.trim()||spec.length>80||!rows.length||rows.some(r=>!owners.has(r.owner)||
    !Number.isSafeInteger(r.qty)||r.qty<1||r.price!==null&&(!Number.isSafeInteger(r.price)||r.price<0)))
    return Response.json({error:{message:'请检查规格、角色、数量和价格'}},{status:400})
  const specs=new Set([...current.map(r=>r.spec),spec])
  const next=[...specs].flatMap(v=>v===spec?rows.map(r=>({...r,spec})):current.filter(r=>r.spec===v))
  await DB.batch([
    DB.prepare('DELETE FROM preview_stock WHERE product=?').bind(id),
    ...next.map(r=>DB.prepare('INSERT INTO preview_stock VALUES(?,?,?,?,?)').bind(id,r.spec,r.owner,r.qty,r.price)),
    DB.prepare('UPDATE equipment SET owner_id=?,price_minor=? WHERE id=?').bind(next[0].owner==='unassigned'?null:next[0].owner,next[0].price,id)
  ])
  return Response.json(holdings(DB.prepare,id))
}
