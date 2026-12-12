<script setup lang="ts">
import {computed,onMounted,ref,nextTick} from 'vue'
import {Layers3,MapPin,Scan,PanelsTopLeft,FileDown,ScanLine,Waypoints,KeyRound,Search,Download,ChevronRight,PanelLeft,PanelRight,Flag,Locate,Combine,X,FileUp,MapPinned,FolderOpen,Check,TriangleAlert} from 'lucide-vue-next'
import type {Feature,Geometry} from 'geojson'
import MapView from './MapView.vue'
import {xy,sample,center,shape,feature,type XY} from './geo'
import {request} from './api'
import {validKey,addressLookup} from './vworld'
const props=defineProps<{sharedKey?:string}>()
const shared=props.sharedKey||''
const three=ref(false)
const keyError=ref('')
let pendingMode=''
const tools=['지오코딩','필지 검색','데이터 추출','스냅 검수']
const icons=[MapPin,Scan,FileDown,Waypoints]
const modes=['예제','기본','위성','하이브리드']
const layers:Record<string,string>={LP_PA_CBND_BUBUN:'연속지적도',LT_C_UQ111:'도시지역',LT_C_UQ112:'관리지역',LT_C_UQ113:'농림지역',LT_C_UQ114:'자연환경보전지역',LT_C_UD801:'지구단위계획',LT_C_SPBD:'건물',LT_C_ADSIDO_INFO:'시도',LT_C_ADSIGG_INFO:'시군구',LT_C_ADEMD_INFO:'읍면동'}
const view=ref<InstanceType<typeof MapView>>()
const tab=ref(0),sub=ref('단건 조회'),mode=ref(shared?'하이브리드':'예제'),key=ref(shared),draft=ref(''),config=ref(false)
const sidebar=ref(window.innerWidth>=720),drawer=ref(false),busy=ref(false),message=ref(''),warning=ref('')
const features=ref<Feature[]>(shared?[]:sample),location=ref<XY>(),mouse=ref<XY>([200000,600000]),zoom=ref(16.65)
const input=ref(!shared&&import.meta.env.VITE_DEMO==='true'?'수림동 4-1':''),type=ref('ROAD'),geo=ref<any>(),converted=ref(''),coords=ref('127, 38'),from=ref(4326),to=ref(5186)
const progress=ref(0),batch=ref<any[]>([]),column=ref(''),failed=ref<any[]>([])
const district=ref('9900010100'),lots=ref('4-1~3'),pnu=ref<string[]>([])
const fmt=ref('gpkg'),epsg=ref(5186),layer=ref('LP_PA_CBND_BUBUN'),scope=ref('지도 영역'),files=ref<string[]>([]),localFile=ref('')
const snapData=ref<any>(),report=ref<any>(),sync=ref(false),brief=ref<any>(),note=ref(''),status=ref('연결 확인 중')
const offline=import.meta.env.VITE_DEMO==='true'
const picking=ref(false),parcels=ref<Feature[]>(sample),exportSet=computed(()=>tab.value===1?parcels.value:features.value)
const selected=computed(()=>offline&&mode.value!=='예제'?undefined:parcels.value[0]?.properties?.pnu)
const api=(path:string,body?:unknown)=>request(path,body,key.value)
function tool(n:number){
  if(offline&&(n===1||n===3)&&mode.value!=='예제')changeMode('예제')
  tab.value=n;sidebar.value=true
  if(n===1)features.value=parcels.value
  message.value=''
  if(innerWidth<900)drawer.value=false
}
function panel(){drawer.value=!drawer.value;if(drawer.value&&innerWidth<900)sidebar.value=false}
async function run(task:()=>Promise<void>){
  if(busy.value)return
  busy.value=true;message.value=''
  try{await task()}catch(e){message.value=e instanceof Error?e.message:'작업을 완료하지 못했습니다.'}
  finally{busy.value=false}
}
function changeMode(m:string){
  if(m!=='예제'&&!key.value){
    pendingMode=m
    keyError.value=''
    config.value=true
    return
  }
  const crossing=(m==='예제')!==(mode.value==='예제')
  mode.value=m
  message.value=''
  if(crossing){
    geo.value=undefined;location.value=undefined;brief.value=undefined
    if(offline){
      features.value=m==='예제'?sample:[]
      input.value=m==='예제'?'수림동 4-1':''
      if(m!=='예제'){tab.value=0;sub.value='단건 조회'}
    }
  }
  if(m==='예제'&&!crossing)view.value?.home()
}
function closeKey(){
  config.value=false
  draft.value='';keyError.value='';pendingMode=''
}
function applyKey(){
  const value=draft.value.trim()
  if(value&&!validKey(value)){keyError.value='인증키 형식을 확인하세요.';return}
  key.value=value||shared
  const target=pendingMode||(!value&&shared?'하이브리드':mode.value)
  closeKey()
  changeMode(key.value?target:'예제')
}
function startExample(){
  three.value=false
  changeMode('예제')
}
function show(rows:Feature[],fit=true){
  features.value=rows;location.value=undefined
  if(!rows.length)message.value='검색 결과가 없습니다.'
  if(fit&&rows.length)nextTick(()=>view.value?.fit(rows,17.9))
  if(innerWidth<720)sidebar.value=false
}
function preset(){
  startExample();tool(1);lots.value='4-1~3';district.value='9900010100'
  parcels.value=sample;pnu.value=sample.map(f=>String(f.properties.pnu));fmt.value='gpkg';show(sample)
  if(innerWidth<720)sidebar.value=true
}
async function locate(p?:XY){
  if(!p&&!input.value.trim())throw Error('조회할 주소를 입력하세요.')
  const examples=mode.value==='예제'
  const item=offline&&mode.value!=='예제'?await addressLookup(key.value,type.value,input.value.trim(),p):p?await api('/reverse',{lon:p[0],lat:p[1]}):await api('/geocode',{address:input.value,type:type.value})
  if(examples!==(mode.value==='예제'))return
  geo.value=item
  show([feature({type:'Point',coordinates:[item.lon,item.lat]},item)],!p)
  location.value=[item.lon,item.lat]
}
async function clicked(p:XY){
  location.value=p
  if(drawer.value||picking.value){picking.value=false;await briefing(p);return}
  if(mode.value==='예제'&&(offline||!key.value)){
    const [x,y]=xy(p,4326,5186)
    geo.value={address:'예제 지도 선택 지점',lon:p[0],lat:p[1],x,y,source:'합성 지도'}
    tool(0);sub.value='단건 조회';return
  }
  tool(0);sub.value='단건 조회'
  if(offline){
    const [x,y]=xy(p,4326,5186)
    geo.value={address:'선택한 위치',lon:p[0],lat:p[1],x,y,source:'지도 좌표'}
    features.value=[]
  }
  await locate(p)
}
async function convert(){
  const points=coords.value.trim().split(/\r?\n/).map(s=>s.trim().split(/[\s,]+/).map(Number))
  if(points.some(p=>p.length!==2||p.some(n=>!Number.isFinite(n))))throw Error('한 줄에 숫자 두 개를 입력하세요.')
  const rows:number[][]=await api('/convert',{points,from:from.value,to:to.value})
  converted.value=rows.map(p=>p.map(n=>n.toFixed(to.value===4326?7:3)).join(', ')).join('\n')
  const p=xy(points[0],from.value,4326)
  location.value=p;view.value?.fit([feature({type:'Point',coordinates:p})])
}
function upload(e:Event,kind:string){
  const file=(e.target as HTMLInputElement).files?.[0];if(!file)return
  run(async()=>{
    if(kind==='batch'){
      const data=new FormData();data.append('file',file)
      batch.value=await api('/batch/read',data);column.value=Object.keys(batch.value[0]||{})[0]||''
      progress.value=0;failed.value=[]
    }else{
      if(status.value!=='로컬'&&file.size>20971520)throw Error('웹 검수는 20MB까지 지원합니다.')
      const fc=JSON.parse(await file.text())
      snapData.value={target:fc.features[0].geometry,references:fc.features.slice(1).map((f:Feature)=>f.geometry),epsg:4326}
      await inspect()
    }
  })
}
async function geocodeAll(){
  if(offline&&mode.value!=='예제'){startExample();sub.value='파일 일괄'}
  const result:Feature[]=[]
  progress.value=0;failed.value=[]
  for(let i=0;i<batch.value.length;i+=100){
    const set=await api('/batch',{rows:batch.value.slice(i,i+100),column:column.value,type:type.value})
    for(const f of set)if(f.geometry)result.push(f);else failed.value.push(f.properties)
    progress.value+=set.length
  }
  show(result)
}
async function search(real:boolean){
  const result=await api('/parcels',{district:district.value,lots:lots.value,search:real})
  pnu.value=result.ids;parcels.value=result.features;show(result.features)
  if(!real)message.value='지번을 정규화했습니다. 필지 검색으로 경계를 조회하세요.'
}
async function dissolve(){
  const geometry=await api('/dissolve',{features:parcels.value})
  pnu.value=[];parcels.value=[feature(geometry,{name:'통합 필지'})];show(parcels.value)
}
async function fetchLayer(){
  if(scope.value==='선택 필지'&&!parcels.value.length)throw Error('먼저 필지를 선택하세요.')
  const filter=scope.value==='지도 영역'?{bbox:view.value?.bbox()}:scope.value==='읍면동'?{district:district.value}:{geometry:await api('/dissolve',{features:parcels.value})}
  show(await api('/layer',{layer:layer.value,...filter}))
}
async function download(){
  const blob=await api('/export',{features:exportSet.value,format:fmt.value,epsg:epsg.value})
  const link=document.createElement('a');link.href=URL.createObjectURL(blob)
  link.download='result.'+(fmt.value==='shp'?'zip':fmt.value);link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000)
}
const square=(a:number,b:number)=>({type:'Polygon',coordinates:[[[a,599970],[b,599970],[b,600030],[a,600030],[a,599970]]]})
async function snapDemo(){
  startExample();tool(3);snapData.value={epsg:5186,target:square(199951,200000),references:[square(200000.03,200049)]}
  await inspect()
  if(innerWidth<720)sidebar.value=true
}
async function inspect(){
  if(!snapData.value)throw Error('검수할 파일을 선택하세요.')
  const r=await api('/snap',{...snapData.value,sync:sync.value})
  report.value=r
  show([feature(shape(r.before),{status:'before'}),...r.references.map((g:Geometry)=>feature(shape(g),{status:'reference'})),feature(shape(r.after),{status:'after'})])
}
async function briefing(p:XY=center){
  drawer.value=true;if(innerWidth<900)sidebar.value=false
  location.value=p;note.value=''
  const evidence={lon:p[0],lat:p[1],zoom:zoom.value,selected_pnu:selected.value||null,bbox:view.value?.bbox(),demo:mode.value==='예제'}
  const start=performance.now()
  brief.value={evidence,tool:'지도 선택',text:'선택 지점의 좌표와 필지 정보를 확인했습니다. 토지 이용이나 소유권은 이 정보로 판단할 수 없습니다.',ms:0}
  try{brief.value=await api('/brief',evidence)}catch{brief.value.tool='지도 선택 (AI 미연결)'}
  brief.value.ms=Math.round(performance.now()-start)
}
async function save(kind:string){
  await api('/'+kind,kind==='feedback'?{message:note.value,tool:brief.value.tool}:{sync:sync.value,issues:report.value.issues.length,afterArea:report.value.afterArea})
  message.value='저장했습니다.'
}
onMounted(async()=>{
  try{
    const health=await api('/health')
    status.value=offline?'공개 예제':health.profile==='local'?'로컬':'웹'
    if(status.value==='로컬'){
      try{files.value=await api('/files')}catch{}
      if(health.sidecar===false)warning.value='로컬 지오코더 미연결. 주소 검색 시 브이월드를 사용합니다.'
    }
  }catch{status.value='API 미연결'}
})
</script>
<template>
<header>
  <strong class="brand"><Layers3/>geo-workbench</strong>
  <nav aria-label="예제">
    <button @click="preset"><PanelsTopLeft/>필지 추출 예제</button>
    <button @click="run(snapDemo)"><ScanLine/>경계 검수 예제</button>
    <button @click="run(()=>briefing(view?.focus()))"><MapPinned/>위치 브리핑 예제</button>
  </nav>
  <div class="spacer"></div>
  <button class="key" title="브이월드 키 설정" aria-label="브이월드 키 설정" @click="config?closeKey():config=true"><KeyRound/></button>
  <button class="brief" @click="panel"><PanelRight/>AI 브리핑</button>
