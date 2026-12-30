const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { indexSpots, spotSource, buildSpots, storyIndex, zoneSpotLogic, locationBlock, saveSpotProject } =
  Function(
    'const window={};' +
      fs.readFileSync(__dirname + '/../js/storage.js', 'utf8') +
      '\n' +
      fs.readFileSync(__dirname + '/../js/spawn.js', 'utf8') +
      '\n' +
      fs.readFileSync(__dirname + '/../js/spots.js', 'utf8') +
      '; const drafts=new Map();return {indexSpots,spotSource,buildSpots,storyIndex,zoneSpotLogic, locationBlock, saveSpotProject}',
  )()
const script = [
  'function add_lchanger_location()',
  ' -- obj = sim:story_object(100)',
  ' -- if obj then level.map_add_object_spot(obj.id, "red_location", "unused") end',
  ' local obj = sim:story_object(91)',
  ' if obj then level.map_add_object_spot(obj.id, "level_changer", "to_garbage") end',
  'end',
  'function other()',
  ' add_location(10000,"red_location","other")',
  'end',
].join('\r\n')
const source = (text) => spotSource(new TextEncoder().encode(text))
function fixture(ids, locations = '') {
  const rows = ids.map((id, i) => ({
    id: i,
    cls: i ? 'space_restrictor' : 'level_changer',
    fields: new Map([['story_id', { value: String(id) }]]),
  }))
  return [
    { groups: new Map([['alife_test.ltx', rows]]), spotEdits: new Map(), deleted: new Set() },
    {
      spots: indexSpots({
        tasks: source(script),
        registry: source('[story_ids]\r\n 091 = "exit"\r\n 10001 = "reserved"'),
        locations: locations ? source(locations) : spotSource(),
      }),
      sections: new Map(),
    },
  ]
}
function apply(cat, changes) {
  const { sources } = cat.spots
  for (const change of changes) {
    const key = change.path.includes('level_tasks')
      ? 'tasks'
      : change.path.includes('new_location')
        ? 'locations'
        : 'registry'
    sources[key] = spotSource(change.bytes)
  }
  cat.spots = indexSpots(sources)
}
test('PDA separates transitions and persistent locations, preserving custom Lua and registry IDs', () => {
  const [proj, cat] = fixture([91, 10002], 'function other() end\r\n')
  assert.deepEqual([...cat.spots.marks.keys()], [91])
  assert.equal(buildSpots(proj, cat), undefined)
  const { used } = storyIndex(proj, cat)
  for (const id of [91, 10000, 10001, 10002]) assert(used.has(id))
  proj.spotEdits.set(0, { sid: 91, type: 'blue_location', hint: 'Свалка' })
  proj.spotEdits.set(1, { sid: 10002, type: 'green_location', hint: 'Ферма "Юг"' })
  apply(cat, buildSpots(proj, cat))
  const { tasks, registry, locations } = cat.spots.sources
  assert(tasks.text.endsWith(script.slice(script.indexOf('function other'))))
  assert(!tasks.text.includes('10002'))
  assert(locations.text.startsWith('function other() end\r\n'))
  assert(locations.text.includes('map_add_object_spot_ser'))
  assert(locations.text.includes('compass_entry(10002,'))
  assert.equal(cat.spots.marks.get(10002).entry, true)
  assert.equal(cat.spots.marks.get(91).hint, 'Свалка')
  assert.equal(cat.spots.marks.get(10002).hint, 'Ферма "Юг"')
  assert.equal(registry.text.split('compass_spot_').length, 2)
  proj.spotEdits.clear()
  proj.spotEdits.set(1, { sid: 10002, type: 'blue_location', hint: 'Дом' })
  const updates = buildSpots(proj, cat)
  assert.deepEqual(
    updates.map((c) => c.path),
    ['scripts/new_location.script'],
  )
  apply(cat, updates)
  assert.equal(cat.spots.marks.get(10002).hint, 'Дом')
  proj.spotEdits.set(0, { sid: 91, type: '', hint: '' })
  proj.spotEdits.set(1, { sid: 10002, type: '', hint: '' })
  apply(cat, buildSpots(proj, cat))
  assert.equal(cat.spots.marks.size, 0)
})
test('PDA build rejects duplicate, stale and missing bindings', () => {
  const [proj, cat] = fixture([91, 91])
  proj.spotEdits.set(0, { sid: 91, type: 'green_location', hint: 'Ферма' })
  assert.throws(() => buildSpots(proj, cat), /Повторяется/)
  proj.deleted.add(1)
  proj.spotEdits.get(0).sid = 42
  assert.throws(() => buildSpots(proj, cat), /story_id/)
  cat.spots = indexSpots({ ...cat.spots.sources, tasks: source('function custom() end') })
  assert.throws(() => buildSpots(proj, cat), /add_lchanger_location/)
})
test('PDA write rolls back all files on late error, then checks for external changes', async () => {
  const [proj, cat] = fixture([91, 10002])
  proj.spotEdits.set(1, { sid: 10002, type: 'green_location', hint: 'Ферма' })
  const changes = buildSpots(proj, cat)
  const files = new Map([
    ['all.spawn', Uint8Array.of(1)],
    ['level_tasks.script', cat.spots.sources.tasks.bytes],
    ['game_story_ids.ltx', cat.spots.sources.registry.bytes],
  ])
  const original = new Map(files)
  let fail = true
  const dir = {
    getDirectoryHandle: async () => dir,
    keys: () => files.keys(),
    removeEntry: async (key) => files.delete(key),
    getFileHandle: async (name, options) => {
      if (!files.has(name) && !options?.create) throw new DOMException(name, 'NotFoundError')
      return {
        name,
        getFile: async () => new Blob([files.get(name)]),
        createWritable: async () => ({
          write: async (data) => {
            if (name === 'all.spawn' && fail) {
              fail = false
              throw Error('disk error')
            }
            files.set(name, data)
          },
          close: async () => {},
          abort: async () => {},
        }),
      }
    },
  }
  const write = () =>
    saveSpotProject(dir, original.get('all.spawn'), Uint8Array.of(2), changes, cat.spots.sources)
  await assert.rejects(write(), /disk error/)
  for (const [name, data] of original) {
    assert.deepEqual(files.get(name), data)
    assert.deepEqual(files.get(name + '.bak'), data)
  }
  assert(!files.has('new_location.script'))
  files.set('game_story_ids.ltx', Uint8Array.of(5))
  await assert.rejects(write(), /изменён вне/)
  assert.deepEqual(files.get('all.spawn'), original.get('all.spawn'))
})
test('first entry adds one effect and removing it restores the original restrictor logic', () => {
  const added = zoneSpotLogic('', 12345, true)
  assert.equal(
    added,
    '[logic]\nactive = sr_idle\n\n[sr_idle]\non_actor_inside = sr_idle@end %=new_location.metka12345%\n\n[sr_idle@end]',
  )
  assert.equal(zoneSpotLogic(added, 12345, false), '')
  const data =
    '[spawner]\ncond = foo\n[logic]\nactive = sr_idle@test\n[sr_idle@test]\non_actor_inside = sr_idle@next %=other%\non_actor_inside2 = nil\n[sr_idle@next]\non_actor_inside = nil'
  const edit = zoneSpotLogic(data, 12345, true)
  assert(
    edit.includes(
      'on_actor_inside = never %=new_location.metka12345%\non_actor_inside2 = sr_idle@next %=other%\non_actor_inside3 = nil',
    ),
  )
  assert.equal(zoneSpotLogic(edit, 12345, true), edit)
  assert.equal(zoneSpotLogic(edit, 12345, false), data)
  assert.throws(() => zoneSpotLogic('[logic]\ncfg = scripts\\other.ltx', 12345, true), /Внешняя/)
})

