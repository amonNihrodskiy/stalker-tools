const test = require('node:test')
const assert = require('node:assert/strict')
const { anomalyType, anomalySigns, anomalyLabel, objectSign } = Function(
  require('node:fs').readFileSync(__dirname + '/../js/markers.js', 'utf8') +
    ';return {anomalyType,anomalySigns,anomalyLabel,objectSign}',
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

test('campfires, climbable surfaces, breakable objects and fuel barrels', () => {
  for (const cls of ['zone_flame', 'zone_flame_small', 'zone_campfire_grill'])
    assert.equal(anomalyType(cls), 'camp')
  assert.equal(objectSign('climable_object'), 'ladder')
  assert.equal(objectSign('breakable_object', 'meshes/brkbl#2'), 'breakable')
  assert.equal(objectSign('explosive_barrel'), 'barrel')
  assert.equal(objectSign('explosive_fuelcan'), 'cylinder')
  assert.equal(objectSign('explosive_mobiltank'), 'canister')
  assert.equal(objectSign('physic_object', 'physics/kanistra_01'), 'canister')
  assert.equal(objectSign('grenade_f1'), undefined)
})

test('physical fuelcan uses cylinder icon from spawn name', () =>
  assert.equal(objectSign('physic_object', 'physics/balon_01', 'MON_EXPLOSIVE_FUELCAN'), 'cylinder'))
test('anomaly picker identifies variants without guessing modded names', () => {
  assert.equal(
    anomalyLabel('zone_mosquito_bald_weak_noart').label,
    'Трамплин · Сила — слабая · Без артефактов',
  )
  assert.equal(anomalyLabel('zone_teleport_out').label, 'Выход из телепорта')
  assert.equal(anomalyLabel('zone_custom_strong', 'Туман').label, 'Туман · Сила — сильная')
  assert.equal(anomalyLabel('zone_custom').label, 'Неизвестная аномалия')
})

test('CS and CoP mines and fields retain their family across power variants', () => {
  const families = {
    mine_gravitational: 'gravitational', mine_electric: 'electric', mine_acidic: 'acid',
    mine_thermal: 'heat', mine_steam: 'steam', field_radioactive: 'radiation',
    field_thermal: 'heatField', field_acidic: 'acidField', field_psychic: 'psychic',
    mine_chemical: 'chemical', mine_static: 'staticMine',
  }
  for (const [family, type] of Object.entries(families))
    for (const power of ['weak', 'average', 'strong'])
      assert.equal(anomalyType('zone_' + family + '_' + power), type)
})
