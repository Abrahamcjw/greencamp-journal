export { validDate } from './time.ts'

export const outdoorTypes = ['pack','shelter','sleep','kitchen','clothing','footwear','trekking','lighting','other'] as const
export const equipmentTypes = [...outdoorTypes,'rod','reel','main_line','leader','lure','accessory'] as const
export type EquipmentType = typeof equipmentTypes[number]
export const equipmentStatuses = ['active','sold','maintenance','idle','lost','damaged'] as const
export const eventStatus = {
  purchased:'active',maintenance:'maintenance',repaired:'active',retired:'retired',
  sold:'sold',lost:'lost',reactivated:'active',idle:'idle',damaged:'damaged'
} as const
export type EventType = keyof typeof eventStatus
export type EquipmentStatus = typeof eventStatus[EventType]
export const typeLabels:Record<EquipmentType,string> = {
  pack:'背包',shelter:'帐篷与天幕',sleep:'睡眠装备',kitchen:'炊具与餐具',clothing:'服装',footwear:'鞋袜',trekking:'徒步工具',lighting:'照明',other:'其他',
  rod:'鱼竿',reel:'渔轮',main_line:'主线',leader:'前导线',lure:'拟饵',accessory:'配件'
}
export const statusLabels:Record<EquipmentStatus,string> = {
  active:'使用中',sold:'已出售',maintenance:'维修',idle:'闲置',lost:'丢失',damaged:'损坏',retired:'退役'
}
export const parameterLabels:Record<string,string> = {
  volume_l:'容量',capacity:'适用人数',comfort:'舒适温度',brightness:'亮度',
  length_m:'长度',line_weight:'适用线重',lure_weight:'适用饵重',material:'材质',power:'硬度',action:'调性',sections:'节数',
  size:'规格',gear_ratio:'速比',max_drag_kg:'最大泄力',weight_g:'重量',bearing_count:'轴承数',line_capacity:'线容量',reel_type:'渔轮类型',
  diameter_mm:'直径',strength_lb:'拉力',color:'颜色',line_number:'线号',strand_count:'编织股数',line_type:'线材类型',
  lure_family:'拟饵大类',lure_type:'拟饵类型',length_mm:'长度',diving_depth_m:'潜深',hook_size:'原装钩号',pack_count:'包装数量',buoyancy:'浮力类型'
}
export const parameterUnits:Record<string,string> = {
  volume_l:'L',capacity:'人',comfort:'℃',brightness:'lm',
  length_m:'m',line_weight:'lb',lure_weight:'g',max_drag_kg:'kg',weight_g:'g',diameter_mm:'mm',
  strength_lb:'lb',line_number:'号',strand_count:'股',length_mm:'mm',diving_depth_m:'m',pack_count:'个'
}
export const optionLabels:Record<string,string> = {
  telescopic:'伸缩杆',spinning:'纺车轮',baitcasting:'水滴轮',drum:'鼓轮',pe:'PE',nylon:'尼龙',fluorocarbon:'碳线',other:'其他',
  // Earlier values remain readable in stored specifications and version snapshots.
  extra_fast:'超快',fast:'快',moderate_fast:'中快',moderate:'中',slow:'慢',spincast:'封闭轮',minnow:'米诺',pencil:'铅笔',
  popper:'波爬',vib:'VIB',soft_plastic:'软饵',spoon:'亮片',spinnerbait:'复合亮片'
}
export const lureFamilies:Record<string,readonly string[]> = {
  软虫:['T尾','卷尾','直尾','面条虫','棒虫','针尾','叉尾','虾型','多足虫','管虫','昆虫型','软蛙','其他'],
  硬饵:['米诺','摇滚','小胖子','铅笔','波爬','VIB','螺旋桨','联合饵','滑行饵','其他'],
  金属饵:['亮片','旋转亮片','铁板','金属VIB','其他'],
  复合饵:['复合亮片','颤泳饵','胡须佬','水面拖拉机','雷蛙','其他']
}

