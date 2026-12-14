# CHECK_QGIS=1로 impacts-ui 시험을 실행한 뒤 QGIS Python으로 구간별 면적과 엑셀 행을 재계산한다.
from math import isclose
from pathlib import Path

from openpyxl import load_workbook
from qgis.core import QgsApplication, QgsGeometry, QgsVectorLayer


def compare():
    root = Path('build')

    def read(name):
        layer = QgsVectorLayer(str(root / name), name, 'ogr')
        assert layer.isValid() and layer.crs().authid() == 'EPSG:5186', name
        return layer

    def eq(x, y):
        assert isclose(x, y, abs_tol=1e-6), (x, y)

    source, target = read('p23-a.geojson'), read('p23-b.geojson')
    saved = read('p25-bands.gpkg')
    assert saved.featureCount() == 3
    original = [f.geometry() for f in source.getFeatures()]
    base = QgsGeometry.unaryUnion(original)
    parcels = {int(f['행']): f.geometry() for f in target.getFeatures() if f.hasGeometry()}
    hits = {key: [] for key in parcels}
    book = load_workbook(root / 'p25-bands.xlsx')
    assert book.sheetnames == ['구간별 통계', '필지별 비교', '집계 기준']
    summary, matrix, rules = book.worksheets
    assert all(cell.data_type != 'f' and not cell.hyperlink
               for sheet in book for row in sheet for cell in row)
    assert summary.auto_filter.ref == 'A1:I4' and matrix.auto_filter.ref == 'A1:K6'
    assert all(sheet.freeze_panes == 'A2' for sheet in book)
    assert '%' in summary['G2'].number_format and '%' in matrix['G3'].number_format
    previous, start = base, 0
    counts, overlaps, geometries = [], [], []
    for i, feature in enumerate(sorted(saved.getFeatures(), key=lambda f: f['to_m'])):
        end = [2, 4, 8][i]
        outer = QgsGeometry.unaryUnion([g.buffer(end, 12) for g in original])
        band = outer.difference(previous)
        actual = feature.geometry()
        assert actual.isGeosValid() and actual.area() > 0
        eq(actual.symDifference(band).area(), 0)
        eq(feature['area_m2'], band.area())
        assert (feature['from_m'], feature['to_m']) == (start, end)
        amounts = []
        for key, geom in parcels.items():
            area = geom.intersection(band).area()
            hits[key].append(area)
            if area > 0:
                amounts.append(area)
        counts.append(len(amounts))
        overlaps.append(sum(amounts))
        eq(feature['overlap_m2'], overlaps[i])
        assert feature['parcels'] == counts[i]
        row = list(summary.values)[i + 1]
        assert row[1:3] == (start, end)
        eq(row[3], actual.area())
        assert row[4] == counts[i]
        eq(row[5], overlaps[i])
        eq(row[6], overlaps[i] / 44)
        if i:
            assert row[7] == counts[i] - counts[i-1]
            eq(row[8], overlaps[i] - overlaps[i-1])
        geometries.append(actual)
        previous, start = outer, end

    full = previous.difference(base)
    eq(sum(g.area() for g in geometries), full.area())
    eq(QgsGeometry.unaryUnion(geometries).symDifference(full).area(), 0)
    assert counts == [4, 3, 0] and overlaps == [24, 20, 0]
    eq(sum(overlaps), sum(g.intersection(full).area() for g in parcels.values()))
    rows = list(matrix.values)[1:]
    assert [r[0] for r in rows] == sorted(key for key in hits if sum(hits[key]) > 0)
    for key, size, total, ratio, n, *values in rows:
        eq(size, parcels[key].area())
        eq(total, sum(hits[key]))
        eq(ratio, total / size)
        assert n == sum(v > 0 for v in hits[key])
        for i, area in enumerate(hits[key]):
            eq(values[2*i], area)
            eq(values[2*i+1], area / size)
    criteria = dict(rules.values)
    assert criteria['고유 필지 수'] == 5 and criteria['여러 구간에 걸친 필지 수'] == 2
    assert criteria['교차 면적 합계(㎡)'] == 44
    assert criteria['면적 좌표계'] == 'EPSG:5186'
    book.close()
    print('QGIS 바깥 띠 및 엑셀 3개 시트 일치', counts, overlaps, len(rows))


app = QgsApplication([], False)
app.initQgis()
try:
    compare()
finally:
    app.exitQgis()