test('only transitions and restrictors can get a new spot, even with a restored edit', () => {
  const [proj, cat] = fixture([91, 10002])
  proj.groups.get('alife_test.ltx')[1].cls = 'stalker'
  proj.spotEdits.set(1, { sid: 10002, type: 'green_location', hint: 'Test' })
  assert.throws(() => buildSpots(proj, cat), /только для переходов/)
})
test('legacy entry blocks upgrade without notifying on save restoration', () => {
  const old = locationBlock(
    new Map([[10002, { type: 'blue_location', hint: 'Farm', entry: true }]]),
    '\n',
    true,
  )
  const [proj, cat] = fixture([91, 10002], old)
  proj.spotEdits.set(1, { sid: 10002, type: 'green_location', hint: 'Farm' })
  apply(cat, buildSpots(proj, cat))
  const text = cat.spots.sources.locations.text
  assert.match(text, /give_game_news\("Отмечена новая территория"/)
  assert.match(text, /given = compass_spot\(sid, kind, hint\)\s+end/)
  assert.match(text, /if given then return end\s+given = compass_spot\(sid, kind, hint, true\)/)
  assert.equal(cat.spots.marks.get(10002).type, 'green_location')
  const [, custom] = fixture([91, 10002], old.replace('local sim', '-- edited\n    local sim'))
  assert.throws(() => buildSpots(proj, custom), /изменён вручную/)
})
test('full level deletion removes linked PDA marks and preserves other IDs', () => {
  const [p, cat] = fixture([91, 92])
  p.deleted.add(0)
  p.purgedLevels = new Map([['test', [0]]])
  apply(cat, buildSpots(p, cat))
  assert.equal(cat.spots.marks.has(91), false)
  assert.ok(cat.spots.sources.registry.text.includes('reserved'))
})
test('story registration alone needs no marker script and stores a separate quest title', () => {
  const [proj, cat] = fixture([91, 10002])
  proj.groups.get('alife_test.ltx')[1].cls = 'physic_object'
  cat.spots = indexSpots({ ...cat.spots.sources, tasks: spotSource() })
  proj.spotEdits.set(1, { sid: 10002, register: true, title: 'Северный рычаг' })
  const changes = buildSpots(proj, cat)
  assert.deepEqual(
    changes.map((c) => c.path),
    ['config/game_story_ids.ltx'],
  )
  apply(cat, changes)
  assert.equal(cat.spots.labels.get(10002), 'Северный рычаг')
  assert.ok(cat.spots.ids.has(10002))
  assert.equal(cat.spots.marks.size, 0)
})
test('entry marker shares the registered ID, even when removed and applied again', () => {
  const [proj, cat] = fixture([91, 10002])
  proj.spotEdits.set(1, { sid: 10002, register: true, title: 'База', type: 'green_location', hint: 'Вход' })
  apply(cat, buildSpots(proj, cat))
  for (const type of ['', 'blue_location']) {
    proj.spotEdits.set(1, { sid: 10002, type, hint: 'Новый вход' })
    apply(cat, buildSpots(proj, cat))
  }
  assert.equal(cat.spots.labels.get(10002), 'База')
  assert.equal(cat.spots.marks.get(10002).type, 'blue_location')
  assert.equal(cat.spots.sources.registry.text.match(/10002\s*=/g).length, 1)
})
