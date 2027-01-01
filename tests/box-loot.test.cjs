const test = require('node:test')
const assert = require('node:assert/strict')
const read = (file) => require('node:fs').readFileSync(__dirname + '/../js/' + file + '.js', 'utf8')
const cat = read('catalog')
const {
  withoutBoxPreset,
  registerBoxGroups,
  attemptLabel,
  newBoxGroup,
  customBoxTitles,
  boxCommunity,
  boxLootModel,
  logicDocument,
  stashRows,
  stashLine,
  boxList,
} = Function(
  'project',
  'check',
  cat.slice(cat.indexOf('const unquote'), cat.indexOf('function profilePaths')) +
    read('logic-docs').split('function logicField')[0] +
    read('box-loot') +
    ';return {withoutBoxPreset,registerBoxGroups,attemptLabel,newBoxGroup,customBoxTitles,boxCommunity,boxLootModel,logicDocument,stashRows,stashLine,boxList}',
)({ logicFiles: new Map() }, assert.ok)
function example() {
  const docs = new Map(
    Object.entries({
      boxes: '[base]\r\nbread = 0.4 ; inherited\r\n[small_box_ussr]:base\r\nmedkit = 0.05 ; item\r\n',
      levels: '[default]\nbread = 0\nmedkit = 1\n[escape]:default\nbread = 2',
      counts:
        '[item_count_0]\nbread = 1, 3\nmedkit = 1\n[item_count_1]:item_count_0\n[item_count_2]:item_count_0\n[item_count_3]:item_count_0',
      generic: '[ammo_sections]\nammo_existing\n',
    }).map(([k, v]) => [k, logicDocument(v, k)]),
  )
  return boxLootModel(docs, 'small_box_ussr', 'escape')
}
test('Explicit items take precedence over random loot, comments do not', () => {
  assert.equal(boxCommunity(' ; items = x\n community = small_box_ussr ; random'), 'small_box_ussr')
  assert.equal(boxCommunity('community = big_box_generic\nitems = bread, 3'), '')
})
test('Inherited chances are overridden only in the selected box section', () => {
  const m = example()
  assert.equal(m.cards.get('bread').chance, 40)
  assert.equal(m.cards.get('bread').multiplier, 2)
  assert.deepEqual(m.cards.get('bread').ranges[1], [1, 3])
  assert.deepEqual(m.prepare(), [])
  m.cards.get('bread').chance = 0
  m.cards.get('medkit').chance = 12.5
  const edits = m.prepare()
  assert.equal(edits.length, 1)
  assert.match(
    edits[0].next.text,
    /bread = 0.4 ; inherited\r\n\[small_box_ussr\]:base\r\nmedkit = 0.125 ; item\r\n.*bread = 0/s,
  )
})
test('New ammo registers a bare key, level multiplier and valid counts across all difficulties', () => {
  const m = example()
  m.add('ammo_mod').ranges[2] = [12, 24]
  const out = Object.fromEntries(m.prepare().map(({ key, next }) => [key, next.text]))
  assert.match(out.generic, /\nammo_mod\n/)
  assert.equal(out.counts.match(/ammo_mod = /g).length, 4)
  assert.match(out.counts, /\[item_count_2\]:item_count_0\s+ammo_mod = 12, 24/)
  assert.match(out.levels, /\[escape\]:default[^[]*ammo_mod = 1/)
  assert.match(out.boxes, /ammo_mod = 0.1/)
})
test('Invalid ranges cannot be saved even after switching difficulty', () => {
  const m = example()
  m.cards.get('bread').ranges[3] = [3, 2]
  assert.throws(() => m.prepare(), /Мастер/)
})
test('Fixed physical boxes exclude community and random boxes exclude explicit items', () => {
  const items = new Map([['vodka', 5]])
  const fixed = boxList('community = small_box_ussr ; note\nother = 7', '', items)
  assert.equal(fixed, '; note\nother = 7\nitems = vodka, 5')
  assert.equal(boxList(fixed, 'big_box_generic', items), '; note\nother = 7\ncommunity = big_box_generic')
  assert.equal(boxList('', 'small_box_ussr', new Map()), 'community = small_box_ussr')
})
test('Stash supplies preserve condition, attachments and comments when switching to fixed loot', () => {
  const rows = stashRows('; note\nvodka = 5, prob=0.25\nwpn_ak74 = 1, scope, prob=0.4, cond=0.8 ; custom')
  assert.equal(rows.length, 2)
  assert.equal(rows[0].chance, 25)
  assert.equal(stashLine(rows[0]), 'vodka = 5, prob=0.25')
  assert.equal(stashLine({ ...rows[0], chance: 100 }), 'vodka = 5')
  assert.equal(stashLine({ ...rows[1], chance: 100 }), 'wpn_ak74 = 1, scope, cond=0.8 ; custom')
})
test('Named box presets round trip and register only generated IDs in xr_box', () => {
  const source = 'local community_list = { "def_box", "big_box_generic"}\r\nprint("unchanged")'
  const docs = new Map([['groups', logicDocument('[def_box]\nbread = 0\n', 'groups')]])
  const g = newBoxGroup(docs, 'Новый набор №1', source)
  assert.equal(customBoxTitles(g.docs).get(g.key), 'Новый набор №1')
  assert.equal(
    registerBoxGroups(source, g.update.next.boxGroups),
    source.replace('"}', '", "' + g.key + '"}'),
  )
  assert.throws(() => newBoxGroup(g.docs, 'новый набор №1', source))
  assert.throws(() => registerBoxGroups('local community_list = load_groups()', [g.key]))
  assert.throws(() => registerBoxGroups(source, ['bad-key']))
})
test('Attempt counts use full Russian declensions', () => {
  assert.deepEqual([1, 2, 5, 11, 14, 21, 22].map(attemptLabel), [
    'попытка',
    'попытки',
    'попыток',
    'попыток',
    'попыток',
    'попытка',
    'попытки',
  ])
})
test('Removing direct loot deletes the entry while inherited loot needs a zero override', () => {
  const m = example()
  for (const row of m.cards.values()) Object.assign(row, { chance: 0, removed: true })
  const text = m.prepare()[0].next.text
  assert.doesNotMatch(text, /medkit/)
  assert.match(text, /bread = 0.4 ; inherited/)
  assert.match(text, /\[small_box_ussr\]:base\s+bread = 0\s*$/)
})
test('Removing a parent preset retains child overrides and inherited chances', () => {
  const text =
    '[def_box]\nbread = 0\n[big_box_generic]:def_box\nbread = 0.5\nvodka = 1\n[child]:big_box_generic ; keep\nvodka = 0.3\n'
  const next = withoutBoxPreset(new Map([['boxes', logicDocument(text, 'boxes')]]), 'big_box_generic')
  assert.equal(
    next.get('boxes').text,
    '[def_box]\nbread = 0\n[child]:def_box ; keep\nbread = 0.5\nvodka = 0.3\n',
  )
})
test('Removing a custom preset unregisters only that ID and preserves other pending additions', () => {
  const key = 'compass_box_1234567890abcdef',
    other = 'compass_box_1234567890abcdee'
  const base = 'local community_list = { "def_box", "big_box_generic"}'
  const source = registerBoxGroups(base, [key])
  assert.equal(registerBoxGroups(source, [other], [key]), registerBoxGroups(base, [other]))
  assert.throws(() => registerBoxGroups(source, [], ['def_box']))
})
