import {test,expect} from '@playwright/test'
import {quickMap} from '../src/features/chat/quickMap'
import {freeQuestion} from '../src/features/chat/freeQuestion'
import {terrainQuestion} from '../src/features/chat/questionText'
import type {Intent} from '../src/features/chat/parcelAnalysis'

// 학습용 입력으로 쓰지 않는 합성 질문이다. 도구와 조건이 모두 맞아야 인정한다.
function label(input:string){
  const metric=(p:Intent)=>[p.scope,p.metric,p.min??'',p.max??'',...(p.radius?[p.radius,p.relation]:[])].join('/')
  try{
    const quick=quickMap(input)
    if(quick){
      if('theme' in quick)return quick.theme.action+'/'+quick.theme.theme?.name
      if('metric' in quick)return metric(quick.metric)
      if('stats' in quick)return 'stats/'+quick.stats.kind
      return 'hold'
    }
    const terrain=terrainQuestion(input)
    if(terrain)return terrain
    const a=freeQuestion(input,{})
    if(!('plan' in a))return 'hold'
    const p=a.plan
    if('scope' in p)return metric(p)
    if(p.tool==='theme')return p.action+'/'+p.theme?.name
    if(p.tool==='buffer')return 'buffer/'+p.radius
    return p.tool
  }catch(error){
    if(!(error instanceof Error)||error.constructor!==Error)throw error
    return 'hold'
  }
}

const checks=[
  ['화면에 보이는 필지 면적을 다 더하면 얼마야?','screen/sum//'],
  ['현재 화면에서 제일 넓은 땅이 얼마나 커?','screen/max//'],
  ['이 화면에 땅은 전부 몇 필지인지 세어 줄래?','screen/count//'],
  ['지금 화면에서 땅 한 필지의 평균 넓이는 얼마야?','screen/mean//'],
  ['전체 0.002㎢ 이상인 필지 수','all/count/2000/'],
  ['현재 화면 0.1헥타르 이하 필지 면적 합계','screen/sum//1000'],
  ['여기 반경 750m 원 그려줘','buffer/750'],
  ['여기 경사가 얼마나 가파른지 보여 줘','slope'],
  ['이 지도 위에 땅 경계선을 겹쳐서 보고 싶어','on/연속지적도'],
  ['지도에 건물 윤곽선을 올려 줄래?','on/건물'],
  ['읍면동 경계선도 표시해 줄 수 있어?','on/읍면동'],
  ['그린벨트 레이어는 잠깐 가려 줘','off/개발제한구역'],
  ['농림지역 레이어 좀 내려줘','off/농림지역'],
  ['지구단위계획구역을 지도 위에 덧씌워 줘','on/지구단위계획'],
  ['이 화면에 있는 도로 공사는 총 몇 군데인지 세어 봐','stats/work'],
  ['지금 지도에서 교통사고가 어디에 집중돼 있는지 보여줘','stats/accident'],
  ['현재 화면에 교통 CCTV 몇 대나 있는지 알려 주세요','stats/camera'],
  ['여기 건물은 대략 몇 동쯤 돼?','stats/building'],
  ['화면 안에 통제 구간이 어디에 몰렸어?','stats/block'],
  ['지도에 표시된 작업 결과를 격자로 집계해 줘','stats/result'],
  ['지금 보는 화면의 주의운전 구간 밀집도','stats/safe'],
  ['내가 보고 있는 화면의 건물 분포도','stats/building']
]
const holds=[
  '서울시 전체 건물 분포를 격자로 보고 싶어','어제 사고가 몇 건 몰렸어?','지적도는 올리지 말아 줘',
  '건물과 그린벨트를 한 번에 올려 줘','공사 빼고 사고만 몇 건인지 세어 줘','지적도 숨겨주지 마',
  '현재 화면에서 0.1 2km² 이하 필지 수','필지 면적을 더해서 카톡으로 공유해 줘','실시간 CCTV 통계',
  '내 위치 500m 안 도로 공사 건수','교통사고 분포하고 공사 밀도도 그려 줘','구역 경계 좀 보여 줘'
]
for(const [q,wanted] of checks)test('공간 질의 · '+q,()=>expect(label(q)).toBe(wanted))
for(const q of holds)test('판단 보류 · '+q,()=>expect(label(q)).toBe('hold'))

const extra=[
  ['지금 보이는 지도에 시군구 경계선을 겹쳐 봐','on/시군구'],
  ['이 지도에 연속지적도 레이어 한번 얹어서 볼 수 있나요?','on/연속지적도'],
  ['자연환경보전지역 레이어 잠깐 감춰 줘','off/자연환경보전지역'],
  ['지도 위에 관리지역을 덧씌워 봐','on/관리지역'],
  ['시도 경계 레이어를 내려 볼래','off/시도'],
  ['여기 교통 통제가 어느 곳에 몰려 있어요?','stats/block'],
  ['현재 화면에서 CCTV가 몇 대인지 세어 봐요','stats/camera'],
  ['지도에 표시된 건축물을 격자로 분석해 줘','stats/building'],
  ['도로 공사 구간이 몇 곳이나 있는지 궁금해','stats/work'],
  ['지금 보이는 화면의 사고가 집중된 곳을 보여 줘','stats/accident'],
  ['이 화면에서 토지 넓이를 전부 더해 줘요','screen/sum//'],
  ['화면에 필지는 대략 몇 개쯤 되나?','screen/count//'],
  ['지금 화면에서 제일 큰 필지의 면적이 궁금해요','screen/max//'],
  ['여기 반경 1km 내 0.006 제곱킬로미터 이하 필지 수','center/count//6000/1000/intersect'],
  ['전체 0.003km² 이상 필지의 평균 넓이','all/mean/3000/'],
  ['현재 화면에 도로 공사랑 사고를 격자로 집계해 줘','hold'],
  ['어젯밤 공사가 어디에 집중됐어?','hold'],
  ['건물 높이는 몇 미터인지 세어봐','hold'],
  ['현재 화면의 필지를 합치고 저장해 줘','hold'],
  ['시군구 경계선 지우고 내 위치를 공유해','hold']
]
for(const [q,wanted] of extra)test('추가 표현 · '+q,()=>expect(label(q)).toBe(wanted))
