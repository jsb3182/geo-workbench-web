# geo-workbench-web 작업 지침

[geo-workbench 허브 지침](https://github.com/jsb3182/gis_search_retry_2/blob/main/AGENTS.md)의 공통 규칙과 모듈 명세를 따른다. 로컬 허브에서는 `..\AGENTS.md`를 먼저 읽는다.

- 이 저장소는 독립적으로 관리한다. Phase 1은 기본 설정만 작성하고 모듈 구현은 Phase 3에서 진행한다.
- 문서, 코드 주석, 커밋 메시지, 작업 보고는 한국어로 작성한다. 테스트를 먼저 작성하고 빌드·테스트는 조용한 옵션으로 실행한다.
- 브이월드와 연속지적도 원본 좌표는 해외 서버나 GPU로 보내지 않는다. API 키, 토큰, DB 비밀번호는 코드와 Git에서 제외한다.
- 단계 종료 시 `$ponytail:ponytail-review`로 검토하고 변경 사항과 검증 결과를 5줄 이내로 보고한 뒤 멈춘다.

## 데이터 저장 원칙

- `E:\geo_ai_data`는 데이터 전용이다. `datasets`에는 학습·평가용 JSONL, `cache`에는 모델 캐시, `outputs`에는 학습 체크포인트와 어댑터 가중치, `geocoder_db`에는 geocoder-kr DB만 둔다.
- 이 경로에는 Git 저장소, 소스 코드, 초기화·수집·학습 스크립트, 가상환경, 설정 파일, 인증 정보, 로그, 빌드 결과물을 두지 않는다. 데이터는 Git에 추가하지 않는다.
- 초기화 스크립트는 `geo-workbench-ai/scripts/init-data.ps1`에서 관리한다. Windows PowerShell 또는 PowerShell에서 실행하고 같은 세션에서 학습·수집 작업을 시작한다. E:를 사용할 수 없으면 다른 경로에 데이터를 쓰지 말고 중단한다.

## Phase 3 구현 범위

- Vue 3(Vite, TS) + MapLibre GL JS + KRDS 토큰 + `lucide-vue-next`.
- `geocoder.gimi9.com` 스타일의 단건 주소↔좌표 변환·대량 CSV/Excel 업로드 지오코딩(진행률·실패 목록·다운로드)·지도 클릭 역지오코딩·좌표계 변환 UI 포함.
- 브이월드 기본/위성/하이브리드 배경지도, 다중 지번 입력·하이라이트·자동 줌·원클릭 Dissolve, 인기 레이어 추출 UI(BBOX/행정동/선택 필지, GPKG/SHP.zip/CSV, EPSG:5186/4326), 국소 스냅 오류 리스트(클릭 줌인 + 스냅 전/후 면적·정점 Diff 오버레이 미리보기), 지도 클릭 컨텍스트 AI 브리핑 + Evidence JSON·호출 도구명·처리시간(ms)·오답 신고 버튼.
