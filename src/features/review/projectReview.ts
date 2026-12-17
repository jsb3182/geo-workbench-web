import {markRaw} from 'vue'
import {compareIssues,type GroupChanges,type ReviewStatus} from './groupChanges'
import type {GroupIssue} from './groupCheck'
import {createReview} from './groupReview'
import {kinds} from './historyWorkbook'
import {parcelHistory,type ParcelTrack} from './parcelHistory'
import {groupNumber,rowNumber,type SavedGroups} from './savedGroups'
import {HistoryLimitError,maxHistoryItems,maxRevisions,replayRevision,trackRevision,type Entry,type RevisionHistory} from './revisionHistory'
import type {GroupSession,ParcelSelection} from './useGroupReview'

// 세 시트는 각각 2만 행이다. 한 행에 여러 오류와 원본 누락이 함께 기록될 수 있다.
const maxRows=20000,maxIssues=maxRows*10+20
const fields=['base','rounds','counts','current','marks','picked','batch'] as const
type Links={faces:Map<number,number>,saved:SavedGroups}

function check(valid:unknown):asserts valid{
  if(!valid)throw Error('검토 기록의 회차, 오류 항목과 필지 연결을 확인하세요.')
}
function list(value:unknown,limit:number):unknown[]{
  check(Array.isArray(value)&&value.length<=limit)
  return value
}
function index(value:unknown,length:number):value is number{
  return typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<length
}
function status(value:unknown):value is ReviewStatus{
  return value==='미검토'||value==='보류'||value==='검토 완료'
}

function checkLink({sheet,kind,row,face,group}:GroupIssue,links:Links){
  const {faces,saved}=links
  if(sheet==='선택 필지'){
    if(row===undefined){
      check(kind==='원본 행 번호 오류'&&face===undefined&&group===undefined)
      return
    }
    check(kind!=='원본 행 번호 오류'&&face===faces.get(row))
    if(face!==undefined)check(kind!=='공간자료 누락'&&group===saved.records[face].no)
    else check(kind==='공간자료 누락'||kind==='엑셀 중복'||(kind==='그룹 번호 오류'&&group===undefined))
    return
  }
  check(row===undefined&&face===undefined)
  const needsGroup=sheet==='그룹 비교'&&['그룹 번호 중복','그룹 합계 다름','그룹 값 다름','그룹 누락'].includes(kind)
  check(needsGroup===(group!==undefined))
  if(kind==='그룹 값 다름'||kind==='그룹 누락'){
    const source=saved.groups.find(g=>g.no===group)
    check(source&&(kind==='그룹 누락'||source.label!==undefined))
  }
}

// 기준과 현재 화면의 마지막 값은 엑셀 행 번호, 과거 회차는 묶인 오류 건수다.
function readIssue(raw:unknown,grouped:boolean,links?:Links):Entry&{excelRow?:number}{
  const values=list(raw,6)
  check(values.length===6)
  const [sheet,kind,row,face,group,value]=values
  check((sheet==='선택 필지'||sheet==='그룹 비교'||sheet==='선택 기준')&&typeof kind==='string'&&kinds.get(sheet)?.has(kind))
  check((row===null||rowNumber(row))&&(face===null||index(face,maxRows))&&(group===null||groupNumber(group)))
  const item:Entry&{excelRow?:number}={sheet,kind,row:row??undefined,face:face??undefined,group:group??undefined,count:1}
  if(grouped){
    check(rowNumber(value)&&value<=maxRows)
    item.count=value
  }else{
    const absent=kind==='엑셀 누락'||kind==='그룹 누락'||kind==='선택 합계 누락'||kind.startsWith('선택 기준 누락 · ')
    if(absent)check(value===null)
    else{
      check(rowNumber(value)&&value>=2&&value<=maxRows+1)
      item.excelRow=value
    }
  }
  if(links)checkLink(item,links)
  return item
}

function encode(item:GroupIssue,count?:number){
  const values=[item.sheet,item.kind,item.row??null,item.face??null,item.group??null,count??item.excelRow??null]
  readIssue(values,count!==undefined)
  return values
}

function indices(parcels:ParcelSelection|undefined,key:'picked'|'batch'){
  const values:number[]=[]
  if(parcels){
    const chosen=parcels.selection[key]
    parcels.tracks.forEach((track,i)=>{if(chosen.has(track))values.push(i)})
    check(values.length===chosen.size)
  }
  return values
}

