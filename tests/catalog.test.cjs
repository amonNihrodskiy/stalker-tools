const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const {
  graphLevels,
  readLtx,
  finishMaps,
  catalog,
  metadata,
  levelMap,
  levelLabel,
  mapTextures,
  serviceLevel,
} = Function(
  'check',
  'local',
  'levels',
  'names',
  fs.readFileSync(__dirname + '/../js/catalog.js', 'utf8') +
    ';return { graphLevels, readLtx, finishMaps, catalog, metadata, levelMap, levelLabel, mapTextures, serviceLevel }',
)(assert.ok, true, [], [])

test('map and inherited inventory fields from custom LTX', () => {
  readLtx(
    catalog,
    String.raw`[level_maps_single]
new_forest
[new_forest]
texture = map\forest
bound_rect = -30,-40,50,60
[base]
inv_grid_width=2
inv_grid_height=1
inv_grid_x=3
inv_grid_y=4
[af_custom]:base
inv_name = "flower"
description = flower_desc ; test`,
  )
  catalog.strings.set('flower', 'Синий цветок')
  catalog.strings.set('flower_desc', 'Описание')
  catalog.strings.set('new_forest', 'Лес')
  finishMaps(catalog)
  assert.equal(catalog.maps.get('new_forest').label, 'Лес')
  assert.deepEqual(catalog.maps.get('new_forest').rect, [-30, -40, 50, 60])
  const info = metadata({ cls: 'af_custom', fields: new Map() })
  assert.equal(info.title, 'Синий цветок')
  assert.equal(info.description, 'Описание')
  assert.deepEqual(info.sprite.rect, [150, 200, 100, 50])
})

test('map graph vertices by level ID, reject mismatched graph', () => {
  const header = Buffer.alloc(28)
  header[0] = 8
  header.writeUInt16LE(2, 1)
  header[27] = 2
  const level = (name, id) =>
    Buffer.concat([Buffer.from(name + '\0'), Buffer.alloc(12), Buffer.from([id, 0]), Buffer.alloc(16)])
  const vertices = Buffer.alloc(84)
  vertices[24] = 7
  vertices[66] = 1
  const graph = Buffer.concat([header, level('indoor', 1), level('new_forest', 7), vertices])
  const spawn = Buffer.alloc(44)
  const raw = Uint8Array.from(graph).buffer
  assert.deepEqual(graphLevels(raw, spawn), ['new_forest', 'indoor'])
  spawn[28] = 1
  assert.throws(() => graphLevels(raw, spawn), /game.graph/)
})
test('NPC profile links, per-model portraits, generated names and explicit spawn names', () => {
  const r = { cls: 'stalker', fields: new Map() }
  const sprite = { name: 'ui/people', rect: [0, 0, 128, 128] }
  catalog.sprites.set('face', sprite)
  catalog.strings.set('npc_name', 'Волк')
  catalog.profiles.set('wolf', { ref: 'wolf_01' })
  catalog.portraits.set('wolf_01', { name: 'npc_name', icon: 'face' })
  assert.equal(metadata(r, { character_profile: 'wolf' }).title, 'Волк')
  assert.equal(metadata(r, { character_profile: 'wolf', character_name: 'Шрам' }).title, 'Шрам')
  catalog.byClass.set('camp', [
    { visual: 'actors/a', icon: 'other' },
    { visual: 'actors/b', icon: 'face', name: 'GENERATE_NAME_stalker' },
  ])
  const auto = metadata(r, { character_profile: 'camp', visual_name: 'Actors\\B.ogf' })
  assert.equal(auto.title, '')
  assert.deepEqual(auto.sprite, sprite)
})

