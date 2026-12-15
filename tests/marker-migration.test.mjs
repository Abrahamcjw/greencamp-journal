import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync,readdirSync } from 'node:fs'

test('upgrade preserves usage photos, duplicate photo links, group covers and empty-group history',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const dir=new URL('../migrations/',import.meta.url)
  const scripts=readdirSync(dir).filter(n=>n.endsWith('.sql')).sort()
  const run=name=>db.exec(readFileSync(new URL(name,dir),'utf8'))
  db.exec('PRAGMA foreign_keys=ON')
  scripts.filter(n=>n<'0005').forEach(run)
  db.exec(`
    INSERT INTO groups(id,name,date,notes) VALUES('g','group','2026','notes'),('empty','empty','2026','keep');
    INSERT INTO markers(id,group_id,name,kind,color,lat,lon) VALUES('b','g','B','fish','#abcdef',1,2),('a','g','A','fish','#abcdef',3,4);
    INSERT INTO equipment(id,title,equipment_type) VALUES('e','rod','rod');
    INSERT INTO techniques(id,name) VALUES('t','tech');
    INSERT INTO group_equipment VALUES('ge','g','e','rod','old equipment');
    INSERT INTO group_techniques VALUES('gt','g','t','tech','old technique');
    INSERT INTO catches(id,group_id,name) VALUES('c','g','fish'),('x','empty','fish');
    INSERT INTO media(id,object_key,content_type) VALUES('p','object','image/png'),('q','object2','image/png');
    INSERT INTO media_links(id,media_id,group_equipment_id,position) VALUES('le','p','ge',3);
    INSERT INTO media_links(id,media_id,group_technique_id,position) VALUES('lt','q','gt',5);
    INSERT INTO media_links(id,media_id,group_id,marker_id,position) VALUES('cover','q','g','b',0),('explicit','p','g','a',1),('legacy','p','g',NULL,2);
  `)
  const rows=sql=>db.prepare(sql).all().map(r=>({...r}))
  const photos=()=>rows('SELECT * FROM media_links WHERE group_equipment_id IS NOT NULL OR group_technique_id IS NOT NULL ORDER BY id')
  const before=photos(),files=rows('SELECT * FROM media ORDER BY id')
  db.exec('BEGIN');run('0005_marker_records.sql');db.exec('COMMIT')
  assert.deepEqual(photos(),before);assert.deepEqual(rows('SELECT * FROM media ORDER BY id'),files)
  assert.deepEqual(rows('PRAGMA foreign_key_check'),[]);assert.deepEqual(rows('SELECT * FROM media_cleanup'),[])
  for(const table of ['group_equipment','group_techniques','catches'])assert.equal(db.prepare('SELECT marker_id FROM '+table+" WHERE group_id='g'").get().marker_id,'a')
  assert.equal(db.prepare("SELECT marker_id FROM catches WHERE id='x'").get().marker_id,null)
  assert.deepEqual(rows('SELECT id,notes,cover_media_link_id FROM markers ORDER BY id'),[{id:'a',notes:'notes',cover_media_link_id:'cover'},{id:'b',notes:'',cover_media_link_id:null}])
  assert.deepEqual(rows("SELECT id FROM media_links WHERE marker_id='a' ORDER BY id"),[{id:'explicit'},{id:'legacy'}])
})
