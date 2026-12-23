const test = require('node:test')
const assert = require('node:assert/strict')
const decode = require('./cform.js')
function fixture() {
  const buffer = new ArrayBuffer(36 + 6 * 12 + 2 * 16)
  new Uint32Array(buffer, 0, 3).set([4, 6, 2])
  new Float32Array(buffer, 36, 18).set([0, 1, 2, 1, 2, 2, 1, 2, 3, 200, 0, -2, 201, 0, -2, 201, 0, -1])
  new Uint32Array(buffer, 108).set([0, 1, 2, 123, 3, 4, 5, 456])
  return buffer
}
test('CFORM tiles keep game bounds, mirror Z and reverse winding', () => {
  const source = fixture(),
    mesh = decode(source)
  assert.deepEqual(mesh.min, [0, 0, -2])
  assert.deepEqual(mesh.max, [201, 2, 3])
  assert.equal(mesh.positions[2], -2)
  assert.deepEqual(
    mesh.tiles.map((t) => [...t]),
    [
      [0, 2, 1],
      [3, 5, 4],
    ],
  )
})
test('reject corrupt counts, coordinates, versions and triangle references', () => {
  for (const [offset, value] of [
    [0, 3],
    [4, 99999999],
    [36, 0x7fc00000],
    [108, 6],
  ]) {
    const b = fixture()
    new DataView(b).setUint32(offset, value, true)
    assert.throws(() => decode(b), /cform/)
  }
  assert.throws(() => decode(fixture().slice(0, -1)), /cform/)
})
test('level v14 resolves fast geometry references and material names', () => {
  const words = (...v) => Buffer.from(new Uint32Array(v).buffer)
  const chunk = (key, ...parts) => {
    const b = Buffer.concat(parts)
    return Buffer.concat([words(key, b.length), b])
  }
  const version = chunk(1, words(14))
  const vb = chunk(
    9,
    words(1, 0, 2, 255, 17, 3),
    Buffer.from(new Float32Array([0, 0, 0, 0, 1, 0, 1, 0, 1]).buffer),
  )
  const ib = chunk(10, words(1, 3), Buffer.from(new Uint16Array([0, 1, 2]).buffer))
  const geomx = Uint8Array.from(Buffer.concat([version, vb, ib])).buffer
  const visual = chunk(0, chunk(1, words(4)), chunk(22, chunk(21, words(0, 0, 3, 0, 0, 3))))
  const level = Uint8Array.from(
    Buffer.concat([version, chunk(2, words(1), Buffer.from('default/wood\\wood_plank\0')), chunk(3, visual)]),
  ).buffer
  const scene = decode({ level, geomx })
  assert.equal(scene.count, 1)
  assert.equal(scene.materials[0], 3)
  assert.equal(scene.textures[0], 'wood/wood_plank')
  assert.throws(() => decode({ level, geomx: geomx.slice(0, -1) }))
})
