const fs = require('node:fs')
const test = require('node:test')
const assert = require('node:assert/strict')
const code = fs.readFileSync(__dirname + '/../js/quest-lua.js', 'utf8')
const lua = Function(
  'sectionLabel',
  'decodeConfig',
  code + ';return QuestLua',
)(
  (x) => x,
  (x) => x,
)
test('quest item IDs bind the exact section, count and callback role', () => {
  for (const item of ['medkit', 'wpn_rg-6', 'af_h.d', 'item_u'])
    for (const action of [false, true]) {
      const key = lua.itemKey(action, 5, item)
      assert.deepEqual(lua.parse(key), { action, item, count: 5 })
      const code = lua.generate(key)
      assert.ok(code.includes('"' + item + '"'))
      assert.ok(code.includes(action ? 'for i = 1, 5 do' : 'return n >= 5'))
    }
  assert.throws(() => lua.itemKey(false, 0, 'medkit'))
  assert.throws(() => lua.itemKey(true, 1, 'x")'))
  assert.equal(lua.parse('escape_tasks.task_fox_complete'), undefined)
})
test('task scripts only add known quest callbacks and keep checks separate from effects', async () => {
  const groups = [new Map(), new Map()]
  await lua.discover(
    {
      pool: (keys, fn) => Promise.all(keys.map(fn)),
      read: () =>
        'function proceed()\nend\n-- function task_volk_fail()\nfunction petruha_talk()\nend\nfunction ghost_tips()\nend',
    },
    groups,
  )
  assert.deepEqual([...groups[0].keys()], ['escape_tasks.petruha_talk'])
  assert.deepEqual([...groups[1].keys()], ['agroprom_tasks.ghost_tips'])
})
test('save deduplicates generated callbacks and protects unrelated scripts', async () => {
  let bytes
  const handle = { getFile: async () => ({ arrayBuffer: () => bytes }) }
  const api = Function(
    'child',
    'check',
    code + ';return QuestLua',
  )(
    async (dir, key) => {
      if (key === 'scripts') return { getFileHandle: () => handle }
      if (!bytes) throw Object.assign(Error(), { name: 'NotFoundError' })
      return handle
    },
    (condition, message) => assert.ok(condition, message),
  )
  const node = { tagName: 'function_fail', textContent: 'compass_quests.has_5_medkit' }
  const task = { querySelectorAll: () => [node, node] }
  const added = await api.plan({}, task)
  bytes = added.next.bytes
  assert.equal(new TextDecoder().decode(bytes).match(/function has_5_medkit/g).length, 1)
  assert.equal(await api.plan({}, task), undefined)
  bytes = new TextEncoder().encode('-- unrelated Lua')
  await assert.rejects(api.plan({}, task), /уже используется/)
})
test('Lua inventory predicate runs against a mixed inventory at the threshold', (t) => {
  const { spawnSync } = require('node:child_process')
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'quest-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = dir + '/test.lua'
  fs.writeFileSync(
    file,
    lua.generate('compass_quests.has_5_medkit') +
      '\n' +
      lua.generate('compass_quests.give_1_bandage') +
      `
local total, amount = 0, 0
db = {actor = {
    inventory_for_each = function(owner, fn)
        for i=1,total do fn({section=function() return "medkit" end}, owner) end
        fn({section=function() return "bandage" end}, owner)
    end,
    position=function() return 1 end, level_vertex_id=function() return 2 end,
    game_vertex_id=function() return 3 end, id=function() return 4 end
}}
function alife()
    return {create=function(_,item,p,l,g,id)
        assert(item=="bandage" and p==1 and l==2 and g==3 and id==4)
        amount=amount+1
    end}
end
for n=0,6 do total=n; assert(has_5_medkit("test",1)==(n>=5)) end
assert(give_1_bandage("test",1) and amount==1)
`,
  )
  for (const command of ['lua5.1', 'lua', 'texlua']) {
    const result = spawnSync(command, [file], { encoding: 'utf8' })
    if (result.error?.code === 'ENOENT') continue
    assert.equal(result.status, 0, result.stdout + result.stderr)
    return
  }
  t.skip('Lua runtime unavailable')
})

test('only active objective callbacks are indexed, separately by role', () => {
  const keys = ['custom.check', 'custom.effect', 'not_a_function', 'compass_quests.has_5_medkit']
  const fields = ['function_fail', 'function_call_complete', 'infoportion_set_fail', 'function_complete'].map(
    (name, i) => ({ name, body: i, close: i + 1 }),
  )
  const records = [{ node: { children: [{ name: 'objective', children: fields }] } }]
  const [checks, effects] = lua.library(
    new Map([['test', records]]),
    new Map([['test', { text: { slice: (i) => keys[i] } }]]),
  )
  assert.deepEqual([...checks.keys()], ['custom.check'])
  assert.deepEqual([...effects.keys()], ['custom.effect'])
})