</header>
<main :aria-busy="busy" :class="{expanded:sidebar}">
  <section v-show="sidebar" class="side">
    <div class="tabs">
      <button v-for="(t,i) in tools" :key="t" :class="{active:tab===i}" @click="tool(i)"><component :is="icons[i]"/>{{t}}</button>
    </div>
    <div class="scroll">
      <p class="demo-note" v-if="offline&&mode==='예제'">공개 예제는 수림동 4-1부터 4-3까지 지원합니다. <a href="https://github.com/jsb3182/geo-workbench-desktop/releases/latest" target="_blank" rel="noopener">데스크톱 다운로드</a></p>
      <p class="demo-note" v-else-if="offline">{{sub==='파일 일괄'?'파일은 예제 주소만 이 탭에서 처리합니다.':'단건 주소와 클릭한 위치는 브이월드로 직접 전송합니다.'}}</p>
      <template v-if="tab===0">
        <h1>주소와 좌표 찾기</h1>
        <div class="segment"><button v-for="s in ['단건 조회','파일 일괄','좌표 변환']" :class="{active:sub===s}" @click="sub=s">{{s}}</button></div>
        <template v-if="sub==='좌표 변환'">
          <div class="row"><label v-for="label in ['입력','출력']">{{label}} 좌표계<select :value="label==='입력'?from:to" @change="label==='입력'?from=+($event.target as HTMLSelectElement).value:to=+($event.target as HTMLSelectElement).value"><option v-for="n in [4326,5186,3857]" :value="n">EPSG:{{n}}</option></select></label></div>
          <label>좌표 쌍 (한 줄에 한 쌍)<textarea v-model="coords"/></label>
          <button class="primary" @click="run(convert)">변환 실행</button>
          <output v-if="converted">{{converted}}</output>
        </template>
        <template v-else>
          <div class="radios"><label><input type="radio" v-model="type" value="ROAD">도로명주소</label><label><input type="radio" v-model="type" value="PARCEL">지번주소</label></div>
          <template v-if="sub==='단건 조회'">
            <form @submit.prevent="run(()=>locate())"><input aria-label="주소" v-model="input"  :placeholder="offline&&mode==='예제'?'수림동 4-1':'조회할 주소를 입력하세요'"><button class="primary"><Search/>주소 검색</button></form>
            <p class="hint"><Locate/>지도를 클릭하면 해당 위치를 조회합니다.</p>
            <div v-if="geo" class="result"><h2>{{geo.address}}</h2>
              <dl><dt>경도</dt><dd>{{geo.lon.toFixed(7)}}</dd><dt>위도</dt><dd>{{geo.lat.toFixed(7)}}</dd><dt>중부원점 X</dt><dd>{{geo.x.toFixed(2)}}</dd><dt>중부원점 Y</dt><dd>{{geo.y.toFixed(2)}}</dd>
              <template v-if="geo.legalCode"><dt>법정동</dt><dd>{{geo.legalCode}}</dd></template><template v-if="geo.adminCode"><dt>행정동</dt><dd>{{geo.adminCode}}</dd></template></dl>
              <p>{{geo.source}}</p>
            </div>
            <div v-else-if="mode!=='예제'" class="example">
              <h2>{{three?'3D 지형과 건물':'브이월드 지도'}}</h2>
              <p>{{three?'기울기와 회전 도구로 건물과 지형을 살펴보세요.':'하이브리드는 위성 영상에 도로와 지명을 겹쳐 보여줍니다.'}}</p>
              <button @click="view?.home()">서울시청으로 이동<ChevronRight/></button>
            </div>
            <div v-else class="example"><h2>예제 지도</h2><p>수림동의 가상 필지 3개를 표시했습니다. 실제 주소와 경계를 나타내지 않습니다.</p>
            <button @click="preset">선택 필지 보기<ChevronRight/></button></div>
            <template v-if="files.length"><label>로컬 공간 파일<select v-model="localFile"><option v-for="f in files">{{f}}</option></select></label>
            <button @click="run(async()=>show(await api('/files',{file:localFile})))"><FolderOpen/>불러오기</button></template>
          </template>
          <template v-else>
            <label>주소 파일 (CSV 또는 XLSX)<input type="file" accept=".csv,.xlsx" @change="upload($event,'batch')"></label>
            <template v-if="batch.length"><label>주소 열<select v-model="column"><option v-for="k in Object.keys(batch[0])">{{k}}</option></select></label>
              <button class="primary" @click="run(geocodeAll)">일괄 지오코딩</button>
              <progress :max="batch.length" :value="progress"/><p>{{progress}} / {{batch.length}}건 처리, 성공 {{progress?Math.round((progress-failed.length)/progress*100):0}}%, 실패 {{failed.length}}건</p>
              <p v-for="r in failed.slice(0,100)">{{r[column]}} ({{r.error}})</p>
            </template>
          </template>
        </template>
      </template>
      <template v-if="tab===1">
        <h1>다중 필지 검색</h1>
        <label>법정동 코드<input v-model="district" maxlength="10"></label>
        <label>지번 목록<textarea v-model="lots" placeholder="4-1~30, -35~76, 산1-6"/></label>
        <div class="row"><button @click="run(()=>search(false))">PNU 변환</button><button class="primary" @click="run(()=>search(true))"><Search/>필지 검색</button></div>
        <h2>{{parcels.length}}개 필지 선택</h2>
        <div class="list"><button v-for="id in pnu" @click="view?.fit(parcels.filter(f=>f.properties?.pnu===id))">{{id}}<ChevronRight/></button></div>
        <button v-if="parcels.length > 1" @click="run(dissolve)"><Combine/>경계 합치기</button>
      </template>
      <template v-if="tab===2">
        <h1>브이월드 데이터 추출</h1>
        <label>레이어<select v-model="layer"><option v-for="(n,k) in layers" :value="k">{{n}}</option></select></label>
        <label>범위<select v-model="scope"><option>지도 영역</option><option>읍면동</option><option>선택 필지</option></select></label>
        <label v-if="scope==='읍면동'">읍면동 코드<input v-model="district"></label>
        <button class="primary" @click="run(fetchLayer)">레이어 조회</button>
        <p>지도에 {{features.length}}건 표시 중</p>
      </template>
      <template v-if="tab===3">
        <h1>국소 스냅 검수</h1>
        <label>경계 파일 (GeoJSON)<input type="file" accept=".json,.geojson" @change="upload($event,'snap')"></label>
        <p>첫 번째 면을 나머지 기준 경계와 대조합니다. 경위도 좌표계를 사용하세요.</p>
        <label>보정 방식<select v-model="sync"><option :value="false">기준선 고정 스냅</option><option :value="true">공유 경계 동기화</option></select></label>
        <button class="primary" @click="run(inspect)">다시 검사</button>
        <template v-if="report">
          <dl><dt>보정 전</dt><dd>{{report.beforeArea.toFixed(2)}} m²</dd><dt>보정 후</dt><dd>{{report.afterArea.toFixed(2)}} m²</dd><dt>정점 증감</dt><dd>{{report.vertexDiff}}</dd><dt>경계 일치율</dt><dd>{{report.matchPercent.toFixed(2)}}%</dd></dl>
          <p>빨강은 보정 전, 초록은 보정 후 경계입니다.</p>
          <button class="issue" v-for="i in report.issues" @click="view?.fit([feature(shape(i.geometry))],22)"><TriangleAlert/>{{i.type}} {{i.distance.toFixed(3)}} m<ChevronRight/></button>
          <button @click="run(()=>save('reviews'))"><Check/>검수 기록 저장</button>
        </template>
      </template>
      <div class="export" v-if="exportSet.length&&((tab===0&&sub==='파일 일괄'&&progress)||tab===1||tab===2)">
        <h2>파일 내보내기</h2>
        <div class="row"><select v-model="fmt" aria-label="파일 형식"><option value="gpkg">GeoPackage</option><option v-if="!offline" value="shp">SHP.zip</option><option value="csv">CSV</option></select>
        <select v-model="epsg" aria-label="출력 좌표계"><option v-for="n in [5186,4326]" :value="n">EPSG:{{n}}</option></select></div>
        <button class="primary" @click="run(download)"><Download/>다운로드</button>
      </div>
    </div>
    <div class="connection"><Layers3/>{{offline&&mode!=='예제'?'브이월드 · '+(three?'3D':'2D'):status}}<span>{{features.length}}개 객체</span></div>
  </section>
  <article>
    <MapView ref="view" :features="features" :mode="mode" :three="three" @flat="three=false" :token="key" :location="location" @click="p=>run(()=>clicked(p))" @status="(p,z)=>{mouse=p;zoom=z}" @error="s=>message=s"/>
    <button class="toggle" aria-label="작업 패널 열기 또는 닫기" @click="sidebar=!sidebar"><PanelLeft/></button>
    <div class="map-toolbar">
      <div class="switch dimension" role="group" aria-label="지도 차원">
        <button :class="{active:!three}" :aria-pressed="!three" @click="three=false">2D</button>
        <button :class="{active:three}" :aria-pressed="three" @click="three=true">3D</button>
      </div>
      <div class="switch" role="group" aria-label="배경지도"><button v-for="m in modes" @click="changeMode(m)" :aria-pressed="m===mode" :class="{active:m===mode}">{{m}}</button></div>
    </div>
    <div v-if="mode==='예제'" class="legend">{{three?'합성 3D':'가상 지도'}} <span>실제 지적 정보와 다릅니다</span></div>
  </article>
  <aside v-if="drawer">
    <div class="heading"><h1>AI 위치 브리핑</h1><button aria-label="닫기" @click="panel"><X/></button></div>
    <p>지도에서 분석할 위치를 선택하세요.</p><button @click="drawer=false;picking=true"><Locate/>위치 선택</button>
    <template v-if="brief">
      <h2>위치 요약</h2><p class="response">{{brief.text}}</p>
      <p>{{brief.tool}} / {{brief.ms}} ms</p>
      <details><summary>근거 JSON</summary><pre>{{JSON.stringify(brief.evidence,null,2)}}</pre></details>
      <label>검토 의견<textarea v-model="note" placeholder="틀린 내용과 수정할 근거를 적어주세요."/></label>
      <button :disabled="!note.trim()" @click="run(()=>save('feedback'))"><Flag/>오답 신고</button>
    </template>
  </aside>
  <div class="settings" v-if="config">
    <div class="heading"><h2>브이월드 인증키</h2><button aria-label="설정 닫기" @click="closeKey"><X/></button></div>
    <input type="password" v-model="draft" aria-label="인증키" placeholder="개인 인증키" autocomplete="off" @keyup.enter="applyKey">
    <p role="alert" v-if="keyError">{{keyError}}</p>
    <p>{{shared?'비워 두고 적용하면 등록된 공용 키를 사용합니다.':''}} 개인 키는 탭을 새로고침하면 지워집니다.</p>
    <button class="primary" @click="applyKey">적용</button>
  </div>
  <div v-if="message||busy||warning" role="status" class="notice">{{busy?'처리 중…':message||warning}}<button v-if="!busy" @click="message='';warning=''" aria-label="알림 닫기"><X/></button></div>
</main>
<footer><span>EPSG:5186</span><span>X {{mouse[0].toFixed(2)}}　 Y {{mouse[1].toFixed(2)}}</span><span>줌 {{zoom.toFixed(1)}}</span><small :data-vworld="mode!=='예제'">{{mode==='예제'?'합성 공간 데이터':'국토교통부 브이월드(V-World)'}}</small></footer>
</template>
