const test = require('node:test')
const assert = require('node:assert/strict')
const decode = require('../js/cform.js')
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

test('level.geom resolves static visuals without a fast path, packed UVs and shared tree windows', () => {
  const words = (...v) => Buffer.from(new Uint32Array(v).buffer)
  const chunk = (id, ...data) => {
    const payload = Buffer.concat(data)
    return Buffer.concat([words(id, payload.length), payload])
  }
  const version = chunk(1, words(14))
  const vertex = (x, y, z) =>
    Buffer.concat([
      Buffer.from(new Float32Array([x, y, z]).buffer),
      Buffer.from(new Int16Array([1024, -512]).buffer),
    ])
  const vb = chunk(
    9,
    words(1, 0, 2, 12 << 16, 6 + (5 << 16), 255, 17, 3),
    vertex(-5, 0, -5),
    vertex(5, 0, -5),
    vertex(5, 0, 5),
  )
  const ib = chunk(10, words(1, 6), Buffer.from(new Uint16Array([0, 1, 2, 0, 2, 1]).buffer))
  const sw = chunk(11, words(1, 0, 0, 0, 0, 1, 3, 1 + (3 << 16)))
  const geom = Uint8Array.from(Buffer.concat([version, vb, ib, sw])).buffer
  const ref = chunk(21, words(0, 0, 3, 0, 0, 3))
  const mesh = chunk(0, chunk(1, words(4)), ref)
  const transform = Buffer.from(new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1]).buffer)
  const tree = chunk(
    1,
    chunk(1, words(4 + 11 * 256 + 65536)),
    chunk(21, words(0, 0, 3, 0, 0, 6)),
    chunk(12, transform),
    chunk(20, words(0)),
  )
  const level = Uint8Array.from(
    Buffer.concat([
      version,
      chunk(
        2,
        words(2),
        Buffer.from('default/veh\\bus,lmap#1_1\0flora\\trunk_wave/trees\\trees_bark_a_02\0'),
      ),
      chunk(3, mesh, tree),
    ]),
  ).buffer
  const scene = decode({ level, geom })
  assert.equal(scene.count, 2)
  assert.deepEqual(scene.layers, ['veh/bus', 'trees/trees_bark_a_02'])
  assert.deepEqual([...scene.mapping.slice(0, 3)], [1, -0.5, 1])
  assert.equal(scene.positions[9], 5)
  assert.deepEqual(scene.vegetationTiles, [false, true])
  // Coplanar wallmarks need their own transparent pass, not a second solid floor.
  const stain = chunk(1, chunk(1, words(4 + 65536)), ref)
  const marked = Uint8Array.from(
    Buffer.concat([
      version,
      chunk(2, words(2), Buffer.from('default/grnd\\base\0effects\\wallmarkblend/wm\\wm_dirt_01\0')),
      chunk(3, mesh, stain),
    ]),
  ).buffer
  const ground = decode({ level: marked, geom })
  assert.deepEqual(ground.decalTiles, [false, true])
  assert.deepEqual(ground.cutoutTiles, [false, false])
  assert.deepEqual(ground.cutouts, [2])
  // An ordinary fence and a transformed prop may both use the same bark as a tree.
  const posts = Uint8Array.from(
    Buffer.concat([
      version,
      chunk(
        2,
        words(2),
        Buffer.from('default/trees\\trees_bark_sux2\0def_shaders\\def_objects_lod/trees\\trees_bark_a_02\0'),
      ),
      chunk(3, mesh, tree),
    ]),
  ).buffer
  assert.deepEqual(decode({ level: posts, geom }).vegetationTiles, [false])
  // The same instancing record is used by vegetation and vehicles.
  for (const material of [
    'def_shaders\\def_objects_lod/veh\\veh_bochka_pricep',
    'def_shaders\\def_objects_lod/veh\\veh_uazik',
    'def_shaders\\def_objects_lod/veh\\veh_bus',
    'flora\\trunk_wave/veh\\veh_bus',
    'flora\\leaf_wave/mtl\\mtl_bochka_01',
  ]) {
    const vehicles = Uint8Array.from(
      Buffer.concat([
        version,
        chunk(2, words(2), Buffer.from('flora\\leaf_wave/trees\\trees_elka\0' + material + '\0')),
        chunk(3, mesh, tree),
      ]),
    ).buffer
    const result = decode({ level: vehicles, geom })
    assert.deepEqual(result.vegetationTiles, [true, false], material)
    assert.deepEqual(result.cutouts, [1], material)
  }
  // Bushes baked into static level geometry can have no tree transform.
  const bushLevel = Uint8Array.from(
    Buffer.concat([version, chunk(2, words(1), Buffer.from('default/trees\\bush_01\0')), chunk(3, mesh)]),
  ).buffer
  assert.deepEqual(decode({ level: bushLevel, geom }).vegetationTiles, [true])
  assert.throws(() => decode({ level, geom: geom.slice(0, -1) }))
})
