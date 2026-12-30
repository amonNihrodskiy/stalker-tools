const fs = require('node:fs'),
  test = require('node:test'),
  assert = require('node:assert/strict')
const { levelIndex, parseSource } = Function(
  'check',
  'window',
  fs.readFileSync(__dirname + '/../js/storage.js', 'utf8') +
    fs.readFileSync(__dirname + '/../js/vertices.js', 'utf8') +
    ';return {levelIndex,parseSource}',
)(assert.ok, {})
test('GitHub default branch, subfolder, public file root', () => {
  assert.equal(
    parseSource('https://github.com/team/mod.git'),
    'https://raw.githubusercontent.com/team/mod/HEAD/',
  )
  assert.equal(
    parseSource('https://github.com/team/mod/tree/main/data/gamedata/'),
    'https://raw.githubusercontent.com/team/mod/main/data/gamedata/',
  )
  assert.equal(
    parseSource('https://files.example.com/gamedata/spawns/all.spawn'),
    'https://files.example.com/gamedata/',
  )
  for (const url of [
    'javascript:alert(1)',
    'https://github.com/team',
    'https://host/a.zip',
    'https://host/a?private=1',
  ])
    assert.throws(() => parseSource(url))
})
test('SoC cross-table lookup checks floors, graph IDs and GUIDs', () => {
  const ai = new DataView(new ArrayBuffer(56 + 3 * 21)),
    g = new DataView(new ArrayBuffer(60 + 3 * 6)),
    spawn = new Uint8Array(44)
  ai.setUint32(0, 8, true)
  ai.setUint32(4, 3, true)
  for (const [p, v] of [
    [8, 1],
    [12, 10],
    [28, 5],
    [36, 5],
  ])
    ai.setFloat32(p, v, true)
  for (const [p, v] of [
    [4, 44],
    [8, 8],
    [12, 3],
    [16, 3],
    [52, 1],
    [56, 18],
  ])
    g.setUint32(p, v, true)
  for (const i of [0, 1, 2]) {
    ai.setUint8(72 + i * 21, i === 2 ? 8 : 7)
    ai.setUint16(75 + i * 21, i === 1 ? 32768 : 0, true)
    g.setUint16(60 + i * 6, i, true)
    g.setFloat32(62 + i * 6, i + 1, true)
  }
  const index = () => levelIndex(ai.buffer, g.buffer, spawn, 'esc', ['esc', 'esc', 'gar'])
  const find = index()
  assert.deepEqual(find.layers([1, 0, 1]), [0, find.height(1)])
  assert.deepEqual(find([1, 5, 1]), { game_vertex_id: 1, level_vertex_id: 1, distance: 2 })
  assert.equal(find([1, 0, 1]).level_vertex_id, 0)
  assert.equal(find([1, 0, 2]), undefined)
  assert.equal(find([4, 0, 4]), undefined)
  spawn[28] = 1
  assert.throws(index)
})
test('off-grid props use a nearby node or keep their references, NPCs and routes stay strict', () => {
  const state = {
    lookup: ([x, , z]) =>
      x === 0.7 && z === 0 ? { level_vertex_id: 42, game_vertex_id: 7, distance: 1 } : undefined,
  }
  const api = Function(
    'check',
    '$',
    'categoryOf',
    'state',
    fs.readFileSync(__dirname + '/../js/vertices.js', 'utf8') + ';prepareLevel=()=>state;return {objectVertices,movedVertices}',
  )(
    assert.ok,
    () => ({ value: 'l01_escape' }),
    (r) => r.kind,
    state,
  )
  const prop = { kind: 12, fields: new Map() },
    pos = [0, 2, 0]
  assert.equal(api.objectVertices(prop, pos).level_vertex_id, 42)
  assert.deepEqual(pos, [0, 2, 0])
  assert.deepEqual(api.objectVertices(prop, [100, 0, 100]), {})
  for (const kind of [0, 13]) assert.throws(() => api.objectVertices({ ...prop, kind }, pos), /AI-сетки/)
  assert.throws(() => api.movedVertices(pos, 'p0:'), /AI-сетки/)
})
