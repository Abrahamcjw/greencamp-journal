import { listTrails, trailChoices, writeTrail } from './records/trails.ts'
import type { Env } from './env.ts'
import { AppError, errorResponse, json } from './errors.ts'
import { login, logout, requireCsrf, renewSession, sessionOf } from './auth.ts'
import { uploadMedia, readMedia, listMedia, mediaSelection } from './media.ts'
import { addMediaLinks, editMediaLink, removeMediaLink } from './media-links.ts'
import { drainMediaCleanup } from './media-cleanup.ts'
import { pruneReceipts } from './idempotency.ts'
import { readMap, createMarker, patchMarker, deleteMarker, createGroup, patchGroup, deleteGroup, putLocations } from './map.ts'
import { geocodePlaces, nearbyAmenities } from './geocode.ts'

import { listTrips, readTrip, patchTrip, listCatalog, createCatalog } from './records/trips.ts'
import { listCatches, readCatch } from './records/catch-query.ts'
import { writeCatch, deleteCatch } from './records/catches.ts'
import { putUsage, patchUsage, deleteUsage } from './records/usage.ts'
import { previous,writeKey } from './records/common.ts'
import { markerGroup,readMarkerRecord,patchMarkerRecord } from './records/marker.ts'
import { listTimeline, globalSearch, readSummary } from './records/global.ts'
import { nearbyPhotoPlaces, listMemoryPosts, readMemoryPost, writeMemoryPost, deleteMemoryPost } from './records/memory-posts.ts'
import { listRigs, readRig, createRig, patchRig, deleteRig } from './records/rigs.ts'

import { createEquipment, patchEquipment, deleteEquipment, createEvent, listOwners, saveOwner, deleteOwner, dex, detail } from './equipment/service.ts'

import { loadoutDex, loadoutDetail, saveLoadout, deleteLoadout, linkLoadout } from './equipment/loadouts.ts'

