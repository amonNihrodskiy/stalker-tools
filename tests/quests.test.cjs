const test = require('node:test')
const assert = require('node:assert/strict')
const read = (name) => require('node:fs').readFileSync(__dirname + '/../js/' + name, 'utf8')
const code = read('quests.js')
const { spliceQuest, NpcXml } = Function(
  'check',
  read('npc-xml.js') +
    '\n' +
    code.slice(code.indexOf('function spliceQuest'), code.indexOf('async function save(')) +
    '\nreturn {spliceQuest, NpcXml}',
)((ok, msg) => {
  if (!ok) throw Error(msg)
})
const open = (text) => NpcXml.open(NpcXml.encode(text, 'windows-1251'))
test('quest fragments keep includes, disabled tasks and adjacent entries intact', () => {
  const before = '#include "other.xml"\r\n<!-- <game_task id="unused"/> -->\r\n'
  const after = '\r\n<game_task id="second"><title>Другой</title></game_task>'
  const doc = open(before + '<game_task id="first"/>' + after)
  const edited =
    '<game_task id="first"><objective><infoportion_fail>lost</infoportion_fail></objective></game_task>'
  assert.equal(spliceQuest(doc, doc.roots[0], edited), before + edited + after)
  assert.equal(spliceQuest(doc, null, edited), doc.text + '\r\n\t' + edited + '\r\n')
})
test('quest creation inserts inside the game_tasks root', () => {
  const doc = open('<game_tasks>\n#include "tasks_escape.xml"\n</game_tasks>')
  const saved = open(spliceQuest(doc, null, '<game_task id="new"/>'))
  assert.equal(saved.roots.length, 1)
  assert.equal(saved.roots[0].children[0].name, 'game_task')
})
test('failed quest write restores the previously saved localization and info files', async () => {
  const plans = ['quest', 'info', 'text'].map((p) => ({
    p,
    handle: { p, data: 1 },
    before: { bytes: 1 },
    next: { bytes: 2 },
  }))
  const commit = Function(
    'verify',
    'writeChecked',
    code.slice(code.indexOf('async function commitQuests')) + '\nreturn commitQuests',
  )(
    async (h, data) => assert.equal(h.data, data),
    async (h, data) => {
      if (h.p === 'quest') throw Error('disk full')
      h.data = data
    },
  )
  await assert.rejects(commit(plans), /disk full/)
  assert.deepEqual(
    plans.map((p) => p.handle.data),
    [1, 1, 1],
  )
})
test('quest and info section labels hide XML paths and distinguish vendor tasks', () => {
  const label = Function(code.slice(code.indexOf('function sectionLabel')) + '\nreturn sectionLabel')()
  for (const [key, title] of Object.entries({
    game_tasks: 'Основные задания',
    game_tasks_by_vendor: 'Задания торговцев',
    tasks_escape: 'Кордон',
    info_l01escape: 'Кордон',
    tasks_sarcofag: 'Саркофаг',
    tasks_custom_area: 'Custom area',
  }))
    assert.equal(label('config/gameplay/' + key + '.xml'), title)
})
test('quest gallery only shows referenced icons across sections, preserving custom IDs once', () => {
  const icons = Function(code.slice(code.indexOf('function questIcons')) + '\nreturn questIcons')()
  const sprites = new Map(
    ['ui_cur_task', 'ui_icons_pda_subtask_active', 'ui_asus_01', 'custom', 'escape'].map((k) => [k, k]),
  )
  const groups = new Map([
    ['escape', [{ icon: 'Escape' }, { icon: 'missing' }]],
    ['bar', [{ icon: 'escape' }, { icon: 'Custom' }, {}]],
  ])
  assert.deepEqual(icons(groups, sprites), [
    ['Escape', 'escape'],
    ['Custom', 'custom'],
  ])
})
test('generated quest names keep their own keys and avoid existing or shared strings', () => {
  const { questTitle, questStringKey } = Function(
    code.slice(code.indexOf('function questTitle')) + '\nreturn {questTitle,questStringKey}',
  )()
  const strings = new Map([['test_quest_title', 'Test quest']])
  assert.equal(questTitle('test_quest'), 'Test quest')
  assert.equal(questStringKey('test_quest_title', strings, {}, true), 'test_quest_title')
  assert.equal(questStringKey('test_quest_title', strings, {}, false), 'test_quest_title_1')
  assert.equal(questStringKey('test_quest_name_1', strings, {}, false), 'test_quest_name_1')
})
const patchArticle = Function(
  'check',
  code.slice(code.indexOf('function patchArticle')) + '\nreturn patchArticle',
)((ok, msg) => {
  if (!ok) throw Error(msg)
})
test('new quest article is inserted inside the encyclopedia with the original line endings', () => {
  const old = '<encyclopedia>\r\n<!-- custom -->\r\n</encyclopedia>'
  const text = patchArticle(open(old), null, 'esc_note', 'esc_note_title', 'esc_note_text')
  assert.ok(text.includes('<!-- custom -->'))
  assert.ok(!text.replaceAll('\r\n', '').includes('\n'))
  const article = open(text).roots[0].children[0]
  assert.match(article.tag, /article_type="task"/)
  assert.match(article.tag, /name="esc_note_title"/)
  assert.ok(text.includes('<text>esc_note_text</text>'))
})
test('editing an article keeps its ID, mod fields, picture, comments and other articles', () => {
  const raw =
    '<encyclopedia><article id="a" group="Food" name="old" custom="42"><texture>icon</texture><!--note--><text>body</text></article><article id="b"/></encyclopedia>'
  const doc = open(raw)
  const saved = patchArticle(doc, doc.roots[0].children[0], 'a', 'new_title', 'new_text')
  assert.equal(saved, raw.replace('name="old"', 'name="new_title"').replace('>body<', '>new_text<'))
})
const { questStoryIds, questTipTable } = Function(
  code.slice(code.indexOf('function questStoryIds')) + '\nreturn {questStoryIds,questTipTable}',
)()
test('quest targets use the original spelling and ignore reserved Story IDs', () => {
  assert.deepEqual(
    [
      ...questStoryIds(
        '[story_ids]\n 006 = "Escape_novice_lager_volk" ; name\n65535="Invalid"\n[other]\n7=wrong',
      ),
    ],
    [[6, 'Escape_novice_lager_volk']],
  )
})
test('quest marker hints prefer the Russian mapspots table of the current level', () => {
  const tables = [
    'config/text/rus/string_table_mapspots_garbage.xml',
    'config/text/rus/string_table_mapspots_escape.xml',
    'config/text/rus/string_table_mapspots.xml',
  ]
  const path = 'config/gameplay/tasks_escape.xml'
  assert.equal(questTipTable(path, tables, 'fallback'), tables[1])
  assert.equal(questTipTable(path, tables.slice(2), 'fallback'), tables[2])
  assert.equal(questTipTable(path, [], 'fallback'), 'fallback')
})