type Rule = {text:number} | {options:readonly string[]} | {min:number;max:number;step:number}
const str = (text=60):Rule => ({text})
const choice = (...options:string[]):Rule => ({options})
const range = (min:number,max:number,step:number):Rule => ({min,max,step})
const lineFields = {
  diameter_mm:range(.01,10,.01),strength_lb:range(0,500,.1),length_m:range(0,10000,1),
  color:str(40),line_number:range(0,Number.MAX_SAFE_INTEGER,.01)
}
const outdoorFields = {weight_g:range(0,1000000,0.1),size:str(),material:str(),color:str()}
export const parameterRules: Record<EquipmentType,Record<string,Rule>> = {
  pack:{...outdoorFields,volume_l:range(0,1000,0.1)},
  shelter:{...outdoorFields,capacity:range(1,100,1)},
  sleep:{...outdoorFields,comfort:range(-100,100,0.1)},
  kitchen:{...outdoorFields,volume_l:range(0,1000,0.1)},
  clothing:outdoorFields, footwear:outdoorFields, trekking:outdoorFields,
  lighting:{...outdoorFields,brightness:range(0,1000000,1)},
  other:outdoorFields,
  rod:{length_m:range(.1,10,.01),line_weight:str(),lure_weight:str(),material:str(),power:choice('UL','L','ML','M','MH','H','XH'),
    action:choice('XF','F','RF','R','RS','S'),sections:choice('独节','一本半','两节','两本半','三节','四节','五节','伸缩杆')},
  reel:{size:str(),gear_ratio:str(30),max_drag_kg:range(0,100,.1),weight_g:range(0,20000,1),bearing_count:range(0,100,1),
    line_capacity:str(),reel_type:choice('spinning','baitcasting','drum')},
  main_line:{...lineFields,strand_count:range(0,Number.MAX_SAFE_INTEGER,1),line_type:choice('pe','nylon','fluorocarbon','other')},
  leader:{...lineFields,length_m:range(0,1000,.5),material:choice('fluorocarbon','nylon','other')},
  lure:{lure_family:choice(...Object.keys(lureFamilies)),lure_type:choice(...new Set(Object.values(lureFamilies).flat())),
    length_mm:range(0,1000,1),weight_g:range(0,5000,.1),color:str(),diving_depth_m:range(0,100,.1),hook_size:str(30),
    pack_count:range(0,Number.MAX_SAFE_INTEGER,1),buoyancy:choice('浮水（F）','缓浮（SF）','悬停（SP）','缓沉（SS）','沉水（S）','快沉（FS）')},
  accessory:{}
}
export function parameterKeys(type:EquipmentType,parameters:Record<string,unknown>) {
  if(type!=='lure') return Object.keys(parameterRules[type])
  const fields=['lure_family','lure_type','length_mm','weight_g','color']
  const family=parameters.lure_family,sub=parameters.lure_type
  if(family==='硬饵'&&!['铅笔','波爬','螺旋桨'].includes(String(sub))) fields.push('diving_depth_m')
  if(family==='硬饵'||family==='金属饵'||family==='复合饵') fields.push('hook_size')
  if(family==='软虫') fields.push('pack_count')
  if(family==='软虫'||family==='硬饵'||(family==='复合饵'&&sub==='雷蛙')) fields.push('buoyancy')
  return fields
}
const legacyLures = ['minnow','pencil','popper','vib','soft_plastic','spoon','spinnerbait','other']
export function isEquipmentType(v:unknown):v is EquipmentType {return equipmentTypes.some(t=>t===v)}
export function isEventType(v:unknown):v is EventType {return typeof v==='string' && Object.hasOwn(eventStatus,v)}
export function isObject(v:unknown):v is Record<string,unknown> {return v!==null && typeof v==='object' && !Array.isArray(v)}
export function validParameters(type:EquipmentType,value:unknown,original?:Record<string,unknown>):value is Record<string,unknown> {
  if(!isObject(value)) return false
  const keys=parameterKeys(type,value)
  if(type==='lure') {
    const {lure_family:family,lure_type:sub}=value
    if(family!==undefined) {
      if(typeof family!=='string'||!Object.hasOwn(lureFamilies,family)||typeof sub!=='string'||!lureFamilies[family].includes(sub))return false
    } else if(sub!==undefined) {
      if(typeof sub!=='string'||!legacyLures.includes(sub))return false
      keys.push('diving_depth_m','hook_size')
    } else if(original&&original.lure_family===undefined&&original.lure_type===undefined) {
      // Old lures could have these values without a type. Only retain them unchanged.
      for(const key of ['diving_depth_m','hook_size'])if(Object.hasOwn(original,key)&&value[key]===original[key])keys.push(key)
    }
  }
  return Object.entries(value).every(([key,v])=>{
    if(!keys.includes(key))return false
    const r=parameterRules[type][key]
    if('text' in r) return typeof v==='string' && [...v].length<=r.text
    if('options' in r) {
      if(key==='sections'&&((typeof v==='number'&&Number.isInteger(v)&&v>=1&&v<=10)||v==='telescopic'))return true
      if(typeof v!=='string') return false
      if(key==='action'&&['extra_fast','fast','moderate_fast','moderate','slow'].includes(v))return true
      if(key==='reel_type'&&['spincast','other'].includes(v))return true
      if(key==='lure_type'&&value.lure_family===undefined&&legacyLures.includes(v))return true
      return r.options.includes(v)
    }
    if(typeof v!=='number' || !Number.isFinite(v) || v<r.min || v>r.max) return false
    const units=(v-r.min)/r.step;return Math.abs(units-Math.round(units))<1e-8
  })
}
export function customParameters(v:unknown):{label:string;value:string}[]|null {
  if(!Array.isArray(v)) return null
  const result:{label:string;value:string}[]=[]
  for(const item of v){
    if(!isObject(item)||Object.keys(item).length!==2||typeof item.label!=='string'||typeof item.value!=='string') return null
    const label=item.label.trim(),value=item.value.trim()
    if(!label&&!value) continue
    if(!label||!value) return null
    result.push({label,value})
  }
  return result
}

export interface EquipmentVariant {
  variant_of: string | null
  variant_name: string
}
export function validVariantName(value: unknown): value is string {
  return typeof value === 'string' && [...value].length <= 80
}
