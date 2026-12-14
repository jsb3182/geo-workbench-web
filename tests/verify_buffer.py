# CHECK_QGIS=1로 buffer-ui 시험을 실행한 뒤 QGIS 4.2의 Python에서 비교한다.
from math import isclose
from pathlib import Path

from qgis.analysis import QgsNativeAlgorithms
from qgis.core import (Qgis, QgsApplication, QgsGeometry, QgsProcessingContext,
                       QgsProcessingFeedback, QgsVectorLayer)


def compare():
    root = Path('build').resolve()

    def read(name):
        layer = QgsVectorLayer(str(root / ('p22-' + name)), name, 'ogr')
        assert layer.isValid(), name
        assert layer.crs().authid() == 'EPSG:5186', name
        return layer

    land = read('input.geojson')
    registry = QgsApplication.processingRegistry()
    if not registry.providerById('native'):
        registry.addProvider(QgsNativeAlgorithms())
    originals = {int(f['id']): f.geometry() for f in land.getFeatures()}
    for mode in ['merged', 'each']:
        merged = mode == 'merged'
        source = {0: QgsGeometry.unaryUnion(list(originals.values()))} if merged else originals
        context = QgsProcessingContext()
        algorithm = registry.createAlgorithmById('native:buffer')
        result, ok = algorithm.run({'INPUT': land, 'DISTANCE': 2, 'SEGMENTS': 12,
                                    'JOIN_STYLE': 0, 'END_CAP_STYLE': 0, 'DISSOLVE': merged,
                                    'OUTPUT': 'memory:'}, context, QgsProcessingFeedback())
        assert ok
        reference = context.getMapLayer(result['OUTPUT'])
        expected = {0 if merged else int(f['id']): f.geometry() for f in reference.getFeatures()}
        assert len(expected) == len(source) == (1 if merged else 4)
        actual = {}
        for zone in ['buffer', 'ring']:
            saved = read(mode + '-' + zone + '.gpkg')
            assert saved.featureCount() == len(source)
            total = 0
            seen = set()
            for f in saved.getFeatures():
                key = 0 if merged else int(f['row_a'])
                assert key not in seen
                seen.add(key)
                assert f['zone'] == zone and f['distance_m'] == 2 and f['segments'] == 12
                assert f['n_source'] == (4 if merged else 1)
                assert isclose(f['source_m2'], source[key].area(), abs_tol=1e-6)
                shape = f.geometry()
                target = expected[key]
                if zone == 'ring':
                    target = target.difference(source[key])
                    assert shape.intersection(source[key]).area() < 1e-6
                    assert isclose(shape.area() + source[key].area(), actual[key], abs_tol=1e-6)
                else:
                    actual[key] = shape.area()
                assert not shape.isEmpty() and shape.isGeosValid() and target.isGeosValid()
                assert isclose(f['area_m2'], shape.area(), abs_tol=1e-6)
                assert isclose(shape.area(), target.area(), abs_tol=1e-6)
                assert shape.symDifference(target).area() < 1e-6
                assert 0 <= shape.hausdorffDistance(target) < 1e-6
                total += shape.area()
            assert seen == set(source)
            print('QGIS', Qgis.QGIS_VERSION, mode, zone, '경계·건수·면적 일치', len(seen), round(total, 6))


app = QgsApplication([], False)
app.initQgis()
try:
    compare()
finally:
    app.exitQgis()
