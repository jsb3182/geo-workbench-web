# geo-workbench 지도 작업실

Node 24에서 `npm ci`, `npm run dev`로 실행한다. 개발용 API는 로컬 18761 포트다. 백엔드를 LOCAL_PORT=18761로 실행한 뒤 http://127.0.0.1:5179 를 연다. Chrome 설치 후 `npm test`로 조작을 검사한다.

- [공개 예제](https://jsb3182.github.io/geo-workbench-web/)는 VITE_DEMO=true로 빌드한다. 수림동 합성 필지 3건과 직사각형 경계 검수 예제를 제공한다. 주소 파일과 좌표는 브라우저에서 처리한다. SHP 내보내기, 저장, 실제 레이어 추출 및 AI는 국내 서버나 [데스크톱](https://github.com/jsb3182/geo-workbench-desktop)에서 사용한다.
- 실제 서비스는 국내 HTTPS 서버를 VITE_API_URL(끝에 /api 포함)에 지정하고 VITE_API_COUNTRY=KR로 설정한다. 동일 출처는 /api가 기본이다. 실제 원본 좌표를 국외로 전송하는 프록시나 분석 도구는 사용하지 않는다. 브이월드 키는 작업 탭에서 직접 입력하며 환경 파일이나 코드에 포함하지 않는다.
- VITE_SENTRY_DSN은 선택 사항이다. Sentry에는 고정 오류 문구만 보낸다.
- [Vue](https://vuejs.org/guide/quick-start.html)와 [MapLibre](https://maplibre.org/maplibre-gl-js/docs/)를 사용한다. 실제 배경지도 출처는 국토교통부 브이월드다. 예제 지도는 가상으로 생성했다.