export async function handle(request: Request, env: Env): Promise<Response> {
  try {
    const path = new URL(request.url).pathname
    const method = request.method
    if (path === '/map/geocode' && method === 'GET' && env.PUBLIC_READ_ACCESS === 'true') return await geocodePlaces(request, env)
    if (path === '/map/nearby' && method === 'GET' && env.PUBLIC_READ_ACCESS === 'true') return await nearbyAmenities(request, env)
    const db = env.DB.withSession('first-primary')
    if (path === '/auth/login' && method === 'POST') return await login(request, env, db)
    const session = await sessionOf(request, db)
    if (path === '/auth/session' && method === 'GET') return session ? await renewSession(request, db, session) : json(env.PUBLIC_READ_ACCESS === 'true' ? { authenticated: false, public_read: true } : { authenticated: false })
    if (!session && !(env.PUBLIC_READ_ACCESS === 'true' && ['GET', 'HEAD', 'OPTIONS'].includes(method))) throw new AppError(401, 'AUTH_REQUIRED', '请先登录')
    if (path === '/auth/logout' && method === 'POST') {
      if (!session) throw new AppError(401, 'AUTH_REQUIRED', '请先登录')
      return await logout(request, db, session)
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      if (!session) throw new AppError(401, 'AUTH_REQUIRED', '请先登录')
      requireCsrf(request, session)
    }
    if (path === '/trails/options' && method === 'GET') return await trailChoices(request,db)
    if (path === '/trails' && method === 'GET') return await listTrails(request,db)
    const trail = /^\/trails\/([^/]+)$/.exec(path)
    if (trail && method === 'PATCH') return await writeTrail(request,env,db,trail[1])
    if (path === '/map' && method === 'GET') return await readMap(db)
    if (path === '/map/geocode' && method === 'GET') return await geocodePlaces(request, env)
    if (path === '/map/nearby' && method === 'GET') return await nearbyAmenities(request, env)
    if (path === '/markers' && method === 'POST') return await createMarker(request, db)
    const record = /^\/markers\/([^/]+)\/record$/.exec(path)
    if(record&&method==='GET')return await readMarkerRecord(db,record[1])
    if(record&&method==='PATCH')return await patchMarkerRecord(request,env,db,record[1])
    const markerMedia = /^\/markers\/([^/]+)\/media(?:\/([^/]+))?$/.exec(path)
    if(markerMedia){
      const group=await markerGroup(db,markerMedia[1]),link=markerMedia[2]
      if(!link&&method==='POST')return await addMediaLinks(request,db,'group',group,markerMedia[1])
      if(link&&method==='DELETE')return await removeMediaLink(request,env,db,'marker',markerMedia[1],link)
    }
    const markerCatch = /^\/markers\/([^/]+)\/catches$/.exec(path)
    if(markerCatch&&method==='POST')return await writeCatch(request,env,db,undefined,{marker:markerCatch[1]})
    const markerUsage = /^\/markers\/([^/]+)\/(equipment|techniques)(?:\/([^/]+))?$/.exec(path)
    if(markerUsage){
      const group=await markerGroup(db,markerUsage[1]),kind=markerUsage[2]==='equipment'?'equipment':'techniques'
      if(!markerUsage[3]&&method==='PUT')return await putUsage(request,env,db,kind,group,markerUsage[1])
      if(markerUsage[3]){
        if(method==='DELETE'){
          const saved=await previous(env,db,await writeKey(request))
          if(saved)return saved
        }
        const table=kind==='equipment'?'group_equipment':'group_techniques'
        const usageRow=await db.prepare('SELECT group_id FROM '+table+' WHERE id=? AND marker_id=?').bind(markerUsage[3],markerUsage[1]).first<{group_id:string}>()
        if(!usageRow)throw new AppError(404,'NOT_FOUND','关联不存在')
        if(method==='PATCH')return await patchUsage(request,env,db,kind,usageRow.group_id,markerUsage[3])
        if(method==='DELETE')return await deleteUsage(request,env,db,kind,usageRow.group_id,markerUsage[3])
      }
    }
    const marker = /^\/markers\/([^/]+)$/.exec(path)
    if (marker && method === 'PATCH') return await patchMarker(request, db, marker[1])
    if (marker && method === 'DELETE') return await deleteMarker(request, db, marker[1])
    if (path === '/groups' && method === 'POST') return await createGroup(request, db)
    const group = /^\/groups\/([^/]+)$/.exec(path)
    if (group && method === 'PATCH') return await patchGroup(request, db, group[1])
    if (group && method === 'DELETE') return await deleteGroup(request, db, group[1])
    const locations = /^\/groups\/([^/]+)\/locations$/.exec(path)
    if (locations && method === 'PUT') return await putLocations(request, db, locations[1])
    if (path === '/media' && method === 'GET') return await listMedia(request, db)
    if (path === '/media/selection' && method === 'POST') return await mediaSelection(request, db)
    if (path === '/media' && method === 'POST') return await uploadMedia(request, env, db)
    const media = /^\/media\/([^/]+)$/.exec(path)
    if (media && method === 'GET') return await readMedia(request, env, db, media[1])
    const links = /^\/(trips|equipment)\/([^/]+)\/media(?:\/([^/]+))?$/.exec(path)
    if (links) {
      const owner = links[1] === 'trips' ? 'group' : 'equipment', id = links[2], link = links[3]
      if (!link && method === 'POST') return await addMediaLinks(request, db, owner, id)
      if (link && method === 'PATCH') return await editMediaLink(request, db, owner, id, link)
      if (link && method === 'DELETE') return await removeMediaLink(request, env, db, owner, id, link)
    }
    if (path === '/trips' && method === 'GET') return await listTrips(db, request)
    const trip = /^\/trips\/([^/]+)$/.exec(path)
    if (trip && method === 'GET') return await readTrip(db, trip[1])
    if (trip && method === 'PATCH') return await patchTrip(request, env, db, trip[1])
    if (path === '/summary' && method === 'GET') return await readSummary(db)
    if (path === '/catches' && method === 'GET') return await listCatches(request, db)
    if (path === '/catches' && method === 'POST') return await writeCatch(request, env, db)
    if (path === '/records/timeline' && method === 'GET') return await listTimeline(request, db)
    if (path === '/records/photo-places' && method === 'GET') return await nearbyPhotoPlaces(request, db)
    if (path === '/records/posts' && method === 'GET') return await listMemoryPosts(request, db)
    if (path === '/records/posts' && method === 'POST') return await writeMemoryPost(request, env, db)
    const post = /^\/records\/posts\/([^/]+)$/.exec(path)
    if (post && method === 'GET') return await readMemoryPost(db, post[1])
    if (post && method === 'PATCH') return await writeMemoryPost(request, env, db, post[1])
    if (post && method === 'DELETE') return await deleteMemoryPost(request, env, db, post[1])
    if (path === '/search' && method === 'GET') return await globalSearch(request, db)
    if (path === '/rigs' && method === 'GET') return await listRigs(db, request)
    if (path === '/rigs' && method === 'POST') return await createRig(request, env, db)
    const rig = /^\/rigs\/([^/]+)$/.exec(path)
    if (rig && method === 'GET') return await readRig(db, rig[1])
    if (rig && method === 'PATCH') return await patchRig(request, env, db, rig[1])
    if (rig && method === 'DELETE') return await deleteRig(request, env, db, rig[1])
    const tripCatches = /^\/trips\/([^/]+)\/catches$/.exec(path)
    if (tripCatches && method === 'POST') return await writeCatch(request, env, db, undefined, {group:tripCatches[1]})
    const catchItem = /^\/catches\/([^/]+)$/.exec(path)
    if (catchItem && method === 'GET') return await readCatch(db, catchItem[1], request)
    if (catchItem && method === 'PATCH') return await writeCatch(request, env, db, catchItem[1])
    if (catchItem && method === 'DELETE') return await deleteCatch(request, env, db, catchItem[1])
    const usage = /^\/trips\/([^/]+)\/(equipment|techniques)(?:\/([^/]+))?$/.exec(path)
    if (usage) {
      const kind = usage[2] === 'equipment' ? 'equipment' : 'techniques'
      if (!usage[3] && method === 'PUT') return await putUsage(request, env, db, kind, usage[1])
      if (usage[3] && method === 'PATCH') return await patchUsage(request, env, db, kind, usage[1], usage[3])
      if (usage[3] && method === 'DELETE') return await deleteUsage(request, env, db, kind, usage[1], usage[3])
    }
    const catalog = path === '/species' ? 'species' : path === '/techniques' ? 'techniques' : null
    if (catalog && method === 'GET') return await listCatalog(db, catalog, request)
    if (catalog && method === 'POST') return await createCatalog(request, env, db, catalog)
    if (path === '/equipment/dex' && method === 'GET') return await dex(request, db)
    if (path === '/equipment/owners' && method === 'GET') return await listOwners(db)
    if (path === '/equipment/owners' && method === 'POST') return await saveOwner(request, env, db)
    const owner = /^\/equipment\/owners\/([^/]+)$/.exec(path)
    if (owner && method === 'DELETE') return await deleteOwner(request, env, db, owner[1])
    if (owner && method === 'PATCH') return await saveOwner(request, env, db, owner[1])
    if (path === '/equipment' && method === 'POST') return await createEquipment(request, env, db)
    const event = /^\/equipment\/([^/]+)\/events$/.exec(path)
    if (event && method === 'POST') return await createEvent(request, env, db, event[1])
    const item = /^\/equipment\/([^/]+)$/.exec(path)
    if (item && !['dex','owners'].includes(item[1])) {
      if (method === 'GET') return await detail(db, item[1])
      if (method === 'PATCH') return await patchEquipment(request, env, db, item[1])
      if (method === 'DELETE') return await deleteEquipment(request, env, db, item[1])
    }
    if (path === '/loadouts/dex' && method === 'GET') return await loadoutDex(db, request)
    if (path === '/loadouts' && method === 'POST') return await saveLoadout(request, env, db)
    const version = /^\/loadouts\/([^/]+)\/versions$/.exec(path)
    if (version && method === 'POST') return await saveLoadout(request, env, db, version[1])
    const relation = /^\/loadouts\/([^/]+)\/(trips|catches)\/([^/]+)$/.exec(path)
    if (relation && method === 'PUT') return await linkLoadout(request, env, db, relation[1], relation[2] === 'trips' ? 'trips' : 'catches', relation[3])
    const loadout = /^\/loadouts\/([^/]+)$/.exec(path)
    if (loadout && loadout[1] !== 'dex') {
      if (method === 'GET') return await loadoutDetail(db, loadout[1])
      if (method === 'DELETE') return await deleteLoadout(request, env, db, loadout[1])
    }
    throw new AppError(404, 'NOT_FOUND', '接口不存在')
  } catch (error) { return errorResponse(error) }
}
// Scheduled cleanup retries durable file tasks and prunes expired idempotency receipts.
export default { fetch: handle, async scheduled(_event: unknown, env: Env) { const db = env.DB.withSession('first-primary'); await Promise.all([drainMediaCleanup(env, db), pruneReceipts(db)]) } }
