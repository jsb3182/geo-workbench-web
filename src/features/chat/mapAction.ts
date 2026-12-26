// Natural의 문서 빈도 가중치와 Rasa의 저점수·후보 간격 보류 방식을 적용한다.
// 예문은 이 모듈의 짧은 동작 표현뿐이다. 방문자의 질문이나 지도 객체는 학습하지 않는다.
const training={
  on:['표시해','겹쳐봐','겹쳐서표시해','지도에올려','덧씌워','겹쳐놓아','얹어서봐','얹어봐','띄워봐','켜봐','보이게해'],
  off:['가려','잠깐가려','가려놔','내려','내려봐','치워','감춰','숨겨봐','꺼봐','숨겨놔'],
  count:['몇개야','몇개있는지','몇개나돼','몇개인지세어','개수를세어봐','개수세줘','수량을집계해','몇개쯤되나','몇개있을까'],
  distribution:['격자로집계해','격자로분석해','어디에집중됐어','어느곳에몰려있어','몰린곳','어디가많아','많이모인곳','집중된곳','어느곳에몰렸어','분포를그려','밀집한곳'],
  sum:['면적다더해','면적을더하면','넓이합쳐봐','넓이를모두합산해','면적총합','면적합이얼마야','합치면얼마나돼'],
  mean:['평균넓이','면적평균을내봐','한필지당평균면적','평균크기','평균적으로얼마나넓어','평균은얼마나돼'],
  max:['제일넓은크기','가장큰면적','최대넓이','제일큰게얼마나돼','가장넓은게얼마나커','면적최댓값']
}
type Action=keyof typeof training
const labels=Object.keys(training) as Action[]
function grams(text:string){
  const terms=new Set<string>()
  for(const n of [2,3])for(let i=0;i+n<=text.length;i++)terms.add(text.slice(i,i+n))
  return terms
}

// 한 번만 학습하고, 다른 의도의 최상위 점수와 비교한다. 점수는 성공 확률이 아니다.
function train(){
  const docs=labels.flatMap(action=>training[action].map(t=>({action,terms:grams(t)})))
  const frequency=new Map<string,number>()
  for(const d of docs)for(const t of d.terms)frequency.set(t,(frequency.get(t)??0)+1)
  const weights=new Map([...frequency].map(([t,n])=>[t,(1+Math.log(docs.length/(1+n)))**2]))
  const norm=(terms:Set<string>)=>Math.sqrt([...terms].reduce((sum,t)=>sum+(weights.get(t)??1),0))
  const rows=docs.map(d=>({...d,length:norm(d.terms)}))
  return (text:string):Action|undefined=>{
    const query=grams(text),length=norm(query)
    if(!length)return
    const scores=new Map<Action,number>()
    for(const row of rows){
      let dot=0
      for(const t of row.terms)if(query.has(t))dot+=weights.get(t)!
      scores.set(row.action,Math.max(scores.get(row.action)??0,dot/(length*row.length)))
    }
    const [[best,score],[,next]]=[...scores].sort((a,b)=>b[1]-a[1])
    if(score>=0.32&&score-next>=0.09)return best
  }
}

const classify=train()

// 지역·기간·숫자·예외 조건을 잃지 않도록, 대상과 분리한 동작 구문만 받는다.
export function mapAction(raw:string){
  const text=raw.replace(/^(?:은|는|이|가|도|을|를|의)?(?:좀|잠깐|대략|한번)?/,'')
    .replace(/(?:좀)?(?:보여|알려|궁금해|보고싶어|볼래|볼수있(?:을까|어|나요))?(?:줘|주세요|줄래|주실래)?요?$/,'')
    .replace(/^지도(?:에|위에|상에)/,'').replace(/(?:모두|전부|총|다합쳐)(?=몇)/,'')
    .replace(/몇(?:군데|건|대|개|곳|채|동|필지)/,'몇개').replace(/(?:있|되)는지$/,'있는지')
    .replace(/(해|쳐|어)서$/,'$1').replace(/(세어|집계해|분석해)봐$/,'$1')
  if(!text||text.length>44||!/^[가-힣]+$/.test(text))return
  // 후보에 없는 단어까지 가까운 표현으로 바꿔 실행하지 않는다.
  const rest=text.replace(/(?:평균적으로|얼마나|한필지당|한필지의|최댓값|최대|평균|제일|가장|넓은|큰|크기|면적|넓이|합계|합산해|합치면|합쳐|더하면|더해|총합|합이|전부|모두|다|얼마|넓어|커|몇개|개수|수량|세어|세줘|세봐|있을까|인지|있는지|있어|되나|되죠|돼|쯤|정도|몰려|몰렸어|몰린|모인|집중돼|집중된|집중됐어|밀집한|많이|많아|어디에|어느|어디|곳에|곳|격자|집계해|분석해|분포|그려|표시해|겹쳐|봐|올려|얹어|덧씌워|띄워|켜봐|보이게해|가려|내려|치워|감춰|숨겨|꺼봐|놔|좀|게|로|를|을|은|는|이|가|의|나|야)/g,'')
  if(rest)return
  // 표시와 숨김, 평균과 최댓값 등 상충하는 요청은 높은 유사도만으로 결정하지 않는다.
  const cues:Record<Action,RegExp>={
    on:/표시해|겹쳐|올려|덧씌워|띄워|켜봐|얹어|보이게/,off:/가려|내려|치워|감춰|숨겨|꺼봐/,
    mean:/평균/,max:/제일|가장|최대|최댓/,sum:/합계|더해|더하면|합쳐|합치면|합산|총합|합이/,
    count:/몇개|개수|수량/,distribution:/몰려|몰렸|몰린|모인|집중|밀집|격자|분포|많아/
  }
  const matching=labels.filter(label=>cues[label].test(text))
  if(matching.length===1&&classify(text)===matching[0])return matching[0]
}
