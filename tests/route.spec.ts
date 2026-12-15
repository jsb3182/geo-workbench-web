import {test,expect} from '@playwright/test'
import {roadNetwork,parseRequest,verifyIntent} from '../src/features/roads/routing'
import {readRoadFiles} from '../src/features/roads/roadFiles'

const nodes='NODE_ID,NODE_NAME\n001,시청역\n002,공원\n003,종점\n004,공원\n005,외딴역'
const links='LINK_ID,F_NODE,T_NODE,LENGTH\n긴길,001,003,5000\n동문,001,002,305.5\n지름길,001,002,300.25\n서문,002,003,580'
const files=(...texts:string[])=>texts.map((s,i)=>new File([s],i+'.csv'))

test('방향, 평행 링크, 고립 노드, 중복 지명을 구별한다',async()=>{
  const graph=await readRoadFiles(files(links,nodes))
  const result=graph.route('시청역','003')
  expect(result.meters).toBe(880.25)
  expect(graph.info().example).toBe('001에서 003까지 최단거리 알려줘')
  expect(result.steps.map(s=>s.id)).toEqual(['지름길','서문'])
  expect(graph.route('001','시청역').meters).toBe(0)
  expect(()=>graph.route('003','001')).toThrow('연결')
  expect(()=>graph.route('001','외딴역')).toThrow('연결')
  expect(()=>graph.route('공원','003')).toThrow('002, 004')
  expect(()=>graph.route('없음','003')).toThrow('찾을 수')
})

test('KTDB 킬로미터를 미터로 바꾸고 도보와 센트로이드 연결은 제외한다',async()=>{
  const graph=await readRoadFiles(files('node,label\n1,출발\n2,중간\n3,도착',
    'i,j,Length,Modes,Type\n1,3,0.01,c,999\n1,3,0.05,p,102\n1,2,0.15,cp,102\n2,3,1.23,c,106'))
  expect(graph.route('출발','도착').meters).toBe(1380)
  const net=new File(['t nodes\na 1 123 456 0 0 0 기점\na 2 432 527 0 0 0 종점\nt links\na 1 2 1.25 c 101 2 2'], 'roads.211')
  expect((await readRoadFiles([net])).route('기점','종점').meters).toBe(1250)
  expect((await readRoadFiles([net])).route('1','2').meters).toBe(1250)
})

test('잘못된 자료를 부분 경로로 처리하지 않는다',async()=>{
  for(const extra of ['\nx,001,003,-1','\nx,001,003,NaN','\nx,009,003,100','\nx,001,003,']){
    await expect(readRoadFiles(files(nodes,links+extra))).rejects.toThrow()
  }
  await expect(readRoadFiles(files(nodes+'\n001,중복',links))).rejects.toThrow()
})

test('챗봇에서 도착지 누락, 없는 지명 생성, 방향 반전, 시간 질의를 거른다',()=>{
  const query='시청역에서 종점까지 최단거리 알려줘'
  const pair={origin:'시청역',destination:'종점'}
  expect(parseRequest(query)).toEqual(pair)
  expect(parseRequest('시청역 → 종점')).toEqual(pair)
  expect(verifyIntent(query,pair)).toEqual(pair)
  expect(()=>verifyIntent(query,{origin:'시청역',destination:'없는역'})).toThrow()
  expect(()=>verifyIntent(query,{origin:'종점',destination:'시청역'})).toThrow()
  expect(()=>verifyIntent('12345에서 67890까지',{origin:'123',destination:'678'})).toThrow()
  expect(()=>verifyIntent('12345에서 67890까지',{origin:'12345',destination:'890'})).toThrow()
  expect(()=>parseRequest('종점까지')).toThrow()
  expect(()=>parseRequest('시청역에서 종점까지 몇 분 걸려?')).toThrow()
  expect(()=>parseRequest('시청역에서 종점까지 말고 공원까지')).toThrow()
  expect(()=>parseRequest('127.02,37.2에서 종점까지')).toThrow()
  expect(()=>parseRequest('시청역에서 종점까지 소요 시간')).toThrow()
  expect(()=>parseRequest('시청역에서 공원 경유 종점까지')).toThrow()
  expect(roadNetwork().route('솔빛역','한강공원').meters).toBe(1850)
})

test('최단거리 챗봇은 브라우저에서 도로망을 교체하고 예전 결과를 지운다',async({page})=>{
  await page.goto('./')
  await page.getByRole('button',{name:/AI 브리핑/}).click()
  await page.getByRole('button',{name:'최단거리 챗봇'}).click()
  const drawer=page.locator('aside')
  const run=()=>drawer.getByRole('button',{name:'최단거리 분석'}).click()
  const sent:string[]=[]
  page.on('request',req=>{if(req.method()==='POST'||req.url().includes('127.0.0.1:18762'))sent.push(req.method())})
  await run()
  await expect(drawer).toContainText('1,850 m')
  await drawer.getByLabel('도로망 파일').setInputFiles([nodes,links].map((s,i)=>({name:i+'.csv',mimeType:'text/csv',buffer:Buffer.from(s)})))
  await expect(drawer).toContainText('노드 5개')
  await expect(drawer).not.toContainText('1,850 m')
  const question=drawer.getByLabel('경로 질문')
  await question.fill('시청역에서 종점까지 최단거리 알려줘')
  await run()
  await expect(drawer).toContainText('880.25 m')
  await expect(drawer.locator('.distance')).toBeInViewport()
  await question.fill('종점에서 시청역까지')
  await run()
  await expect(drawer).toContainText('연결')
  await expect(drawer).not.toContainText('880.25 m')
  expect(sent).toEqual([])
})
