const test = require('node:test')
const assert = require('node:assert/strict')

function chunk(id, ...data) {
  const body = Buffer.concat(data)
  const header = Buffer.alloc(8)
  header.writeUInt32LE(id)
  header.writeUInt32LE(body.length, 4)
  return Buffer.concat([header, body])
}
const binary = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length)

test('Mod models collect textures in child meshes and both kinds of motion libraries', async () => {
  const { modelResources } = await import('../js/mod-model.mjs')
  const header = chunk(1, Buffer.from([4]))
  const mesh = chunk(0, header, chunk(2, Buffer.from('artifacts/rock\0models/model\0')))
  const data = Buffer.concat([
    header,
    chunk(9, mesh),
    chunk(19, Buffer.from('idle,run\0')),
    chunk(24, Buffer.from([1, 0, 0, 0]), Buffer.from('jump\0')),
  ])
  const { textures, motions } = modelResources(binary(data))
  assert.deepEqual([...textures], ['artifacts/rock'])
  assert.deepEqual([...motions], ['idle', 'run', 'jump'])
  assert.throws(() => modelResources(binary(data.subarray(0, -1))), /OGF/)
})

test('Mod transfer stages only referenced LTX sections and assets, preserving target and rejecting conflicts', async () => {
  const dir = new Map([['sounds/mod/pick.ogg', new Blob(['sound'])]])
  global.LevelImport = { existing: async (d, p) => d.get(p), encodeLike: (_, s) => s }
  global.check = (ok, msg) => {
    if (!ok) throw Error(msg)
  }
  global.NpcXml = { encode: (s) => s }
  global.settingsFor = () => ({})
  const { prepare } = await import('../js/mod-transfer.mjs')
  const src = { root: dir, sections: new Map(), blocks: new Map(), duplicates: new Set(), strings: new Map() }
  for (const id of ['base', 'af_example', 'absorb', 'unused']) {
    src.sections.set(id, { parents: [], props: {} })
    src.blocks.set(id, { text: '[' + id + ']' })
  }
  const item = src.sections.get('af_example')
  item.parents.push('base')
  item.props = { hit_absorbation_sect: 'absorb', snd_pick: 'mod/pick' }
  const dst = {
    root: new Map(),
    system: { text: '[original]', data: Buffer.from('original') },
    sections: new Map(),
  }
  const plan = () => prepare(src, { id: 'af_example' }, dst, () => {})
  const result = await plan()
  assert.deepEqual(result.sections, ['base', 'af_example', 'absorb'])
  assert.equal(result.writes.get('sounds/mod/pick.ogg'), dir.get('sounds/mod/pick.ogg'))
  assert.equal(result.before.get('config/system.ltx'), dst.system.data)
  assert.match(
    result.writes.get('config/system.ltx'),
    /^\[original\]\s+#include "misc\\compass_af_example.ltx"/,
  )
  assert.equal(dst.root.size, 0)
  item.props.visual = '../outside'
  await assert.rejects(plan, /Недопустимый путь/)
  delete item.props.visual
  src.duplicates.add('base')
  await assert.rejects(plan, /Несколько определений/)
  dst.sections.set('af_example', {})
  await assert.rejects(plan, /уже есть/)
})

test('A standalone exoskeleton omits the battery section and its Lua binder but keeps sprint and protection', async () => {
  global.GearLtx = require('../js/gear')
  const { prepare } = await import('../js/mod-transfer.mjs')
  const props = {
    battery_section: 'energy_cell',
    script_binding: 'exo_power.bind',
    power_loss: '0.7',
    sprint_allowed: 'true',
    immunities_sect: 'suit_protection',
  }
  const src = {
    root: new Map(),
    sections: new Map(),
    blocks: new Map(),
    duplicates: new Set(),
    strings: new Map(),
    scripts: new Map([['exo_power', 'function bind() require_battery() end']]),
  }
  for (const id of ['exo_outfit_custom', 'suit_protection', 'energy_cell']) {
    const cfg = id === 'exo_outfit_custom' ? props : {}
    src.sections.set(id, { parents: [], props: cfg })
    src.blocks.set(id, {
      text:
        '[' +
        id +
        ']\n' +
        Object.entries(cfg)
          .map(([k, v]) => k + ' = ' + v)
          .join('\n'),
    })
  }
  const dst = { root: new Map(), system: { text: '', data: Buffer.from('') }, sections: new Map() }
  const result = await prepare(src, { id: 'exo_outfit_custom', cfg: props }, dst, () => {})
  const ltx = result.writes.get('config/misc/compass_exo_outfit_custom.ltx')
  assert.match(ltx, /sprint_allowed = true/)
  assert.match(ltx, /power_loss = 0.7/)
  assert.match(ltx, /\[suit_protection\]/)
  assert.doesNotMatch(ltx, /energy_cell|battery|script_binding/)
  assert.ok(!result.writes.has('scripts/exo_power.script'))
})
