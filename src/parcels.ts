// 백엔드 Parcels.parse와 같은 규칙으로 산지번과 생략된 부번을 해석한다.
const lot=/^(?:(?!산\s)[가-힣]+\s+)*(?:(산)?\s*(\d{1,4})(?:-(\d{1,4}))?|-(\d{1,4}))(?:~+(\d{1,4}))?(?:번지)?(?:\s+(?!산(?:\s|\d|$))[가-힣A-Za-z(（\[][^~]*)?$/
const pad=(n:number)=>String(n).padStart(4,'0')

export function parseParcels(district:string,lots:string):string[]{
  if(!/^[0-9]{10}$/.test(district))throw Error('법정동 코드 10자리가 필요합니다.')
  const ids=new Set<string>()
  let main=0,kind=1,count=0
  for(const part of lots.replaceAll('～','~').split(/[,;\r\n]+/)){
    const text=part.trim().replace(/\s*([-~])\s*/g,'$1')
    if(!text)continue
    const match=lot.exec(text)
    if(!match||text.endsWith('-'))throw Error('지번 형식을 확인하세요.')
    const [,mountain,number,sub,omitted,end]=match
    if(!omitted){
      kind=mountain?2:1
      main=Number(number)
    }
    const suffix=sub??omitted
    const from=suffix?Number(suffix):main
    const to=end?Number(end):from
    count+=to-from+1
    if(!main||!from||to<from||count>1000)throw Error('본번, 부번 범위 또는 최대 건수 1,000건을 확인하세요.')
    for(let i=from;i<=to;i++)ids.add(district+kind+pad(suffix?main:i)+pad(suffix?i:0))
  }
  if(!ids.size)throw Error('지번을 입력하세요.')
  return [...ids]
}
