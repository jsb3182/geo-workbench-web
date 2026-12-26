import type {GroundMode} from '../terrain/terrain'

// 위치와 통계 질의의 끝 부호만 정리한다. 가운데의 소수점·부정어·복합 조건은 보존한다.
export function compactQuestion(query:string){
  return query.replace(/\s/g,'').replace(/[?？!！。.…~]+$/,'')
}

// 공손한 요청과 말끝만 통일한다. 지명·단위·부정어는 해석기가 검증할 때까지 남겨 둔다.
export function spokenRequest(input:string){
  return input.replace(/\s+/g,' ').replace(/[?？!.~…]+$/,'').trim()
    .replace(/^(?:(?:혹시|저기요|부탁인데|궁금한데|미안한데|있잖아)[, ]+)+/,'')
    .replace(/(?:쥐|주셈|주라|주실래요|주실까요|주실\s*수\s*있(?:어|나요|니|을까)요?|줄\s*수\s*있(?:어|나요|니|을까)요?)$/,'줘')
    .replace(/(찾아|보여|켜|꺼|띄워|알려|그려|재|계산해)\s*(?:줘요?|주세요|줄래요?)$/,'$1줘')
}

// 정확한 지시어만 없애고, 지명이나 기간이 붙으면 화면 통계로 바꾸지 않는다.
export function screenSubject(input:string){
  return compactQuestion(spokenRequest(input)).replace(/^(?:혹시)?(?:지금|현재)?(?:(?:내가)?(?:보고있는|보이는|보는)?(?:이|현재|현)?(?:지도(?!중심)|화면)(?:안|위)?(?:에서|의|에|으로)?(?:있는|보이는|나오는|표시된)?|여기서?)?/,'')
}

export function terrainQuestion(input:string):GroundMode|undefined{
  if(input.length>160||/[\x00-\x1f<>@;]/.test(input))return
  const q=screenSubject(input).replace(/(?:좀)?(?:알려줘|보여줘|그려줘|열어줘|봐줘)$/,'')
  const local=q.replace(/^(?:이지점|지도중심|이지역)?(?:의)?/,'')
  const terrain=local.replace(/(?:좀)?(?:표시해줘|그려봐|보고싶어|보기|볼래|볼수있어|로봐줘)$/,'')
  if(/^등고선(?:을|이|도)?(?:표시|그리기)?$/.test(terrain))return 'contour'
  if(/^(?:(?:3d|삼차원|입체)(?:로)?(?:지형|등고선)(?:을|으로|도|분석)?|(?:지형|등고선)(?:을|도)?(?:3d|삼차원|입체)(?:로|으로)?)(?:한번)?$/i.test(terrain))return 'relief'
  if(/^(?:경사(?:도)?[가이]?)?얼마나가파른(?:지|가요|가)$/.test(local))return 'slope'
  if(/^(?:해발(?:고도)?|고도|표고)(?:가|는)?몇(?:미터|m)(?:인지|야|에요|예요|인가요)?$/i.test(local))return 'elevation'
  const term=local.match(/^(표고|고도|해발고도|경사도?|경사율|지형단면도?|단면도?|고도그래프|누적상승|누적하강|지형분석)(?:를|을|는|이|가)?(?:분석|확인)?(?:해줘|얼마야|얼마나돼)?$/)?.[1]
  if(!term)return
  return term.startsWith('경사')?'slope':term.startsWith('누적')?'climb':
    /단면|그래프/.test(term)?'profile':'elevation'
}
