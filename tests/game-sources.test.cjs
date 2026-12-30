const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const read = (file) => fs.readFileSync(__dirname + '/../js/' + file, 'utf8')
const { inspectSpawn, gameProfiles, gameKey, parse } = Function(
  [
    read('spawn.js'),
    read('catalog.js').split('const fallbackNames')[0],
    read('gamedata.js').split('function preference')[0],
    read('game-sources.js').split('async function gameSourceCard')[0],
    'return {inspectSpawn,gameProfiles,gameKey,parse}',
  ].join('\n'),
)()

function sample(level) {
  function chunk(id, data) {
    const header = Buffer.alloc(8)
    header.writeUInt32LE(id)
    header.writeUInt32LE(data.length, 4)
    return Buffer.concat([header, data])
  }
  const header = Buffer.alloc(44)
  header[0] = 10
  const graph = Buffer.alloc(28)
  graph[0] = 10
  graph[1] = graph[27] = 1
  const descriptor = Buffer.concat([Buffer.from(level + '\0'), Buffer.alloc(30)])
  return Buffer.concat([
    chunk(0, header),
    chunk(1, chunk(0, Buffer.from([7, 0, 0, 0]))),
    chunk(3, chunk(0, Buffer.from([9, 0, 0, 0]))),
    chunk(4, Buffer.concat([graph, descriptor, Buffer.alloc(42)])),
  ])
}
test('CS and CoP use independent sources and reject mismatched graphs', () => {
  assert.equal(new Set(Object.keys(gameProfiles).map((id) => gameKey('directory', id))).size, 3)
  for (const id of ['cs', 'cop']) {
    const game = gameProfiles[id]
    const data = sample(game.level)
    assert.deepEqual(inspectSpawn(data, game), {
      vertices: [game.level],
      levels: [game.level],
      objects: 7,
      routes: 9,
    })
    assert.throws(() => inspectSpawn(data, gameProfiles[id === 'cs' ? 'cop' : 'cs']))
    assert.throws(() => inspectSpawn(data.subarray(0, -1), game))
    assert.throws(() => parse(Uint8Array.from(data)))
  }
})
test('HTML assets and stylesheet URLs resolve after moving files', () => {
  const root = __dirname + '/../'
  for (const [, path] of fs.readFileSync(root + 'index.html', 'utf8').matchAll(/(?:src|href)="([^"?]+)/g))
    assert.ok(fs.existsSync(root + path), path)
  for (const name of fs.readdirSync(root + 'css'))
    for (const [, path] of fs.readFileSync(root + 'css/' + name, 'utf8').matchAll(/url\(([^)]+)\)/g))
      assert.ok(fs.existsSync(root + 'css/' + path), path)
})
test('configuration directory follows the selected game, including inactive settings rows', () => {
  const resolve = Function(
    'window',
    'gameId',
    'gameProfiles',
    read('storage.js') + ';return directoryName',
  )({}, 'cop', gameProfiles)
  const root = { name: 'GameData' }
  assert.equal(resolve(root, 'config'), 'configs')
  assert.equal(resolve(root, 'config', gameProfiles.cs), 'configs')
  assert.equal(resolve(root, 'config', gameProfiles.soc), 'config')
  assert.equal(resolve({ name: 'misc' }, 'config'), 'config')
  assert.equal(resolve(root, 'scripts'), 'scripts')
})
test('one theme, independent folder revisions', () => {
  const store = new Map()
  const prefs = (game) =>
    Function(
      'location',
      'localStorage',
      read('gamedata.js') + ';return preference',
    )({ search: '?game=' + game }, { getItem: (k) => store.get(k), setItem: (k, v) => store.set(k, v) })
  prefs('cop')('theme', 'light')
  prefs('soc')('folderRevision', 'cs-directory', 'cs')
  assert.equal(prefs('cs')('theme'), 'light')
  assert.equal(prefs('soc')('theme'), 'light')
  assert.equal(prefs('cs')('folderRevision'), 'cs-directory')
  assert.equal(prefs('cop')('folderRevision'), null)
})