export function saveReview(session:GroupSession):unknown{
  const {base,history,review,result,parcels}=session
  check(base.count===base.issues.length&&base.count<=maxIssues)
  const rounds=history?.rounds??[]
  check(rounds.length===(history?.steps.length??0)&&rounds.length<=maxRevisions)
  const marks:[number,ReviewStatus,boolean][]=[]
  let current:unknown=result?null:false
  if(result&&'changes' in result){
    check(review&&result.before===base.count&&result.after<=maxIssues&&result.after<=result.changes.length)
    // 대조기는 현재 오류를 먼저 기록한 뒤 기준에만 남은 항목을 붙인다.
    current=result.changes.slice(0,result.after).map(item=>encode(item))
    result.changes.forEach((item,i)=>{
      const mark=review.status(item),chosen=review.selected.has(item)
      if(!chosen&&mark==='미검토')return
      check(status(mark)&&item.state!=='해결')
      marks.push([i,mark,chosen])
    })
  }else check(!review&&(!result||result===base))
  return {
    base:base.issues.map(item=>encode(item)),
    counts:[base.count,...history?.steps.map(step=>step.total)??[],result&&'changes' in result?result.after:null],
    rounds:rounds.map(round=>round.map(item=>encode(item,item.count))),
    current,marks,picked:indices(parcels,'picked'),batch:indices(parcels,'batch')
  }
}

function restoreMarks(result:GroupChanges,marks:unknown[]){
  const review=createReview(result)
  let last=-1
  for(const raw of marks){
    const [i,mark,chosen]=list(raw,3)
    check(index(i,result.changes.length)&&i>last&&status(mark)&&typeof chosen==='boolean')
    const item=result.changes[i]
    check(item.state!=='해결'&&(chosen||mark!=='미검토'))
    review.setStatus(mark,[item])
    if(chosen)review.selected.add(item)
    last=i
  }
  return review
}

function restoreTracks(history:RevisionHistory|undefined,selected:unknown,batch:unknown){
  const values=list(selected,maxHistoryItems),recent=list(batch,values.length)
  if(!values.length)return
  check(history)
  const tracks=parcelHistory(history.steps)
  function choose(numbers:unknown[],picked?:Set<ParcelTrack>){
    const chosen=new Set<ParcelTrack>()
    let last=-1
    for(const i of numbers){
      check(index(i,tracks.length)&&i>last&&(!picked||picked.has(tracks[i])))
      chosen.add(tracks[i])
      last=i
    }
    return chosen
  }
  const picked=choose(values)
  return {tracks,selection:{picked,batch:choose(recent,picked)}}
}

export function restoreReview(data:unknown,saved:SavedGroups):GroupSession{
  check(data&&typeof data==='object'&&!Array.isArray(data)&&Object.keys(data).length===fields.length&&fields.every(key=>Object.hasOwn(data,key)))
  const value=data as Record<typeof fields[number],unknown>
  const links={saved,faces:new Map(saved.records.map((r,i)=>[r.row,i]))}
  function details(raw:unknown):GroupIssue[]{
    return list(raw,maxIssues).map(row=>{
      const {count,...issue}=readIssue(row,false,links)
      return issue
    })
  }
  const issues=details(value.base)
  const base={issues,count:issues.length}
  const rounds=list(value.rounds,maxRevisions)
  const counts=list(value.counts,maxRevisions+2)
  check(counts.length===rounds.length+2&&counts[0]===base.count)
  let history:RevisionHistory|undefined,remaining=maxHistoryItems
  for(const [i,raw] of rounds.entries()){
    const entries=list(raw,remaining).map(row=>readIssue(row,true,links))
    remaining-=entries.length
    const total=entries.reduce((sum,e)=>sum+e.count,0)
    check(total<=maxIssues&&total===counts[i+1])
    const next=replayRevision(issues,history,entries)
    check(next!==history)
    history=next
  }
  const parcels=restoreTracks(history,value.picked,value.batch)
  const marks=list(value.marks,maxIssues*2)
  if(value.current===null||value.current===false){
    check(!marks.length&&counts.at(-1)===null)
    return markRaw({base,history,parcels,result:value.current===null?base:undefined})
  }
  const current=details(value.current)
  check(current.length===counts.at(-1))
  let notice=''
  try{
    // 마지막으로 열어 본 수정본은 직전과 같은 오류이거나 한도 때문에 추가되지 않았을 수 있다.
    check(trackRevision(issues,history,current)===history)
  }catch(error){
    if(!(error instanceof HistoryLimitError))throw error
    notice=error.message+' 이번 비교는 이력에 추가하지 않았습니다.'
  }
  const result=compareIssues(issues,current)
  return markRaw({base,history,parcels,result,notice,review:restoreMarks(result,marks)})
}
