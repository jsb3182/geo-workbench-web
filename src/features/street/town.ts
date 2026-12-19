import * as T from 'three'
import {gable,roofDetail} from './roofDetail'
import {facadeBands,heightLegend} from './heightEvidence'
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {walkingPaths,type Building,type Path} from './streetData'
import type {XY} from '../../core/geo'
import type {HeightAt} from './streetGround'
import {half} from '../flood/floodModel'

const paint=['#eee4ce','#e4ddd2','#dca481','#cad5d1','#b06d52','#d4c2af','#e6e1cf','#efc89d']
const roofs=['#c7cacf','#e1d9c8','#a9c2b4','#a8b9c5','#bca99c','#abc4bd','#d2cec5','#bdc8c1']
const shops=['소담 베이커리','푸른문고','한강 부동산','오후의 커피','수림 약국','도담 꽃집','서울 사진관','동네 식당','봄날 세탁소','서림 상회']
const trim=['#9c4935','#19575d','#26618d','#915838','#166959','#bb655c','#385072','#ad3e2e','#476780','#325957']

// 반복되는 건축 디테일과 가로수는 도형별로 한 번에 그린다.
export function town(scene:T.Group,buildings:Building[]|null,at:HeightAt){
  let seed=82371
  const rand=()=>{seed=seed*16807%2147483647;return seed/2147483647}
  const pick=(a:string[])=>a[Math.floor(rand()*a.length)]
  const box=new T.BoxGeometry(),leaf=new T.IcosahedronGeometry(.5,0)
  const post=new T.CylinderGeometry(.5,.5,1,10),tip=new T.ConeGeometry(.5,1,8)
  const batches=new Map<T.BufferGeometry,{matrix:T.Matrix4,color:string}[]>()
  const o=new T.Object3D()
  function put(g:T.BufferGeometry,c:string,x:number,y:number,z:number,w:number,h:number,d:number,angle=0,lean=0){
    o.position.set(x,y,z);o.scale.set(w,h,d);o.rotation.set(0,angle,lean,'YXZ');o.updateMatrix()
    if(!batches.has(g))batches.set(g,[])
    batches.get(g)!.push({matrix:o.matrix.clone(),color:c})
  }
  const cube=(c:string,x:number,y:number,z:number,w:number,h:number,d:number,a=0)=>put(box,c,x,y,z,w,h,d,a)
  const paths:Path[]=[]
  const walls:T.BufferGeometry[]=[],facades=new Map<T.Material,T.BufferGeometry[]>()
  const footprints:{data:Building,mesh:T.Mesh}[]=[]
  const signs:T.MeshStandardMaterial[]=[],panes=new Map<number,T.MeshStandardMaterial>()
  function surface(w:number,h:number,draw:(ctx:CanvasRenderingContext2D)=>void){
    const canvas=document.createElement('canvas')
    canvas.width=w;canvas.height=h;draw(canvas.getContext('2d')!)
    const map=new T.CanvasTexture(canvas)
    map.colorSpace=T.SRGBColorSpace;map.wrapS=map.wrapT=T.RepeatWrapping;map.anisotropy=4
    return map
  }
  function texture(w:number,h:number,draw:(ctx:CanvasRenderingContext2D)=>void){
    const map=surface(w,h,draw)
    return new T.MeshStandardMaterial({map,roughness:.77,emissiveMap:map,emissive:'#fff',emissiveIntensity:.04})
  }
  // 실제로 외벽을 그리는 색상만 캔버스를 만들고 같은 색의 건물이 공유한다.
  function pane(i:number){
    const cached=panes.get(i)
    if(cached)return cached
    const glass=i===3,brick=i===2||i===4
    const material=texture(512,512,c=>{
      c.fillStyle=paint[i];c.fillRect(0,0,512,512)
      c.strokeStyle=brick?'#fff3':'#0001';c.lineWidth=brick?2:1
      const unit=brick?12:64
      for(let y=0;y<512;y+=unit)for(let x=(y/unit%2)*-unit;x<512;x+=unit*2)c.strokeRect(x,y,unit*2,unit)
      for(let r=0;r<2;r++)for(let col=0;col<2;col++){
        const x=256*col+(glass?9:37),y=r*256+32,w=glass?238:182,h=170
        if(buildings){
          c.fillStyle=glass?'#456475':'#55443538';c.fillRect(256*col,r*256,256,16)
          c.fillStyle='#fff8';c.fillRect(256*col,r*256+16,256,3)
        }
        c.fillStyle='#0003';c.fillRect(x-7,y-5,w+16,h+16)
        c.fillStyle='#e9e3d4';c.fillRect(x-3,y-3,w+6,h+6)
        const grad=c.createLinearGradient(0,y,0,y+h)
        grad.addColorStop(0,'#203544');grad.addColorStop(.55,'#567889');grad.addColorStop(1,'#a7bdc0')
        c.fillStyle=grad;c.fillRect(x,y,w,h)
        if((i+col+r)%3===0){
          c.fillStyle='#ebdec17d';c.fillRect(x,y,w,h*.46)
          c.fillStyle='#c6bda5';c.fillRect(x,y+h*.46,w,3)
        }
        if(buildings){
          c.fillStyle='#e0f6ff32';c.fillRect(x+4,y+4,w*.25,h-8)
          c.fillStyle='#111c2c55';c.fillRect(x+w*.69,y,w*.31,h)
          if(!glass&&(r+i+col)%2===1){
            c.fillStyle='#d2c9b974'
            for(let slat=0;slat<7;slat++)c.fillRect(x+5,y+slat*10,w-10,5)
          }
        }
        c.fillStyle='#263845'
        for(let k=0;k<=3;k++)c.fillRect(x+k*(w-6)/3,y,6,h)
        c.fillRect(x,y+40,w,5);c.fillRect(x,y,w,11)
        c.fillStyle='#f6f3e8';c.fillRect(x-7,y+h,w+14,6)
        c.fillStyle='#3a363350';c.fillRect(x-6,y+h+6,w+14,6)
      }
    })
    if(buildings){
      material.roughness=glass?.34:.74
      // 야간에는 가상의 창 일부만 밝히고 외벽과 창틀은 주변광을 따른다.
      material.emissiveMap=surface(128,128,c=>{
        c.fillStyle='#000';c.fillRect(0,0,128,128)
        for(let k=0;k<4;k++){
          if((i+3*k)%5>1)continue
          const x=64*(k%2)+(glass?4:11),y=64*Math.floor(k/2)+12,w=glass?56:42
          for(let p=0;p<3;p++){
            c.fillStyle=p===k%3?'#cc9870':'#ffe8bf'
            c.fillRect(x+p*w/3,y,w/3-1,5);c.fillRect(x+p*w/3,y+7,w/3-1,31)
          }
        }
      })
    }
    panes.set(i,material)
    return material
  }
  if(!buildings)shops.forEach((name,i)=>signs.push(texture(1024,256,c=>{
    c.fillStyle=trim[i];c.fillRect(0,0,1024,256)
    c.strokeStyle='#ffeed1';c.lineWidth=4;c.strokeRect(14,14,996,228)
    c.fillStyle='#fff4d9';c.textAlign='center';c.textBaseline='middle'
    c.font='bold 126px "Malgun Gothic",sans-serif';c.fillText(name,512,134)
  })))
  function plane(material:T.Material,x:number,y:number,z:number,w:number,h:number,yaw:number,u=1,v=1){
    const g=new T.PlaneGeometry(w,h)
    const uv=g.getAttribute('uv')
    for(let i=0;i<4;i++)uv.setXY(i,uv.getX(i)*u,uv.getY(i)*v)
    g.rotateY(yaw);g.translate(x,y,z)
    if(!facades.has(material))facades.set(material,[])
    facades.get(material)!.push(g)
  }
  let detailCount=0
  function block(data:Building,style:number,near:boolean,distance=0){
    const {rings:[ring,...holes],height}=data
    const floors=facadeBands(data)
    const levels=ring.map(([x,z])=>at(x,z))
    const top=Math.max(...levels),bottom=Math.min(...levels)
    const base=(top+bottom)/2
    const profile=buildings&&near&&distance<=110?gable(data,floors,top-bottom):undefined
    const h=(height??.26)-(profile?.rise??0)
    const points=(r:XY[])=>r.map(([x,z])=>new T.Vector2(x,-z))
    const outline=new T.Shape(points(ring))
    outline.holes=holes.map(r=>new T.Path(points(r)))
    let g:T.BufferGeometry=new T.ExtrudeGeometry(outline,{depth:h,bevelEnabled:false})
    g.rotateX(-Math.PI/2)
    // 기초는 지면 아래로 내리고 처마 또는 평지붕은 수평으로 고정한다.
    const vertices=g.getAttribute('position')
    if(buildings){
      for(let i=0;i<vertices.count;i++){
        const roof=vertices.getY(i)>h/2
        const level=at(vertices.getX(i),vertices.getZ(i))
        vertices.setY(i,roof?(height?Math.max(base+h,top+.25):level+h):Math.min(level,base)-.8)
      }
      g.computeVertexNormals()
    }
    const color=new T.Color(height?paint[style]:'#87989d')
    const rgb=new Float32Array(g.attributes.position.count*3)
    // 지붕의 기존 삼각형에만 마감재를 입혀 오목한 경계와 안뜰을 유지한다.
    const roofColor=new T.Color(roofs[style])
    const normal=g.getAttribute('normal'),uv=g.getAttribute('uv')
    for(let i=0;i<vertices.count;i++){
      const roof=buildings&&height&&normal.getY(i)>.99
      const finish=roof?roofColor:color
      finish.toArray(rgb,3*i)
      if(roof)uv.setXY(i,(vertices.getX(i)-ring[0][0])/12,(vertices.getZ(i)-ring[0][1])/12)
      else if(buildings)uv.setXY(i,.45,.45)
    }
    g.setAttribute('color',new T.BufferAttribute(rgb,3))
    if(profile){
      // 단일 벽 메시로 병합해 건물 선택, 색상 토글, 자원 해제가 같은 정점을 사용한다.
      const cap=roofDetail(profile,base+height!,style,color)
      const merged=mergeGeometries([g,cap])
      g.dispose();cap.dispose()
      g=merged
    }
    walls.push(g)
    // 건물을 고를 때만 쓰며 화면에 중복으로 그리지 않는다.
    footprints.push({data,mesh:new T.Mesh(g,hitMaterial)})
    if(!floors||top-base>=h)return
    const floorHeight=h/floors
    const signed=ring.reduce((sum,[x,z],i)=>sum+x*ring[(i+1)%ring.length][1]-z*ring[(i+1)%ring.length][0],0)
    for(let i=0;i<ring.length;i++){
      const [x,z]=ring[i],[xx,zz]=ring[(i+1)%ring.length]
      const length=Math.hypot(xx-x,zz-z)
      if(length<1.6||length>300||detailCount++>4400)continue
      const yaw=Math.atan2(zz-z,x-xx)+(signed<0?Math.PI:0)
      const s=Math.sin(yaw),c=Math.cos(yaw),mx=(x+xx)/2,mz=(z+zz)/2
      const ledge=(color:string,t:number,y:number,offset:number,w:number,b:number,d:number)=>
        cube(color,mx+t*c+offset*s,base+y,mz-t*s+offset*c,w,b,d,yaw)
      const ground=near&&length>5&&detailCount<=620&&floorHeight>=2.8&&
        (!buildings||floors>1&&floorHeight<=4.5&&style!==2&&style!==4)
      const start=ground?floorHeight:0
      if(h>start)plane(pane(style),mx+s*.028,base+(h+start)/2,mz+c*.028,length,h-start,yaw,Math.max(1,Math.round(length/3.3))/2,(floors-(ground?1:0))/2)
      if(!near||detailCount>620||floorHeight<2.2)continue
      if(buildings){
        ledge('#eee6d9',0,h-.17,.02,length,.26,.18)
        ledge('#61656a',0,h-.04,.03,length,.08,.24)
        if(!ground)ledge('#646971',0,.14,.05,length,.28,.18)
        else ledge('#bebbb3',0,start-.11,.1,length,.22,.32)
      }else{
        ledge('#eee6d9',0,h+.16,0,length+.2,.34,.32)
        ledge('#61656a',0,h+.36,0,length+.29,.08,.42)
      }
      if(!ground)continue
      const n=Math.min(12,Math.max(2,Math.round(length/2)))
      ledge('#293e48',0,1.46,.05,length,2.9,.09)
      for(let j=0;j<n;j++){
        const pos=(j+.5-n/2)*length/n
        ledge(j%3===1?'#64848b':'#456373',pos,1.48,.12,length/n-.14,2.68,.09)
        ledge('#eedcb7',pos,2.35,.18,length/n-.3,.055,.06)
        if(j%3===1)ledge('#e3bc74',pos+.14,1.13,.19,.045,.47,.06)
        if(!buildings){
          ledge('#e6dbbf',pos,2.17,.19,length/n-.12,.045,.06)
          if(j%3!==1){
            ledge('#bb916c',pos,.78,.19,length/n-.23,.09,.08)
            ledge('#bd936c',pos,1.52,.19,length/n-.23,.06,.08)
            for(let k=-1;k<=1;k++){
              const sx=pos+k*.37
              ledge(k?'#ecdab0':'#e8b294',sx,.97,.19,.26,.3,.07)
              ledge(k?'#b6c7a4':'#f9ebcb',sx,1.69,.19,.21,.27,.07)
            }
          }
        }
      }
      ledge('#e5dece',0,.16,.15,length,.16,.42)
      if(!buildings){
        const m=(style+i+Math.round(Math.abs(x)))%shops.length
        const width=Math.min(6.4,length-.6)
        ledge(trim[m],0,3.04,.16,length,.75,.25)
        plane(signs[m],mx+s*.3,3.06,mz+c*.3,width*.77,.72,yaw)
        ledge(trim[m],0,2.58,.68,width,.14,1.32)
        for(let k=0;k<12;k+=2)ledge('#fff1df',(k-5.5)*width/12,2.59,.68,width/12,.15,1.34)
        ledge(trim[m],width*.45,3.28,.84,.21,1.68,.73)
      }
      if(buildings&&style===3&&detailCount<290){
        // 가까운 유리 입면의 수직 이음매. 가장자리의 길이와 무관하게 수를 제한한다.
        const bays=Math.min(12,Math.max(2,Math.round(length/3.3)))
        for(let k=1;k<bays;k++)ledge('#b4c1c9',length*(k/bays-.5),(h+start)/2,.08,.1,h-start,.15)
      }else if(style%3===1&&length>=7&&detailCount<290){
        for(let j=1;j<Math.min(floors,9);j++){
          const y=j*floorHeight+.16
          const w=Math.min(5.2,length-.4)
          ledge('#dfdfd7',0,y,.5,w,.16,1.04)
          ledge('#40494c',0,y+1,.99,w,.06,.06)
          for(let k=-4;k<=4;k++)ledge('#485057',k*w/8,y+.5,.99,.034,1,.04)
          if(j%2)ledge('#41674b',w*.26,y+.28,.68,1.3,.35,.36)
        }
      }else{
        for(let j=2;j<Math.min(floors,12);j+=2)ledge('#f2eadd',0,j*floorHeight,.09,length,.16,.24)
      }
    }
  }
  const hitMaterial=new T.MeshBasicMaterial({side:T.DoubleSide})
  function tree(x:number,z:number,y=0,pink=false,size=1){
    put(post,'#68503b',x,y+1.6*size,z,.24*size,3.2*size,.24*size)
    for(const side of [-1,1])put(post,'#68503b',x+side*.4*size,y+2.64*size,z,.16*size,1.8*size,.16*size,0,-side*.64)
    for(let k=0;k<7;k++){
      const a=k*2.4,r=k===0?0:1.05*size
      const d=(1.65+rand()*.92)*size
      const col=pink?pick(['#f3aaba','#fbcdd6','#fff1e6','#f6c0c8']):pick(['#83aa4a','#618e48','#43754d','#a6bc51','#6a9c48'])
      put(leaf,col,x+r*Math.cos(a),y+size*(k?3.2+rand()*.92:4.5),z+r*Math.sin(a),d,d*1.07,d,a)
    }
  }

  if(buildings){
    // 실제 구역의 바닥과 지도는 지형 정점에 맞춘 별도 메시로 그린다.
    // 실제 용도를 추정하지 않는다. 건물 치수로만 합성 마감을 정해 조회 순서가 달라도 같은 색을 쓴다.
    const sorted=buildings.map(data=>{
      const ring=data.rings[0]
      const xs=ring.map(p=>p[0]),zs=ring.map(p=>p[1])
      const l=Math.min(...xs),r=Math.max(...xs),s=Math.min(...zs),n=Math.max(...zs)
      const width=Math.max(r-l,n-s),floors=data.floors??0
      const mix=Math.round(10*(r-l))+3*Math.round(10*(n-s))+floors
      const style=floors>=5&&width>=18&&(data.height??0)>=floors*3.5?3:
        floors>7?[0,1,6][mix%3]:floors<=3?[2,4,5,7][mix%4]:mix%paint.length
      return {data,style,distance:Math.hypot(Math.max(l,-r,0),Math.max(s,-n,0))}
    }).sort((a,b)=>a.distance-b.distance)
    sorted.forEach(({data,style,distance},i)=>block(data,style,i<70,distance))
    paths.push(...walkingPaths(buildings))
  }else{
    // 수림동 예제. 모든 길과 상점, 지형은 로컬에서 합성한다.
    cube('#354051',0,-5,-30,242,4,302)
    cube('#ac9273',0,-2.1,-30,241,3,301)
    cube('#63676d',0,-.34,0,240,.68,240)
    cube('#8aaa59',0,-.34,-120,240,.68,120)
    for(let i=-2;i<2;i++)for(let j=-1;j<2;j++){
      const x=i*60+30,z=j*60+30
      cube('#d4cfc0',x,.065,z,49,.13,49)
      for(let u=-1;u<=1;u++)for(let v=-1;v<=1;v++){
        const a=x+u*12.8,b=z+v*12.8
        const w=5.1+rand()*.94,d=5.2+rand()*.85
        const near=Math.hypot(a,b)<50
        const floors=2+Math.floor(rand()*(near?4:8))
        const style=Math.floor(rand()*paint.length),h=floors*3.2
        const ring:XY[]=[[a-w,b-d],[a+w,b-d],[a+w,b+d],[a-w,b+d]]
        if(rand()<.3)ring.splice(2,1,[a+w,b+d-3],[a+w-3,b+d-3],[a+w-3,b+d])
        block({name:'수림동 예제 건물',rings:[ring],floors,height:h},style,near)
        cube('#b3b6ae',a,h+.06,b,w*1.86,.12,d*1.86)
        cube('#ede2cd',a-2.3,h+1.24,b-2,3.7,2.48,3.2)
        cube('#676c6e',a-2.3,h+2.5,b-2,4,.2,3.5)
        if(rand()>.57){
          put(post,'#b8c3c9',a+2,h+1.15,b-2,2.1,2.3,2.1)
          put(tip,'#648195',a+2,h+2.48,b-2,2.3,.42,2.3)
        }
        for(let ac=0;ac<2;ac++){
          cube('#eee9df',a-2+ac*1.6,h+.53,b+2.7,1.25,.85,.87)
          put(post,'#6d757b',a-2+ac*1.6,h+.97,b+2.7,.66,.05,.66)
        }
      }
    }
    for(const vertical of [false,true])for(const lane of [-60,0,60]){
      const swap=(x:number,z:number)=>vertical?[x+lane,z] as XY:[z,x+lane] as XY
      const strip=(c:string,x:number,y:number,z:number,w:number,h:number,d:number)=>{
        const [a,b]=swap(x,z)
        cube(c,a,y,b,w,h,d,vertical?0:Math.PI/2)
      }
      for(const side of [-1,1]){
        for(const mid of [-30,30,90]){
          strip('#e9b750',side*.14,.01,mid,.095,.02,41)
          strip('#f1eee6',side*5.17,.01,mid,.13,.02,42)
          strip('#eae5da',side*5.54,.11,mid,.19,.1,48.8)
          strip('#ebbc57',side*7.45,.14,mid,.3,.02,44.9)
          for(let k=-20;k<=20;k+=2)strip('#b2ab9f',side*8,.134,mid+k,4.75,.008,.03)
          for(const offset of [-15,-5,5,15]){
            const [a,b]=swap(side*6.43,mid+offset)
            strip('#8d877d',side*6.43,.16,mid+offset,1.44,.08,1.6)
            strip('#748852',side*6.43,.22,mid+offset,1.25,.12,1.4)
            tree(a,b,.22,rand()<.43,.85+rand()*.36)
          }
          const [a,b]=swap(side*5.92,mid-20)
          put(post,'#3d4950',a,2.55,b,.12,5.1,.12)
          strip('#40494e',side*5,5.06,mid-20,2,.12,.12)
          strip('#40494e',side*4.12,5.06,mid-20,.82,.21,.44)
          strip('#ffe3a5',side*4.12,4.94,mid-20,.7,.09,.38)
          for(let k=0;k<4;k++)strip('#936e4a',side*(6.1+.13*k),.61,mid+10,.105,.1,2.1)
          for(const k of [-.8,.8])strip('#39494d',side*6.3,.39,mid+10+k,.5,.45,.1)
        }
        for(const cross of [-60,0,60]){
          for(let k=-5;k<=5;k++)strip('#fcf8eb',k*.98,.01,cross+side*7.89,.56,.02,2.82)
          strip('#fff7e6',side*2.74,.01,cross+side*10.26,4.8,.02,.36)
        }
        if(!lane)for(const offset of [7.92,8.93]){
          const [x,z]=swap(side*offset,-48)
          paths.push({x,z,dx:vertical?0:96,dz:vertical?96:0})
        }
      }
    }
    for(const z of [-37,-21,24,33,43,51])for(const side of [-1,1]){
      const x=side*4.07,c=pick(['#eadfc8','#e89a37','#af4745','#44617a','#dce3e8'])
      cube(c,x,.65,z,1.72,.77,4)
      cube('#2b4353',x,1.16,z,1.55,.62,2.47)
      cube(c,x,1.5,z,1.6,.12,2.57)
      for(const k of [-1,1]){
        cube(c,x+k*.78,1.17,z,.04,.59,.13)
        for(const d of [-1,1]){
          cube(d===side?'#ffdfae':'#b91c27',x+k*.57,.74,z+d*2,.4,.2,.045)
          put(post,'#2b333a',x+k*.8,.37,z+1.27*d,.72,.25,.72,0,Math.PI/2)
        }
      }
    }
    const hill=(x:number,z:number)=>41*Math.max(0,1-((z+121)/57)**2-(x/110)**2)**1.5
    const mountain=new T.PlaneGeometry(240,120,76,38).rotateX(-Math.PI/2).translate(0,0,-120)
    const pos=mountain.getAttribute('position')
    for(let i=0;i<pos.count;i++)pos.setY(i,hill(pos.getX(i),pos.getZ(i)))
    mountain.computeVertexNormals()
    const slope=new T.Mesh(mountain,new T.MeshLambertMaterial({color:'#799d45',flatShading:true}))
    slope.receiveShadow=true;scene.add(slope)
    for(let i=0;i<1830;i++){
      const x=rand()*234-117,z=-68-rand()*109
      if(Math.hypot(x,z+121)>5)tree(x,z,hill(x,z)-.43,Math.abs(z+110-13*Math.sin(x*.07))<5||rand()<.08,1.2+rand())
    }
    put(post,'#f1efe5',0,56,-121,3.1,32,3.1)
    for(const y of [70,74]){
      put(post,'#425f73',0,y,-121,10.3,2.8,10.3)
      put(post,'#eae3d7',0,y+1.5,-121,11.3,1,11.3)
    }
    for(let j=0;j<7;j++)put(post,j%2?'#f2eee5':'#c44337',0,77.5+j*3,-121,1.5-j*.17,3,1.5-j*.17)
  }
  const shade=new T.MeshLambertMaterial()
  for(const [geometry,items] of batches){
    const mesh=new T.InstancedMesh(geometry,shade,items.length)
    items.forEach(({matrix,color},i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,new T.Color(color))})
    mesh.castShadow=mesh.receiveShadow=true
    scene.add(mesh)
  }
  const facadeMeshes:T.Mesh[]=[]
  for(const [material,list] of facades){
    const mesh=new T.Mesh(mergeGeometries(list),material)
    mesh.receiveShadow=true;scene.add(mesh)
    facadeMeshes.push(mesh)
    list.forEach(g=>g.dispose())
  }
  // 지붕 12m마다 반복되는 줄눈과 환기구 표현. 별도의 옥상 메시나 충돌면을 만들지 않는다.
  const roofing=buildings&&panes.size?surface(256,256,c=>{
    c.fillStyle='#fff';c.fillRect(0,0,256,256)
    c.strokeStyle='#0002'
    for(let a=0;a<256;a+=64)for(let b=0;b<256;b+=64)c.strokeRect(a,b,64,64)
    c.fillStyle='#323e4266';c.fillRect(19,20,72,36)
    c.fillStyle='#dde2e1';c.fillRect(15,15,72,36)
    c.fillStyle='#727e82'
    for(let k=0;k<10;k++)c.fillRect(20+6*k,19,4,26)
  }):null
  let tint=(on:boolean)=>{void on}
  if(walls.length){
    const blocks=new T.Mesh(mergeGeometries(walls),new T.MeshLambertMaterial({vertexColors:true,map:roofing}))
    blocks.castShadow=blocks.receiveShadow=true;scene.add(blocks)
    // 재선택·비교 때 건물과 지붕을 다시 만들지 않고 같은 정점의 색만 교체한다.
    const colors=blocks.geometry.getAttribute('color')
    tint=(on:boolean)=>{
      let offset=0
      for(const {data,mesh} of footprints){
        const normal=mesh.geometry.getAttribute('color')
        const paint=new T.Color(heightLegend[data.heightSource??'assumed'].color)
        for(let i=0;i<normal.count;i++,offset++){
          if(on)colors.setXYZ(offset,paint.r,paint.g,paint.b)
          else colors.setXYZ(offset,normal.getX(i),normal.getY(i),normal.getZ(i))
        }
      }
      colors.needsUpdate=true
      facadeMeshes.forEach(mesh=>{mesh.visible=!on})
    }
  }
  const meshes=footprints.map(f=>f.mesh)
  return {paths,footprints,tint,
    pick(ray:T.Raycaster,ground?:T.Mesh){
      // 구역 안에서 가장 가까운 교점도 지면에 가리면 그 뒤의 건물 역시 보이지 않는다.
      const hit=ray.intersectObjects(meshes,false).find(h=>
        !ground||Math.max(Math.abs(h.point.x),Math.abs(h.point.z))<=half)
      if(!hit)return
      if(ground&&hit.distance>(ray.intersectObject(ground,false)[0]?.distance??Infinity))return
      return footprints.find(f=>f.mesh===hit.object)
    },
    night(on:boolean){
      panes.forEach(m=>{m.emissive.set(on?'#ffe3aa':'#fff');m.emissiveIntensity=on?.38:.04})
      signs.forEach(m=>m.emissiveIntensity=on?1:.04)
    },
    dispose(){
      hitMaterial.dispose()
      walls.forEach(g=>g.dispose())
      roofing?.dispose()
      for(const m of [...panes.values(),...signs]){
        if(m.emissiveMap!==m.map)m.emissiveMap?.dispose()
        m.map?.dispose();m.dispose()
      }
    }
  }
}