test('stock game capabilities are independent of shared configuration keys', () => {
  const features = Function(read('gamedata.js').split('function preference')[0] + ';return gameFeatures')()
  for (const id of Object.keys(gameProfiles)) {
    assert.equal(features[id].mutantLoot, id === 'soc')
    assert.equal(features[id].gulag, id === 'soc')
    assert.equal(features[id].startSquads, id !== 'soc')
  }
})

test('simulation preserves repeated squads and separates starting locations', () => {
  const parseStarts = Function(read('start-squads.js') + ';return startPositions')()
  const starts = parseStarts(
    '[start_position_zaton]\na = base ; comment\na = base, dock\n[other]\nb=x\n[start_position_jupiter]\nb = station',
  )
  assert.deepEqual(starts.get('zaton'), [
    { id: 'a', smart: 'base' },
    { id: 'a', smart: 'base' },
    { id: 'a', smart: 'dock' },
  ])
  assert.deepEqual(starts.get('jupiter'), [{ id: 'b', smart: 'station' }])
})

test('CS squad edits preserve CRLF, repeated camps, comments and unrelated sections', () => {
  const { startingRows, squadInsert } = Function(
    'check',
    read('start-squads.js') + ';return {startingRows, squadInsert}',
  )(assert.ok)
  const source =
    '[faction]\r\nname = csky\r\n\r\n[start_position] ; marsh\r\na = base, base\r\n[next]\r\nb = other'
  const text = squadInsert(source, 'start_position', 'new_team', 'camp')
  assert.equal(text.replace('new_team = camp\r\n', ''), source)
  assert.deepEqual(startingRows(text, 'start_position'), [
    { id: 'new_team', smart: 'camp' },
    { id: 'a', smart: 'base' },
    { id: 'a', smart: 'base' },
  ])
  assert.throws(() => squadInsert(source, 'start_position_zaton', 'new_team', 'camp'))
})

test('CoP squad edits target only the exact level', () => {
  const { startingRows, squadInsert } = Function(
    'check',
    read('start-squads.js') + ';return {startingRows, squadInsert}',
  )(assert.ok)
  const source = '[start_position_zaton_b52]\na = base\n[start_position_zaton]\n; b = old'
  const text = squadInsert(source, 'start_position_zaton', 'new_team', 'camp')
  assert.deepEqual(startingRows(text, 'start_position_zaton'), [{ id: 'new_team', smart: 'camp' }])
  assert.deepEqual(startingRows(text, 'start_position_zaton_b52'), [{ id: 'a', smart: 'base' }])
})

test('CS and CoP packets preserve variable client data and reject invalid lengths', () => {
  const { freshPacket, parse, assemble, renderSection } = Function(
    read('spawn.js') +
      '\n' +
      read('catalog.js').split('const fallbackNames')[0] +
      '\n' +
      read('create.js').split('const schemas')[0] +
      ';return {freshPacket,parse,assemble,renderSection}',
  )()
  for (const [version, level] of [
    [122, 'marsh'],
    [128, 'zaton'],
  ]) {
    const template = freshPacket({ kind: 'camp', cls: 'smart_terrain' })
    const spawn = template.packet.spawn
    const size = spawn - 2
    const graph = sample(level)
    const bytes = Uint8Array.from([
      ...template.raw.slice(0, size - 2),
      255,
      255,
      8,
      0,
      3,
      0,
      17,
      18,
      19,
      ...template.raw.slice(spawn),
      ...graph.slice(92),
    ])
    const view = new DataView(bytes.buffer)
    view.setUint32(8, 10, true)
    view.setUint16(spawn - 6, version, true)
    for (const key of template.fields.get('name').sizes) {
      if (key < 0) view.setUint16(~key, view.getUint16(~key, true) + 5, true)
      else view.setUint32(key, view.getUint32(key, true) + 5, true)
    }
    const project = parse(bytes)
    const r = project.groups.get('alife_' + level + '.ltx')[0]
    assert.equal(r.packet.spawn, spawn + 5)
    const edited = assemble(
      project,
      new Map([[r, renderSection(r).replace('position = 0,0,0', 'position = 1,2,3')]]),
    )
    assert.deepEqual([...edited.slice(spawn + 2, spawn + 5)], [17, 18, 19])
    view.setUint16(spawn, 65535, true)
    assert.throws(() => parse(bytes), /длина состояния/)
  }
})
