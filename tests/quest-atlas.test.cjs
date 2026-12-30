const test = require('node:test')
const assert = require('node:assert/strict')
const read = (p) => require('fs').readFileSync(__dirname + '/../js/' + p, 'utf8')
const { QuestAtlas: A, NpcXml } = Function(
  read('npc-xml.js') + '\n' + read('quest-atlas.js') + '\nreturn {QuestAtlas,NpcXml}',
)()
const open = (s) => NpcXml.open(NpcXml.encode(s, 'windows-1251'))
const original =
  '<ui_texture>\r\n<file_name>ui\\ui_iconsTotal</file_name>\r\n<!-- Свалка -->\r\n<texture id="ui_iconsTotal_gar_kill_boars" x="83" y="564" width="83" height="47" />\r\n</ui_texture>'
const art = { name: 'ui/ui_iconstotal.dds', rect: [83, 611, 83, 47] }
const id = 'gar_kill_boars'
test('a shared journal icon gets an independent rectangle and follows no subsequent news changes', () => {
  const first = A.plan(open(original), id, art, new Map(), true)
  assert.equal(first.journal, 'ui_iconsTotal_gar_kill_boars_journal')
  assert.deepEqual(A.read(open(first.text), id + '_journal').rect, [83, 564, 83, 47])
  const second = A.plan(open(first.text), id, { ...art, rect: [0, 0, 83, 47] }, new Map(), false)
  assert.deepEqual(A.read(open(second.text), id).rect, [0, 0, 83, 47])
  const reset = A.plan(open(second.text), id, null, new Map(), false)
  assert.deepEqual(A.read(open(reset.text), id).rect, [83, 564, 83, 47])
  assert.ok(reset.text.includes('<!-- Свалка -->'))
})
test('new message entry can be removed with no residual change to the source', () => {
  const doc = open(A.plan(open(original), 'new_task', art, new Map(), false).text)
  assert.deepEqual(A.read(doc, 'new_task').rect, art.rect)
  assert.equal(A.plan(doc, 'new_task', null, new Map(), false).text, original)
})
test('different DDS coordinates cannot be copied into the main sheet, and occupied journal names survive', () => {
  assert.equal(A.plan(open(original), id, { ...art, name: 'ui/ui_icons_task' }, new Map(), true), null)
  const used = new Map([['ui_iconstotal_gar_kill_boars_journal', art]])
  assert.equal(A.plan(open(original), id, art, used, true).journal, 'ui_iconsTotal_gar_kill_boars_journal_1')
})
