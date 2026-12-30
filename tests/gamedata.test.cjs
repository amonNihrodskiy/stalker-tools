const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const code = fs.readFileSync(__dirname + '/../js/gamedata.js', 'utf8')
function fixture() {
  const store = new Map()
  const result = Function(
    'localStorage',
    'compassPrompt',
    '$',
    `
 let directory,folder,files=new Map(),sourceUrl='online',local=false
 ${code}
 return gamedata`,
  )(
    { getItem: (key) => store.get(key), setItem: (k, v) => store.set(k, v) },
    () => false,
    () => ({}),
  )
  return { result, store }
}
test('source changes invalidate every editor even for repeated identical folder names', () => {
  const { result, store } = fixture()
  const a = { name: 'gamedata' },
    b = { name: 'gamedata' }
  const seen = []
  for (const name of ['spawn', 'npc', 'future'])
    result.register({ name, reset: () => seen.push(result.root) })
  const signal = result.controller.signal
  result.replace(true, 'web', { directory: a })
  assert.ok(signal.aborted)
  const rev = result.revision
  result.replace(true, 'web', { directory: a })
  assert.notEqual(result.revision, rev)
  result.replace(true, 'web', { directory: b })
  result.replace(false, 'web')
  assert.deepEqual(seen, [a, a, a, a, a, a, b, b, b, 'web', 'web', 'web'])
  assert.equal(seen[6], b)
  assert.equal(store.get('compass:soc:mode'), 'online')
  assert.equal(store.has('compass:cs:mode'), false)
})
test('declining the reset leaves all editor data and running requests intact', async () => {
  const { result } = fixture()
  result.register({ name: 'npc', dirty: () => true, reset: () => assert.fail() })
  const before = result.revision
  assert.equal(await result.replace(true, 'new', { directory: {} }), false)
  assert.equal(result.root, 'online')
  assert.equal(result.revision, before)
  assert.equal(result.controller.signal.aborted, false)
})
