const test = require('node:test')
const assert = require('node:assert/strict')
const read = (name) => require('node:fs').readFileSync(__dirname + '/../js/' + name, 'utf8')
const { worldLayout, worldText, removeWorldLevels } = Function(
  'check',
  'local',
  'levels',
  'names',
  read('catalog.js') +
    '\n' +
    read('map.js').match(/function validTerrain[^]*?\n}/)[0] +
    '\n' +
    read('world.js').split('const worldEditor')[0] +
    ';return {worldLayout,worldText,removeWorldLevels}',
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

test('level deletion disables only active map entries and preserves section data', () => {
  const text = config.replace('L01_ESCAPE', 'L01_ESCAPE = 1 ; note')
  const removed = new Set(['l01_escape', 'station'])
  const output = removeWorldLevels(text, removed)
  assert.equal(output, text.replace('L01_ESCAPE', '; L01_ESCAPE').replace('station\r\n', '; station\r\n'))
  assert.deepEqual(worldLayout(output).layers, [])
  assert.equal(removeWorldLevels(output, removed), output)
})
test('PDA offsets move markers without moving global map or other levels', () => {
  const { layers } = worldLayout(config)
  layers[0].shift = [-4, 2.5]
  assert.equal(worldText(config, layers), config.replace('-20,-40,20,40', '-16, -42.5, 24, 37.5'))
  layers[1].rect = [20, 30, 40, 50]
  assert.deepEqual(worldLayout(worldText(config, layers)).layers[1].rect, layers[1].rect)
})
