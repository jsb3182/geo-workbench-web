// 동일한 격자·경로·91개 수심 표본을 사용해 전체 궤적 집계와 반복 상세 판독을 비교한다.
import {build} from 'esbuild'
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'

const {outputFiles}=await build({entryPoints:['src/features/site/water.ts'],bundle:true,write:false,format:'esm',platform:'node'})
const engine=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const grid={n:80,d:4,z:new Float64Array(6400).fill(22),owner:new Int32Array(6400).fill(-1)}
for(let i=0;i<6400;i+=79)grid.z[i]=NaN
for(let i=0;i<6400;i+=97)grid.owner[i]=2
const roads=Array.from({length:6},(_,r)=>({ground:r!==3,line:Array.from({length:40},(_,i)=>
  [i%2?158:-168,(i*39+r*11)%340-170])}))
const frames=Array.from({length:91},(_,t)=>({depth:Float32Array.from(grid.z,(_,i)=>(t+i)%4/100)}))
const baseline=()=>frames.map(f=>{
  const {wet,dry,unknown,perRoad}=engine.roadRisk(grid,roads,f.depth)
  return {wet,dry,unknown,perRoad}
})
const compact=()=>engine.roadSeries(grid,roads,frames)
const expected=baseline()
const hash=createHash('sha256').update(JSON.stringify(expected)).digest('hex')
console.log('집계 표본',expected.length,'기준 해시',hash)
const measured=new Map([['반복 상세',baseline]])
if(engine.roadSeries)measured.set('시계열',compact)
for(const [name,run] of measured){
  assert.deepEqual(run(),expected)
  const times=[]
  for(let i=0;i<5;i++){
    const start=performance.now()
    const value=run()
    times.push(Math.round(performance.now()-start))
    assert.deepEqual(value,expected)
  }
  console.log(name,'중앙값 ms',times.toSorted((a,b)=>a-b)[2],'반복 ms',times.join(','))
}
