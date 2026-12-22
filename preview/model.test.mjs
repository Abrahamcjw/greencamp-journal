import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {metrics,newOuting,settlement,assignArea} from '../src/preview/model.ts'
import fs from 'node:fs'
test('full preset profiles match the three specified grades',()=>{
  const db=new DatabaseSync(':memory:')
  for(const f of fs.readdirSync('migrations').filter(f=>f.endsWith('.sql')).sort())db.exec(fs.readFileSync('migrations/'+f,'utf8'))
  const rows=db.prepare('select * from trails').all()
  assert.equal(rows.length,3)
  for(const t of rows)assert.equal(metrics(JSON.parse(t.track),JSON.parse(t.profile).samples.map(a=>a[0]),t).difficulty,4,t.name)
})
test('reuses the area of the start coordinate',()=>{
  const s={areas:[]},line=[[119,30],[119.01,30.01]]
  const area=assignArea(s,line)
  assert.equal(assignArea(s,line),area)
  assert.equal(s.areas.length,1)
})
test('shared fuel excludes driver and preserves confirmed transfers after a change',()=>{
  const o=newOuting('临安','杭州')
  o.members=['a','b','c'];o.drivers=['a'];o.settler='c'
  o.expenses=[{payer:'a',scope:'passengers',cents:12000}]
  const x=settlement(o)
  assert.deepEqual(x.due,{b:6000,c:6000})
  o.paid[x.transfers[0].id]=12000
  o.expenses[0].cents=15000
  const t=settlement(o).transfers[0]
  assert.equal(t.cents,15000)
  assert.equal(o.paid[t.id],12000)
})

test('one product per card, independent prices, scoped counts and existing data',async()=>{
  const {installStock,browseStock,holdings}=await import('./stock.js')
  const db=new DatabaseSync(':memory:')
  for(const f of fs.readdirSync('migrations').filter(f=>f.endsWith('.sql')).sort())db.exec(fs.readFileSync('migrations/'+f,'utf8'))
  for(const [i,name] of ['小满','青禾','阿川','红色营地'].entries())db.prepare('insert into equipment_owners(id,name) values(?,?)').run('owner'+i,name)
  db.exec("insert into equipment(id,title,equipment_type,owner_id,price_minor) values('item0','我的帐篷','shelter','owner0',22000)")
  const adapter={run:(sql,args=[])=>db.prepare(sql).run(...args),exec:sql=>db.prepare(sql).all()}
  const prepare=sql=>({bind:(...values)=>({all:()=>({results:db.prepare(sql).all(...values)})})})
  installStock(adapter)
  assert.equal(holdings(prepare,'item0')[0].price,22000)
  const list=params=>browseStock(new Request('https://example.test/equipment/dex?'+params),prepare).json()
  const all=await list('q=MH500')
  assert.equal(all.total,1)
  assert.equal(all.items[0].stock.reduce((n,s)=>n+s.qty,0),10)
  assert.equal(all.counts.owner_id.owner0,1)
  const pair=await list('owner_id=owner0&owner_id=owner1&q=MH500')
  assert.equal(pair.total,1)
  assert.deepEqual(pair.items[0].stock.filter(s=>s.spec==='25L').map(s=>s.price),[37200,35900])
  assert.equal((await list('q=TL-02&owner_id=owner0')).total,0)
  assert.equal((await list('q=TL-02&owner_id=owner2')).total,1)
  db.close()
})


test('terrain vector index preserves endpoints and continuous coverage across cells at overview and close zoom',async()=>{
  const {terrainRoute}=await import('../src/preview/terrainRoute.ts')
  const route=terrainRoute([{x:-3100,z:0},{x:-3100,z:0},{x:3100,z:0}],6400,6400)
  for(const scale of [12,.4]){
    route.update(scale)
    const data=route.uniforms.routeSegments.value.image.data
    for(let col=1;col<=62;col++){
      const cell=4*(32*64+col)
      const start=data[cell],end=start+data[cell+1]
      const x=(col-32)*100
      let covered=false
      for(let j=start;j<end;j++){
        const [a,z,b,w]=data.slice(j*4,j*4+4)
        assert.ok(a>=-3100&&b<=3100&&b>a&&z===0&&w===0)
        if(a<=x&&b>=x+100)covered=true
      }
      assert.ok(covered)
    }
  }
  route.dispose()
})
