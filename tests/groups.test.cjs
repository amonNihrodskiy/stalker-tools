const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { catalog, subgroup, metadata, readLtx, flatCategories, modelCategory } = Function(
  'local',
  fs.readFileSync(__dirname + '/../js/catalog.js', 'utf8') +
    ';' +
    fs.readFileSync(__dirname + '/../js/groups.js', 'utf8') +
    ';return {catalog,subgroup,metadata,readLtx,flatCategories,modelCategory}',
)(true)
const group = (kind, cls, model = '', meta = {}) =>
  subgroup({ kind, r: { cls }, v: {}, meta, model }, catalog)
test('NPC faction follows the shared profile community', () => {
  const r = { cls: 'stalker', fields: new Map() }
  catalog.byClass.set('camp', [{ community: 'bandit' }, { community: 'bandit' }])
  const v = { character_profile: 'camp' }
  assert.equal(group(0, r.cls, '', metadata(r, v)), 'Бандиты')
  assert.equal(group(0, 'stalker', '', { community: 'trader' }), 'Торговцы')
})
test('species ignore strength but distinguish pseudodogs', () => {
  for (const cls of ['dog_normal', 'dog_weak', 'dog_strong']) assert.equal(group(13, cls), 'Слепая собака')
  assert.equal(group(13, 'pseudodog_weak'), 'Псевдособака')
  assert.equal(group(13, 'm_flesh_e'), 'Плоть')
})
test('equipment groups include inherited sections', () => {
  readLtx(catalog, '[wpn_custom]:wpn_ak74')
  assert.equal(group(10, 'wpn_custom'), 'Автоматы')
  assert.equal(group(10, 'wpn_rg-6'), 'Гранатомёты')
  assert.equal(group(14, 'killer_outfit'), 'Броня')
  assert.equal(group(14, 'medkit_army'), 'Медицина')
  assert.equal(group(14, 'bread'), 'Еда')
})
test('map group labels and flat filters', () => {
  assert.ok(!flatCategories.has(1))
  const zone = { kind: 1, r: { cls: 'space_restrictor', id: 5 }, v: { story_id: 55 } }
  const cat = { spots: { marks: new Map([[55, { type: 'green_location' }]]) } }
  assert.equal(subgroup(zone, cat), 'С метками')
  assert.equal(subgroup(zone, cat, new Map([[5, { type: '' }]])), 'Без меток')
  assert.equal(subgroup(zone, {}, new Map([[5, { type: 'red_location' }]])), 'С метками')
  for (const kind of [3, 4, 11]) assert.ok(flatCategories.has(kind))
  assert.equal(group(2, 'inventory_box', 'equipment_rucksack_01_case'), 'Рюкзаки')
  assert.equal(group(9, 'm_car', 'vehicles/btr'), 'БТР')
  assert.equal(group(12, 'physic_object', 'bochka_close_1'), 'Бочки')
})
test('mod factions use the community ordinal, profile links and inherited section defaults', () => {
  const r = { cls: 'custom_guardsman', fields: new Map() }
  readLtx(
    catalog,
    '[game_relations]\ncommunities = actor, 0, stalker, 5, digger, 18\n[base_guard]\ncharacter_profile = miners\n[custom_guardsman]:base_guard',
  )
  catalog.profiles.set('miners', { group: 'mine' })
  catalog.byClass.set('mine', [{ community: 'digger' }, { community: 'digger' }])
  const label = (values) => group(0, r.cls, '', metadata(r, values))
  assert.equal(label({ community_index: '4294967295' }), 'Диггеры')
  assert.equal(label({ community_index: '2', character_profile: 'camp' }), 'Бандиты')
  assert.equal(label({ community_index: '1', character_profile: 'unknown' }), 'Сталкеры')
  catalog.byClass.set('mixed', [
    { community: 'stalker', visual: 'common' },
    { community: 'digger', visual: 'common' },
  ])
  assert.equal(label({ character_profile: 'mixed', visual_name: 'common' }), 'Не определено')
  catalog.portraits.set('custom_digger', { community: 'digger' })
  assert.equal(label({ character_profile: 'mixed', specific_character: 'custom_digger' }), 'Диггеры')
})
test('explicit Monolith community takes precedence over a generic stalker ordinal', () => {
  catalog.portraits.set('guard', { community: 'monolith' })
  const r = { cls: 'stalker', fields: new Map() }
  readLtx(catalog, '[game_relations]\ncommunities=actor,0,stalker,5')
  assert.equal(
    group(0, r.cls, '', metadata(r, { specific_character: 'guard', community_index: '1' })),
    'Монолит',
  )
})
test('distinguish stashes and combine explosive props', () => {
  for (const [model, label] of [
    ['equipment_box_01_case', 'Ящики'],
    ['box_metall_01', 'Кейсы'],
    ['equipment_instrument_case_01_case', 'Дипломаты'],
  ])
    assert.equal(group(2, 'inventory_box', model), label)
  for (const type of ['fuelcan', 'barrel', 'mobiltank'])
    assert.equal(group(12, 'explosive_' + type), 'Взрывные объекты')
  assert.equal(group(12, 'physic_object', 'kanistra_01', { sign: 'canister' }), 'Канистры')
})
test('mesh categories support nested paths, mod folders and loose equipment', () => {
  for (const [path, label] of Object.entries({
    'Physics\\Door\\codedoor_left.ogf': 'Двери',
    'physics/anomaly/anomaly_liana': 'Аномалии',
    'physics/vehicles/btr/car': 'Транспорт',
    'actors/monolit/soldier': 'Монолит',
    'monsters/pseudodog/dog': 'Псевдособака',
    'weapons/ak74/ak74': 'Автоматы',
    'equipments/item_aptechka': 'Медицина',
    'physics/custom_props/widget': 'Папка · custom_props',
  }))
    assert.equal(modelCategory(path), label)
})
