# CHECK_QGIS=1로 impacts-ui 시험을 실행한 뒤 QGIS Python에서 다운로드한 두 파일을 독립 검증한다.
from pathlib import Path

from openpyxl import load_workbook
from qgis.core import QgsApplication, QgsVectorLayer


def check():
    root = Path('build')
    book = load_workbook(root / 'p24-impact.xlsx', data_only=False)
    assert book.sheetnames == ['영향권 필지', '선별 기준']
    parcels, criteria = book.worksheets
    assert parcels.freeze_panes == 'A2'
    assert parcels.auto_filter.ref == 'A1:H5'
    assert all(cell.data_type != 'f' and not cell.hyperlink
               for sheet in book for row in sheet for cell in row)
    assert list(parcels.values)[1:] == [
        (2, '완전 포함', 8, 8, 1, '버퍼 영역', 2, '하나로 합치기'),
        (4, '완전 포함', 12, 12, 1, '버퍼 영역', 2, '하나로 합치기'),
        (5, '완전 포함', 24, 24, 1, '버퍼 영역', 2, '하나로 합치기'),
        (7, '부분 포함', 16, 8, .5, '버퍼 영역', 2, '하나로 합치기'),
    ]
    for cell in [*parcels['E'][1:], criteria['B3']]:
        assert cell.data_type == 'n' and '%' in cell.number_format
    settings = dict(criteria.values)
    assert settings['최소 교차 면적(㎡)'] == 8 and settings['최소 교차 비율'] == .5
    assert settings['조건 결합'] == '모두 충족'
    assert settings['선별 필지 수'] == 4
    assert settings['완전 포함'] == 3 and settings['부분 포함'] == 1
    assert settings['필지 면적 합계(㎡)'] == 60 and settings['교차 면적 합계(㎡)'] == 52
    book.close()
    layer = QgsVectorLayer(str(root / 'p24-selected.gpkg'), 'selected', 'ogr')
    assert layer.isValid() and layer.featureCount() == 1
    assert layer.crs().authid() == settings['면적 좌표계']
    item = next(layer.getFeatures())
    assert item['row_b'] == 7 and item.geometry().area() == 16
    assert item.geometry().boundingBox().xMinimum() == 200018
    assert item['overlap_m2'] == 8 and item['ratio_pct'] == 50
    print('openpyxl 2개 시트와 QGIS 7행 필지 검증 통과')


app = QgsApplication([], False)
app.initQgis()
try:
    check()
finally:
    app.exitQgis()
