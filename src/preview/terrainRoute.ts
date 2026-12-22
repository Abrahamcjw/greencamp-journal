import {DataTexture,FloatType,RGBAFormat,Vector2} from 'three'

// Each cell points to a list of vector endpoints in metres, never pre-painted pixels.
const grid=64
const stride=1024
type Point={x:number;z:number}
export function terrainRoute(points:Point[],width:number,depth:number){
  const size=new Vector2(width,depth)
  let padding=0
  const segments={value:null as DataTexture|null}
  const pixel={value:1}
  function update(metresPerPixel:number){
    pixel.value=metresPerPixel
    const margin=2**Math.ceil(Math.log2(Math.max(16,metresPerPixel*8)))
    if(padding===margin)return
    padding=margin
    const cells=Array.from({length:grid*grid},()=>[] as number[])
    const cell=(x:number,span:number)=>Math.max(0,Math.min(grid-1,Math.floor((x/span+.5)*grid)))
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i]
      const dx=b.x-a.x,dz=b.z-a.z
      if(dx===0&&dz===0)continue
      // Split long gaps only for indexing, preserving the original straight segment.
      const steps=Math.ceil(grid*Math.max(Math.abs(dx)/width,Math.abs(dz)/depth))
      for(let j=0;j<steps;j++){
        const x=a.x+dx*j/steps,z=a.z+dz*j/steps
        const u=x+dx/steps,v=z+dz/steps
        const right=cell(Math.max(x,u)+margin,width),bottom=cell(Math.max(z,v)+margin,depth)
        for(let row=cell(Math.min(z,v)-margin,depth);row<=bottom;row++)
          for(let col=cell(Math.min(x,u)-margin,width);col<=right;col++)
            cells[row*grid+col].push(x,z,u,v)
      }
    }
    const count=cells.reduce((sum,c)=>sum+c.length/4,grid*grid)
    const data=new Float32Array(Math.ceil(count/stride)*stride*4)
    let offset=grid*grid
    cells.forEach((c,i)=>{
      data[i*4]=offset
      data[i*4+1]=c.length/4
      data.set(c,offset*4)
      offset+=c.length/4
    })
    segments.value?.dispose()
    segments.value=new DataTexture(data,stride,data.length/(stride*4),RGBAFormat,FloatType)
    segments.value.needsUpdate=true
  }
  return {uniforms:{routeSegments:segments,routeSize:{value:size},routePixel:pixel},update,dispose(){segments.value?.dispose()}}
}

export const routeShader=`
  uniform highp sampler2D routeSegments;
  uniform vec2 routeSize;
  uniform float routePixel;
  vec4 routeData(int i){
    return texelFetch(routeSegments,ivec2(i % ${stride},i / ${stride}),0);
  }
  vec3 drawRoute(vec3 background,vec2 uv){
    vec2 p=(uv-.5)*routeSize;
    vec2 dx=dFdx(p),dy=dFdy(p);
    ivec2 cell=clamp(ivec2(uv*float(${grid})),ivec2(0),ivec2(${grid-1}));
    ivec2 range=ivec2(routeData(cell.y*${grid}+cell.x).xy);
    if(range.y==0)return background;
    float best=1e20;
    vec2 nearest=vec2(0.);
    for(int j=0;j<range.y;j++){
      vec4 ends=routeData(range.x+j);
      vec2 ab=ends.zw-ends.xy,ap=p-ends.xy;
      vec2 delta=ap-ab*clamp(dot(ap,ab)/max(dot(ab,ab),1e-10),0.,1.);
      float d=dot(delta,delta);
      if(d<best){best=d;nearest=delta;}
    }
    float dist=sqrt(best);
    vec2 normal=nearest/max(dist,.00001);
    float footprint=length(vec2(dot(normal,dx),dot(normal,dy)));
    float unit=clamp(footprint,routePixel*.75,routePixel*2.);
    float aa=clamp(footprint*.65,routePixel*.25,routePixel*1.5);
    float edge=1.-smoothstep(2.8*unit-aa,2.8*unit+aa,dist);
    float core=1.-smoothstep(1.85*unit-aa,1.85*unit+aa,dist);
    return mix(mix(background,vec3(20.,40.,0.)/255.,edge*.95),vec3(93.,227.,114.)/255.,core);
  }
`
