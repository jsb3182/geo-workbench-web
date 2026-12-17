import {codes,maxLayers,webLimit,type Layer,type Scope} from './snap'
import type {Sheet} from './snapLayers'

export type ProjectWork={layers:Layer[],stack:Sheet[],selections:Record<number,number[]>,scope:Scope,anchor:number,cm:number,sync:boolean}
export type Project={
  version:1,scope:Scope,cm:number,sync:boolean,anchor:number
  sheets:{
    id:string,index:number,count:number,crs:string,color:string,shown:boolean,transparency:number,
    selected:number[],hidden:number[]|null,review:unknown
  }[]
}
export const mismatched='원본 경계 파일이 다릅니다. 저장 당시와 같은 레이어만 남기고 SHP 부속 파일도 확인하세요.'
export const invalid='검수 프로젝트를 읽을 수 없습니다. 파일의 형식과 버전, 손상 여부를 확인하세요.'
function requireValid(ok:unknown):asserts ok{
  if(!ok)throw Error(invalid)
}
function fields(value:unknown,keys:string){
  requireValid(value&&typeof value==='object'&&!Array.isArray(value))
  const names=keys.split(' ')
  requireValid(Object.keys(value).length===names.length&&names.every(key=>Object.hasOwn(value,key)))
}
const index=(n:number,limit:number)=>Number.isSafeInteger(n)&&n>=0&&n<limit
function distinct(items:number[],limit:number){
  requireValid(Array.isArray(items)&&items.length<=limit&&items.every(n=>index(n,limit))&&new Set(items).size===items.length)
}

// 같은 이름과 면 개수만으로는 필지를 연결하지 않는다. 모든 원본을 확인한 뒤에만 화면을 바꾼다.
export function checkProject(input:unknown,layers:Layer[]){
  fields(input,'version scope cm sync anchor sheets')
  const p=input as Project
  requireValid(p.version===1&&Array.isArray(p.sheets)&&p.sheets.length>0&&p.sheets.length<=maxLayers)
  const count=p.sheets.length
  requireValid(['all','within','between'].includes(p.scope)&&(p.scope!=='between'||count>1))
  requireValid(Number.isFinite(p.cm)&&p.cm>0&&p.cm<=50&&typeof p.sync==='boolean')
  requireValid(p.anchor===-1||(!p.sync&&count>1&&index(p.anchor,count)))
  if(count!==layers.length)throw Error(mismatched)
  const sources=new Map(layers.map(l=>[l.projectId,l]))
  const colors=new Set<string>()
  for(const s of p.sheets){
    fields(s,'id index count crs color shown transparency selected hidden review')
    requireValid(typeof s.id==='string'&&/^[a-f0-9]{64}$/.test(s.id))
    const layer=sources.get(s.id)
    if(!layer||s.count!==layer.faces.length)throw Error(mismatched)
    sources.delete(s.id)
    requireValid(codes.includes(s.crs)||(s.crs==='wkt'&&layer.wkt))
    requireValid(typeof s.color==='string'&&/^#[a-f0-9]{6}$/.test(s.color)&&!colors.has(s.color))
    colors.add(s.color)
    requireValid(typeof s.shown==='boolean'&&index(s.transparency,101))
    distinct(s.selected,s.count)
    if(s.hidden!==null){
      requireValid(layer.groupPackage)
      requireValid(Array.isArray(s.hidden)&&s.hidden.length<=8&&s.hidden.every(n=>index(n,9)&&n>0)&&new Set(s.hidden).size===s.hidden.length)
    }else requireValid(s.review===null)
  }
  distinct(p.sheets.map(s=>s.index),count)
  return p
}
async function digest(payload:unknown){
  const bytes=new TextEncoder().encode(JSON.stringify(payload))
  requireValid(bytes.length<=webLimit)
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
}
export async function packProject(project:Project){
  const checksum=await digest(project)
  const bytes=new TextEncoder().encode(JSON.stringify({checksum,project}))
  requireValid(bytes.length<=webLimit)
  return bytes
}
export async function readProject(file:File,layers:Layer[]){
  requireValid(file.size>0&&file.size<=webLimit)
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()))
  fields(data,'checksum project')
  // 검사값은 우발적 손상을 감지한다. 원본 연결과 이력 내용은 별도로 검증한다.
  requireValid(typeof data.checksum==='string'&&data.checksum===await digest(data.project))
  return checkProject(data.project,layers)
}
