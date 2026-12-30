const test = require('node:test')
const assert = require('node:assert/strict')
const sync = Function(
  'check',
  require('node:fs').readFileSync(__dirname + '/../js/properties.js', 'utf8') + ';return syncCreatureHealth',
)(assert.ok)
test('viewing properties leaves mismatched or modded health untouched', () => {
  const changes = { name: 'other' }
  sync(changes, '2', '')
  assert.deepEqual(changes, { name: 'other' })
})
test('explicit health edits keep spawn and update values together', () => {
  for (const [raw, value] of [
    ['0', '0'],
    ['1', '1'],
    ['0,1', '0.1'],
    ['1.75', '1.75'],
  ]) {
    const changes = {}
    sync(changes, raw, '1')
    assert.deepEqual(changes, { health: value, 'upd:health': value })
  }
  assert.throws(() => sync({}, '', '1'))
})
