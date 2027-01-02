const test = require('node:test')
const assert = require('node:assert/strict')
const read = (name) =>
  require('node:fs').readFileSync(require('node:path').join(__dirname, '../js/' + name + '.js'), 'utf8')
const { spec, register, patchTask } = Function(
  'check',
  ['logic-docs', 'task-ltx', 'editor-files'].map(read).join('\n') + '\nreturn {...EditorFiles,patchTask}',
)((ok, msg) => {
  if (!ok) throw Error(msg)
})
test('XML registries preserve comments, spacing and unrelated sections', () => {
  for (const [game, type, section, key, id, root] of [
    ['soc', 'quest', 'game_tasks', 'files', 'tasks_zone', 'game_tasks'],
    ['cs', 'dialog', 'dialogs', 'files', 'dialogs_zone', 'game_dialogs'],
    ['cop', 'npc', 'profiles', 'specific_characters_files', 'character_desc_zone', 'xml'],
  ]) {
    const s = spec(game, type, id + '.xml')
    assert.equal(s.path, 'config/gameplay/' + id + '.xml')
    assert.ok(s.text.includes('<' + root + '>'))
    const raw = '[test]\r\nfiles = a\r\n[' + section + ']\r\n' + key + '  = old  ; тест\r\n'
    const out = register(raw, s)
    assert.equal(out, raw.replace('old', 'old, ' + id))
    assert.throws(() => register(out, s))
    assert.throws(() => register(raw + raw, s))
    assert.throws(() => register('[test]', s))
  }
})
test('CS registers inherited list and first task, CoP only includes file', () => {
  const cs = spec('cs', 'quest', 'demo')
  assert.equal(
    register('[list]:first ; keep\n', cs),
    '#include "tm_demo.ltx"\n[list]:first, list_tm_demo ; keep\n',
  )
  assert.throws(() => register('[list]:list_tm_demo', cs))
  assert.throws(() => register('[other]', cs))
  assert.match(
    patchTask(cs.text, null, 'go_home', new Map([['title', 'go']]), true),
    /\[list_tm_demo\]\r\ngo_home\r\n/,
  )
  assert.equal(register('[task]\n', spec('cop', 'quest', 'demo')), '#include "tm_demo.ltx"\n[task]\n')
})
test('items follow dependencies and reject duplicate includes and unsafe names', () => {
  const s = spec('soc', 'item', 'Demo')
  assert.equal(register('[base]', s), '[base]\r\n#include "misc\\items_demo.ltx"\r\n')
  assert.throws(() => register('#include "MISC/items_demo.ltx"', s))
  for (const name of ['', '../foo', 'foo/bar', 'a.b', 'a b', 'a"'])
    assert.throws(() => spec('cs', 'npc', name))
})
