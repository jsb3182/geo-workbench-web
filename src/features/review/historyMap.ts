import type {InjectionKey} from 'vue'
import type {SourceRow} from '../snap/snap'
import type {Sheet} from '../snap/snapLayers'
import type {SavedGroups} from './savedGroups'
import type {ChangeSlice,ParcelTrack} from './parcelHistory'
import type {HistoryState} from './historySummary'

type Target=Pick<ParcelTrack,'row'|'face'>
type Resolve=(track:Target)=>number|undefined

// 같은 작업실에 여러 복원 레이어가 있을 수 있어 각 저장 그룹 안에서만 공유한다.
export const historyMapKey:InjectionKey<{
  resolve:Resolve
  busy:()=>boolean
  save:(change:ChangeSlice,mapped:boolean)=>void
  active:()=>boolean
  highlight:(faces:number[])=>void
}>=Symbol('필지 이력 지도')

export function connectedFace(rows:SourceRow[]|undefined,records:SavedGroups['records'],{face,row}:Target){
  if(face===undefined||!Number.isSafeInteger(face)||face<0||row===undefined)return
  const source=rows?.[face]
  if(source?.face===face&&source.values.row_b===row&&records[face]?.row===row)return face
}

export function historyTargets(entries:{track:Target,count:number}[],resolve:Resolve){
  const faces=new Set<number>()
  let missing=0,missingCount=0
  for(const {track,count} of entries){
    const face=resolve(track)
    if(face===undefined){
      missing++
      missingCount+=count
    }else faces.add(face)
  }
  return {faces:[...faces],missing,missingCount}
}

// 지도 연결 기준을 공유한다. 저장은 한쪽 파일만, 검수는 전체 목록을 복사한다.
export function changeSlice(entries:{track:ParcelTrack}[],round:number,state:HistoryState,resolve:Resolve,mapped?:boolean):ChangeSlice{
  const tracks:ChangeSlice['tracks']=[]
  for(const {track} of entries){
    const face=resolve(track)
    if(mapped!==undefined&&(face!==undefined)!==mapped)continue
    const events=track.events.filter(e=>e.round===round&&e.item.state===state)
    tracks.push({row:track.row,face,events})
  }
  return {round,state,tracks}
}

// 표시용 사본에서만 숨김을 풀고 원본 피처 번호를 유지한다.
export function highlightSheet(sheet:Sheet,faces:number[]){
  const hidden=new Set(sheet.saved?.hidden)
  const off=!sheet.shown||sheet.transparency===100
  let rows=sheet.rows
  if(off||hidden.size){
    const selected=new Set(faces)
    rows=rows.filter((_,i)=>selected.has(i)||(!off&&!hidden.has(sheet.saved!.stats.records[i].no)))
  }
  return {...sheet,rows,shown:true,transparency:off?20:sheet.transparency,selected:faces}
}
