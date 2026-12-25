import type {Kind} from '../stats/statistics'
import type {Intent} from './parcelAnalysis'
import {compactQuestion} from './questionText'
import {themeCommand,type ThemeCommand} from './themeCommand'

const kinds=[
  ['accident','교통사고',/^(?:교통|도로)?사고$/],
  ['work','도로 공사',/^(?:도로)?공사(?:구간|현장)?$/],
  ['block','교통 통제',/^(?:교통|도로)?통제(?:구간)?$/],
  ['camera','교통 CCTV',/^(?:교통|도로)?(?:cctv|시시티비)$/i],
  ['safe','주의운전',/^주의운전(?:구간)?$/],
  ['building','건물',/^(?:건물|건축물)$/],
  ['result','작업 결과',/^(?:작업결과|분석결과|내자료)$/]
] as const satisfies readonly (readonly [Kind,string,RegExp])[]

export type StatsRequest={kind:typeof kinds[number][0],label:string,query:string}
type QuickMap={stats:StatsRequest}|{metric:Intent}|{theme:ThemeCommand}|{help:string}

const ask='어떤 자료를 볼까요? 현재 화면에서 한 종류씩 집계합니다. 필지 분석은 대상 레이어를 따로 확인하세요.'

// 기준 장소나 기간을 추측하지 않는다. 짧은 표현은 기존 분석기와 동일한 형식으로만 조립한다.
export function quickMap(query:string):QuickMap|undefined{
  if(!query||query.length>160||/[<>@;\x00-\x1f]/.test(query))return
  const raw=compactQuestion(query).replaceAll('·','')
  const q=raw.replace(/^(?:혹시|지금)?(?:(?:지금|현재|내가)?(?:보고있는|보이는|보고있는이|이|현재)?(?:지도|화면)(?:안|위)?(?:에서|의|에|으로)?(?:있는)?|여기서)?/,'')
    .replace(/(?:총|모두)(?=몇)/,'')
    .replace(/(?:좀)?(?:보고싶어|보고싶다|볼래|알고싶어|궁금해|(?:표시해|분석해|보여|알려|세|띄워|열어|그려)(?:줘|쥐|주세요|줄래|주라))요?$/,'')
    .replace(/(?:좀|를|을)$/,'')
  if(/^(?:공간)?통계(?:분석|지도)?$/.test(q))return {help:ask}
  const target=q.match(/^(.+?)(?:이|가|은|는|의|를|을)?(?:몇(?:건|곳|개|채|군데)(?:이나|이야|이죠|있어|있나|있나요|야|인가요|인지)?|얼마나있어|통계(?:지도|분석)?|(?:밀집도|분포|밀도)(?:지도|도)?|건수|개수)(?:가|는|은|를|을|야|요)?$/)
  if(target){
    const layer=kinds.find(([, ,re])=>re.test(target[1]))
    if(layer)return {stats:{kind:layer[0],label:layer[1],query}}
  }
  const parcel=q.match(/^(?:필지|토지|땅)(?:의|이|가)?(몇개|몇필지|평균|평균크기|총넓이|가장큰면적)(?:은|는|야|이야|있어|있나요)?$/)
  if(parcel)return {metric:{scope:'screen',metric:parcel[1].startsWith('몇')?'count':parcel[1].startsWith('평균')?'mean':parcel[1]==='총넓이'?'sum':'max'}}
  if(/주제도|보고싶|볼래|보여쥐|띄워쥐/.test(raw)){
    const layer=q.replace(/^(주제도|레이어)/,'').replace(/(?:주제도|레이어)(?:켜줘|켜|보기)?$/,'')
    if(layer&&!/목록|주제도|설정|모두|전체|전부|꺼|끄|숨|아니|말고|제외|않|지마/.test(layer)){
      try{
        const theme=themeCommand(layer+' 보여줘')
        if(theme?.theme)return {theme}
      }catch{/* 지원하지 않는 레이어와 복합 명령은 기존 확인 흐름에서 처리한다. */}
    }
  }
  if(/통계|밀집도|분포/.test(raw)&&!/필지|면적|침수|일조|강우|표고|경사|데이터출처/.test(raw))
    return {help:'지역·기간·실시간 정보나 여러 종류가 섞인 통계는 바로 계산할 수 없습니다. '+ask}
}
