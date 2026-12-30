const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const code = fs.readFileSync(__dirname + '/../js/start-squads.js', 'utf8')
const { replaceSquadStart, startingRows, patchSquadBlock, squadSection, squadSpecies } = Function(
  'check',
  'mutantTypes',
  'catalog',
  code + ';return {replaceSquadStart,startingRows,patchSquadBlock,squadSection,squadSpecies}',
)(
  assert.ok,
  [
    [/^boar/, 'Кабан'],
    [/^flesh/, 'Плоть'],
  ],
  { sections: new Map([['special', { parents: ['boar_normal'] }]]) },
)

test('a single occurrence can be detached from a multi-camp assignment', () => {
  const source = '[start_position]\r\n; a = swamp\r\na = swamp, swamp, bridge ; first\r\n[next]\r\na = base'
  const edited = replaceSquadStart(source, 'start_position', 'a', 1, 'custom', 'swamp')
  assert.deepEqual(startingRows(edited, 'start_position'), [
    { id: 'a', smart: 'swamp' },
    { id: 'a', smart: 'bridge' },
    { id: 'custom', smart: 'swamp' },
  ])
  assert.ok(edited.includes('; first\r\n'))
  assert.ok(edited.endsWith('[next]\r\na = base'))
  assert.throws(() => replaceSquadStart(source, 'start_position', 'a', 3, 'custom', 'base'))
})
test('repeated CoP start keys target only the selected record', () => {
  const source = '[start_position_zaton]\na = base\na = base\n[start_position_jupiter]\na = base'
  const edited = replaceSquadStart(source, 'start_position_zaton', 'a', 1, 'custom', 'ship')
  assert.equal(edited, source.replace('a = base\n[', 'custom = ship\n['))
})
test('changing a random pool preserves other fields, comments and sections', () => {
  const s =
    '[a]:online_offline_group\r\nnpc_random = boar, boar ; weight\r\ntarget_smart = cave\r\n[b]\r\nnpc = stalker'
  const { block } = squadSection(s, 'a')
  const edited = patchSquadBlock(block, { npc_random: 'boar, flesh', npc_in_squad: '2, 3' })
  assert.equal(
    edited,
    '[a]:online_offline_group\r\nnpc_in_squad = 2, 3\r\nnpc_random = boar, flesh ; weight\r\ntarget_smart = cave\r\n',
  )
})
test('filters combine named stalkers and group mutant variants by species', () => {
  for (const cls of ['owl', 'nimble']) assert.equal(squadSpecies({ index: 0, cls }), 'Сталкеры')
  for (const cls of ['boar_weak', 'boar_strong', 'special'])
    assert.equal(squadSpecies({ index: 13, cls }), 'Кабаны')
  assert.equal(squadSpecies({ index: 13, cls: 'flesh_normal' }), 'Плоти')
})
test('map selects the top squad without opening properties, filters clear hidden selections', () => {
  const map = Function(code + `
    let selected = {}, bulkSelection = [{}]
    const px = x => x, py = z => z, markSelected = () => {}, draw = () => {}
    return { squadPins, selectSquadAt, activeSquadSpots, filterSquadPins,
      state: () => [squadPin, selected, bulkSelection] }
  `)()
  const group = { box: { checked: true }, line: {}, rows: map.squadPins }
  const make = x => ({ xyz: [x, 0, 40], matches: true, groups: [group], search: 'boar' })
  const a = make(10), b = make(11), c = make(11)
  map.squadPins.push(a, b, c)
  assert.equal(map.selectSquadAt(11, 25), true)
  assert.deepEqual(map.state(), [b, null, null])
  assert.deepEqual(map.activeSquadSpots()[1].rows, [b, c])
  group.box.checked = false
  map.filterSquadPins('')
  assert.equal(map.state()[0], null)
  assert.equal(map.selectSquadAt(11, 25), false)
})