test('underground levels reject surface maps, preserve custom maps and have distinct captions', () => {
  const maps = new Map(),
    cat = { maps }
  for (const k of ['l12_stancia', 'l12_stancia_2']) maps.set(k, { label: 'ЧАЭС', texture: 'map/map_aes_1' })
  assert.equal(levelLabel(cat, 'l12_stancia'), 'ЧАЭС-1')
  assert.equal(levelLabel(cat, 'l12_stancia_2'), 'ЧАЭС-2')
  for (const k of ['l12u_sarcofag', 'l12u_control_monolith']) {
    maps.set(k, { texture: 'MAP\\MAP_AES_1.dds' })
    assert.equal(levelMap(cat, k), undefined)
  }
  maps.set('l10_radar', { texture: 'map/mod_surface' })
  maps.set('l10u_bunker', { texture: 'map/mod_surface' })
  assert.equal(levelMap(cat, 'l10u_bunker'), undefined)
  maps.set('l10u_bunker', { texture: 'map/x10' })
  assert.equal(levelMap(cat, 'l10u_bunker').texture, 'map/x10')
  assert.equal(levelMap(cat, 'l10_radar').texture, 'map/mod_surface')
  assert.ok(['stohe_selo', 'ai_test', 'plecha_selo', 'unknown'].every(serviceLevel))
  assert.equal(serviceLevel('new_forest'), false)
})
test('mod maps prefer configured texture then literal and compact IDs', () => {
  assert.deepEqual(mapTextures('dead_city', 'map/custom.dds'), [
    'textures/map/custom.dds',
    'textures/map/map_dead_city.dds',
    'textures/map/dead_city.dds',
    'textures/map/map_deadcity.dds',
    'textures/map/deadcity.dds',
  ])
  readLtx(catalog, '[deadcity]\ntexture=map/map_deadcity\nbound_rect=-60 -30 60 30')
  finishMaps(catalog)
  assert.deepEqual(levelMap(catalog, 'dead_city').rect, [-60, -30, 60, 30])
  assert.equal(levelLabel(catalog, 'dead_city'), 'Мёртвый город')
})
test('only the selected manifest and its includes supply NPCs, regardless of display name', async () => {
  const Source = Function(
    'local',
    'defaultSource',
    'NpcXml',
    fs.readFileSync(__dirname + '/../js/catalog.js', 'utf8') +
      ';' +
      fs.readFileSync(__dirname + '/../js/npc-source.js', 'utf8') +
      ';return NpcSource',
  )(true, '', require('../js/npc-xml.js'))
  const files = new Map([
    ['config/system.ltx', new Blob(['[profiles]\nspecific_characters_files=active'])],
    ['config/gameplay/active.xml', new Blob(['#include "parts/p.xml"'])],
    [
      'config/gameplay/parts/p.xml',
      new Blob(['<xml><specific_character id="guard"><name>delete</name></specific_character></xml>']),
    ],
    [
      'config/gameplay/character_desc_escape.xml',
      new Blob(['<xml><specific_character id="esc_ranger"><name>Old</name></specific_character></xml>']),
    ],
  ])
  const source = new Source(files)
  await source.index()
  assert.deepEqual(
    [...source.docs.values()].flatMap((doc) => doc.people.map((p) => [p.id, p.values.name])),
    [['guard', 'delete']],
  )
  const editor = new Source(files)
  await editor.index({ includeAdditional: true })
  assert.deepEqual([...editor.docs.values()].flatMap(doc => doc.people.map(p => p.id)).sort(), ['esc_ranger', 'guard'])
  files.delete('config/gameplay/parts/p.xml')
  await assert.rejects(new Source(files).index())
})
test('mod maps resolve game_levels captions and preserve custom PDA labels', () => {
  const cat = { sections: new Map(), strings: new Map([['st_hide', 'Тайная дорога']]), maps: new Map() }
  readLtx(
    cat,
    `[levels]
level40
level41
level42
[level40]
name=hiding_road
caption=st_hide
[level41]
name=lake
caption="Озеро"
[level42]
name=forest
caption="Лес"
[level_maps_single]
hiding_road
lake
forest
[forest]
compass_label=Заповедник`,
  )
  finishMaps(cat)
  assert.equal(levelLabel(cat, 'hiding_road'), 'Тайная дорога')
  assert.equal(levelLabel(cat, 'lake'), 'Озеро')
  assert.equal(levelLabel(cat, 'forest'), 'Заповедник')
})
