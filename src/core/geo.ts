import proj4 from 'proj4'
import type {Feature,Geometry,FeatureCollection} from 'geojson'
import type {StyleSpecification} from 'maplibre-gl'

proj4.defs('EPSG:5186','+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs')
export type XY=[number,number]
// 매 꼭짓점마다 같은 투영을 초기화하지 않는다. 사용자 좌표나 임의의 좌표계는 저장하지 않는다.
const koreanGrid=proj4('EPSG:4326','EPSG:5186')
export function xy(p:number[],from=5186,to=4326):XY{
  if(from===4326&&to===5186)return koreanGrid.forward(p) as XY
  if(from===5186&&to===4326)return koreanGrid.inverse(p) as XY
  return proj4('EPSG:'+from,'EPSG:'+to,p) as XY
}
export const shape=(g:Geometry,from=5186,to=4326):Geometry=>{
  const walk=(a:any):any=>typeof a[0]==='number'?xy(a,from,to):a.map(walk)
  if(g.type==='GeometryCollection')return {...g,geometries:g.geometries.map(v=>shape(v,from,to))}
  return {...g,coordinates:walk(g.coordinates)}
}
export const feature=(geometry:Geometry,properties:Record<string,any>={}):Feature=>({type:'Feature',geometry,properties})
export const collection=(features:Feature[]):FeatureCollection=>({type:'FeatureCollection',features})
export const seoul:XY=[126.97838,37.5664]
export const center:XY=[127,38]
const point=(x:number,y:number)=>xy([200000+x*.966-y*.259,600000+x*.259+y*.966])
function box(x:number,y:number,w:number,h:number,kind:string):Feature{
  return feature({type:'Polygon',coordinates:[[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]].map(([a,b])=>point(a,b))]},{kind})
}
export const sample = [0,1,2].map(i=>({...box(-56+i*36,-29,36,58,'lot'),properties:{pnu:'990001010010004000'+(i+1),name:'수림동 4-'+(i+1)}}))
export const labels:[string,XY,string][]=[
  ['수림동',point(-182,114),'area'],['여 울 천',point(126,-170),'water'],['솔빛공원',point(148,119),'park'],
  ['가람초등학교',point(-130,-93),'school'],['여울구청',point(0,213),'school'],
  ['다온로',point(-140,45),'road'],['수림중앙길',point(124,-46),'road'],['솔빛도서관',point(289,24),'school'],
  ['가온동',point(346,-214),'area'],['수림역',point(-240,-85),'station'],['수림교',point(-30,-202),'road']
]
export const districtPoint=point
export const riverY=(x:number)=>-194+44*Math.sin(x/210)
function district(){
  const f:Feature[]=[]
  // 결정적 합성 도로망이다. 실제 지적도나 주소를 포함하지 않는다.
  for(let i=-9;i<=9;i++)for(let j=-10;j<=10;j++){
    const x=i*148-66, y=j*105-43
    f.push(box(x-1,y-1,134,88,'block'))
    if(i===1 && j===1){f.push(box(x,y,132,86,'park'));continue}
    if(i===-1 && j===-1){f.push(box(x,y,132,86,'campus'),box(x+8,y+8,112,21,'school'));continue}
    for(let a=0;a<4;a++)for(let b=0;b<3;b++){
      const seed=Math.abs(i*43+j*17+a*7+b*11)
      f.push(box(x+a*33,y+b*28,33,28,'plot'))
      // 예제 하천과 제방 위에는 건물을 배치하지 않는다.
      const shore=Math.abs(y+b*28+14-riverY(x+a*33+16))
      if(seed%11&&shore>70){
        const house=box(x+4+a*33,y+4+b*28,16+seed%10,11+seed%10,'building')
        house.properties!.height=6+(seed%8)*3+(seed%17===0?24:0)
        f.push(house)
      }
    }
  }
  for(const y of [-56,48,258])f.push(box(-1400,y,2800,8,'avenue'))
  for(const x of [-80,70,366])f.push(box(x,-1200,10,2400,'avenue'))
  const riverStart=f.length
  const curve=riverY
  for(let i=-1400;i<1400;i+=30){
    const x=i+31,y=curve(i),z=curve(x)
    for(const [d,kind] of [[57,'park'],[38,'river']] as const)
      f.push(feature({type:'Polygon',coordinates:[[point(i,y-d),point(x,z-d),point(x,z+d),point(i,y+d),point(i,y-d)]]},{kind}))
  }
  for(const x of [-370,-79,217,511])f.push(box(x,curve(x)-68,10,136,'bridge'))
  for(const entry of f.slice(riverStart))entry.properties!.waterway=true
  return collection(f)
}
const demo=district()
export function tileURL(layer:string,key:string){
  return 'https://api.vworld.kr/req/wmts/1.0.0/'+encodeURIComponent(key)+'/'+layer+'/{z}/{y}/{x}.'+(layer==='Satellite'?'jpeg':'png')
}
// 작은 미리보기에서 남북 끝을 한 번에 맞추면 5단계 이하 요청에 XML이 반환된다.
// 광역 화면은 6단계 타일을 축소해 쓰고, 확대하면 기본 해상도로 전환한다.
export function placePreview(key:string){
  const base={type:'raster' as const,tiles:[tileURL('Base',key)],tileSize:256,minzoom:6,maxzoom:19}
  const style:StyleSpecification={version:8,sources:{
    overview:{...base,tileSize:64,maxzoom:6},base
  },layers:[
    {id:'overview',type:'raster',source:'overview',maxzoom:5},
    {id:'base',type:'raster',source:'base',minzoom:5}
  ]}
  return {style,minZoom:3,maxZoom:18}
}

export function style(mode:string,key:string):StyleSpecification{
  const offline=mode==='예제'
  const tiles=(type:string)=>({type:'raster' as const,tiles:[tileURL(type,key)],tileSize:256,maxzoom:19})
  return {version:8,sources:offline?{demo:{type:'geojson',data:demo}}:
    {base:tiles(mode==='기본'?'Base':'Satellite'),hybrid:tiles('Hybrid')},
    layers:offline?[
      {id:'paper',type:'background',paint:{'background-color':'#fafbf8'}},
      {id:'district',type:'fill',source:'demo',filter:['!has','waterway'],paint:{
        'fill-color':['match',['get','kind'],'block','#d8dbd7','plot','#f0efe9','building','#deddd7','avenue','#ffdf95','park','#bbdfbe','river','#9bd3ef','campus','#f7e8c7','school','#e5cca1','bridge','#fff9df','#fafbf8'],
        'fill-outline-color':['match',['get','kind'],'plot','#d6d8d2','building','#d1d2cf','bridge','#b3ac99','rgba(0,0,0,0)']
      }},
      {id:'waterway',type:'fill',source:'demo',filter:['has','waterway'],paint:{
        'fill-color':['match',['get','kind'],'park','#bbdfbe','river','#9bd3ef','#fff9df'],
        'fill-antialias':false
      }},
      {id:'buildings',type:'fill-extrusion',source:'demo',filter:['==','kind','building'],layout:{visibility:'none'},
        paint:{'fill-extrusion-color':['interpolate',['linear'],['get','height'],6,'#f4f2e8',29,'#becfdd',50,'#94b1c8'],
          'fill-extrusion-height':['get','height'],'fill-extrusion-vertical-gradient':true}}
    ]:[{id:'base',type:'raster',source:'base'},{id:'hybrid',type:'raster',source:'hybrid',layout:{visibility:mode==='하이브리드'?'visible':'none'}}]}
}
