const { test } = require('node:test')
const assert = require('node:assert/strict')
const inventoryItems = Function(
  require('node:fs').readFileSync(__dirname + '/../js/inventory.js', 'utf8') + ';return inventoryItems',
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
const { changeStack, compactGrid } = Function(
  require('node:fs').readFileSync(__dirname + '/../js/inventory.js', 'utf8') + ';return {changeStack,compactGrid}',
)()
test('edit box contents without removing community or comments', () => {
  let box = 'community = def_box\nitems = bandage, 2, medkit ; loot'
  box = changeStack('drop_box', box, 'bandage', 3)
  assert.equal(box, 'community = def_box\nitems = bandage, 5, medkit ; loot')
  box = changeStack('drop_box', box, 'bandage', 0)
  box = changeStack('drop_box', box, 'grenade_f1', 2)
  assert.equal(box, 'community = def_box\nitems = medkit, grenade_f1, 2 ; loot')
  box = changeStack('drop_box', box, 'medkit', 0)
  assert.equal(changeStack('drop_box', box, 'grenade_f1', 0), 'community = def_box\n; loot')
  assert.equal(changeStack('drop_box', '', 'af_blood', 1), 'items = af_blood')
})
test('edit spawn stacks with repeated entries and options', () => {
  const text = 'ammo_9x18_fmj = 2, prob=0.5\nbandage\nbandage = 3 ; note'
  const more = changeStack('spawn', text, 'ammo_9x18_fmj', 1)
  assert.equal(changeStack('spawn', more, 'bandage', 0), 'ammo_9x18_fmj = 3, prob=0.5\n; note')
  assert.equal(changeStack('spawn', '', 'bandage', 1), 'bandage')
})
test('pack two wide items in consecutive rows alongside a jacket', () => {
  const children = [
    [2, 1],
    [1, 1],
    [2, 2],
    [2, 1],
    [1, 1],
  ].map(([w, h]) => ({ dataset: { w, h }, style: {} }))
  compactGrid({ children, clientWidth: 700 })
  assert.deepEqual(
    children.map((c) => c.style.gridArea.split(' / span')[0]),
    ['1 / 3', '1 / 5', '1 / 1', '2 / 3', '2 / 5'],
  )
})

test('Spawn picker lists imported drinks without an existing spawn record', () => {
  const sections = new Map([
    ['mod_liqueur', { parents: ['mod_base'] }],
    ['mod_base', { parents: ['vodka'] }],
    ['custom_bottle', { parents: [] }],
  ])
  const options = Function(
    'catalog', 'GearLtx', 'settingsFor', 'metadata', 'projectOptions',
    require('node:fs').readFileSync(__dirname + '/../js/inventory.js', 'utf8') + ';return inventoryOptions()',
  )(
    { sections },
    require('../js/gear'),
    (_, id) => ({ inv_name: id, class: id === 'custom_bottle' ? 'II_BOTTL' : '' }),
    ({ cls }) => ({ title: cls === 'mod_liqueur' ? 'Ликёр' : '' }),
    () => ({ sections: new Map() }),
  )
  assert.equal(options.length, 2)
  assert.ok(options.every(item => item.category === 'Еда и напитки'))
})
