# geo-workbench 지도 작업실

Node 24에서 `npm ci`, `npm run dev`로 실행한다. 개발용 API는 로컬 18761 포트다. 백엔드를 LOCAL_PORT=18761로 실행한 뒤 http://127.0.0.1:5179 를 연다. Chrome 설치 후 `npm test`로 조작을 검사한다.

- [Cloudflare 운영 지도](https://geo-workbench-33r.pages.dev/)는 서울시청 주변의 2D 하이브리드 지도를 연다. [GitHub Pages 예비 주소](https://jsb3182.github.io/geo-workbench-web/)는 합성 지도로 시작한다.
- 오른쪽 위 2D와 3D로 전환하고 기본·위성·하이브리드를 고른다. 3D에서는 건물 표시, 기울기, 회전, 북쪽 정렬을 조절한다. 실제 3D는 [브이월드 WebGL 3.0](https://github.com/V-world/V-world_API_sample) 엔진을 별도 지도 문서에 불러온다. WebGL 초기화에 실패하면 2D로 돌아간다.
- 실제 지도에서 단건 주소 검색과 클릭 위치 조회를 실행하면 주소 또는 위치를 국토교통부 브이월드에 직접 보낸다. 브이월드가 제공하는 지역과 해상도에 따라 건물과 영상의 범위가 다르다. 3D 화면은 모델과 영상 다운로드로 데이터 사용량이 늘어날 수 있다.
- 예제 모드는 수림동 합성 필지와 가상의 높이를 가진 건물, 경계 검수 예제를 제공한다. 일괄 지오코딩은 예제 주소만 이 탭에서 처리한다. 실제 대량 처리·자료 추출과 저장은 [데스크톱](https://github.com/jsb3182/geo-workbench-desktop)에서 사용한다.
- 실제 서비스는 국내 HTTPS 서버를 VITE_API_URL(끝에 /api 포함)에 지정하고 VITE_API_COUNTRY=KR로 설정한다. 동일 출처는 /api가 기본이다. 실제 원본 좌표를 국외로 전송하는 프록시나 분석 도구는 사용하지 않는다. 운영 주소에서만 /map-config를 통해 도메인에 등록된 브라우저용 키를 받는다. 방문자 브라우저에서는 이 키가 보이므로 브이월드의 허용 도메인과 사용량을 관리한다. 개인 키는 열쇠 버튼으로 이 탭에만 입력할 수 있다. 소스와 정적 빌드에 키를 포함하지 않는다.
- VITE_SENTRY_DSN은 선택 사항이다. Sentry에는 고정 오류 문구만 보낸다.
- [Vue](https://vuejs.org/guide/quick-start.html)와 [MapLibre](https://maplibre.org/maplibre-gl-js/docs/)를 사용한다. 실제 배경지도 출처는 국토교통부 브이월드다. 예제 지도는 가상으로 생성했다.

## 공개판 배포 검사

Chrome이 설치된 환경에서 정적 예제 URL을 지정한다. 하위 경로가 있으면 마지막에 /를 넣는다.

```powershell
$env:TEST_URL='https://geo-workbench-33r.pages.dev/'
$env:TEST_DEMO='1'
npm test
```

지도 로딩, 필지 3건과 GeoPackage 다운로드, 경계 검수, 근거 JSON, 좌표 변환과 파일 입력을 검사한다. 공개판 전용 테스트는 합성 주소 101건을 일괄 처리하고 미일치 1건을 제외한 CSV 100행과 UTF-8 BOM을 확인한다. 파일 처리 중 타 출처 요청, API 요청, 쿼리 문자열이 붙은 요청이나 GET 이외의 전송이 감지되면 실패한다. 로컬 API를 검사할 때는 TEST_DEMO를 해제한다.
