const test = require('node:test')
const assert = require('node:assert/strict')
const NpcXml = require('../js/npc-xml.js')
const data = require('../js/dialog-data.js')
global.check = (ok, msg) => {
  if (!ok) throw Error(msg)
}
const source =
  '<game_dialogs><dialog id="esc_stalker_talk_level" priority="2"><!--note--><phrase_list>' +
  '<phrase id="1"><text>b</text><next>2</next><next>10</next></phrase>' +
  '<phrase id="2"><text>c</text><next>21</next></phrase>' +
  '<phrase id="21"><text>e</text></phrase>' +
  '<phrase id="10"><text>d</text><give_info>esc_bridge_soldiers</give_info><next>11</next></phrase>' +
  '<phrase id="11"><text>f</text><action>dialogs.break_dialog</action></phrase>' +
  '<phrase id="0"><text>a</text><next>1</next></phrase>' +
  '</phrase_list></dialog></game_dialogs>'
const open = (s) => NpcXml.open(NpcXml.encode(s, 'utf-8'))
const strings = new Map([
  ['a', 'Здравствуй!'],
  ['b', 'Что хотел?'],
])
function parse(s = source) {
  const doc = open(s)
  return [doc, data.parse(doc, doc.roots[0].children[0], strings)]
}
test('dialog starts at 0, follows branches and can loop', () => {
  const [doc, d] = parse()
  assert.equal(d.phrases.at(-1).value, 'Здравствуй!')
  assert.equal(data.build(doc, d, strings).text, source)
  d.phrases[2].next.push('1')
  assert.deepEqual(
    data.layout(d).map((col) => col.map((n) => n.id)),
    [['0'], ['1'], ['2', '10'], ['21', '11']],
  )
})
test('dialog edits keep untouched text, priority, callbacks, comments and branches', () => {
  const [doc, d] = parse()
  d.phrases[0].value = 'Ну что?'
  d.dont_has_info.push('seen')
  d.phrases.at(-1).give_info.push('seen')
  const result = data.build(doc, d, strings)
  const [, after] = parse(result.text)
  assert.equal(result.edits[after.phrases[0].text[0]], 'Ну что?')
  assert.match(result.text, /priority="2"><!--note-->/)
  assert.deepEqual(after.phrases[3].give_info, ['esc_bridge_soldiers'])
  assert.deepEqual(after.phrases[4].action, ['dialogs.break_dialog'])
  assert.deepEqual(after.dont_has_info, ['seen'])
  assert.deepEqual(after.phrases.at(-1).give_info, ['seen'])
  assert.equal(strings.get('b'), 'Что хотел?')
})
test('a missing reply cannot be published', () => {
  const [doc, d] = parse()
  d.phrases.pop()
  assert.throws(() => data.build(doc, d, strings), /начало/)
  d.phrases.push(data.block(null, null, '0'))
  d.phrases[0].next.push('404')
  assert.throws(() => data.build(doc, d, strings), /связанной/)
})

const { dialogTurns, dialogReader } = require('../js/dialog-reader.js')
test('empty routing phrases alternate speakers and respect branch checks', () => {
  const nodes = new Map([
    ['0', { line: '', next: ['3', '4'] }],
    ['3', { line: '', next: ['0', '31'] }],
    ['4', { line: '', next: ['41'] }],
    ['31', { line: 'Привет, дружище.', next: ['311'] }],
    ['311', { line: 'Сколько бандитов?', next: [] }],
    ['41', { line: 'До встречи.', next: [] }],
  ])
  const g = dialogTurns(nodes, (node) => node !== nodes.get('4'))
  const turns = g.begin(true)
  assert.deepEqual(
    turns.map((t) => [t.key, t.npc]),
    [['31', true]],
  )
  assert.deepEqual(turns[0].via, [nodes.get('0'), nodes.get('3')])
  assert.equal(g.expand(turns[0].next, false)[0].npc, false)
  assert.equal(g.begin(false)[0].npc, false)
})
test('a player opener stays in the answer list until clicked', () => {
  global.gameId = 'cop'
  global.lv = (parent, tag, textContent, className) => {
    const n = {
      tag,
      textContent,
      className,
      children: [],
      setAttribute() {},
      replaceChildren() {
        this.children = []
      },
    }
    parent?.children.push(n)
    return n
  }
  global.lvButton = (p, label, onclick) => Object.assign(lv(p, 'button', label), { onclick })
  const box = lv(null, 'div')
  const g = dialogTurns(
    new Map([
      ['0', { line: 'Есть дело.', next: ['1'] }],
      ['1', { line: 'Слушаю.', next: [] }],
    ]),
  )
  const sent = []
  g.enter = (t) => sent.push(t.key)
  const start = dialogReader(box, { speaker: 'Кирилл Левшин', graph: () => g, greeting: 'Привет!' })
  start('test', false)
  const [log, , answers] = box.children
  assert.deepEqual(sent, [])
  assert.equal(log.children[0].children[1].textContent, 'Привет!')
  answers.children[0].onclick()
  assert.deepEqual(sent, ['0', '1'])
  assert.equal(log.children[1].children[0].textContent, 'Дегтярёв')
  start('test', true)
  assert.equal(log.children[0].children[1].textContent, 'Есть дело.')
})
test('promoting a reply to the initial block keeps its own text reference',()=>{
  const [doc,d]=parse()
  d.removed.push(d.phrases.pop().node)
  d.phrases[0].id='0'
  const [,next]=parse(data.build(doc,d,strings).text)
  assert.equal(next.phrases.length,5)
  assert.equal(next.phrases[0].id,'0')
  assert.equal(next.phrases[0].text[0],'b')
  assert.deepEqual(next.phrases[0].next,['2','10'])
})
