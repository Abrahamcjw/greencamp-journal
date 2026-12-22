import {terrainRoute,routeShader} from './terrainRoute.ts'
import * as T from 'three'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {terrainImagery,type PhotoState} from './terrainImagery.ts'
import packs from './dem.json'
import type {TrackPoint} from '../../shared/trails.ts'

const imagery=import.meta.glob<string>('../assets/trails/terrain*.png',{eager:true,import:'default'})
export function terrain(host:HTMLElement,track:TrackPoint[],onFrame:(tilt:number,zoom:number)=>void,report:(state:PhotoState)=>void,onPan:()=>void){
  const d=packs.find(a=>track.every(([x,y])=>x>=a.w&&y<=a.n&&(x-a.w)*3600<a.cols-1&&(a.n-y)*3600<a.rows-1))
  if(!d)return
  const {cols,rows,z,w,n}=d
  const width=(cols-1)*111320*Math.cos(n*Math.PI/180)/3600,depth=(rows-1)*111320/3600
  const low=Math.min(...z),range=Math.max(...z)-low
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,1,40000)
  const renderer=new T.WebGLRenderer({antialias:true,alpha:true})
  renderer.setPixelRatio(Math.min(Math.max(devicePixelRatio,1.5),2.5))
  host.append(renderer.domElement)
  function at(u:number,v:number){
    const i=Math.min(cols-2,Math.floor(u)),j=Math.min(rows-2,Math.floor(v)),k=j*cols+i
    return T.MathUtils.lerp(T.MathUtils.lerp(z[k],z[k+1],u-i),T.MathUtils.lerp(z[k+cols],z[k+cols+1],u-i),v-j)
  }
  let exaggeration=1
  // Match the two triangles in each PlaneGeometry cell, including its diagonal.
  function surfaceHeight(x:number,z:number){
    const {widthSegments:sx,heightSegments:sy}=mesh.parameters
    const u=T.MathUtils.clamp(x/width+.5,0,1)*sx,v=T.MathUtils.clamp(z/depth+.5,0,1)*sy
    const i=Math.min(sx-1,Math.floor(u)),j=Math.min(sy-1,Math.floor(v))
    const k=j*(sx+1)+i,du=u-i,dv=v-j
    const h00=a.getY(k),h01=a.getY(k+sx+1),h10=a.getY(k+1),h11=a.getY(k+sx+2)
    return du+dv<=1?h00*(1-du-dv)+h10*du+h01*dv:h11*(du+dv-1)+h01*(1-du)+h10*(1-dv)
  }
  function world([lng,lat]:TrackPoint){
    const u=(lng-w)*3600,v=(n-lat)*3600
    if(u<0||v<0||u>cols-1||v>rows-1)return
    const x=(u/(cols-1)-.5)*width,z=(v/(rows-1)-.5)*depth
    return new T.Vector3(x,surfaceHeight(x,z)*exaggeration,z)
  }
  const mesh=new T.PlaneGeometry(width,depth,Math.ceil(width/10),Math.ceil(depth/10))
  mesh.rotateX(-Math.PI/2)
  const a=mesh.attributes.position
  for(let i=0;i<a.count;i++){
    a.setY(i,at(T.MathUtils.clamp(a.getX(i)/width+.5,0,1)*(cols-1),T.MathUtils.clamp(a.getZ(i)/depth+.5,0,1)*(rows-1)))
  }
  mesh.computeVertexNormals()
  const points=track.map(p=>world(p)!)
  const route=terrainRoute(points,width,depth)
  let disposed=false
  const satellite=new T.TextureLoader().load(imagery['../assets/trails/terrain'+packs.indexOf(d)+'.png'],()=>{
    if(disposed)return
    material.uniforms.ready.value=true;draw()
  })
  satellite.anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),12)
  const detail=terrainImagery(d,report,draw)
  let online=location.protocol!=='file:'
  const material=new T.ShaderMaterial({
    uniforms:{
      overview:detail.overview,overviewBounds:{value:detail.overviewBounds},hasOverview:{value:false},
      detail:detail.texture,extent:{value:detail.bounds},curvature:{value:detail.curvature},
      detailed:{value:false},...route.uniforms,ready:{value:false},satellite:{value:satellite},usePhoto:{value:true},interval:{value:50},base:{value:low},span:{value:range}},
    vertexShader:`varying vec2 tex;varying float h;varying vec3 norm;
      void main(){tex=uv;norm=normal; h=position.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 tex;varying float h;varying vec3 norm;uniform sampler2D satellite;uniform bool usePhoto,ready;uniform float interval,base,span;
      uniform sampler2D detail,overview;
      uniform vec4 overviewBounds;
      uniform bool hasOverview;
      uniform vec4 extent;
      ${routeShader}
      uniform bool detailed;
      uniform float curvature;
      vec3 localColor(vec2 uv){
        vec2 delta=1./vec2(textureSize(satellite,0));
        vec3 center=texture2D(satellite,uv).rgb;
        vec3 adjacent=(texture2D(satellite,uv+vec2(delta.x,0.)).rgb+
          texture2D(satellite,uv-vec2(delta.x,0.)).rgb+
          texture2D(satellite,uv+vec2(0.,delta.y)).rgb+
          texture2D(satellite,uv-vec2(0.,delta.y)).rgb)*.25;
        return pow(max(center+.65*(center-adjacent),vec3(0.)),vec3(.72))*1.35;
      }
      void main(){
        float f=h/span;
        vec3 c=mix(vec3(.09,.28,.24),vec3(.56,.69,.40),smoothstep(0.,.78,f));
        c=mix(c,vec3(.97,.89,.68),smoothstep(.62,1.,f));
        c*=.54+.66*max(0.,dot(normalize(norm),normalize(vec3(-.85,.8,-.42))));
        if(usePhoto&&ready){
          vec3 rgb=localColor(tex);
          float vy=1.-tex.y;
          vec2 mercator=vec2(tex.x,vy+curvature*vy*(1.-vy));
          if(hasOverview){
            vec2 uv=overviewBounds.xy+overviewBounds.zw*mercator;
            vec4 wide=texture2D(overview,vec2(uv.x,1.-uv.y));
            rgb=mix(rgb,wide.rgb,wide.a);
          }
          if(detailed){
            vec2 xy=extent.xy+extent.zw*mercator;
            vec4 high=texture2D(detail,vec2(xy.x,1.-xy.y));
            float edge=min(min(xy.x,xy.y),min(1.-xy.x,1.-xy.y));
            rgb=mix(rgb,high.rgb,high.a*smoothstep(.0,.085,edge));
          }
          float light=.72+.45*max(0.,dot(normalize(norm),normalize(vec3(-.6,.85,-.38))));
          c=rgb*light;
        }
        float v=(h+base)/max(interval,1.);
        float w=max(fwidth(v),.001);
        if(interval>0.){
          float contour=(1.-smoothstep(0.,w*.85,abs(fract(v+.5)-.5)))*(1.-smoothstep(.32,1.,w));
          c=usePhoto?mix(c,vec3(1.),.24*contour):c*(1.-.31*contour);
        }
        gl_FragColor=vec4(drawRoute(c,vec2(tex.x,1.-tex.y)),1.);
      }`
  })
  const ground=new T.Mesh(mesh,material)
  scene.add(ground)
  // Close all four edges of the elevation crop.
  const stride=mesh.parameters.widthSegments+1
  const rim:number[]=[]
  for(let i=0;i<stride;i++)rim.push(i)
  for(let i=2*stride-1;i<a.count;i+=stride)rim.push(i)
  for(let i=a.count-2;i>=a.count-stride;i--)rim.push(i)
  for(let i=a.count-2*stride;i>0;i-=stride)rim.push(i)
  const wall=new T.BufferGeometry(),xyz:number[]=[],faces:number[]=[]
  rim.forEach((idx,i)=>{
    const k=i*2,l=(k+2)%(rim.length*2)
    xyz.push(a.getX(idx),a.getY(idx),a.getZ(idx),a.getX(idx),-80,a.getZ(idx))
    faces.push(k,k+1,l,l,k+1,l+1)
  })
  wall.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  wall.setIndex(faces)
  const rock=new T.MeshBasicMaterial({color:0x385348,side:T.DoubleSide})
  scene.add(new T.Mesh(wall,rock))
  const controls=new OrbitControls(camera,renderer.domElement)
  controls.maxPolarAngle=T.MathUtils.degToRad(87)
  controls.mouseButtons={LEFT:T.MOUSE.PAN,MIDDLE:T.MOUSE.DOLLY,RIGHT:T.MOUSE.ROTATE}
  // Keep two-finger zoom anchored on touchscreens.
  function selectPan(e:PointerEvent){controls.enablePan=e.pointerType==='mouse'&&e.button===0}
  renderer.domElement.addEventListener('pointerdown',selectPan,true)
  controls.zoomToCursor=false
  controls.minZoom=.8
  controls.maxZoom=30
  controls.screenSpacePanning=true
  controls.rotateSpeed=.8
  controls.touches.ONE=T.TOUCH.ROTATE
  controls.touches.TWO=T.TOUCH.DOLLY_PAN
  const box=new T.Box3().setFromPoints(points),center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3())
  // Orbit and zoom never change the pivot. Only explicit commands can move it.
  const pivot=center.clone()
  pivot.y=surfaceHeight(pivot.x,pivot.z)
  const anchor=pivot.clone()
  function draw(){
    if(!host.clientWidth||disposed)return
    camera.updateMatrixWorld(true)
    if(online&&material.uniforms.usePhoto.value){
      const span=2*Math.max(camera.top,camera.right)/camera.zoom
      detail.schedule(anchor.x/width+.5,anchor.z/depth+.5,span)
    }
    material.uniforms.hasOverview.value=!!detail.overview.value
    material.uniforms.detailed.value=!!detail.texture.value
    route.update((camera.right-camera.left)/camera.zoom/host.clientWidth)
    renderer.render(scene,camera)
    onFrame(Math.round(T.MathUtils.radToDeg(controls.getPolarAngle())),camera.zoom)
  }
  function setPivot(p:T.Vector3){
    anchor.copy(p)
    const offset=camera.position.clone().sub(controls.target)
    controls.target.set(p.x,p.y*exaggeration,p.z)
    camera.position.copy(controls.target).add(offset)
    controls.update();draw()
  }
  let initialized=false
  function resize(){
    if(!host.clientWidth||!host.clientHeight)return
    renderer.setSize(host.clientWidth,host.clientHeight)
    const aspect=host.clientWidth/host.clientHeight
    const margin=host.clientWidth<460 ? .87 : .69
    const half=Math.max(size.x/aspect*margin,(size.z*.9+size.y*.58*exaggeration)*margin,350)
    camera.left=-half*aspect;camera.right=half*aspect
    camera.top=half;camera.bottom=-half
    camera.updateProjectionMatrix()
    if(!initialized){initialized=true;reset()}else draw()
  }
  function reset(flat=false){
    camera.zoom=1
    camera.position.copy(controls.target).addScaledVector(new T.Vector3(0,flat?1:.82,flat ? .0001 : .57),15000)
    camera.updateProjectionMatrix()
    setPivot(pivot)
  }
  function focus(p:TrackPoint,zoom=false){
    const pos=world(p)
    if(!pos)return false
    pos.y/=exaggeration
    if(zoom){camera.zoom=T.MathUtils.clamp(camera.top/700,1,5);camera.updateProjectionMatrix()}
    setPivot(pos)
    return true
  }
  function angle(degrees:number){
    const offset=camera.position.clone().sub(controls.target)
    const azimuth=controls.getAzimuthalAngle()
    const phi=T.MathUtils.degToRad(T.MathUtils.clamp(degrees,.01,87))
    camera.position.copy(controls.target).add(offset.setFromSphericalCoords(offset.length(),phi,azimuth))
    controls.update();draw()
  }
  function network(){detail.clear();draw()}
  window.addEventListener('online',network)
  window.addEventListener('offline',network)
  const observer=new ResizeObserver(resize)
  observer.observe(host)
  let panning=false
  function cameraChanged(){
    const target=controls.target
    if(target.x!==anchor.x||target.z!==anchor.z||Math.abs(target.y-anchor.y*exaggeration)>1e-6){
      // Translate in screen pixels. Sampling elevation here would make horizontal drags bob.
      camera.position.sub(target)
      target.x=T.MathUtils.clamp(target.x,-width/2,width/2)
      target.z=T.MathUtils.clamp(target.z,-depth/2,depth/2)
      target.y=T.MathUtils.clamp(target.y,low*exaggeration,(low+range)*exaggeration)
      camera.position.add(target)
      anchor.copy(target)
      anchor.y/=exaggeration
      if(!panning)onPan()
      panning=true
    }
    draw()
  }
  function finishPan(){
    if(!panning)return
    panning=false
    // Recenter along the view ray so the next orbit uses the visible surface without a jump.
    const ray=new T.Raycaster()
    ray.setFromCamera(new T.Vector2(),camera)
    const hit=ray.intersectObject(ground,false)[0]
    if(!hit)return
    const point=hit.point
    point.y/=exaggeration
    setPivot(point)
  }
  controls.addEventListener('end',finishPan)
  controls.addEventListener('change',cameraChanged)
  return {
    reset,angle,
    zoomTo(value:number){
      camera.zoom=T.MathUtils.clamp(value,controls.minZoom,controls.maxZoom)
      camera.updateProjectionMatrix()
      draw()
    },
    contours(m:number){material.uniforms.interval.value=m;draw()},
    project(p:TrackPoint){
      const v=world(p)?.project(camera)
      return v&&Math.abs(v.z)<1?{left:(1+v.x)*50+'%',top:(1-v.y)*50+'%'}:{display:'none'}
    },
    focus,
    locate(p:TrackPoint){return focus(p,true)},
    satellite(show:boolean,live:boolean){
      online=live
      if(!show||!online)detail.clear()
      material.uniforms.usePhoto.value=show;draw()
    },
    exaggerate(factor:number){
      exaggeration=factor
      scene.scale.y=factor
      setPivot(anchor)
      resize()
    },
    dispose(){
      window.removeEventListener('online',network)
      window.removeEventListener('offline',network)
      renderer.domElement.removeEventListener('pointerdown',selectPan,true)
      controls.removeEventListener('end',finishPan)
      controls.removeEventListener('change',cameraChanged)
      disposed=true;detail.clear();satellite.dispose();observer.disconnect();controls.dispose();mesh.dispose();material.dispose();wall.dispose();rock.dispose();route.dispose()
      renderer.dispose();renderer.domElement.remove()
    }
  }
}
