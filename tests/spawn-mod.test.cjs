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
