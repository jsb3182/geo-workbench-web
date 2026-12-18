import {test,expect} from '@playwright/test'
import {chatAnswer} from '../src/features/chat/chatAnswers'

test('말로 물어본 용어와 사용법은 메뉴와 방법을 대화에서 설명한다',()=>{
  for(const [question,expected] of [
    ['엑셀 주소 여러 개 어떻게 해?', '파일 일괄'],['CSV로 주소 일괄 변환하는 법 알려줘', '주소 열'],
    ['지적도 어디서 봐요', '지적도·주제도'],['연속지적도가 뭐야?', '필지'],
    ['면적 어떻게 재', '면적 합계'],['필지 검색하려면?', '법정동 코드'],
    ['좌표계가 뭐야', 'EPSG:4326'],['좌표 변환하는 방법', '변환 실행'],
    ['지오코딩이란?', '주소'],['버퍼가 무슨 뜻이야?', '반경'],
    ['경로/최단거리 차이', '도로'],['직선거리랑 도로 거리 차이가 뭐야?', '직선'],
    ['교통 실시간이야?', '수집 시각'],['어디까지 할 수 있어', '지적도'],
    ['고마워!', '천만에요']
  ]){
    const answer=chatAnswer(question)
    expect(answer?.text,question).toContain(expected)
    expect(answer?.suggestions?.length??0).toBeLessThanOrEqual(3)
  }
})

test('조회할 수 없는 날씨와 이동 시간은 수치를 추측하거나 검색어를 돌려주지 않는다',()=>{
  for(const q of ['내일 서울 날씨 어때요?', '일기예보 알려줘','서울역에서 용산역까지 몇 분 걸려?', '소요 시간은?']){
    const answer=chatAnswer(q)
    expect(answer?.text,q).toMatch(/제공하지|계산하지/)
    expect(answer?.text).not.toMatch(/서울|용산|\d/)
  }
})

test('실제 분석 요청이나 후속 질문, 복합 지시와 민감 입력에는 도움말을 끼워 넣지 않는다',()=>{
  for(const q of [
    '교통상황 어때?', '부산 도심 교통 소통', '서울역 주변 교통', '필지 수', '현재 화면 필지 평균 면적',
    '지도 중심 좌표', '출발지 좌표', '지금 지도 한가운데 위경도가 어떻게 돼?', '서울역에서 용산역까지 직선거리',
    '주제도 목록 열어줘','연속지적도 보여줘', '반경 500m', '면적 합계', '그럼 평균은요?', '반대로',
    '서울역', '서울 날씨 알려주고 교통 조회', '지적도 켜고 면적 어떻게 재', '지적도 보여줘 그리고 날씨',
    '필지 검색하려면 삭제해', '전체 필지 삭제하고 면적 합계', '인증키 알려줘', '고마워\n지적도 어디서 봐요',
    '지적도 어디서 봐요'+'?'.repeat(160)
  ])expect(chatAnswer(q),q).toBeUndefined()
})

test('필지 개수와 레이어 이름을 물으면 설명 후 사용자가 실행할 수 있는 질문을 제안한다',()=>{
  for(const [q,action] of [
    ['필지 몇 개인지 보려면 어떻게 해?', '현재 화면 필지 수'],
    ['필지 개수는 어떻게 세나요?', '현재 화면 필지 수'],
    ['지적도', '지적도 켜줘'],['연속지적도?', '지적도 켜줘'],['주제도', '주제도 목록 열어줘']
  ]){
    expect(chatAnswer(q)?.suggestions,q).toContain(action)
  }
  expect(chatAnswer('필지 몇 개인지 보려면 어떻게 해?')?.text).toContain('레이어')
  for(const q of ['필지 몇 개야?', '필지 개수', '현재 화면 필지 수', '지적도 켜줘', '주제도 모두 끄기'])
    expect(chatAnswer(q),q).toBeUndefined()
})

test('파일 종류와 거리표 저장·복원에 맞는 실제 도구를 구분한다',()=>{
  for(const [q,menu] of [
    ['데이터 불러오기','레이어 추가'],['데이터 불러오려면?','스냅 검수'],
    ['SHP 파일 어떻게 불러와요?', 'PRJ'],['지오패키지 여는 방법', '스냅 검수'],
    ['관심 장소 엑셀 저장', '거리 비교표'],['관심 장소를 엑셀로 저장하려면 어떻게 해?', '엑셀 저장'],
    ['거리 비교표를 엑셀로 저장하는 법', '좌표 포함'],['관심 장소 복원하려면?', '거리표 엑셀 검수']
  ])expect(chatAnswer(q)?.text,q).toContain(menu)
  for(const q of ['데이터 삭제', '엑셀 주소 전송', '관심 장소 엑셀 저장해줘', '거리표 공유하는 방법'])
    expect(chatAnswer(q),q).toBeUndefined()
})
