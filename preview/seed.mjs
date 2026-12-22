import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
const db=new DatabaseSync(':memory:')
db.exec('PRAGMA foreign_keys=OFF')
for(const file of fs.readdirSync('migrations').filter(x=>x.endsWith('.sql')).sort())db.exec(fs.readFileSync('migrations/'+file,'utf8'))
const out='dist-preview'
fs.cpSync('preview/photos',out+'/photos',{recursive:true})
for(const name of fs.readdirSync('public').filter(x=>x.startsWith('greencamp')||x==='manifest.webmanifest'))fs.copyFileSync('public/'+name,out+'/'+name)
const sql=(s,...args)=>db.prepare(s).run(...args)
const routes=db.prepare('select id,name,track from trails order by sort_order').all()
const photos=fs.readdirSync('preview/photos').sort()
const date='2026-11-21T08:00:00.000Z'
for(const [i,p] of photos.entries()){
  sql("insert into media(id,object_key,filename,content_type,width,height,time) values(?,?,?,'image/jpeg',1120,840,?)",'pic'+i,'photos/'+p,p,date)
}
for(const [i,r] of routes.entries()){
  if(!r.track)continue
  const [x,y]=JSON.parse(r.track)[0]
  sql('insert into groups(id,name,date) values(?,?,?)','g'+i,r.name,'2026-11-21')
  sql("insert into markers(id,group_id,name,kind,color,lon,lat,created_at,visited) values(?,?,?,?,?,?,?,?,?)",'m'+i,'g'+i,r.name+' · 起点','hike','#2C5601',x,y,date,i===0?1:0)
  for(const [kind,label,color,offset] of [['parking','停车点','#258ad6',.004],['toilet','公共洗手间','#14b8a6',-.003]]){
    sql('insert into markers(id,group_id,name,kind,color,lon,lat,created_at) values(?,?,?,?,?,?,?,?)',kind+i,'g'+i,label+'（示例）',kind,color,x+offset,y+offset,date)
  }
  sql('insert into trail_markers values(?,?,0)',r.id,'m'+i)
}
for(const [i,[day,text,ids]] of [
  ['2026-11-21','天刚亮就出了帐篷。山谷里还是一片雾，山脊已经被太阳照亮了。',[1,0,3]],
  ['2026-10-18','湖边的两天一夜。带了手冲壶，早饭多坐了半小时。',[4,2]],
  ['2026-09-12','走进林子以后，脚下的落叶比说话声还响。',[0]],
  ['2026-08-29','搭好帐篷，等天黑。',[3]]
].entries()){
  const marker='m'+i%3
  sql('insert into memory_posts(id,marker_id,date,body,cover_media_id,created_at,liked) values(?,?,?,?,?,?,?)','post'+i,marker,day,text,'pic'+ids[0],day+'T08:00:00.000Z',i===0?1:0)
  ids.forEach((id,j)=>sql('insert into memory_post_media(post_id,media_id,position,marker_id) values(?,?,?,?)','post'+i,'pic'+id,j,marker))
  sql('insert into trail_posts values(?,?,?)',routes[i%3].id,'post'+i,i)
}
sql("update trails set unlocked_on='2026-11-21',hikers='小满、青禾' where id=?",routes[0].id)
sql("insert into techniques(id,name,rig_type,created_at) values('kit','周末轻装过夜','overnight',?)",date)
sql('insert into trail_lists values(?,?,0)',routes[0].id,'kit')
for(const [i,name] of ['小满','青禾','阿川','红色营地'].entries())sql('insert into equipment_owners(id,name) values(?,?)','owner'+i,name)
for(const [i,[name,type,price,owner]] of [
  ['轻量双人帐','shelter',899,3],['徒步背包 38 L','pack',580,0],['折叠登山杖','trekking',239,1],['充电头灯','lighting',135,2],['羽绒睡袋','sleep',680,0],['野营锅组','kitchen',159,3]
].entries()){
  sql('insert into equipment(id,title,equipment_type,owner_id,price_minor,created_at) values(?,?,?,?,?,?)','item'+i,name,type,'owner'+owner,price*100,date)
  sql('insert into rig_components(technique_id,slot,position,equipment_id) values(?,?,?,?)','kit',type,i,'item'+i)
  sql('insert into trail_equipment values(?,?,?)',routes[0].id,'item'+i,i)
}
sql("insert into media_links(id,media_id,equipment_id,role,position,created_at) values('tent-cover','pic4','item0','main',0,?)",date)
sql("insert into trail_media(trail_id,media_id,position) values(?,'pic1',0)",routes[0].id)
const issues=db.prepare('pragma foreign_key_check').all()
if(issues.length)throw Error(JSON.stringify(issues))
db.exec("VACUUM INTO 'dist-preview/sample.sqlite'")
// The complete preview can start even when the browser blocks database file requests.
const entry=out+'/index.html'
const sample=fs.readFileSync(out+'/sample.sqlite').toString('base64')
fs.writeFileSync(entry,fs.readFileSync(entry,'utf8').replace('</body>', '<script type="application/octet-stream" id="demo-db">'+sample+'</script></body>'))
console.log(routes.map(r=>r.name))
const terrainPage=out+'/preview/terrain.html'
const presets=db.prepare('select id,name,location,track,profile,distance_km,ascent_m from trails where track is not null and profile is not null order by sort_order').all().map(({profile,track,...row})=>{
  const {samples}=JSON.parse(profile)
  return {...row,track:JSON.parse(track),elevations:samples.map(p=>p[0]),speed:samples.map(p=>Number.isFinite(p[2])?p[2]*3.6:null)}
})
const html=fs.readFileSync(terrainPage,'utf8')
if(!html.includes('type="application/json">[]'))throw Error('找不到路线数据入口')
fs.writeFileSync(terrainPage,html.replace('type="application/json">[]',()=> 'type="application/json">'+JSON.stringify(presets).replaceAll('<','\\u003c')))
