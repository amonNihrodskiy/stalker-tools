const test = require('node:test')
const assert = require('node:assert/strict')
const { anomalyType, anomalySigns } = Function(
  require('node:fs').readFileSync('markers.js', 'utf8') + ';return {anomalyType,anomalySigns}',
)()
test('anomalies share icons by family but never guess new families', () => {
  assert.equal(anomalyType('zone_zharka_static_average'), 'heat')
  assert.equal(anomalyType('zone_witches_galantine_strong'), 'electric')
  assert.equal(anomalyType('zone_campfire_grill'), 'camp')
  assert.equal(anomalyType('zone_mincer_weak_noart'), 'mincer')
  assert.equal(anomalyType('zone_radioactive_killing'), 'radiation')
  assert.equal(anomalyType('zone_custom_weak'), 'unknown')
  assert.equal(anomalyType('zone_constructor'), 'unknown')
  const paths = Object.values(anomalySigns).map((row) => row[2])
  assert.equal(new Set(paths).size, paths.length)
})
