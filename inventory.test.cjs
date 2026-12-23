const { test } = require('node:test')
const assert = require('node:assert/strict')
const inventoryItems = Function(
  require('node:fs').readFileSync('inventory.js', 'utf8') + ';return inventoryItems',
)()
test('drop_box lists optional quantities and ignores community and comments', () => {
  const data =
    'community = def_box\nitems = ammo_12x70_buck, 2, bandage, 2, medkit ; 10\nitems = ammo_5.45x39_ap, ammo_og-7b, 3'
  assert.deepEqual(
    [...inventoryItems('drop_box', data)],
    [
      ['ammo_12x70_buck', 2],
      ['bandage', 2],
      ['medkit', 1],
      ['ammo_5.45x39_ap', 1],
      ['ammo_og-7b', 3],
    ],
  )
  assert.equal(inventoryItems('drop_box', 'community = def_box').size, 0)
})
test('spawn groups repeated entries and preserves item order', () => {
  assert.deepEqual(
    [
      ...inventoryItems(
        'spawn',
        'bandage\r\nwpn_pm\nbandage = 2\n; medkit\nbread = 0\nammo_9x18_fmj = 4, prob=0.5',
      ),
    ],
    [
      ['bandage', 3],
      ['wpn_pm', 1],
      ['ammo_9x18_fmj', 4],
    ],
  )
})
