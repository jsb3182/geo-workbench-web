# CHECK_QGIS=1로 impacts-ui 시험을 실행한 뒤 원본 지오메트리와 엑셀을 독립적으로 대조한다.
from math import isclose
from pathlib import Path

from openpyxl import load_workbook
from qgis.core import QgsApplication, QgsGeometry, QgsVectorLayer


def compare():
    root = Path("build")

    def read(name):
        layer = QgsVectorLayer(str(root / name), name, "ogr")
        assert layer.isValid() and layer.crs().authid() == "EPSG:5186", name
        return layer

    source = read("p23-a.geojson")
    target = read("p27-parcels.geojson")
    subset = read("p27-selected.gpkg")
    assert subset.featureCount() == 2
    geoms = [f.geometry() for f in source.getFeatures()]

    def buffer(distance):
        return QgsGeometry.unaryUnion([g.buffer(distance, 12) for g in geoms])

    mask = buffer(4).difference(buffer(2))
    expected = {}
    for f in target.getFeatures():
        if f.hasGeometry() and f["지목"] == "=2+2":
            shape = f.geometry()
            overlap = shape.intersection(mask).area()
            if overlap > 0:
                expected[int(f["행"])] = (shape, overlap)
    assert sorted(expected) == [3, 29]
    book = load_workbook(root / "p27-selected.xlsx")
    assert book.sheetnames == ["선택 필지", "선택 기준"]
    rows, settings = book.worksheets
    assert rows.auto_filter.ref == "A1:D3" and rows.freeze_panes == "A2"
    assert all(c.data_type != "f" and not c.hyperlink for sheet in book for row in sheet for c in row)
    meta = dict(settings.values)
    assert meta["속성 열"] == "지목" and meta["속성값"] == "=2+2"
    assert meta["선택 범위"] == "2~4 m" and meta["고유 필지 수"] == 2
    assert meta["교차 면적 합계(㎡)"] == 12
    xlsx = {row[0]: row[1:] for row in list(rows.values)[1:]}
    assert list(xlsx) == sorted(expected)
    for f in subset.getFeatures():
        row = int(f["row_b"])
        original, amount = expected.pop(row)
        assert f.geometry().symDifference(original).area() < 1e-6
        assert (f["from_m"], f["to_m"], f["n_parcels"]) == (2, 4, 2)
        assert isclose(f["area_m2"], original.area()) and isclose(f["overlap_m2"], amount)
        ratio = amount / original.area()
        assert isclose(f["ratio_pct"], 100 * ratio)
        assert xlsx[row] == (original.area(), amount, ratio)
    assert not expected
    book.close()
    print("QGIS 원본 3·29행 경계, 2~4m 교차 합계 12㎡, 엑셀 두 시트 일치")

    targets = read("p28-target.geojson")
    labels = {"=2+2": 1, "대": 2}
    expected_rows = {}
    for f in targets.getFeatures():
        if f.hasGeometry() and f["지목"] in labels:
            shape = f.geometry()
            amount = shape.intersection(mask).area()
            if amount > 0:
                key = (labels[f["지목"]], int(f["행"]))
                expected_rows[key] = (shape.area(), amount, amount / shape.area())
    assert sorted(expected_rows) == [(1, 2), (2, 3)]
    book = load_workbook(root / "p28-compare.xlsx")
    assert book.sheetnames == ["그룹 비교", "선택 필지", "선택 기준"]
    summary, detail, settings = book.worksheets
    assert all(c.data_type != "f" and not c.hyperlink for sheet in book for row in sheet for c in row)
    assert summary["B2"].data_type == "s" and summary["B2"].value == "=2+2"
    assert list(summary.values)[1:] == [
        (1, "=2+2", "문자", 1, 4), (2, "대", "문자", 1, 8), ("선택 합계", "", "", 2, 12)
    ]
    assert detail.auto_filter.ref == "A1:E3"
    for number, row, area, amount, ratio in list(detail.values)[1:]:
        assert (area, amount, ratio) == expected_rows.pop((number, row))
    assert not expected_rows
    meta = dict(settings.values)
    assert meta["선택 범위"] == "2~4 m" and meta["선택 그룹 수"] == 2
    assert meta["고유 필지 수"] == 2 and meta["교차 면적 합계(㎡)"] == 12

    # 같은 그룹 번호와 원본 행을 기준으로 두 저장 방식과 엑셀을 대조한다.
    original = {int(f["행"]): f.geometry() for f in targets.getFeatures() if f.hasGeometry()}
    excel = {(g, r): (area, amount, ratio) for g, r, area, amount, ratio in list(detail.values)[1:]}
    for mode in ("full", "clip", "labels"):
        layer = read("p29-" + mode + ".gpkg")
        assert layer.featureCount() == len(excel)
        fields = layer.fields().names()
        assert ("group_value" in fields) == (mode == "labels")
        assert ("value_type" in fields) == (mode == "labels")
        seen = set()
        for f in layer.getFeatures():
            key = (int(f["group_no"]), int(f["row_b"]))
            assert key not in seen
            seen.add(key)
            source_area, amount, ratio = excel[key]
            assert (f["from_m"], f["to_m"]) == (2, 4)
            assert (f["source_m2"], f["overlap_m2"], f["ratio_pct"]) == (source_area, amount, ratio * 100)
            expected = original[key[1]]
            if mode != "full":
                expected = expected.intersection(mask)
            assert f.geometry().isGeosValid() and not f.geometry().isEmpty()
            assert f.geometry().symDifference(expected).area() < 1e-6
            assert isclose(f["area_m2"], expected.area())
            if mode == "labels":
                assert labels[f["group_value"]] == key[0] and f["value_type"] == "문자"
        assert seen == set(excel)
    print("QGIS 선택 그룹 전체·교차·값 포함 파일의 경계, 원본 행과 엑셀 면적·비율 일치")

    book.close()
    print("QGIS 두 그룹의 2·3행 경계에서 계산한 교차 면적 4㎡·8㎡와 엑셀 세 시트 일치")

    # 비교 원본의 3행을 공간자료에 없는 12개 행으로 바꾼 뒤 검토표를 저장한 사례다.
    review = load_workbook(root / "p31-review.xlsx")
    assert review.sheetnames == ["대조 오류"]
    report = review.active
    assert report.auto_filter.ref == "A1:F14" and report.freeze_panes == "A2"
    assert all(c.data_type != "f" and not c.hyperlink for row in report for c in row)
    header, *issues = report.values
    assert header == ("오류 유형", "비교 시트", "엑셀 행", "원본 행", "그룹 번호", "지도 이동")
    for i, issue in enumerate(issues[:-1]):
        assert issue == ("공간자료 누락", "선택 필지", 3+i, 99+i, 2, "불가")
    assert issues[-1] == ("엑셀 누락", "선택 필지", "", 3, 2, "가능")
    for _, _, _, row, group, move in issues:
        assert ((group, row) in seen) == (move == "가능")
    review.close()
    print("검토표 13건의 시트와 행 번호, QGIS 도형 유무와 지도 이동 표시 일치")

    # 같은 원본 행을 다른 순서로 저장한 두 비교 엑셀의 오류를 다시 계산한다.
    history = load_workbook(root / "p32-history.xlsx")
    assert history.sheetnames == ["전후 요약", "전후 오류"]
    totals, changes = history.worksheets
    assert dict(list(totals.values)[1:]) == {
        "수정 전": 3, "수정 후": 2, "잔여": 1, "신규": 1, "해결": 2, "수정 전 확인": 0, "수정 후 확인": 0
    }
    assert changes.auto_filter.ref == "A1:H5" and changes.freeze_panes == "A2"
    assert all(c.data_type != "f" and not c.hyperlink for s in history for cells in s for c in cells)
    expected = {
        ("잔여", "면적 다름", "선택 필지", 2, 3, 2, 1, "가능"),
        ("신규", "그룹 다름", "선택 필지", "", 2, 3, 2, "가능"),
        ("해결", "면적 다름", "선택 필지", 3, "", 3, 2, "가능"),
        ("해결", "비율 다름", "선택 필지", 3, "", 3, 2, "가능"),
    }
    assert set(list(changes.values)[1:]) == expected
    assert {(r[6], r[5]) for r in expected} == seen
    history.close()
    print("전후 오류 3건에서 2건으로 변경, 잔여 1건·신규 1건·해결 2건과 QGIS 원본 행 일치")


app = QgsApplication([], False)
app.initQgis()
try:
    compare()
finally:
    app.exitQgis()
