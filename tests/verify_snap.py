# QGIS와 함께 설치되는 Python에서 합성 시험 결과만 검증한다.
from pathlib import Path
from math import isclose
from zipfile import ZipFile
from qgis.core import QgsApplication, QgsVectorLayer

app = QgsApplication([], False)
app.initQgis()
root = Path('build').resolve()

def check(path, index, corrected):
    layer = QgsVectorLayer(path, '검증', 'ogr')
    assert layer.isValid(), path
    assert layer.featureCount() == 2
    assert layer.crs().authid() == 'EPSG:5186'
    features = list(layer.getFeatures())
    empty, face = sorted(features, key=lambda f: f.hasGeometry())
    assert not empty.hasGeometry() and face.hasGeometry()
    assert face.geometry().isGeosValid()
    expected = 100.3 if corrected and index == 2 else 100
    assert isclose(face.geometry().area(), expected, abs_tol=1e-6)
    assert ('기준' if index == 1 else '대상') in face.attributes()
    assert '9007199254740993' in face.attributes()
    assert '경계 없음' in empty.attributes()
    print(index, layer.crs().authid(), round(face.geometry().area(), 3), layer.featureCount())

try:
    for i in (1, 2):
        name = 'layer_' + str(i)
        for file in ('original.gpkg', 'edited.gpkg'):
            check(str(root/file) + '|layername=' + name, i, file == 'edited.gpkg')
        check('/vsizip/' + (root/'edited.zip').as_posix() + '/' + name + '.shp', i, True)
    from xml.etree import ElementTree as ET
    with ZipFile(root/'report.xlsx') as book:
        for part in book.namelist():
            ET.fromstring(book.read(part))
        content = book.read('xl/worksheets/sheet1.xml')
        assert b'<f>' not in content and '=검토'.encode() in content
    print('QGIS round trip OK')
finally:
    app.exitQgis()
