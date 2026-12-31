const { test } = require('node:test')
const assert = require('node:assert/strict')
global.decodeConfig = (b) => new TextDecoder().decode(b)
global.LevelImport = { encodeLike: (_, s) => s }
async function stage(source, target = {}, bindings = [], plain = false) {
  const { scriptPlan } = await import('../js/mod-scripts.mjs')
  const plan = { writes: new Map(), before: new Map() },
    warnings = [],
    links = []
  await scriptPlan({
    files: new Map(Object.entries(source)),
    ids: new Set(['rusty_nail']),
    bindings: new Set(bindings),
    plain,
    plan,
    warn: (s) => warnings.push(s),
    read: async (path) => (target[path] ? Buffer.from(target[path]) : null),
    link: (s) => links.push(s),
    progress: () => {},
  })
  return { ...plan, warnings, links }
}
test('An inventory use guard imports helpers and referenced assets, preserving unrelated destination code', async () => {
  const base = 'function actor_binder:use_inventory_item(obj)\n original(obj)\nend'
  const result = await stage(
    {
      bind_stalker: `function actor_binder:use_inventory_item(item)
 if item:section()=="rusty_nail" then nail.apply(item) end
 if item:section()=="vodka" then other.run() end
 end`,
      nail: `local amount=1
 local function effect() sound_object("nail.ogg"):play(db.actor,0,0) end
 function apply(item) effect() reward.add("bandage",amount) end
 function unrelated() end`,
      reward: 'function add(id,n) give_item(id,n) end',
    },
    { 'scripts/bind_stalker.script': base },
  )
  assert.equal(decodeConfig(result.before.get('scripts/bind_stalker.script')), base)
  const hook = result.writes.get('scripts/bind_stalker.script')
  assert.match(hook, /original\(obj\)/)
  assert.match(hook, /local item = obj/)
  assert.match(hook, /nail.apply/)
  assert.doesNotMatch(hook, /vodka/)
  const script = result.writes.get('scripts/nail.script')
  assert.match(script, /local amount/)
  assert.match(script, /local function effect/)
  assert.doesNotMatch(script, /unrelated/)
  assert.ok(result.writes.has('scripts/reward.script'))
  assert.ok(result.links.includes('nail.ogg') && result.links.includes('bandage'))
})
test('Explicit callback merges without replacing existing functions', async () => {
  const src = { nail: 'function use() heal() end\nfunction heal() return 1 end' }
  const result = await stage(src, { 'scripts/nail.script': 'function heal() return 2 end' }, ['nail.use'])
  assert.match(result.writes.get('scripts/nail.script'), /return 2/)
  assert.doesNotMatch(result.writes.get('scripts/nail.script'), /return 1/)
  assert.ok(result.warnings.some((s) => s.includes('nail.heal')))
})
test('A standalone binder retains its class methods', async () => {
  const src = {
    nail: 'class "nail_binder" (object_binder)\nfunction bind(obj) obj:bind_object(nail_binder(obj)) end\nfunction nail_binder:update() fx.run() end',
    fx: 'function run() end',
  }
  const result = await stage(src, {}, ['nail.bind'])
  assert.equal(result.writes.get('scripts/nail.script'), src.nail)
  assert.ok(result.writes.has('scripts/fx.script'))
})
test('No callback is invented for a different engine, no copying power controls', async () => {
  const src = { bind_stalker: 'function use_item(id) if id=="rusty_nail" then battery.run() end end' }
  assert.equal((await stage(src)).writes.size, 0)
  const result = await stage(src, { 'scripts/bind_stalker.script': 'function use_item(id) end' }, [], true)
  assert.equal(result.writes.size, 0)
  assert.ok(result.warnings.length)
})
test('Nested dispatcher transfers only one case with its local section lookup', async () => {
  const src = {
    bind_stalker: `function actor_binder:use_inventory_item(item)
 if item then
 local section = item:section()
 if section=="vodka" then ignore() elseif section=="rusty_nail" then effect() else unrelated() end
 end
 end
 function effect() end`,
  }
  const result = await stage(src, {
    'scripts/bind_stalker.script': 'function actor_binder:use_inventory_item(item) end',
  })
  const text = result.writes.get('scripts/bind_stalker.script')
  assert.match(text, /local section = item:section/)
  assert.doesNotMatch(text, /vodka|ignore|unrelated/)
  assert.match(text, /function effect/)
})
