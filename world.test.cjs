const test = require('node:test')
const assert = require('node:assert/strict')
const read = (name) => require('node:fs').readFileSync(name, 'utf8')
const { worldLayout, worldText } = Function(
  'check',
  'local',
  'levels',
  'names',
  read('catalog.js') +
    '\n' +
    read('map.js').match(/function validTerrain[^]*?\n}/)[0] +
    '\n' +
    read('world.js').split('const worldEditor')[0] +
    ';return {worldLayout,worldText}',
)(assert.ok, true, [], [])
const config =
  '\uFEFF' +
  `[global_map]
bound_rect = 0,0,1024,2634
[level_maps_single]
L01_ESCAPE
l10u_bunker
mine
station
[unused]
global_rect=0,0,10,10
[l01_escape]
bound_rect = -20,-40,20,40
global_rect = 1, 2, 3, 4  ; Кордон
[l10u_bunker]
global_rect = 1,2,3,4
[mine]
weathers=indoor_x18
global_rect=5,6,7,8
[station]
global_rect=10,20,30,40
`.replaceAll('\n', '\r\n')
test('world: active surface layers only, preserve original formatting and local coordinates', () => {
  const { layers } = worldLayout(config)
  assert.deepEqual(
    layers.map((l) => l.key),
    ['l01_escape', 'station'],
  )
  assert.equal(worldText(config, layers), config)
  layers[0].rect = [111, 22, 330, 444]
  layers[1].rect = [1, 2, 3, 4]
  const output = worldText(config, layers)
  assert.equal(output, config.replace('1, 2, 3, 4', '111, 22, 330, 444').replace('10,20,30,40', '1, 2, 3, 4'))
  const next = worldLayout(output)
  next.layers[1].rect = [1, 2, 10, 12]
  assert.ok(worldText(output, next.layers).endsWith('global_rect=1, 2, 10, 12\r\n'))
})
test('world: reject invalid map bounds and ambiguous assignments', () => {
  assert.throws(() => worldLayout(config.replace('1024', '0')), /bound_rect/)
  assert.throws(() => worldLayout(config + 'global_rect=1,2,3,4'), /Повтор/)
})
