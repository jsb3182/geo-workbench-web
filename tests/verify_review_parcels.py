# CHECK_QGIS=1로 'QGIS 검토 필지' 시험을 실행한 뒤 웹 저장소 루트에서 검산한다.
from collections import Counter
from contextlib import closing
from math import isclose
from pathlib import Path
from sqlite3 import connect

from openpyxl import load_workbook
from qgis.core import QgsApplication, QgsGeometry, QgsProject, QgsRectangle, QgsRelationManager, QgsVectorLayer


root = Path("build")
# 원본 2행의 면적과 비율을 바꾸고 3행을 99행으로 바꾼 수정본이다.
expected = [
    ("신규", "면적 다름", "선택 필지", None, 2, 2, 1, "가능", "검토 완료"),
    ("신규", "비율 다름", "선택 필지", None, 2, 2, 1, "가능", "검토 완료"),
    ("신규", "공간자료 누락", "선택 필지", None, 3, 99, 2, "불가", "미검토"),
    ("신규", "엑셀 누락", "선택 필지", None, None, 3, 2, "가능", "보류"),
]


def report(name, rows):
    book = load_workbook(root / f"p34-{name}.xlsx")
    try:
        assert book.sheetnames == ["선택 요약", "선택 오류"]
        assert all(c.data_type != "f" and not c.hyperlink for s in book for row in s for c in row)
        summary, detail = book.worksheets
        counts = Counter(r[8] for r in rows)
        assert list(summary.values) == [
            ("구분", "오류 건수"), ("선택 합계", len(rows)), ("잔여", 0), ("신규", len(rows)),
            ("수정 전 확인", 0), ("수정 후 확인", 0),
            ("미검토", counts["미검토"]), ("검토 완료", counts["검토 완료"]), ("보류", counts["보류"]),
        ], name
        header, *actual = detail.values
        assert header == ("상태", "오류 유형", "비교 시트", "수정 전 행", "수정 후 행",
                          "원본 행", "그룹 번호", "지도 이동", "검토 상태")
        assert [tuple(None if v == "" else v for v in line) for line in actual] == rows, name
    finally:
        book.close()


def rectangle(left, bottom, width, height):
    x, y = 200000 + left, 600000 + bottom
    return QgsGeometry.fromRect(QgsRectangle(x, y, x + width, y + height))


def verify(mode, shapes, areas):
    path = (root / f"p34-{mode}.gpkg").resolve()
    parcels = QgsVectorLayer(f"{path}|layername=review_parcels", "검토 필지", "ogr")
    issues = QgsVectorLayer(f"{path}|layername=review_issues", "연결 오류", "ogr")
    assert parcels.isValid() and parcels.crs().authid() == "EPSG:5186", mode
    assert issues.isValid() and not issues.isSpatial(), mode
    assert parcels.featureCount() == 2 and issues.featureCount() == 3, mode
    # 도형을 원본 행별로 한 번만 저장하고 검토 상태별 건수는 별도로 센다.
    parcel_ids = {}
    for parcel in parcels.getFeatures():
        row = int(parcel["row_b"])
        assert row in shapes and row not in parcel_ids
        parcel_ids[row] = parcel.id()
        geom = parcel.geometry()
        assert geom.isMultipart() and geom.isGeosValid() and not geom.isEmpty()
        difference = geom.symDifference(shapes[row])
        assert not difference.isNull() and difference.area() < 1e-6, (mode, row)
        assert isclose(geom.area(), areas[row]) and isclose(parcel["area_m2"], areas[row])
        counts = tuple(parcel[key] for key in ("issue_count", "done_count", "hold_count", "pending_count"))
        assert counts == ((2, 2, 0, 0) if row == 2 else (1, 0, 1, 0))
        assert parcel["group_no"] == row - 1
    assert parcel_ids.keys() == shapes.keys()
    # QGIS의 관계 검색에서 필지를 골랐을 때 연결된 오류가 빠지지 않아야 한다.
    project = QgsProject.instance()
    project.addMapLayers([parcels, issues])
    try:
        links = QgsRelationManager.discoverRelations([], [parcels, issues])
        assert len(links) == 1 and links[0].isValid()
        relation = links[0]
        assert relation.fieldPairs() == {"parcel_id": "fid"}
        groups = {int(p["row_b"]): sorted(i.id() for i in relation.getRelatedFeatures(p))
                  for p in parcels.getFeatures()}
        assert groups == {2: [1, 2], 3: [4]}, mode
    finally:
        project.takeMapLayer(issues)
        project.takeMapLayer(parcels)
    # 도형 없는 세 번째 오류를 빼더라도 선택표의 순번은 바뀌지 않는다.
    assert {f.id(): (f["parcel_id"], f["row_b"], f["kind"], f["review"]) for f in issues.getFeatures()} == {
        i: (parcel_ids[r[5]], str(r[5]), r[1], r[8])
        for i, r in enumerate(expected, 1) if r[7] == "가능"
    }
    with closing(connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        assert set(db.execute("SELECT table_name, data_type FROM gpkg_contents")) == {
            ("review_parcels", "features"), ("review_issues", "attributes")
        }
        # 허용한 열 외에 지목, 그룹 값, 원본 속성이 섞이지 않아야 한다.
        for table, columns in [
            ("review_parcels", "fid geom row_b group_no area_m2 issue_count done_count hold_count pending_count"),
            ("review_issues", "fid parcel_id row_b state kind review sheet before_row after_row group_no"),
        ]:
            fields = {r[1]: r[2].upper() for r in db.execute(f"PRAGMA table_info({table})")}
            assert fields.keys() == set(columns.split()) and fields["row_b"] == "TEXT"
        linked = db.execute("""
            SELECT i.state,i.kind,i.sheet,i.before_row,i.after_row,CAST(i.row_b AS INTEGER),
                   i.group_no,'가능',i.review
            FROM review_issues i JOIN review_parcels p ON i.parcel_id=p.fid AND i.row_b=p.row_b
            ORDER BY i.fid
        """).fetchall()
        assert linked == [r for r in expected if r[7] == "가능"], mode


def compare():
    report("selected", expected)
    report("missing", [r for r in expected if r[7] == "불가"])
    # 두 사업지의 합집합은 가로 18m, 세로 10m 직사각형이다.
    site = rectangle(0, 0, 18, 10)
    band = site.buffer(4, 12).difference(site.buffer(2, 12))
    full = {2: rectangle(-3, 2, 2, 4), 3: rectangle(18, 2, 4, 4)}
    verify("full", full, {2: 8, 3: 16})
    verify("clip", {row: g.intersection(band) for row, g in full.items()}, {2: 4, 3: 8})
    print("QGIS EPSG:5186 필지 2개, 전체 24㎡와 교차 12㎡, 연결 오류 3건과 도형 없는 오류 1건 대조 완료")


app = QgsApplication([], False)
app.initQgis()
try:
    compare()
finally:
    app.exitQgis()
