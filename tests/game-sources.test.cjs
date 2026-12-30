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
    assert.equal(features[id].startSquads, id === 'cop')
  }
})

test('simulation preserves repeated squads and separates starting locations', () => {
  const parseStarts = Function(read('start-squads.js') + ';return startPositions')()
  const starts = parseStarts('[start_position_zaton]\na = base ; comment\na = base, dock\n[other]\nb=x\n[start_position_jupiter]\nb = station')
  assert.deepEqual(starts.get('zaton'), [
    { id: 'a', smart: 'base' }, { id: 'a', smart: 'base' }, { id: 'a', smart: 'dock' },
  ])
  assert.deepEqual(starts.get('jupiter'), [{ id: 'b', smart: 'station' }])
})
