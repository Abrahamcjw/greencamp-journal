import {test} from 'node:test'
import assert from 'node:assert/strict'
import {matchingMarkers,mapChoiceCounts,allMarkers,filterMarkers,members,markerKinds,groupPhoto} from '../../src/map/types.ts'

let calls=[],failure=0
const real=globalThis.fetch
globalThis.fetch=async(path,options)=>{
  const body=typeof options.body==='string'?JSON.parse(options.body):options.body
  calls.push({path,method:options.method,body,key:options.headers.get('X-Idempotency-Key'),csrf:options.headers.get('X-CSRF-Token')})
  if(failure){const status=failure;failure=0;if(status===-1)throw new Error('offline');return Response.json({error:{code:'TEST',message:'操作失败'}},{status})}
  if(path==='/auth/session')return Response.json({authenticated:true,csrf_token:'session'})
  if(path==='/map')return Response.json({...dataset,markers:[
    {...dataset.markers[0],visited:0,visited_override:0,visit_count:2,catch_count:3},
    {...dataset.markers[1],visited:1,visited_override:1,visit_count:0,catch_count:0}
  ]})
  if(path==='/media')return Response.json({id:'image'},{status:201})
  return Response.json({id:'saved',marker_id:'marker',group_id:'group',items:[]})
}
const {mapReads,mapWrites,uploadPhotos}=await import('../../src/map/api.ts')
const {api}=await import('../../src/api/client.ts')
globalThis.fetch=real

