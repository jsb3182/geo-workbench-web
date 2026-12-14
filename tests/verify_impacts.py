# CHECK_QGIS=1로 impacts-ui 시험을 실행한 뒤 QGIS 4.2의 Python에서 비교한다.
from math import isclose
from pathlib import Path

from qgis.analysis import QgsNativeAlgorithms
from qgis.core import (Qgis, QgsApplication, QgsGeometry, QgsProcessingContext,
                       QgsProcessingFeedback, QgsVectorLayer)


def compare():
    root = Path('build').resolve()

    def read(name):
        layer = QgsVectorLayer(str(root / ('p23-' + name)), name, 'ogr')
        assert layer.isValid(), name
        assert layer.crs().authid() == 'EPSG:5186', name
        return layer

    source, target = read('a.geojson'), read('b.geojson')
    registry = QgsApplication.processingRegistry()
    if not registry.providerById('native'):
        registry.addProvider(QgsNativeAlgorithms())
    context = QgsProcessingContext()
    result, ok = registry.createAlgorithmById('native:buffer').run({
        'INPUT': source, 'DISTANCE': 2, 'SEGMENTS': 12, 'JOIN_STYLE': 0,
        'END_CAP_STYLE': 0, 'DISSOLVE': True, 'OUTPUT': 'memory:'
    }, context, QgsProcessingFeedback())
    assert ok
    full = next(context.getMapLayer(result['OUTPUT']).getFeatures()).geometry()
    a = QgsGeometry.unaryUnion([f.geometry() for f in source.getFeatures()])
    targets = {int(f['행']): f.geometry() for f in target.getFeatures() if f.hasGeometry()}
    for zone, region in [('ring', full.difference(a)), ('buffer', full)]:
        expected = {}
        for row, shape in targets.items():
            area = shape.intersection(region).area()
            if area > 0:
                kind = 'covered' if shape.difference(region).isEmpty() else 'partial'
                expected[row] = kind, area
        total = 0
        for kind in ['covered', 'partial']:
            saved = read(zone + '-' + kind + '.gpkg')
            assert saved.featureCount() == (1 if kind == 'covered' and zone == 'ring' else 3)
            for feature in saved.getFeatures():
                row = int(feature['row_b'])
                classification, area = expected.pop(row)
                assert classification == feature['coverage'] == kind
                assert feature['zone'] == zone and feature['distance_m'] == 2
                assert feature.geometry().isTopologicallyEqual(targets[row])
                original = targets[row].area()
                assert isclose(feature['area_m2'], original, abs_tol=1e-6)
                assert isclose(feature['overlap_m2'], area, abs_tol=1e-6)
                assert isclose(feature['ratio_pct'], 100 * area / original, abs_tol=1e-6)
                total += area
            print('QGIS', Qgis.QGIS_VERSION, zone, kind, '원본 경계·교차 면적·비율 일치', saved.featureCount())
        assert not expected
        assert isclose(total, 24 if zone == 'ring' else 60, abs_tol=1e-6)


app = QgsApplication([], False)
app.initQgis()
try:
    compare()
finally:
    app.exitQgis()
