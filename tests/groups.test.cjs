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

test('Controller portraits use the atlas spelling, preferring an exact mod icon', () => {
  const sprites = new Map([['ui_npc_monster_kontroler', { name: 'stock' }]])
  const cat = { ...catalog, sections: new Map(), sprites }
  readLtx(cat, '[m_controller_normal]\nicon = ui_npc_monster_controller')
  const r = { cls: 'm_controller_normal', fields: new Map() }
  assert.equal(metadata(r, {}, cat).sprite.name, 'stock')
  sprites.set('ui_npc_monster_controller', { name: 'custom' })
  assert.equal(metadata(r, {}, cat).sprite.name, 'custom')
})

test('Map separates CS and CoP zones, cover and props from inventory items', () => {
  const map = fs.readFileSync(__dirname + '/../js/map.js', 'utf8')
  const classify = Function(
    'local',
    fs.readFileSync(__dirname + '/../js/catalog.js', 'utf8') +
      map.slice(0, map.indexOf('const hiddenKinds')) +
      map.slice(map.indexOf('function categoryOf'), map.indexOf('function syncMap')) +
      `readLtx(catalog, '[toolkit_1]\\ninv_grid_x = 0')
       return (cls, modelHint) => kinds[categoryOf({cls, modelHint, fields: new Map()})][0]`,
  )(true)
  assert.equal(classify('anomal_zone'), 'Рестрикторы')
  assert.equal(group(1, 'anomal_zone'), 'Аномальные зоны')
  assert.equal(classify('camp_zone'), 'Рестрикторы')
  assert.equal(group(1, 'camp_zone'), 'Зоны лагерей')
  assert.equal(classify('smart_cover'), 'Укрытия и позиции')
  assert.equal(classify('sim_faction'), 'Группировки')
  assert.equal(classify('campfire'), 'Аномалии')
  assert.equal(classify('krujka', 'dynamics/kitchen_room/kitchen_krujka'), 'Физические объекты')
  assert.equal(classify('toolkit_1', 'dynamics/equipments/quest/box_toolkit'), 'Предметы')
})

test('Burer falls back to the CoP PDA portrait and respects custom NPC icons', () => {
  const sprites = new Map([['ui_ingame2_burer', { name: 'ui_actor_monsters_pda_1' }]])
  const cat = { ...catalog, sections: new Map(), sprites }
  readLtx(cat, '[burer_normal]\nicon = ui_npc_monster_burer\n[lx8_burer]:burer_normal')
  const r = { cls: 'lx8_burer', fields: new Map() }
  assert.equal(metadata(r, {}, cat).sprite.name, 'ui_actor_monsters_pda_1')
  sprites.set('ui_npc_monster_burer', { name: 'custom' })
  assert.equal(metadata(r, {}, cat).sprite.name, 'custom')
})

test('Random stalkers use rank portraits before the inherited hero mesh', () => {
  const ids = ['ui_ingame2_neutral_1', 'ui_ingame2_neutral_2', 'ui_ingame2_neutral_2_mask']
  const hero = 'ui_ingame2_hero'
  const cat = {
    ...catalog,
    byVisual: new Map([['actors/hero', hero]]),
    byClass: new Map(),
    sprites: new Map([...ids, hero].map(id => [id, { id }])),
  }
  for (const [rank, id] of ids.entries()) {
    const cls = 'sim_default_stalker_' + rank
    const choices = rank ? [ids[2], ids[1]] : [id, id]
    cat.byClass.set(cls, choices.map(icon => ({ icon, community: 'stalker' })))
    const fields = { character_profile: cls, visual_name: 'actors/hero.ogf' }
    assert.equal(metadata({ cls, fields: new Map() }, fields, cat).sprite.id, id)
  }
  assert.equal(metadata({ cls: 'actor', fields: new Map() }, { visual_name: 'actors/hero' }, cat).sprite.id, hero)
})

test('location-specific mutants inherit their species and use the PDA when no icon is defined', () => {
  readLtx(catalog, '[m_burer_e]\nvisual = monsters\\burer\\burer\n[lx8_burer_2]:m_burer_e\n[lx8_snork_2_jump]:snork_indoor_strong\n[custom]:lx8_snork_2_jump')
  assert.equal(group(13, 'lx8_burer_2'), 'Бюрер')
  assert.equal(group(13, 'custom'), 'Снорк')
  const portrait = { name: 'ui_actor_monsters_pda_1' }
  const cat = { ...catalog, sprites: new Map([['ui_ingame2_burer', portrait]]) }
  assert.equal(metadata({ cls: 'lx8_burer_2', fields: new Map() }, {}, cat).sprite, portrait)
})
