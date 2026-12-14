# CHECK_QGIS=1로 dissolve-ui 시험을 실행한 뒤 QGIS 4.2의 Python에서 비교한다.
from math import isclose
from pathlib import Path

from qgis.analysis import QgsNativeAlgorithms
from qgis.core import (Qgis, QgsApplication, QgsProcessingContext,
                       QgsProcessingFeedback, QgsVectorLayer)


def compare():
    root = Path('build').resolve()

    def read(name):
        layer = QgsVectorLayer(str(root / ('p21-' + name)), name, 'ogr')
        assert layer.isValid(), name
        assert layer.crs().authid() == 'EPSG:5186', name
        return layer

    land = read('input.geojson')
    registry = QgsApplication.processingRegistry()
    if not registry.providerById('native'):
        registry.addProvider(QgsNativeAlgorithms())
    for name, fields, total in [('groups', ['지목'], 500), ('all', [], 450)]:
        saved = read(name + '.gpkg')
        context = QgsProcessingContext()
        algorithm = registry.createAlgorithmById('native:dissolve')
        result, ok = algorithm.run({'INPUT': land, 'FIELD': fields, 'SEPARATE_DISJOINT': False,
                                    'OUTPUT': 'memory:'}, context, QgsProcessingFeedback())
        assert ok
        reference = context.getMapLayer(result['OUTPUT'])
        expected = {str(f['지목']) if fields else '전체': f.geometry()
                    for f in reference.getFeatures()}
        assert len(expected) == saved.featureCount() == (3 if fields else 1)
        area = 0
        for f in saved.getFeatures():
            key = str(f['group_key']) if fields else '전체'
            geometry = f.geometry()
            assert geometry.isGeosValid()
            assert geometry.isTopologicallyEqual(expected.pop(key))
            originals = [g for g in land.getFeatures() if not fields or str(g['지목']) == key]
            source = sum(g.geometry().area() for g in originals)
            assert f['n_source'] == len(originals)
            assert isclose(f['source_m2'], source, abs_tol=1e-6)
            assert isclose(f['area_m2'], geometry.area(), abs_tol=1e-6)
            assert isclose(f['overlap_m2'], source - geometry.area(), abs_tol=1e-6)
            area += geometry.area()
        assert not expected and isclose(area, total, abs_tol=1e-6)
        print('QGIS', Qgis.QGIS_VERSION, name, '디졸브 도형·건수·면적 일치', saved.featureCount(), area)


app = QgsApplication([], False)
app.initQgis()
try:
    compare()
finally:
    app.exitQgis()
