const test = require('node:test'),
  assert = require('node:assert/strict')
const src = ['logic-actions', 'logic-library', 'logic-docs', 'local-logic']
  .map((x) => require('node:fs').readFileSync(__dirname + '/../js/' + x + '.js', 'utf8'))
  .join('\n')
const base = '<game_information_portions>\r\n</game_information_portions>'
const { soundThemes, xrFunctions, xrCall, xrValue, stageLogicFiles, insertPortions, addLinkInfo } = Function(
  'check',
  'LevelImport',
  'localFile',
  'decodeConfig',
  src + ';return {soundThemes,xrFunctions,xrCall,xrValue,stageLogicFiles,insertPortions,addLinkInfo}',
)(
  (ok, msg) => {
    if (!ok) throw Error(msg)
  },
  { bytes: (x) => x, encodeLike: (_, x) => x },
  async () => base,
  (x) => x,
)
test('XR: parameters, mod functions and Lua comments', () => {
  const f = xrFunctions(
    '--[[\nfunction skip()\nend\n]]\n-- Test\nfunction demo(actor,npc,p)\n print(p[2]) -- p[5]\nend',
    'effects',
  )
  assert.deepEqual([...f], [['demo', { count: 2, comment: 'Test' }]])
  for (const token of ['=play_snd(device\\door:3)', '!is_day', '=demo(first:second)']) {
    const { sign, name, args } = xrCall(token)
    assert.equal(xrValue(sign, name, args), token)
  }
  assert.throws(() => xrValue('=', 'play_snd', ['', '2']))
})
test('XML: preserve automatic door link, tasks, articles and original backup', async () => {
  const path = 'config/gameplay/info_test.xml',
    before = new Map(),
    writes = new Map([[path, addLinkInfo(base, ['door_open'])]])
  const record = {
    id: 'mission',
    fields: [
      ['task', 'quest'],
      ['article', 'a'],
      ['article', 'b'],
    ],
  }
  const change = { base, portions: [record] },
    proj = { logicFiles: new Map([[path, change]]) }
  await stageLogicFiles(null, proj, before, writes)
  assert.equal(before.get(path), base)
  assert.match(
    writes.get(path),
    /door_open.*mission.*<task>quest<\/task>.*<article>a<\/article>.*<article>b<\/article>/s,
  )
  assert.throws(() => insertPortions(writes.get(path), [record]))
  assert.throws(() => insertPortions(base, [{ id: 'bad', fields: [['article', '<bad>']] }]))
  change.base = 'changed'
  await assert.rejects(stageLogicFiles(null, proj, before, writes), /изменён/)
})
test('Door and NPC theme pickers use distinct identifiers and skip comments', () => {
  const script = String.raw`
ph_snd_themes["trader_door_open_start"]={[[device\door_start]]}
-- ph_snd_themes["unused"]={[[device\door]]}
esc_wolf_radio = {min_snd = 3, max_snd = 5},
`
  assert.deepEqual([...soundThemes(script)], [['trader_door_open_start', 'device\\door_start']])
  assert.deepEqual([...soundThemes(script, true).keys()], ['esc_wolf_radio'])
})
test('SoC info portions write the engine tags for dialogs, removal and Lua actions', () => {
  const fields = [
    ['dialog', 'esc_help'],
    ['disable', 'esc_blockpost_normal'],
    ['article_disable', 'story'],
    ['action', 'dialogs.reward'],
  ]
  const xml = insertPortions(base, [{ id: 'esc_alarm', fields }])
  for (const [tag, value] of fields) assert.ok(xml.includes('<' + tag + '>' + value + '</' + tag + '>'))
})
test('XR item actions require a selection and keep ordered section IDs', () => {
  for (const name of ['give_item', 'give_items', 'drop_npc_item', 'drop_npc_items', 'actor_has_item']) {
    assert.throws(() => xrValue('=', name, ['']), /Выберите предмет/)
  }
  assert.throws(() => xrValue('=', 'give_items', ['medkit', '']), /Выберите предмет/)
  assert.equal(xrValue('=', 'drop_npc_items', ['medkit', 'bandage']), '=drop_npc_items(medkit:bandage)')
  assert.equal(xrValue('!', 'actor_has_item', ['bandage']), '!actor_has_item(bandage)')
})
