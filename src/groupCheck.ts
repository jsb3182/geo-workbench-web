import readXlsxFile from 'read-excel-file/universal-single-thread'
import {checkedBook} from './tableIO'
import {groupNumber,near,rowNumber,type SavedGroups} from './savedGroups'

export type GroupCheck={count:number,issues:string[]}
const equal=(n:unknown,b:number)=>typeof n==='number'&&Number.isFinite(n)&&near(n,b)

export async function checkGroupBook(saved:SavedGroups,bytes:Uint8Array):Promise<GroupCheck>{
  const sheets=await readXlsxFile(checkedBook(bytes,true),{trim:false})
  function sheet(name:string,headers:string[]){
    const found=sheets.filter(s=>s.sheet===name)
    const data=found[0]?.data
    if(found.length!==1||!data?.length||headers.some((h,i)=>h!==data[0][i]))
      throw Error('선택 그룹 엑셀의 '+name+' 시트와 열을 확인하세요.')
    return data.slice(1)
  }
  const detail=sheet('선택 필지',['그룹 번호','원본 행','필지 면적(㎡)','교차 면적(㎡)','교차 비율'])
  const summary=sheet('그룹 비교',['그룹 번호','속성값','자료형','고유 필지 수','교차 면적(㎡)'])
  const settings=sheet('선택 기준',['항목','적용값'])
  const check:GroupCheck={count:0,issues:[]}
  function issue(message:string){
    check.count++
    if(check.issues.length<10)check.issues.push(message)
  }
  const values=new Map(settings.map(r=>[r[0],r[1]]))
  if(values.size!==settings.length)issue('선택 기준 중복')
  if(values.get('시작(m)')!==saved.from||values.get('끝(m)')!==saved.to)issue('거리 구간 다름')
  if(values.get('고유 필지 수')!==saved.count||!equal(values.get('교차 면적 합계(㎡)'),saved.overlap))issue('선택 기준 합계 다름')
  const rows=new Map(saved.records.map(r=>[r.row,r]))
  const seen=new Set<number>()
  for(const [i,[no,row,source,overlap,ratio]] of detail.entries()){
    if(!rowNumber(row)||!groupNumber(no)){issue('엑셀 '+(i+2)+'행 번호 오류');continue}
    const prefix='원본 '+row+'행 · '
    if(seen.has(row)){issue(prefix+'엑셀 중복');continue}
    seen.add(row)
    const item=rows.get(row)
    if(!item){issue(prefix+'공간자료 누락');continue}
    if(no!==item.no)issue(prefix+'그룹 다름')
    if(!equal(source,item.source)||!equal(overlap,item.overlap))issue(prefix+'면적 다름')
    if(!equal(ratio,Math.min(1,item.overlap/item.source)))issue(prefix+'비율 다름')
  }
  for(const row of rows.keys())if(!seen.has(row))issue('원본 '+row+'행 · 엑셀 누락')
  const total=summary.pop()
  if(!total||total[0]!=='선택 합계'||total[3]!==saved.count||!equal(total[4],saved.overlap))issue('선택 합계 다름')
  const numbers=new Set<number>()
  for(const [no,label,kind,count,amount] of summary){
    if(!groupNumber(no)||numbers.has(no)){issue('그룹 번호 오류 또는 중복');continue}
    numbers.add(no)
    const group=saved.groups.find(g=>g.no===no)
    // 엑셀에는 남지만 도형이 없는 0건 그룹은 정상이다.
    if(count!==(group?.count??0)||!equal(amount,group?.overlap??0))issue(no+'번 그룹 합계 다름')
    if(group?.label!==undefined&&(group.label!==label||group.kind!==kind))issue(no+'번 그룹 값 다름')
  }
  if(numbers.size!==values.get('선택 그룹 수')||saved.groups.some(g=>!numbers.has(g.no)))issue('그룹 목록 다름')
  return check
}
