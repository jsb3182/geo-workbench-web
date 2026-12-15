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
