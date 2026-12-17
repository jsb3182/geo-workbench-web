import {webLimit} from '../snap/snap'
import {trackTitle,type ChangeSlice} from './parcelHistory'
import {changeCounts} from './historySummary'

type Item={round:number,state:string,row?:number,count:number}
type Parcel=Item&{row:number,group:number}
type Summary=Item&{title:string}
type Detail=Item&{sheet:string,kind:string,group?:number}
type Files={parcels?:Parcel[],book?:{summary:Summary[],details:Detail[]}}
type Source='GeoPackage'|'도형 없음'|'오류 상세'
export const differenceReasons=['누락','중복','건수 불일치','목록 외','회차·유형 불일치','항목 불일치'] as const
type Reason=typeof differenceReasons[number]
export type DifferenceFilter=Reason|''
type Section={
  source:Source,notice:string,expected:number,actual:number,expectedCount:number,actualCount:number,
  counts:Partial<Record<Reason,number>>
}
export type Difference={source:Source,reason:Reason,title:string,row?:number,face?:number,position?:number,expected?:number,actual?:number,fileScope?:string}
export type CheckReport={sections:Section[],differences:Difference[]}
export type CheckRequest={change:ChangeSlice,files:File[]}

export function chooseFiles(files:File[]){
  if(!files.length||files.length>2)throw Error('저장한 파일을 한 종류에 하나씩 선택하세요.')
  const chosen:{gpkg?:File,xlsx?:File}={}
  for(const file of files){
    if(!file.size||file.size>webLimit)throw Error('빈 파일은 제외하고 파일마다 20MB 이하로 선택하세요.')
    const kind=/\.gpkg$/i.test(file.name)?'gpkg':/\.xlsx$/i.test(file.name)?'xlsx':undefined
    if(!kind||chosen[kind])throw Error('GeoPackage와 엑셀은 각각 한 개씩 선택하세요.')
    chosen[kind]=file
  }
  return chosen
}

type Expected={title:string,count:number,group?:number,row?:number,face?:number}
const detailKey=({row,sheet,kind,group}:Omit<Detail,'round'|'state'>)=>JSON.stringify([row,sheet,kind,group])

// 각 파일의 순서는 무시한다. 엑셀 상세의 오류 유형은 한 필지 안에서도 여럿일 수 있다.
export function checkHistory(change:ChangeSlice,files:Files):CheckReport{
  const counts=changeCounts(change)
  const parcels=new Map<number,Expected>(),summary=new Map<number|string,Expected>(),details=new Map<string,Expected>()
  for(const [index,track] of change.tracks.entries()){
    const title=trackTitle(track),count=counts[index]
    if(track.face!==undefined){
      parcels.set(track.row!,{title,count,row:track.row,face:track.face,group:track.events[0].item.group})
      continue
    }
    summary.set(track.row??title,{title,count,row:track.row})
    if(files.book)for(const {item} of track.events){
      const key=detailKey(item)
      const label=track.row===undefined?title:title+' · '+item.kind
      details.set(key,{title:label,row:track.row,count:item.count+(details.get(key)?.count??0)})
    }
  }

  const differences:Difference[]=[],sections:Section[]=[]
  function compare<T extends Item,K extends number|string>(source:Source,expected:Map<K,Expected>,rows:T[]|undefined,key:(item:T)=>K){
    if(!expected.size&&!rows)return
    const counts:Section['counts']={}
    const notice=!rows?'파일 누락':!expected.size?'대상 외 파일':''
    const seen=new Set<K>()
    let expectedCount=0,actualCount=0
    function add(reason:Reason,match?:Expected,item?:Item,position?:number){
      counts[reason]=(counts[reason]??0)+1
      // 도형 번호는 검증된 원본에서만 받는다. 파일의 순번이나 임의 문자열로 연결하지 않는다.
      const row=match?.row??item?.row
      const title=match?.title??(row===undefined?'원본 행 없음':'원본 '+row+'행')
      const fileScope=item&&(item.round!==change.round||item.state!==change.state)?item.round+'차 '+item.state:undefined
      differences.push({source,reason,title,row,face:match?.face,position,expected:match?.count,actual:item?.count,fileScope})
    }
    for(const [index,item] of (rows??[]).entries()){
      actualCount+=item.count
      if(!Number.isSafeInteger(actualCount))throw Error('파일의 건수 합계를 확인하세요.')
      const id=key(item),match=expected.get(id)
      const position=index+1
      if(item.round!==change.round||item.state!==change.state)
        add('회차·유형 불일치',match,item,position)
      if(seen.has(id))add('중복',match,item,position)
      else if(!match)add('목록 외',match,item,position)
      // 같은 행이 반복돼도 각 행의 속성과 건수는 별도로 비교한다.
      if(match){
        if(('group' in item&&source==='GeoPackage'&&item.group!==match.group)||
           ('title' in item&&item.title!==match.title))add('항목 불일치',match,item,position)
        if(item.count!==match.count)add('건수 불일치',match,item,position)
      }
      seen.add(id)
    }
    for(const [id,item] of expected){
      expectedCount+=item.count
      if(!seen.has(id))add('누락',item)
    }
    sections.push({source,notice,expected:expected.size,actual:rows?.length??0,expectedCount,actualCount,counts})
  }
  compare('GeoPackage',parcels,files.parcels,item=>item.row)
  compare('도형 없음',summary,files.book?.summary,item=>item.row??item.title)
  if(files.book)compare('오류 상세',details,files.book.details,detailKey)
  return {sections,differences}
}
