# 지도 작업실의 화면과 디자인

행정안전부의 [범정부 UI/UX 디자인시스템(KRDS, 2024)](https://www.krds.go.kr/)을 참고해 작업실용 배치·색상·입력 요소를 조정했다. 디자인 자료는 [공공누리 제1유형 출처표시](https://www.krds.go.kr/html/site/utility/utility_06.html)를 따르며 사이트의 제작자와 출처에도 표시했다.

[공식 개발자 안내](https://www.krds.go.kr/html/site/outline/outline_03.html)가 소개하는 [krds-vue 1.1.0 메타데이터](https://registry.npmjs.org/krds-vue/1.1.0)에는 ISC와 필수 Vue peer ^3.5.18이 표시된다. [패키지 README](https://www.npmjs.com/package/krds-vue/v/1.1.0)는 KRDS 약관과 위 저작권 안내를 별도로 연결한다. npm 코드 표기만으로 디자인 출처 표시 의무를 없애지 않는다. 이 저장소는 기존 Vue 3.5.47과 자체 CSS를 사용한다. krds-vue와 커뮤니티 @krds.ui/vue 모두 설치하거나 패키지 소스·CSS를 복사하지 않았다. 향후 도입 시 실제 배포물의 라이선스 파일과 README를 함께 확인하고 각 해당 저작권·허락 문구를 보존해야 한다.

[버튼 지침](https://www.krds.go.kr/html/site/component/component_05_02.html)을 따라 주제도 표시, 부지 도구의 초점과 44px 터치 영역을 점검한다. 320px 폭에서는 긴 문구가 줄 바뀌고, 표는 독립 스크롤 영역에서 검토한다.

기존 지도 작업실의 색상, 글꼴, 버튼 크기와 패널 배치를 유지한다. [KRDS 디자인 토큰 안내](https://www.krds.go.kr/html/site/style/style_07.html)를 참고해 공통값, 의미, 구성 요소의 값을 구분한다. `--gw-*`는 현재 작업실의 값을 나타내는 프로젝트 변수다. 정부 공식 서비스나 KRDS 인증을 뜻하지 않는다.

| 바꿀 내용 | 파일 위치 |
| --- | --- |
| 화면 조립, 도구 선택, 지도와 패널 상태 | [App.vue](../App.vue) |
| 상단 예제·도움말·설정, 하단 좌표·출처 | [shell](../shell) |
| 지도, 필지, 표, 스냅, 분석, 교통, 3D 등 기능별 Vue와 계산 | [features](../features) |
| 좌표와 그룹 공통 연산 | [core](../core) |
| 웹·설치판 요청, 브이월드와 교통 자료 읽기 | [api](../api) |
| 글꼴, 간격, 색, 포커스, 패널 크기 | [krds-tokens.css](krds-tokens.css) |
| 공통 버튼·입력 필드, 지도, 패널, 모바일 배치 | [workbench](workbench) |
| 특정 기능의 화면에만 적용할 스타일 | [components](components) |
| 공개 도움말과 제작자 소개 | [guide.css](guide.css) |

## 수정 순서

1. 공통 규격을 바꿀 때는 [스타일 진입점](../style.css)의 불러오기 순서를 유지한다. 같은 색을 쓰는 요소라도 역할이 다르면 해당 의미 변수를 변경한다. 안내 페이지는 [별도 진입점](../../guides/guide.css)에서 같은 토큰을 사용한다.
2. 특정 패널만 바꿀 때는 같은 기능과 같은 이름의 CSS를 수정한다. 예를 들어 [지도 화면](../features/map/MapView.vue)은 [지도 스타일](components/map/MapView.css)을 `<style scoped src="…">`로 연결한다. [Vue의 외부 파일 참조](https://vuejs.org/api/sfc-spec.html#src-imports)를 사용하므로 빌드할 때 원래 컴포넌트의 적용 범위가 유지된다.
3. 네트워크 요청은 화면에서 직접 실행하지 않고 [API 모듈](../api)에 둔다. 사용자 키와 파일은 테스트 자료로 사용하지 않는다.
4. Node 24와 Chrome에서 `npm ci`, `npm run build`를 실행한다. `npm run dev`로 개발 서버를 켜고 다른 터미널에서 `npm test`로 검사한다. 합성 자료를 쓰는 회귀 시험은 [기능 브랜치 검사](../../.github/workflows/check-web.yml)의 환경 설정을 따른다. [구조 검사](../../tests/structure.spec.ts)는 스타일 경로, 설치판 요청 제한, 패널 폭, 도구 전환과 키보드 포커스를 확인한다.
