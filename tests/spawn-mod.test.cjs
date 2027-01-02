const fs = require('node:fs')
const test = require('node:test')
const assert = require('node:assert/strict')
const { parse, assemble, renderSection, freshPacket } = Function(
  fs.readFileSync(__dirname + '/../js/spawn.js', 'utf8') +
    ';' +
    fs.readFileSync(__dirname + '/../js/create.js', 'utf8').split('const schemas')[0] +
    ';return {parse,assemble,renderSection,freshPacket}',
)()
const row = (p) => [...p.groups.values()][0][0]
for (const cls of ['stalker_immortal', 'unique_guardsman', 'zone_warden']) {
  test('v118 human packet independent of section name: ' + cls, () => {
    const npc = freshPacket({ kind: 'human', cls, profile: 'esc_bandit_novice', visual: 'actors\\test' })
    const p = parse(npc.raw),
      r = row(p)
    assert.equal(r.cls, cls)
    assert.equal(r.fields.get('character_profile').value, 'esc_bandit_novice')
    assert.equal(r.fields.get('visual_name').value, 'actors\\test')
    assert.equal(r.file, 'alife_l01_escape.ltx')
    assert.deepEqual(assemble(p, new Map([[r, renderSection(r)]])), npc.raw)
    const updated = renderSection(r)
      .replace('specific_character = ', 'specific_character = esc_custom')
      .replace('character_name = ', 'character_name = Бродяга')
      .replace('position = 0,0,0', 'position = 1,2,3')
    const edited = row(parse(assemble(p, new Map([[r, updated]]))))
    assert.equal(renderSection(edited), updated)
  })
}
test('opaque state preserved, malformed outer chunks rejected', () => {
  const packet = freshPacket({ kind: 'human', cls: 'unknown_mod', profile: 'esc_guard' })
  const bytes = packet.raw.slice()
  bytes[packet.fields.get('game_vertex_id').pos + 6] = 77
  const p = parse(bytes),
    r = row(p)
  assert.equal(p.opaque, 1)
  assert.ok(r.partial)
  assert.equal(r.fields.has('game_vertex_id'), false)
  assert.deepEqual(assemble(p, new Map([[r, renderSection(r)]])), bytes)
  assert.throws(() => parse(bytes.slice(0, -1)))
})

test('nonempty client data precedes the spawn ID and survives edits', () => {
  const src = freshPacket({ kind: 'camp', cls: 'smart_terrain' })
  const at = src.packet.spawn
  const bytes = new Uint8Array([...src.raw.slice(0, at), 8, 4, 3, ...src.raw.slice(at)])
  const view = new DataView(bytes.buffer)
  view.setUint16(at - 2, 3, true)
  for (const key of src.fields.get('name').sizes) {
    if (key < 0) view.setUint16(~key, view.getUint16(~key, true) + 3, true)
    else view.setUint32(key, view.getUint32(key, true) + 3, true)
  }
  const p = parse(bytes)
  const r = row(p)
  assert.equal(r.packet.spawn, at + 3)
  const edited = assemble(p, new Map([[r, renderSection(r).replace('position = 0,0,0', 'position = 2,3,4')]]))
  assert.deepEqual([...edited.slice(at, at + 3)], [8, 4, 3])
  assert.equal(row(parse(edited)).fields.get('position').value, '2,3,4')
  assert.throws(() => parse(edited.slice(0, -1)), /Оборван блок/)
})

test('OGSR reads the full esc_mark ID after specific_character and four flag bytes', () => {
  const npc = freshPacket({ kind: 'human', cls: 'stalker', profile: 'esc_mark', visual: 'actors\\test' })
  const offset = npc.fields.get('money').end
  // Read independently of the editor parser, in CSE_ALifeTraderAbstract::STATE_Read order.
  function engineProfile(bytes) {
    const start = bytes.indexOf(0, offset) + 1 + 4
    return new TextDecoder().decode(bytes.subarray(start, bytes.indexOf(0, start)))
  }
  assert.deepEqual([...npc.raw.slice(offset, offset + 5)], [0, 1, 0, 0, 0])
  assert.equal(engineProfile(npc.raw), 'esc_mark')
  const broken = npc.raw.slice()
  broken.set([1, 0], offset)
  assert.equal(engineProfile(broken), 'sc_mark')
  const project = parse(broken)
  assert.equal(row(project).fields.get('character_profile').value, 'esc_mark')
  assert.equal(row(project).fields.get('trader_flags').value, '0x1')
  const fixed = assemble(project, new Map())
  assert.equal(engineProfile(broken), 'sc_mark')
  assert.deepEqual(fixed, npc.raw)
  assert.equal(parse(fixed).traderRepairs.length, 0)
  const r = row(project)
  const text = renderSection(r).replace('specific_character = ', 'specific_character = esc_mark')
  const explicit = assemble(project, new Map([[r, text]]))
  assert.equal(engineProfile(explicit), 'esc_mark')
  assert.equal(row(parse(explicit)).fields.get('specific_character').value, 'esc_mark')
})
