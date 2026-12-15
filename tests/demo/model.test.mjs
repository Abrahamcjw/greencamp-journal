import {test} from 'node:test'
import assert from 'node:assert/strict'
import {seed,newOuting,assignArea,completedRoles,routeHistory,settlement,metrics} from '../../src/demo/model.ts'
test('route source and AOI are independent; new area is pending',()=>{
  const s=seed(),n=s.areas.length
  assert.equal(assignArea(s,s.routes[0].track).id,s.routes[0].area)
  assert.equal(s.areas.length,n)
  const a=assignArea(s,[[100,25],[100.01,25.02]])
  assert.equal(a.pending,true);assert.equal(s.areas.length,n+1)
  assert.equal(assignArea(s,[[100,25],[100.02,25.01]]).id,a.id)
})
test('a new outing and its route plan do not unlock anything',()=>{
  const s=seed(),o=newOuting('test','test')
  const before=completedRoles(s,'daleishan');o.routes=['daleishan'];o.members=['a'];s.outings.push(o)
  assert.deepEqual(completedRoles(s,'daleishan'),before)
  o.completed.daleishan=['a'];assert.deepEqual(completedRoles(s,'daleishan'),['a'])
  assert.equal(routeHistory(s,'daleishan').length,1)
})
test('all passengers share oil; driver remains in ordinary split',()=>{
  const s=seed(),o=s.outings[0],r=settlement(o)
  assert.equal(r.total,30000);assert.equal(r.due.a,6000)
  assert.equal(r.due.b,12000);assert.equal(r.due.c,12000)
  assert.equal(r.unallocated,0);assert.equal(r.transfers.reduce((n,t)=>n+t.cents,0),48000)
  o.cars=[{driver:'a',members:['b'],pickup:''}]
  assert.deepEqual(settlement(o).due,r.due)
})
test('empty expense scope stays unallocated; totals are not fabricated',()=>{
  const o=newOuting('test','test');o.members=['a'];o.drivers=['a'];o.expenses=[{id:'1',name:'油费',payer:'a',scope:'passengers',cents:101}]
  assert.equal(settlement(o).unallocated,101)
})
test('metrics return a distance and a bounded grade with elevation',()=>{
  const r=metrics([[119,30],[119.005,30.005],[119.01,30.01]],[100,140,150])
  assert.ok(r.distance>0);assert.equal(r.ascent,50);assert.ok(r.difficulty>=1&&r.difficulty<=5)
})
