import {test,expect} from '@playwright/test'
import {analysisMemory} from '../src/features/chat/analysisMemory'
import type {Context,Place} from '../src/features/chat/chatPlan'

const stop=(title:string,x:number):Place=>({title,point:[x,37]})
function path(name:string,method:'line'|'route'='line'):Context{
  return {pair:[stop(name+'역',126),stop(name+'공원',127)],method,previous:[127,37]}
}

test('새 장소를 검색한 뒤에도 처음 경로와 가장 최근 경로의 방향과 조건을 각각 복원한다',()=>{
  const m=analysisMemory()
  const first=path('가람')
  m.remember(first)
  m.remember(path('온새미','route'))
  m.remember({previous:[128,37]})
  expect(m.recall('아까 그 경로 반대로')).toMatchObject({plan:{tool:'route',a:'온새미공원',b:'온새미역',pair:[stop('온새미공원',127),stop('온새미역',126)]}})
  expect(m.recall('처음 두 지점 직선거리')).toMatchObject({plan:{tool:'line',pair:first.pair}})
  expect(m.recall('아까 그 두 곳 도로로')).toMatchObject({plan:{tool:'route',a:'온새미역',b:'온새미공원'}})
  expect(m.recall('맨 처음 경로 반대로 직선으로는?')).toMatchObject({plan:{tool:'line',a:'가람공원',b:'가람역'}})
  expect(m.recall('처음 출발지 좌표')).toMatchObject({plan:{tool:'position',selected:first.pair![0]}})
  expect(m.recall('아까 출발지 기준 반경 500m')).toMatchObject({plan:{tool:'buffer',radius:500,selected:stop('온새미역',126)}})
  expect(m.recall('처음 찾은 곳 반경 1km')).toMatchObject({plan:{tool:'buffer',radius:1000,selected:{point:[128,37]}}})
})

test('최근 주변 검색의 같은 기준점과 후보를 다시 선택하고 없는 번호를 다른 후보로 바꾸지 않는다',()=>{
  const m=analysisMemory()
  const center=stop('가람역',126)
  const items=[{...stop('갑',126.01),meters:900},{...stop('을',126.02),meters:1800}]
  m.remember({nearby:{center,items},previous:center.point})
  m.remember(path('별'))
  expect(m.recall('아까 검색한 2번까지 직선거리')).toMatchObject({plan:{tool:'line',pair:[center,items[1]]}})
  expect(m.recall('아까 검색한 1번 위치')).toMatchObject({plan:{tool:'position',selected:items[0]}})
  expect(m.recall('아까 검색한 1번까지')).toMatchObject({choose:true})
  expect(m.recall('아까 검색한 3번까지 직선거리')).toMatchObject({reply:{text:expect.stringContaining('번호')}})
  m.remember({nearby:{center,items:[]}})
  expect(m.recall('아까 검색한 1번 위치')).toHaveProperty('reply')
})

test('각 대화에서 최근 여섯 분석만 보관하고 처음 기록이 지워져도 다른 곳을 대신 고르지 않는다',()=>{
  const m=analysisMemory()
  m.remember(path('가람'))
  m.remember(path('나루'))
  for(let i=0;i<4;i++)m.remember({previous:[127,37+i/10]})
  expect(m.recall('처음 출발지 좌표')).toMatchObject({plan:{a:'가람역'}})
  expect(analysisMemory().recall('아까 출발지 좌표')).toHaveProperty('reply')
  m.remember({previous:[129,36]})
  expect(m.recall('처음 출발지 좌표')).toHaveProperty('reply')
  expect(m.recall('아까 출발지 좌표')).toMatchObject({plan:{a:'나루역'}})
  m.remember({previous:[128,36]})
  expect(m.recall('아까 출발지 좌표')).toHaveProperty('reply')
  m.clear()
  expect(m.recall('아까 찾은 곳 좌표')).toHaveProperty('reply')
  m.remember(path('새'))
  expect(m.recall('처음 도착지 위치')).toMatchObject({plan:{a:'새공원'}})
})

test('보관한 좌표는 입력과 반환 객체의 사후 변경에 영향을 받지 않는다',()=>{
  const m=analysisMemory()
  const c=path('가람')
  m.remember(c)
  c.pair![0].point[0]=120
  const answer=m.recall('처음 출발지 좌표')
  if(!answer||!('plan' in answer)||!('selected' in answer.plan)||!answer.plan.selected)throw Error('복원된 장소 없음')
  answer.plan.selected.point[0]=121
  expect(m.recall('처음 출발지 좌표')).toMatchObject({plan:{selected:stop('가람역',126)}})
})

test('일반 재질문과 부정·복합 요청은 과거 분석으로 실행하지 않으며 반경 제한도 유지한다',()=>{
  const m=analysisMemory()
  m.remember(path('가람'))
  for(const q of ['반대로','도로로는?','출발지 좌표','여기 반경 500m','거기 반경 1km','아까 거기 중심으로 1키로 동그라미 그려줄래?',
    '아까 그 경로 반대로 하지 마','아까 경로 반대로 그리고 삭제','아까 두 지점 말고 서울역 직선거리','처음 출발지 좌표 공유해줘',
    '아까 출발지 반경 5 00m','처음 도착지 반경 -500m','처음 출발지 반경 100m와 200m','처음 출발지\n좌표','아까 검색한 1번 말고 2번까지 도로로']){
    expect(m.recall(q),q).toBeUndefined()
  }
  expect(()=>m.recall('처음 출발지 반경 9m')).toThrow(/10 m/)
  expect(()=>m.recall('처음 출발지 반경 51km')).toThrow(/50 km/)
})
