import test from 'node:test'
import assert from 'node:assert/strict'
import { geocodePlaces, nearbyAmenities } from '../server/geocode.ts'
import { AMENITY_TYPES, wgsToGcj } from '../shared/coordinates.ts'

const stubEnv = (extra = {}) => ({ DB: /** @type {any} */ ({}), ...extra })

test('geocode prefers Amap when AMAP_KEY is set and converts GCJ-02 to WGS-84', async () => {
  const wgs = { lat: 31.57, lon: 120.3 }
  const gcj = wgsToGcj(wgs)
  const calls = []
  const fetcher = async (url) => {
    calls.push(url)
    return new Response(JSON.stringify({
      status: '1',
      tips: [{
        id: 'B001',
        name: '太湖鼋头渚',
        location: `${gcj.lon},${gcj.lat}`,
        district: '江苏省无锡市滨湖区',
        address: '鼋渚路1号',
        typecode: '110101',
      }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }

  const res = await geocodePlaces(new Request('https://example.test/map/geocode?q=%E9%BC%8B%E5%A4%B4%E6%B8%9A'), stubEnv({ AMAP_KEY: 'test-key' }), fetcher)
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(calls.length, 1)
  assert.match(calls[0], /^https:\/\/restapi\.amap\.com\/v3\/assistant\/inputtips\?/)
  assert.equal(body.items.length, 1)
  assert.equal(body.items[0].name, '太湖鼋头渚')
  assert.equal(body.items[0].source, 'amap')
  assert.equal(body.items[0].address, '江苏省无锡市滨湖区 · 鼋渚路1号')
  assert.equal(body.items[0].category, 'water')
  assert.ok(Math.abs(body.items[0].lat - wgs.lat) < 1e-5)
  assert.ok(Math.abs(body.items[0].lon - wgs.lon) < 1e-5)
})

test('geocode falls back to Photon then OSM Nominatim when AMAP_KEY is absent or upstream fails', async () => {
  const calls = []
  const fetcher = async (url) => {
    calls.push(url)
    if (url.startsWith('https://restapi.amap.com/')) return new Response('err', { status: 500 })
    if (url.startsWith('https://photon.komoot.io/')) return new Response('err', { status: 503 })
    return new Response(JSON.stringify([{
      place_id: 42,
      lat: '31.5712',
      lon: '120.3015',
      name: '蠡湖',
      display_name: '蠡湖, 滨湖区, 无锡市, 江苏省',
    }]), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }

  const res = await geocodePlaces(new Request('https://example.test/map/geocode?q=%E8%A0%A1%E6%B9%96&lat=31.57&lon=120.3'), stubEnv({ AMAP_KEY: 'bad-key' }), fetcher)
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(calls.length, 4)
  assert.match(calls[0], /^https:\/\/restapi\.amap\.com\/v3\/assistant\/inputtips\?/)
  assert.match(calls[1], /^https:\/\/restapi\.amap\.com\/v3\/place\/text\?/)
  assert.match(calls[2], /^https:\/\/photon\.komoot\.io\/api\/\?/)
  assert.match(calls[3], /^https:\/\/nominatim\.openstreetmap\.org\/search\?/)
  assert.match(calls[3], /viewbox=/)
  assert.equal(body.items.length, 1)
  assert.equal(body.items[0].source, 'osm')
  assert.equal(body.items[0].name, '蠡湖')
  assert.equal(body.items[0].lat, 31.5712)
  assert.equal(body.items[0].lon, 120.3015)
})

test('geocode returns empty list for blank query', async () => {
  const res = await geocodePlaces(new Request('https://example.test/map/geocode?q=%20%20'), stubEnv())
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { items: [] })
})

test('nearbyAmenities queries Amap around API and converts GCJ-02 to WGS-84', async () => {
  const center = { lat: 31.57, lon: 120.3 }
  const spotWgs = { lat: 31.572, lon: 120.303 }
  const spotGcj = wgsToGcj(spotWgs)
  const calls = []
  const fetcher = async (url) => {
    calls.push(url)
    return new Response(JSON.stringify({
      status: '1',
      pois: [{
        id: 'B0P01',
        name: '蠡湖大桥停车场',
        type: '交通设施服务;停车场;公共停车场',
        location: `${spotGcj.lon},${spotGcj.lat}`,
        pname: '江苏省',
        cityname: '无锡市',
        adname: '滨湖区',
        address: '环湖路88号',
        distance: '320',
      }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }

  const res = await nearbyAmenities(
    new Request(`https://example.test/map/nearby?lat=${center.lat}&lon=${center.lon}&type=parking&radius=3000`),
    stubEnv({ AMAP_KEY: 'test-key' }),
    fetcher,
  )
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(calls.length, 1)
  assert.match(calls[0], /^https:\/\/restapi\.amap\.com\/v3\/place\/around\?/)
  assert.match(calls[0], /types=150900/)
  assert.match(calls[0], /sortrule=distance/)
  assert.equal(body.type, 'parking')
  assert.equal(body.radius, 3000)
  assert.equal(body.items.length, 1)
  assert.equal(body.items[0].name, '蠡湖大桥停车场')
  assert.equal(body.items[0].distance_m, 320)
  assert.equal(body.items[0].amenity, 'parking')
  assert.equal(body.items[0].type_label, '公共停车场')
  assert.equal(body.items[0].address, '滨湖区 · 环湖路88号')
  assert.ok(Math.abs(body.items[0].lat - spotWgs.lat) < 1e-5)
  assert.ok(Math.abs(body.items[0].lon - spotWgs.lon) < 1e-5)
})

test('nearbyAmenities rejects missing AMAP_KEY or invalid parameters', async () => {
  await assert.rejects(
    () => nearbyAmenities(new Request('https://example.test/map/nearby?lat=31.57&lon=120.3&type=parking'), stubEnv()),
    (err) => err.status === 503 && err.code === 'AMAP_KEY_REQUIRED',
  )
  await assert.rejects(
    () => nearbyAmenities(new Request('https://example.test/map/nearby?lat=31.57&lon=120.3&type=unknown'), stubEnv({ AMAP_KEY: 'k' })),
    (err) => err.status === 400 && err.code === 'INVALID_INPUT',
  )
  await assert.rejects(
    () => nearbyAmenities(new Request('https://example.test/map/nearby?lat=999&lon=120.3&type=parking'), stubEnv({ AMAP_KEY: 'k' })),
    (err) => err.status === 400 && err.code === 'INVALID_COORDINATE',
  )
})

test('nearby supports only parking, toilet and store', async () => {
  assert.deepEqual(AMENITY_TYPES, ['parking','toilet','store'])
  for (const type of ['tackle','charge','gas','camp','restaurant']) {
    await assert.rejects(()=>nearbyAmenities(new Request(`https://example.test/map/nearby?lat=31&lon=120&type=${type}`),stubEnv({AMAP_KEY:'test'})),e=>e.status===400)
  }
  for (const [type,code] of [['toilet','200300'],['store','060200|060400']]) {
    const response=await nearbyAmenities(new Request(`https://example.test/map/nearby?lat=31&lon=120&type=${type}`),stubEnv({AMAP_KEY:'test'}),async url=>{
      assert.equal(new URL(url).searchParams.get('types'),code)
      return Response.json({status:'1',pois:[]})
    })
    assert.equal((await response.json()).type,type)
  }
})
