const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { taskSections, patchTask, csTaskIconScript } = Function(
  'check',
  fs.readFileSync('js/task-ltx.js', 'utf8') + ';return {taskSections,patchTask,csTaskIconScript}',
)(assert.ok)
test('CoP retains inline comments, inheritance, includes and conditional values', () => {
  const text =
    '#include "tm.ltx"\r\n[one]:base\r\ntitle = old  ; note\r\ncondlist_0 = {+a} fail\r\ncondlist_1 = {+b} complete\r\n[two]\r\ntitle=b'
  const [rec] = taskSections(text)
  const fields = new Map(rec.fields)
  assert.equal(patchTask(text, rec, 'one', fields, false), text)
  fields.set('title', 'current')
  fields.set('condlist_0', '')
  assert.equal(
    patchTask(text, rec, 'one', fields, false),
    text
      .replace('old', 'current')
      .replace('condlist_0 = {+a} fail\r\n', '')
      .replace('condlist_1', 'condlist_0'),
  )
})
test('CS adds and removes the corresponding entry in the local task list', () => {
  const text = '[list_tm_marsh]\nother\n\n[other]\nname=old\n'
  const fields = new Map([['name', 'new']])
  const result = patchTask(text, null, 'extra', fields, true)
  assert.match(result, /\[list_tm_marsh\]\nextra\nother/)
  assert.throws(() => patchTask(result, null, 'extra', fields, true))
  const record = taskSections(result).at(-1)
  assert.equal(record.title, 'new')
  assert.equal(patchTask(result, record, 'extra', fields, true, true).trim(), text.trim())
})
test('CS icon override is opt-in, idempotent and rejects unknown scripts', () => {
  const original = '\tself.icon = "ui_pda2_mtask_overlay"\r\n'
  const updated = csTaskIconScript(original)
  assert.match(updated, /"compass_icon".*"ui_pda2_mtask_overlay"\)\r\n$/)
  assert.equal(csTaskIconScript(updated), updated)
  assert.throws(() => csTaskIconScript(original + original))
  assert.throws(() => csTaskIconScript('other'))
})
