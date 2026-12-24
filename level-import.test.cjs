const fs = require('node:fs'),
  test = require('node:test'),
  assert = require('node:assert/strict')
const load = (p) => fs.readFileSync(p, 'utf8')
const { api, parse, freshPacket, copyRoute, assemble } = Function(
  'window',
  [
    'const local=false',
    load('spawn.js'),
    load('catalog.js'),
    load('storage.js'),
    load('npc-xml.js'),
    load('vertices.js'),
    load('create.js').split('const schemas')[0],
    load('level-import.js').split(/;\s*\(\(\)\s*=>/)[0],
    'return {api:LevelImport,parse,freshPacket,copyRoute,assemble}',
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
