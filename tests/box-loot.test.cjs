const test = require('node:test')
const assert = require('node:assert/strict')
const read = (file) => require('node:fs').readFileSync(__dirname + '/../js/' + file + '.js', 'utf8')
const cat = read('catalog')
const { boxCommunity, boxLootModel, logicDocument } = Function(
  'project',
  'check',
  cat.slice(cat.indexOf('const unquote'), cat.indexOf('function profilePaths')) +
    read('logic-docs').split('function logicField')[0] +
    read('box-loot') +
    ';return {boxCommunity,boxLootModel,logicDocument}',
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
