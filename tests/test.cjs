const fs = require('node:fs'),
  assert = require('node:assert/strict')
const { parse, assemble, renderSection, copyRoute } = Function(
  fs.readFileSync(__dirname + '/../js/spawn.js', 'utf8') + ';return {parse,assemble,renderSection,copyRoute}',
)()
const src = new Uint8Array(fs.readFileSync(process.argv[2]))
const data = parse(src),
  rows = [...data.groups.values()].flat()
console.log(data.objects, data.paths, data.groups.size)
assert.deepEqual(assemble(data, new Map(rows.map((r) => [r, renderSection(r)]))), src)
const [obj] = data.groups.get('alife_l01_escape.ltx')
const point = data.groups.get('way_l01_escape.ltx').find((r) => r.fields.has('p0:position'))
const changes = new Map([
  [
    obj,
    renderSection(obj)
      .replace('name = ' + obj.name, 'name = проверка')
      .replace('<<END', '<<END\n; тест логики')
      .replace(/\nposition = .*/, '\nposition = 1,2,3'),
  ],
  [point, renderSection(point).replace(/p0:position = .*/, 'p0:position = 4,5,6')],
])
const next = parse(assemble(data, changes))
for (const [r, text] of changes)
  assert.equal(renderSection(next.groups.get(r.file).find((x) => x.id === r.id)), text)
assert.throws(() =>
  assemble(data, new Map([[obj, renderSection(obj).replace(/\nposition = .*/, '\nposition = abc')]])),
)
assert.deepEqual(data.bytes, src)

// Optional comparison with the original Cordon LTX. The maxfu build begins
// with extra level changers. Align on the first object, never replace values.
if (process.argv[3]) {
  const ref = new TextDecoder('windows-1251').decode(fs.readFileSync(process.argv[3])).replace(/\r/g, '')
  const sections = ref.split(/^\[\d+\]\n/m).slice(1)
  const cordon = data.groups.get('alife_l01_escape.ltx')
  const offset = cordon.findIndex((r) => r.name === sections[0].match(/^name = (.*)$/m)[1])
  assert(offset >= 0)
  let total = 0
  const diffs = []
  function same(a, b) {
    if (a.trim() === b.trim()) return true
    const x = a.split(','),
      y = b.split(',')
    return (
      x.length === y.length &&
      x.every((v, i) => v.trim() && y[i].trim() && Math.abs(+v - Number(y[i])) <= 1e-13 * Math.abs(+v))
    )
  }
  sections.forEach((section, i) => {
    const row = cordon[i + offset]
    const values = new Map()
    section = section.replace(/custom_data = <<END\n([\s\S]*?)\nEND/, (_, s) => {
      values.set('custom_data', s)
      return ''
    })
    for (const [, key, value] of section.matchAll(/^([\w:]+) = (.*)$/gm)) values.set(key, value)
    for (const [key, value] of values) {
      total++
      assert(row.fields.has(key), row.id + ' missing ' + key)
      if (!same(value, row.fields.get(key).value)) diffs.push([i, key])
    }
  })
  console.log({ sections: sections.length, offset, total, diffs })
  assert.equal(total, 15137)
  assert.deepEqual(diffs, [
    [137, 'health'],
    ...[169, 357, 358, 359, 360, 361, 362].map((id) => [id, 'custom_data']),
  ])
}

// Append two differently sized packets, move one across levels, keep older
// draft offsets (including way points) intact, then undo both additions.
{
  const artifact = rows.find((r) => r.cls === 'af_cristall_flower')
  const ammo = rows.find((r) => r.cls.startsWith('ammo_'))
  const templateChanges = new Map(changes)
  for (const template of [artifact, ammo]) {
    const r = { ...template, template, id: data.objects + data.added.length }
    data.added.push(r)
    templateChanges.set(
      r,
      renderSection(r)
        .replace(/\nname = .*/, '\nname = added_' + r.id)
        .replace(/\ngame_vertex_id = .*/, '\ngame_vertex_id = 252'),
    )
  }
  const out = parse(assemble(data, templateChanges))
  assert.equal(out.objects, data.objects + 2)
  assert.equal(out.paths, data.paths)
  for (const [r, text] of templateChanges) {
    const row = out.groups.get(r.template ? 'alife_l02_garbage.ltx' : r.file).find((x) => x.id === r.id)
    assert.equal(renderSection(row), text)
    if (r.template) {
      const view = new DataView(out.bytes.buffer)
      for (const pos of [row.packet.vertex, row.packet.spawn]) assert.equal(view.getUint16(pos, true), r.id)
    }
  }
  data.added.length = 0
  assert.deepEqual(assemble(data, new Map()), src)
}

