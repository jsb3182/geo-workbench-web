# CHECK_QGIS=1로 partition-ui 시험을 실행한 뒤 QGIS 4.2의 Python에서 비교한다.
from math import isclose
from pathlib import Path

from qgis.analysis import QgsNativeAlgorithms
from qgis.core import (Qgis, QgsApplication, QgsProcessingContext,
                       QgsProcessingFeedback, QgsVectorLayer)


def compare():
    root = Path('build').resolve()

    def read(name):
        layer = QgsVectorLayer(str(root / ('p20-' + name)), name, 'ogr')
        assert layer.isValid(), name
        assert layer.crs().authid() == 'EPSG:5186', name
        return layer

    a, b = read('input-0.geojson'), read('input-1.geojson')
    registry = QgsApplication.processingRegistry()
    if not registry.providerById('native'):
        registry.addProvider(QgsNativeAlgorithms())
    original = {row: f.geometry() for row, f in enumerate(a.getFeatures(), 1) if f.hasGeometry()}
    pieces = {row: [] for row in original}
    for name, count, area in [('clip', 2, 160), ('difference', 3, 240)]:
        saved = read(name + '.gpkg')
        context = QgsProcessingContext()
        algorithm = registry.createAlgorithmById('native:' + name)
        result, ok = algorithm.run({'INPUT': a, 'OVERLAY': b, 'OUTPUT': 'memory:'},
                                   context, QgsProcessingFeedback())
        assert ok
        reference = context.getMapLayer(result['OUTPUT'])
        expected = [f.geometry() for f in reference.getFeatures() if f.hasGeometry()]
        assert len(expected) == saved.featureCount() == count
        total = 0
        for feature in saved.getFeatures():
            geometry = feature.geometry()
            row = feature['row_a']
            assert geometry.isGeosValid()
            assert isclose(feature['source_m2'], original[row].area(), abs_tol=1e-6)
            assert isclose(feature['area_m2'], geometry.area(), abs_tol=1e-6)
            match = next(i for i, other in enumerate(expected) if geometry.isTopologicallyEqual(other))
            expected.pop(match)
            pieces[row].append(geometry)
            total += geometry.area()
        assert not expected and isclose(total, area, abs_tol=1e-6)
        print('QGIS', Qgis.QGIS_VERSION, name, '도형 일치', count, total)

    for row, parts in pieces.items():
        assert isclose(sum(g.area() for g in parts), original[row].area(), abs_tol=1e-6)
        restored = parts[0]
        for part in parts[1:]:
            assert restored.intersection(part).area() < 1e-6
            restored = restored.combine(part)
        assert restored.isTopologicallyEqual(original[row])
    print('원본 행 복원 및 안팎 면적 일치', len(original))


app = QgsApplication([], False)
app.initQgis()
try:
    compare()
finally:
    app.exitQgis()
