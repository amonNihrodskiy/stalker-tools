const { test } = require('node:test')
const assert = require('node:assert/strict')
const source = require('node:fs').readFileSync(__dirname + '/../js/map.js', 'utf8')
const scale = Function(
  'v',
  'axis',
  'factor',
  `
  const mapAxis=axis, fmt=n=>String(+n.toFixed(5))
  ${source.slice(source.indexOf('const nums ='), source.indexOf('function shape('))}
  const changes={}
  scaleZone(changes,v,{all:1,[zoneAxis(v)]:factor})
  return changes
`,
)
const box = {
  shapes: 'shape0',
  'shape0:type': 'box',
  'shape0:axis_x': '3,0,4',
  'shape0:axis_z': '-4,0,3',
  'shape0:axis_y': '0,2,0',
  'shape0:offset': '1,2,3',
}
test('box resize follows a single local axis and preserves offset', () => {
  assert.deepEqual(scale(box, 'x', 2), { 'shape0:axis_x': '6,0,8' })
  assert.deepEqual(scale(box, 'y', 1.5), { 'shape0:axis_y': '0,3,0' })
  assert.deepEqual(scale(box, 'z', 0.5), { 'shape0:axis_z': '-2,0,1.5' })
})
test('uniform resize scales all three dimensions and the offset together', () => {
  assert.deepEqual(scale(box, 'all', 2), {
    'shape0:axis_x': '6,0,8',
    'shape0:axis_y': '0,4,0',
    'shape0:axis_z': '-8,0,6',
    'shape0:offset': '2,4,6',
  })
})
test('sphere uses uniform scale even when a box axis is selected', () => {
  const sphere = { shapes: 'shape0', 'shape0:type': 'sphere', 'shape0:radius': '3' }
  assert.deepEqual(scale(sphere, 'z', 2), { 'shape0:radius': '6' })
})
test('automatic resizing locks the first drag direction and leaves height unchanged', () => {
  const gesture = Function(
    source.slice(source.indexOf('function zoneGesture('), source.indexOf('function scaleZone(')) +
      ';return zoneGesture',
  )()
  const width = { axis: 'auto' }
  assert.deepEqual(gesture(width, 12, 1), { axis: 'x', delta: 12 })
  assert.deepEqual(gesture(width, 18, 24), { axis: 'x', delta: 18 })
  const length = { axis: 'auto' }
  assert.deepEqual(gesture(length, 1, -20), { axis: 'z', delta: 20 })
  assert.deepEqual(gesture(length, 25, 12), { axis: 'z', delta: -12 })
})
test('box edges and corners use directional cursors and independent local scales', () => {
  const handle = Function(`const px=x=>x,py=z=>z,scale=30,zoneAxis=()=>'auto',nums=s=>s.split(',').map(Number)
 ${source.slice(source.indexOf('function boxHandle('), source.indexOf('function resizeHandle('))}
 return boxHandle`)()
  const item = {
    xyz: [0, 0, 0],
    v: { ...box, 'shape0:offset': '0,0,0', 'shape0:axis_x': '4,0,0', 'shape0:axis_z': '0,0,4' },
  }
  const at = (offsetX, offsetY) => handle(item, { offsetX, offsetY })
  assert.equal(at(0, -60).cursor, 'ns-resize')
  assert.equal(at(60, 0).cursor, 'ew-resize')
  assert.equal(at(60, -60).cursor, 'nesw-resize')
  assert.equal(at(60, 60).cursor, 'nwse-resize')
  assert.deepEqual(at(60, 60).ratios(30, -30), { all: 1, x: 1.5, z: 0.5 })
})
test('2D uniform scale keeps box height and vertical offset, spheres have one radius', () => {
  const resize = Function(`const fmt=n=>String(+n.toFixed(5))
    ${source.slice(source.indexOf('const nums ='), source.indexOf('function shape('))}
    return scaleMapZone`)()
  const changes = {}
  resize(changes, box, 'all', 2)
  assert.deepEqual(changes, {
    'shape0:axis_x': '6,0,8',
    'shape0:axis_z': '-8,0,6',
    'shape0:offset': '2,2,6',
  })
  const sphere = {}
  resize(sphere, { shapes: 'shape0', 'shape0:type': 'sphere', 'shape0:radius': '2' }, 'all', 2)
  assert.deepEqual(sphere, { 'shape0:radius': '4' })
})
