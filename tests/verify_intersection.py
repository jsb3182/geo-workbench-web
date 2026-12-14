# CHECK_QGIS=1로 브라우저 시험을 실행한 뒤 QGIS의 Python에서 합성 결과를 대조한다.
from math import isclose
from pathlib import Path
from qgis.analysis import QgsNativeAlgorithms
from qgis.core import (Qgis, QgsApplication, QgsProcessingContext,
                       QgsProcessingFeedback, QgsVectorLayer)


def compare():
    root = Path('build').resolve()
    sources = [QgsVectorLayer(str(root / f'p19-input-{i}.geojson'), str(i), 'ogr') for i in (0, 1)]
    saved = QgsVectorLayer(str(root / 'p19-result.gpkg') + '|layername=layer_1', '저장 결과', 'ogr')
    for layer in [*sources, saved]:
        assert layer.isValid(), layer.name()
        assert layer.crs().authid() == 'EPSG:5186', (layer.name(), layer.crs().authid())
    registry = QgsApplication.processingRegistry()
    if not registry.providerById('native'):
        registry.addProvider(QgsNativeAlgorithms())
    algorithm = registry.createAlgorithmById('native:intersection')
    context = QgsProcessingContext()
    result, ok = algorithm.run({'INPUT': sources[0], 'OVERLAY': sources[1],
                                'OUTPUT': 'memory:'}, context, QgsProcessingFeedback())
    assert ok
    reference = context.getMapLayer(result['OUTPUT'])
    assert reference.featureCount() == saved.featureCount() == 2
    expected = [f.geometry() for f in reference.getFeatures()]
    total = 0
    for feature in saved.getFeatures():
        shape = feature.geometry()
        assert shape.isGeosValid() and isclose(shape.area(), feature['area_m2'], abs_tol=1e-6)
        match = next(i for i, other in enumerate(expected) if shape.isTopologicallyEqual(other))
        expected.pop(match)
        total += shape.area()
    assert not expected and isclose(total, 100, abs_tol=1e-6)
    print('QGIS', Qgis.QGIS_VERSION, '교차 영역 도형과 면적 일치', saved.featureCount(), total)


app = QgsApplication([], False)
app.initQgis()
try:
    compare()
finally:
    app.exitQgis()
