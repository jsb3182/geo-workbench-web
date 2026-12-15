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
