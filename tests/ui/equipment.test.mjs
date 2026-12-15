import test from 'node:test'
import assert from 'node:assert/strict'
import {makeDraft,changeType,equipmentBody,priceMinor,filterEquipment,relationRows,selectSlot,loadoutBody} from '../../src/equipment/model.ts'
import {createEquipmentWriter,equipmentReads,equipmentWrites} from '../../src/equipment/api.ts'
import {ApiError,createApi} from '../../src/api/client.ts'
const rod={id:'r',title:'Zodias',brand:'Shimano',model:'166M',equipment_type:'rod',owner_id:'a',status:'active',removed_at:null}
const reel={...rod,id:'s',equipment_type:'reel',owner_id:null}
test('equipment draft uses shared parameters, resets category and validates custom fields',()=>{
  const d=makeDraft('rod');d.brand=' Shimano ';d.model='166M';d.parameters={length_m:1.98};d.price='0.29'
  assert.equal(equipmentBody(d).title,'Shimano 166M');assert.equal(equipmentBody(d).price_minor,29)
  d.parameters.length_m=1.981;assert.throws(()=>equipmentBody(d))
  changeType(d,'reel');assert.deepEqual(d.parameters,{})
  d.custom_parameters=[{label:'x',value:''}];assert.throws(()=>equipmentBody(d))
})
test('price is nonnegative integer cents and empty is null',()=>{
  assert.equal(priceMinor(''),null);assert.equal(priceMinor('12.3'),1230)
  for(const v of ['-1','1.001','1e2'])assert.throws(()=>priceMinor(v))
})
test('equipment filters intersect owner category status and keyword, omit removed',()=>{
  assert.deepEqual(filterEquipment([rod,reel,{...rod,id:'x',removed_at:'now'}],'rod','a','shim','active'),[rod])
  assert.deepEqual(filterEquipment([rod,reel],'all','unassigned',''),[reel])
})
test('relations deduplicate by record kind and id, sort descending',()=>{
  const r={id:'1',date:'2025-01-01'}
  assert.deepEqual(relationRows([r,r],[{id:'1',date:'2026-01-01'}]).map(x=>x.kind),['catches','trips'])
})
test('loadout selection is one per slot and validates current equipment',()=>{
  const selected=selectSlot({rod:'old'},'rod','r',true)
  assert.deepEqual(loadoutBody(' combo ','',selected,[rod]).items,{rod:'r'})
  assert.throws(()=>loadoutBody('combo','',{reel:'r'},[rod]))
  assert.throws(()=>loadoutBody('combo','',selected,[{...rod,removed_at:'now'}]))
  assert.deepEqual(selectSlot(selected,'rod','r',false),{rod:null})
})
test('reads and writes use stage 07 and 08 routes and media payload',async()=>{
  const calls=[];const client={request:async(path,options)=>{calls.push([path,options]);return {items:[],id:'r'}}}
  const read=equipmentReads(client),write=equipmentWrites(createEquipmentWriter(client))
  await read.list();await read.detail('r');await read.owners();await read.loadouts();await read.loadout('l')
  const d=makeDraft('rod');d.title='Rod'
  await write.save(undefined,d,[{key:'p',media_id:'p'}])
  assert.equal(calls[5][0],'/equipment');assert.deepEqual(calls[5][1].body.media,[{media_id:'p',role:'main',caption:''}])
  await write.loadout('l',{title:'x',notes:'',items:{rod:'r'}})
  await write.link('l','trips','g')
  assert.equal(calls[6][0],'/loadouts/l/versions');assert.equal(calls[7][0],'/loadouts/l/trips/g')
})
test('uncertain writes reuse request key, 4xx starts new request',async()=>{
  const keys=[];let status=503
  const write=createEquipmentWriter({request:async(path,o)=>{keys.push(o.requestKey);throw new ApiError(status,'test','test')}})
  await assert.rejects(write('/equipment','POST',{title:'x'}))
  status=400;await assert.rejects(write('/equipment','POST',{title:'x'}))
  await assert.rejects(write('/equipment','POST',{title:'x'}))
  assert.equal(keys[0],keys[1]);assert.notEqual(keys[1],keys[2])
})

test('equipment mutations use shared client CSRF, original key and exact routes',async()=>{
  const calls=[];let failure=0
  const client=createApi(async(path,options)=>{
    calls.push({path,method:options.method,key:options.headers.get('X-Idempotency-Key'),csrf:options.headers.get('X-CSRF-Token'),body:typeof options.body==='string'?JSON.parse(options.body):undefined})
    if(path==='/auth/session')return Response.json({authenticated:true,csrf_token:'test'})
    if(failure){const status=failure;failure=0;return Response.json({error:{message:'重试'}},{status})}
    return Response.json({id:'r',version_id:'v'})
  })
  await client.request('/auth/session');const w=equipmentWrites(createEquipmentWriter(client))
  await w.owner(undefined,' A ');await w.owner('a','B')
  await w.event('r','maintenance','2026-01-01','note')
  failure=503;await assert.rejects(w.remove('r'),{status:503});await w.remove('r')
  await w.media('r',[{key:'b',media_id:'b',role:'main'}]);await w.removeLoadout('l');await w.link('l','catches','c')
  assert.deepEqual(calls.slice(1).map(x=>x.method+' '+x.path),['POST /equipment/owners','PATCH /equipment/owners/a','POST /equipment/r/events','DELETE /equipment/r','DELETE /equipment/r','PATCH /equipment/r','DELETE /loadouts/l','PUT /loadouts/l/catches/c'])
  assert.equal(calls[4].key,calls[5].key);assert.equal(calls[1].body.name,'A')
  assert.ok(calls.slice(1).every(x=>x.csrf==='test'&&x.key))
})
