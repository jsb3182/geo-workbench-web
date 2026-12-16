import type {HistoryItem,HistoryState,Revision} from './revisionHistory'

export type ParcelTrack={
  row?:number,face?:number
  events:{round:number,item:HistoryItem}[]
  counts:Record<HistoryState,number>
}

export function parcelHistory(steps:Revision[]):ParcelTrack[]{
  const tracks=new Map<number|string,ParcelTrack>()
  for(const [index,step] of steps.entries()){
    for(const item of step.items){
      // 원본 행이 없는 항목은 시트별로 구분해 두고 필지나 도형을 추정하지 않는다.
      const row=item.sheet==='선택 필지'?item.row:undefined
      const key=row??(item.sheet+'|'+(item.group??'')+'|'+item.kind)
      let track=tracks.get(key)
      if(!track){
        track={row,face:row===undefined?undefined:item.face,events:[],
          counts:{지속:0,재발:0,신규:0,해결:0,'확인 필요':0}}
        tracks.set(key,track)
      }else if(track.face!==item.face)track.face=undefined
      track.counts[item.state]+=item.count
      track.events.push({round:index+1,item})
    }
  }
  return [...tracks.values()].sort((a,b)=>(a.row??Infinity)-(b.row??Infinity))
}

export type ChangeTrack=Pick<ParcelTrack,'row'|'face'|'events'>
export type ChangeSlice={round:number,state:HistoryState,tracks:ChangeTrack[]}

export function trackTitle(track:ChangeTrack){
  if(track.row!==undefined)return '원본 '+track.row+'행'
  const {sheet,group,kind}=track.events[0].item
  return [sheet,group&&group+'번 그룹',kind].filter(Boolean).join(' / ')
}

// 선택 순서나 조회 조건 대신 원본 행 순으로 묶는다. 이동은 모든 회차에서 확인된 도형만 쓴다.
export function changeEntries(tracks:readonly ParcelTrack[],picked:ReadonlySet<ParcelTrack>,round:number,state:HistoryState){
  const rows:{track:ParcelTrack,count:number}[]=[]
  for(const track of tracks){
    if(!picked.has(track))continue
    let count=0
    for(const event of track.events){
      if(event.round>round)break
      if(event.round===round&&event.item.state===state)count+=event.item.count
    }
    if(count)rows.push({track,count})
  }
  return rows
}
