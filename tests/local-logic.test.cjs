const fs = require('node:fs'),
  test = require('node:test'),
  assert = require('node:assert/strict')
const { localScenario, localOptions, addLinkInfo, localLinks } = Function(
  ['spawn.js', 'logic.js', 'local-logic.js'].map((f) => fs.readFileSync(__dirname + '/../js/' + f, 'utf8')).join('\n') +
    ';return {localScenario,localOptions,addLinkInfo,localLinks,stageLocalLinks}',
)()
const panel = {
  r: { cls: 'physic_destroyable_object' },
  v: { visual_name: 'physics/door/codedoor_key' },
  kind: 12,
}
const zone = { r: { cls: 'space_restrictor' }, kind: 1 }
const link = 'cp_link_' + 'a'.repeat(24)
const data = { code: '1243', action: 'open', target: '3', link }
test('code opens only the paired door through one info portion', () => {
  const p = localScenario(panel, 'ph_code', data)
  assert.equal(p.logic, '[logic]\nactive = ph_code\n\n[ph_code]\ncode = 1243\non_code = %+' + link + '%')
  assert.ok(p.door.includes('on_info = {+' + link + '} ph_door@access'))
  assert.match(p.door, /locked = false\nclosed = false$/)
  assert.equal(p.target, '3')
  assert.match(localScenario(panel, 'ph_code', { ...data, action: 'unlock' }).door, /closed = true$/)
  assert.throws(() => localScenario(panel, 'ph_code', { ...data, code: '42\nfoo' }))
  assert.throws(() => localScenario(zone, 'ph_code', data))
})
test('paired drafts cannot silently lose a door', () => {
  const p = localScenario(panel, 'ph_code', data),
    file = 'alife_l01_escape.ltx'
  const rows = [1, 3].map((id) => ({ file, id, packet: true }))
  const proj = { groups: new Map([[file, rows]]), deleted: new Set(), removedLevels: new Set() }
  const edits = new Map([
    [rows[0], p.logic],
    [rows[1], p.door],
  ])
  assert.deepEqual([...localLinks(proj, edits)], [link])
  proj.deleted.add(3)
  assert.throws(() => localLinks(proj, edits))
})
test('info registration preserves existing XML and is idempotent', () => {
  const xml = '<game_information_portions>\n<info_portion id="old"/>\n</game_information_portions>'
  const updated = addLinkInfo(xml, [link])
  assert.ok(updated.includes('id="' + link + '"'))
  assert.ok(updated.includes('id="old"'))
  assert.equal(addLinkInfo(updated, [link]), updated)
  assert.throws(() => addLinkInfo('', [link]))
})
test('stash creates a native inventory box only for a restrictor', () => {
  const input = { loot: 'medkit = 2\nconserva', visual: 'physics/equipment_cache/equipment_rucksack_01_case' }
  const p = localScenario(zone, 'stash', input)
  assert.equal(p.extra.cls, 'inventory_box')
  assert.equal(p.stash, '[spawn]\n' + input.loot)
  assert.equal(localScenario({ r: { cls: 'inventory_box' } }, 'stash', input).extra, undefined)
  assert.throws(() => localScenario(zone, 'stash', { ...input, loot: '[logic]' }))
})
test('unsupported binders get independent static zones without physics schemes', () => {
  const item = { r: { cls: 'medkit' }, kind: 14 }
  assert.deepEqual(Object.keys(localOptions(item)), ['proximity'])
  const p = localScenario(item, 'proximity', {
    event: 'on_actor_outside',
    radius: 2.5,
    action: 'remove',
    flag: 'visited',
  })
  assert.equal(p.extra.cls, 'space_restrictor')
  assert.equal(p.radius, 2.5)
  assert.match(p.logic, /on_actor_inside = sr_idle@inside/)
  assert.match(p.logic, /on_actor_outside = nil %-visited%/)
})
test('zone and physical templates use distinct game schemes', () => {
  assert.match(localScenario(zone, 'sr_sound', { resource: 'ambient/wind1' }).logic, /play_at_actor = true/)
  assert.match(localScenario(zone, 'sr_no_weapon', {}).logic, /active = sr_no_weapon/)
  assert.match(
    localScenario(panel, 'button', { ...data, anim: 'button_false', tip: 'use_button' }).logic,
    /tooltip = use_button/,
  )
  assert.throws(() => localScenario(panel, 'sr_light', {}))
})
