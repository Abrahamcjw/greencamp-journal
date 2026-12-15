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