// Generate independent packet types and append them together to the real graph.
{
  const make = Function(
    fs.readFileSync(__dirname + '/../js/spawn.js', 'utf8') +
      '\n' +
      fs.readFileSync(__dirname + '/../js/create.js', 'utf8').split('const schemas')[0] +
      ';return freshPacket',
  )()
  assert.equal(
    make({ kind: 'physical', cls: 'physic_object', visual: 'physics/door/door_trader' }).fields.get(
      'fixed_bones',
    ).value,
    'link',
  )
  const cases = {
    item: 'new_test_item',
    human: 'stalker',
    monster: 'dog_weak',
    box: 'inventory_box',
    lamp: 'lights_hanging_lamp',
    restrictor: 'space_restrictor',
    transition: 'level_changer',
    physical: 'physic_destroyable_object',
    weapon: 'wpn_pm',
    ammo: 'ammo_9x18_fmj',
    shotgun: 'wpn_bm16',
    anomaly: 'zone_mine_field',
    outfit: 'bandit_outfit',
  }
  const edits = new Map()
  for (const [kind, cls] of Object.entries(cases)) {
    const template = make({ kind, cls, visual: 'test', profile: 'esc_stalker_novice', shape: 'box' })
    const r = { ...template, template, id: data.objects + data.added.length }
    data.added.push(r)
    let text = renderSection(r).replace(/\nname = .*/, '\nname = fresh_' + r.id)
    if (kind === 'transition')
      text = text
        .replace('dest_level_name = ', 'dest_level_name = l02_garbage')
        .replace('dest_position = 0,0,0', 'dest_position = 10,20,30')
    if (kind === 'physical')
      text = text.replace('<<END\n', '<<END\n[drop_box]\ncommunity = def_box\nitems = killer_outfit')
    edits.set(r, text)
  }
  const built = parse(assemble(data, edits))
  assert.equal(built.objects, data.objects + edits.size)
  for (const [r, text] of edits) {
    const row = built.groups.get('alife_l01_escape.ltx').find((x) => x.id === r.id)
    assert.equal(renderSection(row), text)
  }
}
{
  const sample = parse(src)
  const file = 'alife_l01_escape.ltx',
    way = 'way_l01_escape.ltx'
  const sibling = sample.groups.get(file).find((r) => r.id === 18)
  const route = sample.groups.get(way).find((r) => r.id === point.id)
  sample.deleted.add(0)
  sample.deleted.add(17)
  const packed = assemble(
    sample,
    new Map([
      [sibling, renderSection(sibling).replace(/\nname = .*/, '\nname = updated_test')],
      [route, changes.get(point)],
    ]),
  )
  const result = parse(packed),
    view = new DataView(packed.buffer, packed.byteOffset)
  assert.equal(result.objects, sample.objects - 2)
  const row = result.groups.get(file).find((r) => r.name === 'updated_test')
  assert.equal(row.id, 16)
  assert.equal(view.getUint32(row.packet.start, true), 16)
  for (const offset of [row.packet.vertex, row.packet.spawn]) assert.equal(view.getUint16(offset, true), 16)
  assert.equal(renderSection(result.groups.get(way).find((r) => r.id === route.id)), changes.get(point))
  sample.deleted.clear()
  assert.deepEqual(assemble(sample, new Map()), src)
}
{
  const sample = parse(src)
  const level = 'l01_escape'
  const objects = sample.groups.get('alife_' + level + '.ltx'),
    routes = sample.groups.get('way_' + level + '.ltx')
  for (const row of objects) sample.deleted.add(row.id)
  sample.removedLevels.add(level)
  const result = parse(assemble(sample, new Map()))
  assert.equal(result.paths, sample.paths - routes.length)
  assert.equal(result.objects, sample.objects - objects.length)
  assert.equal(result.groups.has('way_' + level + '.ltx'), false)
  assert.equal(result.groups.has('alife_' + level + '.ltx'), false)
}

// A new patrol keeps the source links but has its own point positions and name.
{
  const sample = parse(src)
  const copy = copyRoute(sample, { file: point.file, source: point.id, name: 'esc_compass_test_copy' })
  const text = renderSection(copy).replace(/p0:position = .*/, 'p0:position = 4,5,6')
  sample.deletedRoutes.add(point.id)
  const out = parse(assemble(sample, new Map([[copy, text]])))
  assert.equal(out.paths, sample.paths)
  assert.equal(renderSection(out.groups.get(copy.file).find((r) => r.name === copy.name)), text)
  assert(!out.groups.get(copy.file).some((r) => r.name === point.name))
}