const { questTargetTitle, targetBounds } = Function(
  code.slice(code.indexOf('function questTargetTitle')) + '\nreturn {questTargetTitle,targetBounds}',
)()
test('quest targets use object names independently of quest marker hints', () => {
  const target = { kind: 1, key: 'unknown_zone', sid: 26 }
  assert.equal(questTargetTitle({ ...target, title: 'Ангар' }, 'Вход'), 'Ангар')
  assert.equal(
    questTargetTitle({ ...target, key: 'esc_bandits_factory' }, 'Уничтожить бандитов на АТП'),
    'Фабрика бандитов',
  )
  assert.equal(
    questTargetTitle(
      { kind: 0, name: 'esc_killer2', key: 'esc_leader_killers' },
      'Группа неизвестных наемников.',
    ),
    'esc_killer2',
  )
  assert.equal(questTargetTitle(target), 'Рестриктор №26')
  assert.equal(questTargetTitle({ kind: 2, key: 'ros_secret_0019' }), 'Тайник №19')
})
test('target diagram uses X and Z with padding even for a single point', () => {
  assert.deepEqual(targetBounds([{ pos: [10, 300, -5] }]), [-15, -30, 35, 20])
})

test('failed XML publish removes only the newly created callback script', async () => {
  const removed = []
  const script = {
    p: 'scripts/compass_quests.script',
    created: true,
    dir: { removeEntry: (name) => removed.push(name) },
    handle: {
      name: 'compass_quests.script',
      data: 0,
      getFile() {
        return { size: this.data }
      },
    },
    before: { bytes: 0 },
    next: { bytes: 1 },
  }
  const quest = { p: 'quest', handle: { data: 2 }, before: { bytes: 2 }, next: { bytes: 3 } }
  const commit = Function(
    'verify',
    'writeChecked',
    code.slice(code.indexOf('async function commitQuests')) + '\nreturn commitQuests',
  )(
    (h, data) => assert.equal(h.data, data),
    (h, data) => {
      if (h === quest.handle) throw Error('write failed')
      h.data = data
    },
  )
  await assert.rejects(commit([quest, script]), /write failed/)
  assert.deepEqual(removed, ['compass_quests.script'])
})

test('SoC task sheets keep separate rectangles and deduplicate matching objective icons', () => {
  const icons = Function(code.slice(code.indexOf('function questIcons')) + '\nreturn questIcons')()
  const lib = read('logic-library.js')
  const { questRect, questSprite } = Function(
    lib.slice(lib.indexOf('function questRect')) + '\nreturn {questRect,questSprite}',
  )()
  const icon = 'ui\\ui_icons_task'
  const node = { textContent: icon, getAttribute: (k) => ({ x: '50', y: '0', width: '50', height: '50' })[k] }
  const step = { icon, rect: questRect(node) }
  assert.deepEqual(questSprite(step, new Map()), { name: icon, rect: [50, 0, 50, 50] })
  assert.equal(questRect({ ...node, textContent: 'ui_named_sprite' }), undefined)
  const choices = icons(
    new Map([['mil', [{ steps: [step, step, { icon, rect: [0, 0, 50, 50] }] }]]]),
    new Map(),
  )
  assert.equal(choices.length, 2)
  assert.deepEqual(choices[1][1].rect, [0, 0, 50, 50])
})
test('shared gallery merges journal and issuance artwork without duplicate IDs or unrelated UI', () => {
  const icons = Function(code.slice(code.indexOf('function questIcons')) + '\nreturn questIcons')()
  const names = ['journal', 'ui_iconstotal_test', 'ui_iconstotal_locations', 'ui_iconstotal_menu']
  const sprites = new Map(names.map((k) => [k, k]))
  const groups = new Map([['mil', [{ id: 'test', icon: 'journal' }, { id: 'other', icon: 'Journal' }]]])
  assert.deepEqual(icons(groups, sprites).map(([id]) => id), [
    'journal', 'ui_iconsTotal_test', 'ui_iconsTotal_locations',
  ])
})
