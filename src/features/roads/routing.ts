import TinyQueue from 'tinyqueue'

type Node={id:string,name:string}
type Edge={id:string,to:string,meters:number}
export type Trip={origin:string,destination:string}
export type Result={meters:number,start:Node,end:Node,steps:(Edge&{name:string})[]}
const format='출발지에서 도착지까지 형식으로 노드명이나 번호를 두 곳 입력하세요.'

export function checkQuestion(text:string){
  if(!text.trim() || text.length>160 || /[<>\r\n]/.test(text.replace('->','')))throw Error(format)
  if(/\d+\.\d+|까지.*까지|에서.*에서|말고|제외|빼고/.test(text))throw Error(format)
  if(/몇\s*(분|시간)|실시간|교통량|최소\s*시간|소요|도착\s*시간|얼마나\s*걸|최단\s*시간|빠른|최속|경유|거쳐|통행료|직선거리|도보|자전거|대중교통|버스\s*경로|택시비|우회|왕복/.test(text))
    throw Error('도로망에서 두 노드 간 최단거리만 계산할 수 있습니다.')
}

export function verifyIntent(text:string,value:unknown):Trip{
  checkQuestion(text)
  const {origin,destination}=(value||{}) as Trip
  if(typeof origin!=='string'||typeof destination!=='string'||!origin.trim()||!destination.trim()||
    !text.includes(origin)||!text.includes(destination,text.indexOf(origin)+origin.length))throw Error(format)
  const start=text.indexOf(origin),end=text.indexOf(destination,start+origin.length)
  for(const [part,pos] of [[origin,start],[destination,end]] as const){
    if(/^\d+$/.test(part)&&(/\d/.test(text[pos-1]||'')||/\d/.test(text[pos+part.length]||'')))throw Error(format)
  }
  return {origin,destination}
}

export function parseRequest(text:string):Trip{
  checkQuestion(text)
  const pair=text.trim().match(/^(?:노드\s+)?(.+?)\s*(?:에서|부터|→|->)\s*(?:노드\s+)?(.+?)(?:\s*까지.*|\s+최단\s*(?:거리|경로).*|$)/u)
  if(!pair)throw Error(format)
  return verifyIntent(text,{origin:pair[1].trim(),destination:pair[2].trim()})
}

export class Network{
  private nodes=new Map<string,string>()
  private names=new Map<string,string|string[]>()
  private adjacent=new Map<string,Edge[]>()
  private links=0
  private skipped=0
  constructor(readonly label:string){}
  addNode(id:string,name=''){
    if(!id||this.nodes.has(id))throw Error('노드 번호가 비었거나 중복됩니다.')
    this.nodes.set(id,name)
    if(!name)return
    const prior=this.names.get(name)
    if(Array.isArray(prior))prior.push(id)
    else this.names.set(name,prior?[prior,id]:id)
  }
  addLink(from:string,to:string,length:string,id:string,ktdb:boolean,modes='',type=''){
    if(!this.nodes.has(from)||!this.nodes.has(to))throw Error('링크에 해당하는 노드가 없습니다. 같은 버전의 파일을 선택하세요.')
    const meters=Number(length)*(ktdb?1000:1)
    if(!/^(?:\d+\.?\d*|\.\d+)$/.test(length)||!Number.isFinite(meters)||meters<=0||meters>1e7)
      throw Error('링크 길이는 양수여야 합니다.')
    // KTDB에서 자동차 통행이 불가능한 링크와 분석용 가상 연결을 제외한다.
    if(ktdb && ((modes && !/c/i.test(modes))||type==='999')){this.skipped++;return}
    const edge={id:id||from+' → '+to,to,meters}
    const list=this.adjacent.get(from)
    if(list)list.push(edge)
    else this.adjacent.set(from,[edge])
    this.links++
  }
  info(){
    if(!this.links)throw Error('분석 가능한 도로 링크가 없습니다.')
    const [id,edges]=this.adjacent.entries().next().value!
    return {label:this.label,nodes:this.nodes.size,links:this.links,skipped:this.skipped,
      example:id+'에서 '+edges[0].to+'까지 최단거리 알려줘'}
  }
  private resolve(input:string):Node{
    const id=this.nodes.has(input)?input:this.names.get(input)
    if(!id)throw Error('‘'+input+'’ 노드를 찾을 수 없습니다. 정확한 명칭 또는 번호를 입력하세요.')
    if(Array.isArray(id))throw Error('‘'+input+'’이 '+id.length+'곳입니다. 번호로 구분하세요. '+id.slice(0,6).join(', ')+(id.length>6?' …':''))
    return {id,name:this.nodes.get(id)||id}
  }
  route(origin:string,destination:string):Result{
    const start=this.resolve(origin),end=this.resolve(destination)
    const queue=new TinyQueue([{id:start.id,d:0}],(a,b)=>a.d-b.d)
    const best=new Map([[start.id,0]])
    const prev=new Map<string,{from:string,edge:Edge}>()
    while(queue.length){
      const {id,d}=queue.pop()!
      if(d!==best.get(id))continue
      if(id===end.id){
        const steps:Result['steps']=[]
        for(let cursor=id;cursor!==start.id;){
          const {from,edge}=prev.get(cursor)!
          steps.push({...edge,name:this.nodes.get(cursor)||cursor})
          cursor=from
        }
        return {meters:d,start,end,steps:steps.reverse()}
      }
      for(const edge of this.adjacent.get(id)||[]){
        const next=d+edge.meters
        if(next>=(best.get(edge.to)??Infinity))continue
        prev.set(edge.to,{from:id,edge})
        best.set(edge.to,next)
        queue.push({id:edge.to,d:next})
      }
    }
    throw Error('해당 방향으로 연결된 도로가 없습니다. 노드 번호와 통행 방향을 확인하세요.')
  }
}

export function roadNetwork(){
  const demo=new Network('가상 도로망')
  for(const [id,name] of [['1','솔빛역'],['2','나루사거리'],['3','한강공원'],['4','샛별교']])demo.addNode(id,name)
  for(const [i,j,m] of [['1','2','650'],['2','3','1200'],['1','3','2450'],['3','4','920'],['4','1','1090']])
    demo.addLink(i,j,m,'L'+i+j,false)
  return demo
}
