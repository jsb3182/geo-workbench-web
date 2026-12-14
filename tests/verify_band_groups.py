# CHECK_QGIS=1로 impacts-ui 시험을 마친 뒤 QGIS에서 원본 행과 구간의 교차를 독립 집계한다.
from collections import defaultdict
from pathlib import Path

from openpyxl import load_workbook
from qgis.core import QgsApplication, QgsVectorLayer


def compare():
    root = Path('build')
    layer = QgsVectorLayer(str(root / 'p26-target.geojson'), '필지', 'ogr')
    strips = QgsVectorLayer(str(root / 'p25-bands.gpkg'), '거리 구간', 'ogr')
    assert layer.isValid() and strips.isValid() and layer.crs() == strips.crs()
    zones = [f.geometry() for f in sorted(strips.getFeatures(), key=lambda f: f['to_m'])]
    assert len(zones) == 3
    totals = defaultdict(lambda: [0] * (2 + len(zones) * 2))
    for parcel in layer.getFeatures():
        if not parcel.hasGeometry():
            continue
        hits = [parcel.geometry().intersection(zone).area() for zone in zones]
        if not sum(hits):
            continue
        key = parcel['지목']
        values = totals[key if key is not None and key.strip() else '빈 값']
        values[0] += 1
        values[1] += sum(hits)
        for i, area in enumerate(hits):
            values[2 + 2*i] += int(area > 0)
            values[3 + 2*i] += area
    book = load_workbook(root / 'p26-groups.xlsx')
    assert book.sheetnames == ['구간별 통계', '필지별 비교', '집계 기준', '속성별 집계']
    assert dict(book['집계 기준'].values)['대상 속성 열'] == '지목'
    groups = book['속성별 집계']
    assert groups.freeze_panes == 'A2' and groups.auto_filter.ref == 'A1:J4'
    assert len(totals) == 3
    for row in list(groups.rows)[1:]:
        assert row[0].data_type == 's'
        assert all(cell.data_type == 'n' for cell in row[2:])
        assert [cell.value for cell in row[2:]] == totals.pop(row[0].value)
    assert not totals
    assert groups['A4'].value == '=2+2'
    assert all(cell.data_type != 'f' and not cell.hyperlink
               for sheet in book for row in sheet for cell in row)
    book.close()
    print('QGIS 세 구간별 지목 대조, 엑셀 빈 값 및 문자 저장 일치')


app = QgsApplication([], False)
app.initQgis()
try:
    compare()
finally:
    app.exitQgis()
