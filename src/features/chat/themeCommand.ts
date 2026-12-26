import {themes,type Theme} from '../map/themes'

export type ThemeCommand={tool:'theme',label:string,action:'on'|'off'|'clear'|'open',theme?:Theme,opacity?:number}

const help='지적도·주제도는 한 번에 한 항목씩 “지적도 켜줘” 또는 “건물 꺼줘”처럼 요청하세요. “주제도 목록 열어줘”로 항목을 확인할 수 있습니다.'
const aliases=new Map([['지적도','연속지적도'],['지구단위계획구역','지구단위계획'],['그린벨트','개발제한구역']])

// 실제 주제도 목록의 이름과 별칭만 허용한다. 접두어가 겹치면 긴 이름부터 비교한다.
const descriptions=new Map([...aliases,['땅경계선','연속지적도'],['필지경계선','연속지적도'],['건물윤곽선','건물']] as [string,string][])
const subjects=[...themes.map(t=>t.name),...descriptions.keys()].sort((a,b)=>b.length-a.length)
export function mapSubject(q:string){
  const name=subjects.find(t=>q.startsWith(t))
  if(!name)return
  const layer=themes.find(t=>t.name===(descriptions.get(name)??name))
  if(!layer)return
  const rest=q.slice(name.length).replace(/^(?:경계선?)?(?:레이어|주제도)?/,'')
  return {layer,rest}
}

// 장소명이나 필지 조건과 섞어 실행하지 않는다. 시도·건물은 ‘서울시 도봉구청’, ‘건물관리센터’ 같은 장소명도 고려한다.
function mentionsLayer(q:string){
  return /주제도|지적도|레이어|용도지역|행정경계|그린벨트/.test(q)||
    themes.some(t=>t.name!=='시도'&&t.name!=='건물'&&q.includes(t.name))||
    /(?:시도|건물)(?:[을를은는]?(?:경계|지도에|표시|켜|꺼|끄|보여|보이|띄워|숨|감춰|만|말고|제외|안|좀)|$)/.test(q)
}

export function themeCommand(input:string):ThemeCommand|undefined{
  const q=input.replace(/\s/g,'').replace(/[!?.？]+$/,'').replace(/·/g,'')
  if(q.includes('불투명도')){
    const m=input.length<=160&&!/[\x00-\x1f]/.test(input)&&q.match(/^([가-힣]+?)불투명도(?:를)?([1-9]\d|100)%(?:(?:로)?(?:맞춰|바꿔|설정해)(?:줘|주세요)?)?$/)
    if(m){
      const name=aliases.get(m[1])??m[1],theme=themes.find(t=>t.name===name),opacity=Number(m[2])
      if(theme&&opacity%5===0)return {tool:'theme',action:'on',theme,opacity,label:name+' 켜기 · 불투명도 '+opacity+'%'}
    }
    throw Error('한 주제도의 불투명도를 10~100%에서 5% 단위로 지정하세요.')
  }
  const request=input.length<=160&&!/[\x00-\x1f]/.test(input)&&
    q.match(/^(?:지도(?:에서|에))?(.+?)(?:레이어)?(?:을|를|은|는)?(?:지도에)?(?:좀)?(켜기|보기|끄기|숨기기|열기|표시|(?:켜|꺼|보여|띄워|표시해|숨겨|감춰|열어)(?:줘요?|줄래요?|주세요|주시겠어요)?)$/)
  if(request){
    const [,target,verb]=request
    const off=/^(?:끄|꺼|숨|감춰)/.test(verb)
    if(off&&/^(?:(?:지적도)?주제도(?:를)?(?:모두|전부|다)|모든주제도)$/.test(target))
      return {tool:'theme',action:'clear',label:'지적도·주제도 모두 끄기'}
    if(/^(?:지적도)?주제도(?:목록|설정|메뉴)?$/.test(target)&&
       (verb.startsWith('열')||target.endsWith('목록')&&verb.startsWith('보')))
      return {tool:'theme',action:'open',label:'지적도·주제도 목록 열기'}
    const name=target.replace(/경계$/,'')
    const theme=themes.find(t=>t.name===(aliases.get(name)??name))
    if(theme&&!verb.startsWith('열'))
      return {tool:'theme',theme,action:off?'off':'on',label:theme.name+(off?' 끄기':' 켜기')}
  }
  if(mentionsLayer(q))throw Error(help)
}
