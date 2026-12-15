import {groupColors} from '../analysis/bandSelection'
import {project} from '../snap/snapEngine'
import {validDistance,webBudget,type Layer} from '../snap/snap'

export type SavedGroup={no:number,label?:string,kind?:string,count:number,area:number,overlap:number}
export type SavedGroups={
  from:number,to:number,count:number,area:number,overlap:number,groups:SavedGroup[]
  records:{no:number,row:number,source:number,overlap:number}[]
}
export const near=(a:number,b:number)=>Math.abs(a-b)<=Math.max(1e-6,Math.abs(b)*1e-9)
const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0
export const groupNumber=(n:unknown):n is number=>positive(n)&&Number.isInteger(n)&&n<=groupColors.length
export const rowNumber=(n:unknown):n is number=>positive(n)&&Number.isSafeInteger(n)

// 한 행이라도 불일치하면 일반 경계 레이어만 유지하고 잘못된 합계는 표시하지 않는다.
export function restoreGroups(layer:Layer):SavedGroups{
  return validatedGroups(layer).saved
}

// 내보낼 때 면적을 검증한 바로 그 도형을 재사용한다. 복원 화면에는 도형을 보관하지 않는다.
export function validatedGroups(layer:Layer){
  const rows=layer.rows
  if(!rows?.length||rows.length!==layer.faces.length||rows.length>webBudget.features||layer.warning||!layer.xyOnly)
    throw Error('그룹별 2차원 필지와 원본 행을 확인하세요.')
  const {from_m:from,to_m:to}=rows[0].values
  if(!(from===0||validDistance(from))||!validDistance(to)||from>=to)throw Error('거리 구간을 확인하세요.')
  const seen=new Set<number>(),groups=new Map<number,SavedGroup>()
  const faces=project(layer)
  const records:SavedGroups['records']=[]
  let area=0,overlap=0,full=true,clip=true
  for(const [i,{face,values:v}] of rows.entries()){
    const {group_no:no,row_b:row,source_m2:source,area_m2:size,overlap_m2:amount,ratio_pct:ratio}=v
    if(face!==i||!groupNumber(no)||!rowNumber(row)||from!==v.from_m||to!==v.to_m)
      throw Error((i+1)+'번째 필지의 그룹 번호, 원본 행 또는 거리 구간을 확인하세요.')
    if(seen.has(row))throw Error('원본 '+row+'행이 중복됩니다.')
    seen.add(row)
    if(!positive(source)||!positive(size)||!positive(amount)||!positive(ratio)||ratio>100||
      (amount>source&&!near(amount,source))||!near(ratio,Math.min(100,100*amount/source)))
      throw Error('원본 '+row+'행의 면적과 비율을 확인하세요.')
    full=full&&near(size,source)
    clip=clip&&near(size,amount)
    // 좌표를 미터 단위 소수점 여섯 자리로 변환할 때 생기는 경계 오차를 허용한다.
    const geometry=faces[i]
    const measured=geometry.getArea(),length=geometry.getLength()
    if(!(full||clip)||!Number.isFinite(measured+length)||Math.abs(measured-size)>Math.max(1e-6,length*1e-6,size*1e-9))
      throw Error('원본 '+row+'행의 도형과 저장 면적이 다릅니다.')
    const {group_value:label,value_type:kind}=v
    if((label!==undefined||kind!==undefined)&&(typeof label!=='string'||typeof kind!=='string'||
      label.length>32767||!['문자','숫자','논리','없음'].includes(kind)))throw Error('그룹 이름과 자료형을 확인하세요.')
    const group=groups.get(no)??{no,label,kind,count:0,area:0,overlap:0}
    if(group.label!==label||group.kind!==kind)throw Error(no+'번 그룹의 이름과 자료형이 일치하지 않습니다.')
    group.count++
    group.area+=size
    group.overlap+=amount
    groups.set(no,group)
    records.push({no,row,source,overlap:amount})
    area+=size
    overlap+=amount
  }
  if(!Number.isFinite(area+overlap))throw Error('그룹의 면적 합계를 확인하세요.')
  const saved:SavedGroups={from,to,count:rows.length,area,overlap,groups:[...groups.values()].sort((a,b)=>a.no-b.no),records}
  return {saved,faces}
}