const marker=(id,group_id,kind,name)=>({id,group_id,kind,name,color:markerKinds[kind].color,lat:31.57,lon:120.3,thumbnail_media_id:null,removed_at:null})
const dataset={groups:[{id:'a',name:'太湖',marker_count:1},{id:'b',name:'蠡湖',marker_count:1}],markers:[marker('m1','a','fish','钓点'),marker('m2','b','parking','停车')],group_location_links:[{group_id:'a',marker_id:'m2'}]}
test('group filter includes reused locations without changing original ownership',()=>{
  assert.deepEqual(members(dataset,'a').map(m=>m.id),['m1','m2'])
  assert.deepEqual(filterMarkers(dataset,'a','parking','蠡湖').map(m=>m.id),['m2'])
  assert.deepEqual(filterMarkers(dataset,'all','fish','太湖').map(m=>m.id),['m1'])
  assert.equal(dataset.markers[1].group_id,'b')
  assert.equal(groupPhoto({id:'link',media_id:'media',lat:null,lon:null}).key,'link')
})
test('地图筛选按其余条件统计选项，跨组标点只在地图上显示一次',()=>{
  const data={...dataset,markers:[dataset.markers[0],{...dataset.markers[1],visited:false}]}
  const filters={group:'a',kind:'parking',visit:'unvisited'}
  assert.deepEqual(matchingMarkers(data,filters).map(m=>m.id),['m2'])
  assert.equal(matchingMarkers(data,allMarkers).length,2)
  assert.equal(matchingMarkers(data,{...filters,visit:'visited'}).length,0)
  assert.deepEqual({...mapChoiceCounts(data,filters,'group')},{a:1,b:1})
  assert.deepEqual({...mapChoiceCounts(data,{...filters,visit:'all'},'kind')},{fish:1,parking:1})
  assert.deepEqual({...mapChoiceCounts(data,{...filters,kind:'all'},'visit')},{visited:1,unvisited:1})
})
test('地图按接口的到访状态筛选和计数，手动标记优先于活动记录',async()=>{
  const data=await mapReads.map()
  assert.deepEqual(data.markers.map(m=>m.visited),[false,true])
  assert.deepEqual(matchingMarkers(data,{...allMarkers,visit:'unvisited'}).map(m=>m.id),['m1'])
  assert.deepEqual(matchingMarkers(data,{...allMarkers,visit:'visited'}).map(m=>m.id),['m2'])
  assert.deepEqual({...mapChoiceCounts(data,allMarkers,'visit')},{unvisited:1,visited:1})
  assert.equal(data.markers[0].catch_count,3)
  const writer=mapWrites()
  for(const visited of [1,0]){
    await writer.patchMarker('m1',{visited})
    assert.deepEqual(calls.at(-1).body,{visited})
  }
})
test('渔获详情与列表传入相同的设备时区偏移',async()=>{
  await mapReads.catchPost('record')
  assert.equal(calls.at(-1).path,'/catches/record?offset_minutes='+(-new Date().getTimezoneOffset()))
})
test('map and trip API use actual paths, payloads and the common CSRF client',async()=>{
  await api.request('/auth/session')
  calls=[]
  const w=mapWrites()
  const body={name:'钓点',kind:'fish',color:'#f39a32',lat:31.57,lon:120.3,group_id:'group',media_id:'image'}
  await mapReads.map();await mapReads.record('marker')
  await w.createMarker(body)
  await w.patchMarker('marker',{name:'改名',kind:'fish',color:'#f39a32',lat:30,lon:119})
  await w.deleteMarker('marker')
  await w.locations('group',['other'])
  await w.notes('marker','记录')
  await w.addPhotos('marker',['image'])
  await w.cover('marker','link');await w.removePhoto('marker','link')
  const catchBody={name:'鲈鱼',species_id:null,length_cm:null,weight_g:null,spot_id:'marker',note:'',media_ids:['image']}
  await w.saveCatch('marker',undefined,catchBody);await w.saveCatch('marker','catch',catchBody);await w.deleteCatch('catch')
  await w.catalog('species','鲈鱼');await w.catalog('techniques','慢收')
  await w.createEquipment('鱼竿','rod')
  await w.selectUsage('marker','equipment',['gear']);await w.selectUsage('marker','techniques',['tech'])
  await w.patchUsage('marker','equipment','usage',{name:'本次',note:'',photo_media_id:null})
  await w.deleteUsage('marker','techniques','usage')
  await w.deleteGroup('group')
  assert.deepEqual(calls.map(c=>c.method+' '+c.path),[
    'GET /map','GET /markers/marker/record','POST /markers','PATCH /markers/marker','DELETE /markers/marker','PUT /groups/group/locations',
    'PATCH /markers/marker/record','POST /markers/marker/media','PATCH /markers/marker/record','DELETE /markers/marker/media/link',
    'POST /markers/marker/catches','PATCH /catches/catch','DELETE /catches/catch','POST /species','POST /techniques','POST /equipment',
    'PUT /markers/marker/equipment','PUT /markers/marker/techniques','PATCH /markers/marker/equipment/usage','DELETE /markers/marker/techniques/usage','DELETE /groups/group'
  ])
  assert.deepEqual(calls[2].body,body)
  assert.deepEqual(calls[3].body,{name:'改名',kind:'fish',color:'#f39a32',lat:30,lon:119})
  assert.deepEqual(calls[8].body,{cover_media_link_id:'link'})
  assert.deepEqual(calls[5].body,{marker_ids:['other']})
  assert.deepEqual(calls[7].body,{media_ids:['image']})
  assert.deepEqual(calls[16].body,{equipment_ids:['gear']})
  assert.deepEqual(calls[17].body,{technique_ids:['tech']})
  for(const call of calls.slice(2)){assert.equal(call.csrf,'session');assert.ok(call.key)}
})
test('uncertain retry preserves request key; validation or conflict allows a new action',async()=>{
  calls=[]
  const w=mapWrites()
  failure=-1;await assert.rejects(w.notes('marker','a'),{code:'NETWORK_ERROR'})
  await w.notes('marker','a')
  assert.equal(calls[0].key,calls[1].key)
  failure=503;await assert.rejects(w.notes('marker','b'),{status:503})
  await w.notes('marker','b');assert.equal(calls[2].key,calls[3].key)
  failure=409;await assert.rejects(w.notes('marker','c'),{status:409})
  await w.notes('marker','c');assert.notEqual(calls[4].key,calls[5].key)
  failure=400;await assert.rejects(w.notes('marker','d'),{status:400})
  await w.notes('marker','edited');assert.notEqual(calls[6].key,calls[7].key)
})
test('successful photo uploads remain in the draft for the next reference save',async()=>{
  calls=[]
  let draft=[{key:'new',file:new File(['image'],'image.jpg',{type:'image/jpeg'}),requestKey:crypto.randomUUID(),metadata:{lat:31.57,lon:120.3}}]
  const ids=await uploadPhotos(draft,next=>draft=next)
  assert.deepEqual(ids,['image']);assert.equal(draft[0].media_id,'image')
  assert.deepEqual(await uploadPhotos(draft,next=>draft=next),ids)
  assert.equal(calls.length,1);assert.equal(calls[0].body.get('lat'),'31.57')
})

test('marker search matches semantic kind tags, typos and ranks exact matches first',async()=>{
  const {matchMarkerQuery,scoreMarkerQuery}=await import('../../shared/markers.ts')
  const spot={name:'卧槽！是老黑',kind:'fish'}
  for(const q of ['老黑','钓','钓鱼','钓点','掉点','附近钓点','野钓 路亚']){
    assert.equal(matchMarkerQuery(spot,undefined,q),true,`expected "${q}" to match fish spot`)
  }
  assert.equal(matchMarkerQuery(spot,undefined,'加油站'),false)
  assert.equal(matchMarkerQuery(spot,undefined,'随便什么不相关词'),false)
  assert.equal(matchMarkerQuery({name:'阿强面馆',kind:'restaurant'},undefined,'吃饭'),true)
  assert.equal(matchMarkerQuery({name:'特来电',kind:'charge'},undefined,'充电桩'),true)
  assert.ok(scoreMarkerQuery({name:'钓点',kind:'pin'},undefined,'钓点')>scoreMarkerQuery(spot,undefined,'钓点'))
})
