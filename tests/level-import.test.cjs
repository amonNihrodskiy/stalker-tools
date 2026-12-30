const fs = require('node:fs'),
  test = require('node:test'),
  assert = require('node:assert/strict')
const load = (p) => fs.readFileSync(__dirname + '/../js/' + p, 'utf8')
const {
  bakeNavigation,
  trimGrid,
  nearestGrid,
  aiNodes,
  aiReferences,
  api,
  removal,
  resources,
  parse,
  freshPacket,
  copyRoute,
  assemble,
} = Function(
  'window',
  [
    'const local=false',
    load('spawn.js'),
    load('catalog.js'),
    load('storage.js'),
    load('npc-xml.js'),
    load('vertices.js'),
    load('ai-bake.js'),
    load('ai-grid.js'),
    load('create.js').split('const schemas')[0],
    load('level-import.js').split(/;\s*\(\(\)\s*=>/)[0],
    load('level-remove.js'),
    load('level-resources.js'),
    'return {bakeNavigation,trimGrid,nearestGrid,aiNodes,aiReferences,api:LevelImport,removal:LevelRemoval,resources:LevelResources,parse,freshPacket,copyRoute,assemble}',
  ].join(';\n'),
)({})
function graph(key, guid) {
  const header = new Uint8Array(28),
    head = new DataView(header.buffer)
  header[0] = 8
  head.setUint16(1, 2, true)
  head.setUint32(3, 2, true)
  head.setUint32(7, 1, true)
  header[11] = guid
  header[27] = 1
  const v = new Uint8Array(84 + 12 + 20),
    data = new DataView(v.buffer)
  for (let i = 0; i < 2; i++) {
    const p = i * 42
    v[p + 24] = 1
    v[p + 40] = 1
    v[p + 41] = i
    data.setUint32(p + 32, 84 + 6 * i, true)
    data.setUint32(p + 36, 96, true)
    data.setUint16(84 + 6 * i, 1 - i, true)
  }
  return Uint8Array.from([
    ...header,
    ...Buffer.from(key + '\0'),
    ...Array(12).fill(0),
    1,
    ...Buffer.from('level01\0'),
    ...Array(16).fill(0),
    ...v,
    4,
    0,
    0,
    0,
  ])
}
test('merge v8 graph, duplicate level ID, object and route vertices, and cross table', () => {
  const spawn = (i) => {
    const b = freshPacket({ cls: 'space_restrictor', kind: 'restrictor' }).raw
    b[28] = i
    return b
  }
  const base = spawn(1),
    extra = spawn(2),
    a = api.graphData(graph('base', 1), base),
    b = api.graphData(graph('swamp', 2), extra)
  const merged = api.mergeGraphs(a, b, { sections: new Map() })
  const p = parse(extra, b.names)
  copyRoute(p, {
    file: 'way_swamp.ltx',
    name: 'swamp_path',
    point: { xyz: [1, 2, 3], level_vertex_id: 0, game_vertex_id: 1 },
  })
  const result = api.mergeSpawn(base, assemble(p, new Map()), a, b, merged.bytes)
  const checked = api.graphData(merged.bytes, result.bytes)
  assert.deepEqual(checked.names, ['base', 'base', 'swamp', 'swamp'])
  assert.deepEqual(
    checked.levels.map((l) => l.id),
    [1, 2],
  )
  assert.equal(checked.levels[1].section, 'level02')
  assert.deepEqual(
    [0, 6, 12, 18].map((i) => checked.edges[i]),
    [1, 0, 3, 2],
  )
  assert.equal(new DataView(checked.vertices.buffer).getUint32(84 + 36, true), 42 * 4 + 24 + 20)
  const selected = api.selectLevels(checked, result.bytes, new Set(['swamp']), [])
  assert.deepEqual(selected.graph.names, ['swamp', 'swamp'])
  const subset = parse(selected.spawn, selected.graph.names)
  assert.equal(subset.objects, 1)
  assert.equal(subset.groups.get('way_swamp.ltx')[0].fields.get('p0:game_vertex_id').value, '1')
  assert.deepEqual(api.selectLevels(checked, result.bytes, new Set(['base']), []).graph.names, [
    'base',
    'base',
  ])
  const output = parse(result.bytes, checked.names)
  assert.equal(output.objects, 2)
  assert.equal(output.groups.get('alife_swamp.ltx')[0].fields.get('game_vertex_id').value, '2')
  assert.equal(output.groups.get('way_swamp.ltx')[0].fields.get('p0:game_vertex_id').value, '3')
  const ai = new Uint8Array(77),
    v = new DataView(ai.buffer),
    table = new Uint8Array(66),
    t = new DataView(table.buffer)
  v.setUint32(0, 8, true)
  v.setUint32(4, 1, true)
  v.setFloat32(8, 1, true)
  v.setFloat32(12, 1, true)
  for (const [pos, n] of [
    [4, 44],
    [8, 8],
    [12, 1],
    [16, 2],
    [36, 2],
    [52, 1],
    [56, 6],
  ])
    t.setUint32(pos, n, true)
  const gct = api.matchTable(ai, table, b.levels[0], b, a, extra)
  assert.equal(gct[36], 1)
  assert.equal(gct[60], 2)
  assert.equal(gct[16], 4)
  const removed = new Set(['base'])
  const reduced = removal.pruneGraph(checked, removed)
  assert.deepEqual([...reduced.index], [-1, -1, 0, 1])
  assert.equal(removal.remapTable(gct, checked, reduced, 'swamp')[60], 0)
  output.deleted.add(0)
  const compact = removal.remapSpawn(assemble(output, new Map()), checked, reduced, removed)
  const rest = parse(compact.result, compact.names)
  assert.deepEqual(compact.names, ['swamp', 'swamp'])
  assert.equal(rest.groups.get('alife_swamp.ltx')[0].fields.get('game_vertex_id').value, '0')
  assert.equal(rest.groups.get('way_swamp.ltx')[0].fields.get('p0:game_vertex_id').value, '1')
  assert.deepEqual(api.graphData(reduced.graph, compact.result).edges, b.edges)
  assert.throws(() => api.graphData(graph('swamp', 1), extra), /не соответствует/)
})
test('LTX retains base values, comments and adds new properties and sections once', () => {
  const base = '[weather]\nold = stay ; keep\n[levels]\nlevel01\n'
  const addon = '[weather]\nold = drop\nnew = ok\n[levels]\nlevel02\n[level02]\nname = swamp'
  const text = api.combine(base, addon)
  assert.match(text, /old = stay ; keep/)
  assert.doesNotMatch(text, /drop/)
  assert.match(text, /new = ok/)
  assert.match(text, /level02\r?\n/)
  assert.match(text, /name = swamp/)
  assert.equal(api.combine(text, addon), text)
})
test('failed final write restores updated files and removes only new resources', async () => {
  const data = new Map([
    ['graph', Uint8Array.of(1)],
    ['spawn', Uint8Array.of(2)],
  ])
  const plan = {
    before: new Map(data),
    writes: new Map([
      ['texture', Uint8Array.of(3)],
      ['graph', Uint8Array.of(4)],
      ['spawn', Uint8Array.of(5)],
    ]),
  }
  const dir = {
    async *keys() {
      yield* data.keys()
    },
    async removeEntry(n) {
      data.delete(n)
    },
    async getFileHandle(name, { create } = {}) {
      if (!data.has(name) && !create) throw new DOMException('missing', 'NotFoundError')
      return {
        name,
        getFile: async () => new Blob([data.get(name)]),
        async createWritable() {
          return {
            async write(next) {
              if (name === 'spawn' && next[0] === 5) throw Error('full')
              data.set(name, next)
            },
            async close() {},
            async abort() {},
          }
        },
      }
    },
  }
  await assert.rejects(
    api.commit(dir, plan, () => {}),
    /full/,
  )
  assert.equal(data.get('graph')[0], 1)
  assert.equal(data.get('spawn')[0], 2)
  assert.equal(data.has('texture'), false)
  assert.equal([...data.keys()].filter((k) => k.endsWith('.bak')).length, 2)
})
test('PDA level names are escaped, idempotent and preserve custom translations', () => {
  const xml =
    '<string_table><!-- <string id="l18_swamp"><text>old</text></string> --><string id="l01_escape"><text>Кордон</text></string></string_table>'
  const next = api.mapTranslation(xml, 'l18_swamp', 'Болота & лес')
  assert.match(next, /<string id="l18_swamp"><text>Болота &amp; лес<\/text><\/string>/)
  assert.equal(api.mapTranslation(next, 'l18_swamp', 'Новое'), next)
  assert.equal(
    api.mapTranslation(next.replace('Болота &amp; лес', 'l18_swamp'), 'l18_swamp', 'Болота & лес'),
    next,
  )
})
test('terrain conflict redirects material, mask and details without importing unrelated levels', async () => {
  const existing = new Map([['textures/terrain/base.dds', new Blob(['stock'])]])
  const directory = (prefix = '') => ({
    async getDirectoryHandle(name) {
      return directory(prefix + name + '/')
    },
    async *keys() {},
    async getFileHandle(name) {
      if (!existing.has(prefix + name)) throw new DOMException('missing', 'NotFoundError')
      return { getFile: async () => existing.get(prefix + name) }
    },
  })
  const lines = Buffer.from('levels\\test_asfalt/terrain\\base,lmap#1\0')
  const files = new Map([
    [
      'levels/test/level',
      new Blob([new Uint32Array([2, lines.length + 4, 1]), lines, new Uint32Array([3, 0])]),
    ],
    ['levels/extra/level', new Blob(['extra'])],
    ['textures/terrain/base.dds', new Blob(['addon'])],
    ['textures/terrain/base_mask.dds', new Blob(['mask'])],
    [
      'textures/textures.ltx',
      new Blob(['[association]\r\nterrain\\base = detail\\gravel, 2\r\nother = secret\r\n']),
    ],
    ['textures/detail/gravel.dds', new Blob(['gravel'])],
    ['textures/misc/unused.dds', new Blob(['unused'])],
    ['shaders/r2/levels_test_asfalt.s', new Blob([''])],
  ])
  const writes = new Map()
  await resources.collect({
    dir: directory(),
    files,
    included: new Set(['test']),
    writes,
    before: new Map(),
    kept: [],
    warnings: [],
    progress() {},
    donor: freshPacket({ cls: 'space_restrictor', kind: 'restrictor' }).raw,
    b: { names: ['test'] },
    support: [],
  })
  const level = writes.get('levels/test/level')
  assert.equal(
    (await resources.materials(level)).lines[0],
    'levels\\test_asfalt/terrain\\base_compass_test,lmap#1',
  )
  assert.equal(new DataView(await level.slice(-8).arrayBuffer()).getUint32(0, true), 3)
  assert.ok(writes.has('textures/terrain/base_compass_test_mask.dds'))
  assert.ok(writes.has('textures/detail/gravel.dds'))
  assert.ok(writes.has('shaders/r2/levels_test_asfalt.s'))
  assert.ok(!writes.has('textures/terrain/base.dds'))
  assert.ok(!writes.has('textures/misc/unused.dds'))
  assert.ok(!writes.has('levels/extra/level'))
  const ltx = new TextDecoder().decode(writes.get('textures/textures.ltx'))
  assert.match(ltx, /base_compass_test/)
  assert.doesNotMatch(ltx, /secret/)
  existing.set('levels/test/level', files.get('levels/test/level'))
  const repair = await resources.repair(directory(), files, 'test', () => {})
  assert.deepEqual([...repair.before.keys()], ['levels/test/level'])
  assert.ok(!repair.writes.has('spawns/all.spawn'))
  assert.ok(!repair.writes.has('game.graph'))
  existing.set('textures/terrain/base.dds', files.get('textures/terrain/base.dds'))
  const same = await resources.repair(directory(), files, 'test', () => {})
  assert.ok(!same.writes.has('levels/test/level'))
  assert.ok(same.writes.has('textures/terrain/base_mask.dds'))
})
test('folder inspection lists existing and incomplete levels without reading their geometry', async () => {
  const dir = {
    async *keys() {},
    async getDirectoryHandle() {
      throw new DOMException('missing', 'NotFoundError')
    },
  }
  const spawn = freshPacket({ cls: 'space_restrictor', kind: 'restrictor' }).raw
  spawn[28] = 2
  const files = new Map([
    ['game.graph', new Blob([graph('swamp', 2)])],
    ['spawns/all.spawn', new Blob([spawn])],
    ['config/game_levels.ltx', new Blob(['[level01]\nname = swamp\nid = 1'])],
    [
      'config/game_maps_single.ltx',
      new Blob(['[defaults]\ntexture = textures\\map\\swamp_alt.DDS\n[swamp]:defaults']),
    ],
    [
      'levels/swamp/level.geom',
      {
        size: 123,
        arrayBuffer() {
          throw new Error('unexpected geometry read')
        },
      },
    ],
    ['levels/base/level', new Blob(['base'])],
  ])
  const rows = await resources.inspect(dir, files, { vertices: ['base'], groups: new Map() })
  assert.deepEqual(
    rows.map((r) => r.key),
    ['base', 'swamp'],
  )
  assert.match(rows[0].reason, /Уже подключена/)
  assert.equal(rows[1].map, 'textures/map/swamp_alt.dds')
  assert.match(rows[1].reason, /level.gct/)
})
test('direct mod access skips unrelated subtrees, unused DDS files and unselected levels', async () => {
  const read = []
  const folder = (name, ...children) => ({
    name,
    kind: 'directory',
    async *values() {
      yield* children
    },
  })
  const file = (name) => ({
    name,
    kind: 'file',
    async getFile() {
      read.push(name)
      return new Blob([name])
    },
  })
  const forbidden = (name) => ({
    name,
    kind: 'directory',
    async *values() {
      throw Error('Unexpected enumeration: ' + name)
    },
  })
  const root = folder(
    'gamedata',
    folder('levels', folder('swamp', file('level.geom'), folder('sub', file('nested'))), forbidden('other')),
    folder(
      'textures',
      folder('map', file('swamp.dds'), file('other.dds')),
      folder('terrain', file('soil.dds'), file('unused.dds')),
      forbidden('unrelated'),
    ),
    forbidden('videos'),
    file('game.graph'),
    folder('spawns', file('all.spawn')),
  )
  const src = await resources.openFolder(root)
  assert.deepEqual(read.sort(), ['all.spawn', 'game.graph'])
  assert.deepEqual(src.levels, ['swamp', 'other'])
  assert.equal(src.maps.length, 2)
  const selected = await src.selected(new Map([['swamp', { texture: 'textures/map/swamp.dds' }]]), () => {})
  await selected.load(['textures/terrain/soil.dds', 'textures/terrain/missing.dds'])
  assert.deepEqual(read.sort(), ['all.spawn', 'game.graph', 'level.geom', 'nested', 'soil.dds', 'swamp.dds'])
  assert.equal(src.has('textures/terrain/soil.dds'), false)
})

test('level-local terrain fills only missing shared files and indexes the target once', async () => {
  let scans = 0
  const terrain = {
    async *values() {
      scans++
      yield {
        name: 'OLD.DDS',
        kind: 'file',
        async getFile() {
          throw Error('must not read or overwrite existing terrain')
        },
      }
    },
  }
  const dir = {
    async *values() {},
    async getDirectoryHandle(name) {
      assert.equal(name, 'textures')
      return {
        async getDirectoryHandle(key) {
          assert.equal(key, 'terrain')
          return terrain
        },
      }
    },
  }
  const files = new Map([
    ['levels/hiding_road/level', new Blob(['test'])],
    ['levels/hiding_road/terrain/old.dds', new Blob(['replace'])],
    ['levels/hiding_road/terrain/new.dds', new Blob(['add'])],
    ['levels/unselected/terrain/unused.dds', new Blob(['ignore'])],
  ])
  const writes = new Map(),
    kept = []
  await resources.collect({
    dir,
    files,
    included: new Set(['hiding_road']),
    writes,
    kept,
    before: new Map(),
    warnings: [],
    progress() {},
    support: [],
  })
  assert.equal(scans, 1)
  assert.deepEqual(kept, ['textures/terrain/old.dds'])
  assert.equal(writes.has('textures/terrain/old.dds'), false)
  assert.equal(writes.has('textures/terrain/unused.dds'), false)
  assert.equal(await writes.get('textures/terrain/new.dds').text(), 'add')
  assert.equal(writes.get('textures/terrain/new.dds'), writes.get('levels/hiding_road/terrain/new.dds'))
})
test('donor captions resolve literal Russian labels, XML keys and technical level IDs', async () => {
  const files = new Map([
    [
      'config/text/rus/mod_locations.xml',
      new Blob([
        '<string_table><string id="st_road"><text>Тайная дорога</text></string><string id="new_city"><text>Новый город</text></string></string_table>',
      ]),
    ],
  ])
  const rows = [
    { key: 'hiding_road', candidates: ['st_road', 'hiding_road'] },
    { key: 'new_city', candidates: ['new_city'] },
    { key: 'lakes', candidates: ['Озёра', 'lakes'] },
    { key: 'untranslated', candidates: ['untranslated'] },
  ]
  await resources.resolveNames(files, rows)
  assert.deepEqual(
    rows.map((r) => r.caption),
    ['Тайная дорога', 'Новый город', 'Озёра', ''],
  )
})
function gridFixture() {
  const spawn = freshPacket({ cls: 'space_restrictor', kind: 'restrictor' }).raw
  spawn[28] = 1
  const ai = new Uint8Array(77),
    v = new DataView(ai.buffer)
  v.setUint32(0, 8, true)
  v.setUint32(4, 1, true)
  ;[1, 10, -5, -2, -5, 5, 8, 5].forEach((x, i) => v.setFloat32(8 + i * 4, x, true))
  ai.fill(255, 56, 68)
  v.setUint16(70, 126, true)
  v.setUint32(72, 60, true)
  v.setUint16(75, 13107, true)
  const table = new Uint8Array(66)
  for (const [p, x] of [
    [4, 44],
    [8, 8],
    [12, 1],
    [16, 2],
    [36, 1],
    [52, 1],
    [56, 6],
  ])
    new DataView(table.buffer).setUint32(p, x, true)
  return { ai, table, spawn, world: graph('l01_escape', 1) }
}
test('AI draft inserts connected cells and remaps graph, cross table and spawn', () => {
  const { ai, table, spawn, world } = gridFixture(),
    grid = aiNodes(ai.buffer)
  const add = (k) => grid.add(k, 0, { x: 0, y: 1, z: 0 }, () => true)
  assert.equal(add(38), false)
  assert.ok(add(49))
  assert.ok(add(38))
  grid.undo(1)
  assert.ok(add(38))
  const out = grid.compile(table.buffer)
  assert.equal(out.remap[0], 2)
  assert.equal(new DataView(out.gct.buffer).getFloat32(62, true), 2)
  const { graphBytes, spawnBytes } = aiReferences(world, spawn, 'l01_escape', out.remap)
  const g = api.graphData(graphBytes, spawnBytes)
  assert.equal(g.vertices[25], 2)
  assert.equal(g.points[12], 2)
  assert.equal(+[...parse(spawnBytes, g.names).groups.values()][0][0].fields.get('level_vertex_id').value, 2)
})
test('outdoor bake excludes a wall, roof, vehicle and cells unreachable across a wall', () => {
  const xyz = [
    [0, 0, 0],
    [10, 0, 0],
    [10, 0, 10],
    [0, 0, 10],
    [7, 0, 0],
    [7, 3, 0],
    [7, 3, 10],
    [7, 0, 10],
    [1, 4, 1],
    [4, 4, 1],
    [1, 4, 4],
  ]
  const tris = [
    [0, 1, 2],
    [0, 2, 3],
    [4, 5, 6],
    [4, 6, 7],
    [8, 9, 10],
  ]
  const buffer = new ArrayBuffer(36 + 12 * xyz.length + 16 * tris.length)
  new Uint32Array(buffer, 0, 3).set([4, xyz.length, tris.length])
  new Float32Array(buffer, 36, xyz.length * 3).set(xyz.flat())
  new Uint32Array(buffer, 36 + xyz.length * 12).set(tris.flatMap((t) => [...t, 0]))
  const opt = {
    buffer,
    seeds: [[0, 0, 0, 0]],
    guid: new Uint8Array(16),
    graphGuid: new Uint8Array(16),
    vertices: 1,
    boxes: [[5, 0, 5, 1]],
    size: 1,
  }
  const { ai, gct } = bakeNavigation(opt)
  const g = aiNodes(ai.buffer),
    keys = new Set(Array.from({ length: g.n }, (_, i) => g.key(i)))
  assert.ok(keys.has(0) && keys.has(6 * 11 + 9))
  for (const k of [2 * 11 + 2, 5 * 11 + 5, 7 * 11 + 3, 9 * 11 + 3]) assert.ok(!keys.has(k))
  assert.equal(gct.length, 60 + 6 * g.n)
  const victim = g.first(1)
  const result = trimGrid({ ai, gct, remap: Uint32Array.from({ length: g.n }, (_, i) => i) }, [victim])
  const after = aiNodes(result.ai.buffer)
  assert.equal(after.n, g.n - 1)
  assert.equal(result.remap[victim], 0xffffffff)
  assert.equal(after.link(0, 1), 0x7fffff)
  for (let i = 0; i < after.n; i++)
    for (let j = 0; j < 4; j++) {
      const other = after.link(i, j)
      if (other !== 0x7fffff) assert.equal(after.link(other, (j + 2) % 4), i)
    }
  assert.notEqual(after.key(nearestGrid(after)(0, 0, 1)), 1)
  assert.throws(() => bakeNavigation({ ...opt, seeds: [] }))
})
test('donor NPCs are filtered against installed profiles before collecting dependencies', () => {
  const base = freshPacket({ cls: 'space_restrictor', kind: 'restrictor' }).raw
  const donor = freshPacket({ cls: 'stalker', kind: 'human', profile: 'mod_scout', visual: 'mod_only' }).raw
  base[28] = 1
  donor[28] = 2
  const a = api.graphData(graph('base', 1), base),
    source = api.graphData(graph('swamp', 2), donor)
  const roster = { profiles: new Set(), people: new Set() }
  const run = () =>
    api.combinePackage({
      source,
      donor,
      base,
      a,
      choices: new Map([['swamp', {}]]),
      lc: { sections: new Map() },
      roster,
    })
  const missing = run()
  assert.equal(missing.merged.objects, 0)
  assert.match(missing.merged.rejects[0], /mod_scout/)
  assert.deepEqual(missing.merged.resources, [])
  assert.equal(parse(missing.merged.bytes, a.names).objects, 1)
  roster.profiles.add('mod_scout')
  assert.equal(run().merged.objects, 1)
})
test('duplicate story ID excludes only the incoming object and keeps the base intact', () => {
  function packet(level, id) {
    const raw = freshPacket({ cls: 'space_restrictor', kind: 'restrictor' }).raw
    raw[28] = id
    const data = api.graphData(graph(level, id), raw)
    const r = parse(raw, data.names).groups.get('alife_' + level + '.ltx')[0]
    new DataView(raw.buffer).setUint32(r.fields.get('story_id').pos, 77001, true)
    return { raw, data }
  }
  const base = packet('base', 1),
    donor = packet('swamp', 2)
  const result = api.combinePackage({
    base: base.raw,
    donor: donor.raw,
    a: base.data,
    source: donor.data,
    lc: { sections: new Map() },
    choices: new Map([['swamp', {}]]),
  })
  assert.match(result.merged.rejects[0], /story_id 77001/)
  assert.equal(result.merged.objects, 0)
  const kept = parse(result.merged.bytes, base.data.names)
  assert.equal(+kept.groups.get('alife_base.ltx')[0].fields.get('story_id').value, 77001)
})
test('room added from an invalid GCT entry gets a local binding through a later doorway', () => {
  const { ai, table } = gridFixture()
  const source = new Uint8Array(98)
  source.set(ai)
  source.set(ai.subarray(56), 77)
  const v = new DataView(source.buffer)
  v.setUint32(4, 2, true)
  v.setUint16(93, 64, true)
  const cross = new Uint8Array(72)
  cross.set(table)
  const g = new DataView(cross.buffer)
  g.setUint32(12, 2, true)
  g.setUint32(56, 12, true)
  g.setUint16(60, 1, true)
  const grid = aiNodes(source.buffer)
  for (const key of [61, 62, 63]) assert.ok(grid.add(key, 0, { x: 0, y: 1, z: 0 }, () => true))
  const options = {
    level: 'l01_escape',
    graph: { n: 0, names: ['l01_escape', 'l02_garbage'], vertices: new Uint8Array() },
  }
  const out = grid.compile(cross.buffer, options),
    t = new DataView(out.gct.buffer)
  for (let i = 1; i <= 3; i++) {
    assert.equal(t.getUint16(60 + i * 6, true), 0)
    assert.equal(t.getFloat32(62 + i * 6, true), 4 - i)
  }
  assert.throws(() => grid.compile(cross.buffer, { ...options, deleted: [4] }), /не связана с графом/)
})
test('manual room can bind to a game.graph vertex when doorway GCT is invalid', () => {
  const { ai, table, spawn, world } = gridFixture(),
    grid = aiNodes(ai.buffer)
  new DataView(table.buffer).setUint16(60, 65535, true)
  for (const key of [49, 38, 37, 39, 26, 27, 28])
    assert.ok(grid.add(key, 0, { x: 0, y: 1, z: 0 }, () => true))
  const rebuilt = aiNodes(ai.buffer)
  rebuilt.restore(JSON.parse(JSON.stringify(grid.edits)))
  const out = rebuilt.compile(table.buffer, { level: 'l01_escape', graph: api.graphData(world, spawn) })
  const cross = new DataView(out.gct.buffer)
  assert.equal(cross.getFloat32(62 + out.remap[1] * 6, true), 1)
  assert.equal(cross.getFloat32(62 + out.remap[7] * 6, true), 4)
})
test('undo restores only the last group of AI cells, including legacy single-cell drafts', () => {
  const draft = { edits: [], deleted: [4, 11, 17] }
  const project = { aiEdits: new Map([['l01_escape', draft]]) }
  const undo = Function(
    'project',
    '$',
    'historyUI',
    'updateBuildState',
    load('ai-grid.js') + ';return undoGrid',
  )(
    project,
    () => ({ dispatchEvent() {} }),
    () => {},
    () => {},
  )
  undo({ grid: 'l01_escape', erase: true, ids: [11, 17] })
  assert.deepEqual(draft.deleted, [4])
  undo({ grid: 'l01_escape', erase: true, id: 4 })
  assert.equal(project.aiEdits.size, 0)
})
