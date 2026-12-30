const test = require('node:test')
const assert = require('node:assert/strict')
const news = Function(
  require('fs').readFileSync(__dirname + '/../js/quest-news.js', 'utf8') + '\nreturn QuestNews',
)()
const original = Buffer.from(
  [
    '-- \xff\xfe',
    'function send_task(actor, type, task, objective)',
    '    local task_texture, task_rect = get_texture_info("ui_iconsTotal_"..task:get_id(), "ui_iconsTotal_locations")',
    '    local news_text = game.translate_string(task:get_title())',
    '    return task_texture,task_rect,news_text',
    'end',
  ].join('\r\n'),
  'latin1',
)
test('only issuance changes, independent task overrides can be reset without changing original bytes', () => {
  const a = news.patch(news.parse(original), 'a', { art: { icon: 'ui_test' }, key: 'a_news' })
  const b = news.patch(a, 'b', { art: { icon: 'ui\\ui_icons_task', rect: [0, 50, 50, 50] } })
  assert.match(b.text, /if type == "new" and task:get_id\(\) == "a"/)
  assert.match(b.text, /Frect\(\):set\(0,50,50,50\)/)
  const c = news.patch(b, 'a', { key: 'a_news' })
  assert.equal(c.entries.size, 2)
  assert.ok(!c.text.includes('ui_test'))
  assert.deepEqual(Buffer.from(news.patch(news.patch(c, 'b'), 'a').bytes), original)
})
test('incompatible scripts and manual changes to managed code are protected', () => {
  assert.equal(news.parse(Buffer.from('function send_task() end')), null)
  const doc = news.parse(original)
  assert.throws(() => news.patch(doc, 'q', { art: { icon: '"' } }))
  const patched = news.patch(doc, 'q', { key: 'q_news' })
  assert.equal(
    news.parse(Buffer.from(patched.text.replace('type == "new"', 'type == "fail"'), 'latin1')),
    null,
  )
})
