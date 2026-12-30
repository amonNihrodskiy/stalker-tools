const test = require('node:test')
const assert = require('node:assert/strict')
const read = (file) => require('node:fs').readFileSync(__dirname + '/../js/' + file, 'utf8')
const create = read('create.js'),
  catalog = read('catalog.js')
const categories = Function(
  read('spawn.js').split('function check(')[0] +
    read('app.js').split('let sourceUrl')[0] +
    read('groups.js').split('const cacheTypes')[0] +
    catalog.slice(catalog.indexOf('function levelLabel('), catalog.indexOf('function serviceLevel(')) +
    create.slice(create.indexOf('function profileCategories('), create.indexOf('function profileSelector(')) +
    ';return profileCategories',
)()
const cat = { maps: new Map(), strings: new Map() }
test('description file determines category even for linked profiles', () => {
  const find = categories(cat, { groups: new Map() })
  assert.equal(
    find(
      'npc',
      { source: 'config/gameplay/character_desc_escape.xml', community: 'bandit' },
      { source: 'npc_profile.xml' },
    ),
    'Кордон',
  )
  assert.equal(find('esc_test', { source: 'character_desc_dolg.xml' }), 'Долг')
  assert.equal(find('npc', { community: 'monolith' }), 'Монолит')
  assert.equal(find('gar_npc', {}), 'Свалка')
  assert.equal(find('no_info', {}), 'Прочее')
})
test('spawn-only profiles use a unique location without guessing between levels', () => {
  const row = (value) => ({ fields: new Map([['character_profile', { value }]]) })
  const find = categories(cat, {
    groups: new Map([
      ['alife_l01_escape.ltx', [row('unique'), row('shared')]],
      ['alife_l02_garbage.ltx', [row('shared')]],
    ]),
  })
  assert.equal(find('unique', {}), 'Кордон')
  assert.equal(find('shared', {}), 'Прочее')
})
