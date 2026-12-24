const { test } = require('node:test')
const assert = require('node:assert/strict')
const source = require('node:fs').readFileSync(__dirname + '/map.js', 'utf8')
const scale = Function(
  'v',
  'axis',
  'factor',
  `
  const $=()=>({value:axis}), fmt=n=>String(+n.toFixed(5))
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
  assert.deepEqual(scale(box, 'z', 0.5), { 'shape0:axis_z': '-2,0,1.5' })
})
test('sphere uses uniform scale even when a box axis is selected', () => {
  const sphere = { shapes: 'shape0', 'shape0:type': 'sphere', 'shape0:radius': '3' }
  assert.deepEqual(scale(sphere, 'z', 2), { 'shape0:radius': '6' })
})
