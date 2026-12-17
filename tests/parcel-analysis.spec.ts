import {expect,test} from '@playwright/test'
import {feature,shape,type XY} from '../src/core/geo'
import {parseParcelsQuestion,measure,verifyIntent} from '../src/features/chat/parcelAnalysis'
import {rect} from '../src/features/stats/statistics'

const parse=(s:string)=>parseParcelsQuestion(s)!
test('범위, 포함 조건, 면적 비교와 단위를 한 번씩 해석한다',()=>{
  expect(parse('현재 화면에서 1,000㎡ 이상 필지 몇 개야?')).toEqual({scope:'screen',min:1000,metric:'count'})
  expect(parse('여기 반경 1.5km에 완전히 포함된 필지 평균 면적')).toEqual({scope:'center',radius:1500,relation:'within',metric:'mean'})
  expect(parse('거기 반경 500m 안에 있는 필지 면적 합계')).toEqual({scope:'previous',radius:500,relation:'intersect',metric:'sum'})
  expect(parse('서울역 반경 1km에 걸치는 500제곱미터 이하 필지 최대 면적')).toEqual({scope:'place',place:'서울역',radius:1000,relation:'intersect',max:500,metric:'max'})
  expect(parse('전체 필지 중 면적이 0.5ha 이상인 필지 수')).toEqual({scope:'all',min:5000,metric:'count'})
  expect(parse('화면에 보이는 필지 수')).toEqual({scope:'screen',metric:'count'})
  expect(parse('면적 합계')).toBeUndefined()
  expect(parse('서울역에서 용산역까지 최단거리')).toBeUndefined()
})
test('자연스러운 필지 질문도 화면·기준 장소·직전 위치와 포함 관계를 구분한다',()=>{
  for(const q of ['지금 화면에 보이는 땅이 몇 개나 돼요?', '현재 화면 안에 있는 필지 개수 알려줘', '지금 지도에 보이는 필지가 몇 개인가요?']){
    expect(parse(q),q).toEqual({scope:'screen',metric:'count'})
  }
  expect(parse('서울역 근처 500미터 안에 있는 필지가 몇 개야?')).toEqual({scope:'place',place:'서울역',radius:500,relation:'intersect',metric:'count'})
  expect(parse('이 근처 1km 안에 완전히 들어가는 필지 평균 넓이 알려줄래?')).toEqual({scope:'center',radius:1000,relation:'within',metric:'mean'})
  expect(parse('거기서 300m 이내 필지는 몇 개?')).toEqual({scope:'previous',radius:300,relation:'intersect',metric:'count'})
  expect(parse('지도 중심 반경 500m에 걸치는 필지 면적 합계 알려줘')).toEqual({scope:'center',radius:500,relation:'intersect',metric:'sum'})
})
test('거리와 넓이의 천 단위, 쉼표, 헥타르 및 최댓값을 한 번만 반영한다',()=>{
  expect(parse('여기서 1천 미터 이내 1,500㎡ 이상인 땅이 몇 개 있어요?')).toEqual({scope:'center',radius:1000,relation:'intersect',min:1500,metric:'count'})
  expect(parse('강남역 인근 1,000m 안에 있는 필지 중 넓이가 0.5ha 이하인 필지 최대 넓이 알려 주세요')).toEqual({scope:'place',place:'강남역',radius:1000,relation:'intersect',max:5000,metric:'max'})
  expect(parse('지금 화면에서 1천㎡ 이상인 필지의 평균 면적이 얼마야?')).toEqual({scope:'screen',min:1000,metric:'mean'})
  expect(parse('전체 필지 중 가장 넓은 필지의 면적은?')).toEqual({scope:'all',metric:'max'})
  expect(parse('필지 평균 넓이 얼마야?')).toEqual({scope:'all',metric:'mean'})
  expect(parse('화면에 있는 땅 중 2헥타르 이하인 땅의 총 넓이')).toEqual({scope:'screen',max:20000,metric:'sum'})
})
test('길찾기·직선 후속 질문·반경 그리기·지도·교통·단순 면적은 기존 해석기에 맡긴다',()=>{
  for(const q of ['서울역에서 용산역까지 길찾기', '그럼 직선으로는?', '이 근처 1km 안에 원 그려줘',
    '서울역 근처 500미터 반경', '지금 화면의 평균 교통 속도 알려줘', '지도에서 서울역 찾아줘', '지도에서 토지이용계획 찾아줘',
    '여기 반경 500m', '면적 합계', '넓이 알려줘', '서울역 주변 교통 상황이 어때?']){
    expect(parse(q),q).toBeUndefined()
  }
})
test('자연어에서도 숫자·조건·위치가 모호하거나 개인정보를 요구하면 거부한다',()=>{
  for(const q of ['지금 화면의 필지 공시지가 알려주세요','서울역 근처 500미터 이내 땅 소유주 이름',
    '여기서 1,20m 이내 필지 수','거기서 0.5m 이내 필지 수','여기서 1천km 안에 있는 땅 수',
    '여기서 500㎡ 안에 있는 필지 수','전체 1천2백㎡ 이상 필지 수','땅 0ha 이하 개수',
    '이 근처 필지가 몇 개나 돼요?', '거기서 300m 또는 500m 이내 필지는 몇 개?',
    '서울역 근처 500m 이내에서 1,000㎡ 이상 2ha 이하 필지 개수','여기서 500m 안에 완전히 들어가지 않는 필지 평균 넓이',
    '지금 화면에 보이는 땅 최대 넓이와 필지 수', '이 근처 2km 안에 있는 필지 중 제일 넓은 필지는?']){
    expect(()=>parse(q),q).toThrow()
  }
})
test('전문 용어의 조사를 지가 조회로 오해하지 않고 여러 기준점과 분리된 개인정보는 거부한다',()=>{
  expect(parse('지금 화면에서 보이는 토지가 몇 필지야?')).toEqual({scope:'screen',metric:'count'})
  expect(parse('서울역에서 용산역까지가 몇 km야?')).toBeUndefined()
  expect(parse('목적지가 어디야?')).toBeUndefined()
  for(const q of ['서울역에서 용산역 근처 500m 이내 필지 수','여기와 서울역 주변 500m 안의 필지 수',
    '지도 중심과 서울역 근처 500m 이내 필지 수','서울 010 0000 0000 근처 500m 안에 있는 필지 수',
    '가상 소유 자 반경 1km에 있는 필지 수','전체 필지별 지가 알려줘']){
    expect(()=>parse(q),q).toThrow()
  }
})
test('모호한 조건·다중 명령·데이터 변경·임의 모델 응답은 실행하지 않는다',()=>{
  for(const q of ['필지 삭제하고 전체 면적 합계','여기 반경 9m 필지 수','전체 필지 20㎡ 이상 50㎡ 이하 개수',
    '여기 반경 300m 필지 평균 면적과 합계','여기 반경 500m, 2km 필지 수','필지 소유자 찾아줘',
    '현재 화면 120㎡ 초과 필지 수','서울역 주변 필지 몇 개','현재 화면 필지 공유해','반경 0.5m 필지 수',
    '현재 화면 필지 1,20㎡ 이상 개수','여기 반경 3km에 포함되지 않는 필지 수','현재 화면에서 1평 이상 필지 수']){
    expect(()=>parse(q),q).toThrow()
  }
  const p=parse('현재 화면 필지 수')
  expect(()=>verifyIntent(p,{...p,metric:'max'})).toThrow()
  expect(()=>verifyIntent(p,{...p,token:'bad'})).toThrow()
  expect(()=>verifyIntent(p,{...p})).not.toThrow()
})
test('경계에 걸친 면은 전체 면적을 쓰고 구멍·다중 면과 비면 자료를 구분한다',()=>{
  const box=(w:number,s:number,e:number,n:number)=>feature(shape(rect(200000+w,600000+s,200000+e,600000+n)))
  const a=box(-10,-10,10,10),b=box(18,-2,22,2)
  const multi=feature({type:'MultiPolygon',coordinates:[(box(100,0,105,5).geometry as any).coordinates,(box(110,0,115,5).geometry as any).coordinates]})
  const rows=[a,b,multi,feature({type:'Point',coordinates:[127,38]})]
  const center:XY=[127,38]
  const run=(s:string)=>measure(parse(s),rows,[127,38,127.00004,38.00004],center)
  expect(run('현재 화면 필지 수')).toMatchObject({count:1,value:1,source:3})
  expect(run('현재 화면 필지 면적 합계').value).toBeCloseTo(400,2)
  expect(run('전체 필지 평균 면적').value).toBeCloseTo(466/3,2)
  expect(run('전체 필지 최대 면적').value).toBeCloseTo(400,2)
  expect(run('지도 중심 반경 20m 필지 수').value).toBe(2)
  expect(run('지도 중심 반경 20m에 완전히 포함된 필지 수').value).toBe(1)
  expect(run('전체 500㎡ 이상 필지 수').value).toBe(0)
  expect(run('전체 500㎡ 이상 필지 평균 면적').value).toBeNull()
  expect(run('전체 50㎡ 이하 필지 수').value).toBe(2)
  ;(a.geometry as any).coordinates.push((box(-8,-8,8,8).geometry as any).coordinates[0].reverse())
  expect(run('전체 필지 최대 면적').value).toBeCloseTo(144,2)
  expect(()=>measure(parse('전체 필지 수'),[],[])).toThrow()
})
