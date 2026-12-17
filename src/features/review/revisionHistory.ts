import type {GroupIssue} from './groupCheck'
import {issueKey,unavailable} from './groupChanges'
import {maxHistoryItems,maxRevisions,type HistoryState} from './historySummary'

export {historyStates,maxHistoryItems,maxRevisions,type HistoryState} from './historySummary'
export class HistoryLimitError extends RangeError {}
export type Entry=Pick<GroupIssue,'sheet'|'kind'|'row'|'group'|'face'>&{count:number}
export type HistoryItem=Entry&{state:HistoryState}
export type Revision={total:number,counts:Record<HistoryState,number>,items:HistoryItem[]}
export type RevisionHistory={steps:Revision[],rounds:Entry[][],latest:Map<string,Entry>,peaks:Map<string,number>}

function entryId(issue:GroupIssue){
  // 번호가 없는 항목은 재입력 여부만 확인하고 전후 연결에는 쓰지 않는다.
  return issueKey(issue)??'?'+issue.sheet+'|'+issue.kind
}

function collect(issues:GroupIssue[]){
  const entries=new Map<string,Entry>()
  for(const issue of issues){
    const {sheet,kind,row,group,face}=issue
    const id=entryId(issue)
    const entry=entries.get(id)
    if(entry){
      entry.count++
      if(entry.group!==group)entry.group=undefined
    }else entries.set(id,{sheet,kind,row,group,face,count:1})
  }
  return entries
}

function sameCounts(a:Map<string,Entry>,b:Map<string,Entry>){
  if(a.size!==b.size)return false
  for(const [id,item] of a)if(b.get(id)?.count!==item.count)return false
  return true
}

export function trackRevision(base:GroupIssue[],previous:RevisionHistory|undefined,current:GroupIssue[]):RevisionHistory{
  return advance(base,previous,collect(current),current.length)
}

// 여러 번 나온 오류는 건수로만 보관하고 복원할 때에도 같은 오류를 다시 펼치지 않는다.
export function replayRevision(base:GroupIssue[],previous:RevisionHistory|undefined,entries:Entry[]){
  const latest=new Map(entries.map(entry=>[entryId(entry),entry]))
  if(latest.size!==entries.length)throw Error('수정 이력에 중복된 항목이 있습니다.')
  return advance(base,previous,latest,entries.reduce((sum,item)=>sum+item.count,0))
}

function advance(base:GroupIssue[],previous:RevisionHistory|undefined,latest:Map<string,Entry>,total:number):RevisionHistory{
  const before=previous?.latest??collect(base)
  if(previous&&sameCounts(before,latest))return previous
  const steps=previous?.steps??[]
  if(steps.length>=maxRevisions)throw new HistoryLimitError('수정 이력은 최대 20회입니다.')
  const remaining=maxHistoryItems-steps.reduce((n,step)=>n+step.items.length,0)
  const absentBefore=unavailable(before.values()),absentAfter=unavailable(latest.values())
  const peaks=new Map(previous?.peaks)
  const counts:Revision['counts']={지속:0,재발:0,신규:0,해결:0,'확인 필요':0}
  const items:HistoryItem[]=[]
  function record(issue:Entry,state:HistoryState,count:number){
    if(count<=0)return
    if(items.length>=remaining)throw new HistoryLimitError('수정 이력은 누적 10만 항목까지입니다.')
    counts[state]+=count
    items.push({...issue,state,count})
  }

  for(const [id,item] of before){
    const next=latest.get(id)
    if(!issueKey(item)){
      if(!next)record(item,'확인 필요',item.count)
      continue
    }
    peaks.set(id,Math.max(peaks.get(id)??0,item.count))
    record(item,absentAfter(item)?'확인 필요':'해결',item.count-(next?.count??0))
  }
  for(const [id,item] of latest){
    const prior=before.get(id)?.count??0
    if(!issueKey(item)){
      record(item,'확인 필요',prior+item.count)
      continue
    }
    const same=Math.min(prior,item.count)
    record(item,'지속',same)
    if(absentBefore(item))record(item,'확인 필요',item.count-same)
    else{
      // 2건 → 1건 → 3건이면 지속 1건, 재발 1건, 과거 최대치를 넘은 신규 1건이다.
      const known=Math.min(peaks.get(id)??0,item.count)
      record(item,'재발',known-same)
      record(item,'신규',item.count-known)
    }
  }
  const rounds=[...previous?.rounds??[],[...latest.values()]]
  return {steps:[...steps,{total,counts,items}],rounds,latest,peaks}
}
