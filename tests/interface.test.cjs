const test = require('node:test')
const assert = require('node:assert/strict')
const xml = require('../js/npc-xml.js')
const tools = import('../js/interface-xml.mjs')
const doc = (s, path = 'config/ui/test.xml') => ({ ...xml.open(Buffer.from(s)), path })
const edits = (pairs) => new Map(pairs.map(([field, value]) => [field.key, { field, value }]))
test('Minimap moves frame, background and compass together without changing child offsets', async () => {
  const { layout, move, patch } = await tools
  const f = doc(
    `<window><minimap><!-- keep --><level_frame x="20" y="20"/><background x='9' y='6'><dist_text x="30" y="3"/></background><compass x="150" y="146"/></minimap></window>`,
  )
  const group = layout(f, new Map()).find((r) => r.group)
  const result = patch(f, edits(move(group, 'x', 120, (f) => f.value)))
  assert.equal(
    result,
    f.text.replace('x="20"', 'x="120"').replace("x='9'", "x='109'").replace('x="150"', 'x="250"'),
  )
})
test('Menu caption edits the Russian string with its original encoding and retains the XML key', async () => {
  const { layout, patch, translations } = await tools
  const menu = doc('<btn name="start" caption="ui_start"/>')
  const raw =
    '<?xml version="1.0" encoding="windows-1251"?>\r\n<string_table><string id="other"><text>1 < 2</text></string><string id="ui_start"><text>Новая игра</text></string></string_table>'
  const rus = { ...xml.decodeFile(xml.encode(raw, 'windows-1251')), path: 'config/text/rus/menu.xml' }
  const strings = new Map()
  translations(rus, strings)
  const [button] = layout(menu, strings)
  assert.equal(button.label.value, 'Новая игра')
  const changes = edits([[button.label, 'Начать & играть']])
  assert.equal(patch(menu, changes), menu.text)
  assert.deepEqual(
    xml.encode(patch(rus, changes), rus.encoding),
    xml.encode(raw.replace('Новая игра', 'Начать &amp; играть'), 'windows-1251'),
  )
})
test('Repeated elements, includes and nested text keep independent spans', async () => {
  const { layout, patch } = await tools
  const f = doc(
    '#include "ui.xml"\n<panel x="1"><text align="c">Текст</text></panel><panel x="1" cell_width="44"/>',
  )
  const [first, second] = layout(f, new Map())
  const change = edits([
    [first.label, 'Да'],
    [second.geom.x, '23'],
    [second.style.cell_width, '40'],
  ])
  assert.equal(
    patch(f, change),
    '#include "ui.xml"\n<panel x="1"><text align="c">Да</text></panel><panel x="23" cell_width="40"/>',
  )
})
test('HUD combines map, motion and main panels once per aspect ratio', async () => {
  const { hudPages, composeHud } = await import('../js/interface-hud.mjs')
  const pages = hudPages([
    'maingame.xml',
    'maingame_16.xml',
    'zone_map.xml',
    'zone_map_16.xml',
    'motion_icon.xml',
  ])
  assert.deepEqual(pages.get('4:3'), ['maingame.xml', 'zone_map.xml', 'motion_icon.xml'])
  assert.deepEqual(pages.get('16:9'), ['maingame_16.xml', 'zone_map_16.xml', 'motion_icon.xml'])
  const main = doc(
    '<window><static_health x="800" y="660"/><progress_bar_health x="25" y="5" width="100" height="12"><progress><texture>bar</texture></progress></progress_bar_health><static_pda_online x="30" y="50"/></window>',
    'maingame.xml',
  )
  const map = doc('<minimap><level_frame x="5" y="5"/><background x="0" y="0"/></minimap>', 'zone_map.xml')
  const motion = doc(
    '<window><background x="20" y="650"/><state_normal x="3" y="4"/></window>',
    'motion_icon.xml',
  )
  const rows = composeHud([main, map, motion], new Map())
  const bar = rows.find((r) => r.bar)
  assert.equal(bar.texture.value, 'bar')
  assert.equal(bar.parent.name, 'static_health')
  assert.equal(rows.find((r) => r.pose).parent.path, 'motion_icon.xml')
  const { move, patch } = await tools
  const delta = edits(
    move(
      rows.find((r) => r.group),
      'x',
      25,
      (f) => f.value,
    ),
  )
  assert.match(patch(main, delta), /static_pda_online x="50"/)
  assert.match(patch(map, delta), /background x="20"/)
  assert.equal(patch(motion, delta), motion.text)
})

test('Preview isolates temporary widgets and keeps their children together across layouts', async () => {
  const { arrange, visible } = await import('../js/interface-preview.mjs')
  const { layout } = await tools
  const rows = layout(
    doc('<window><panel x="1"/><item_tooltip y="1"><icon x="5"/></item_tooltip><warning x="3"/></window>'),
    new Map(),
  )
  arrange(rows)
  const [panel, tip, icon, warning] = rows
  assert.deepEqual(
    rows.filter((r) => visible(r, panel)),
    [panel],
  )
  assert.deepEqual(
    rows.filter((r) => visible(r, icon)),
    [panel, tip, icon],
  )
  assert.deepEqual(
    rows.filter((r) => visible(r, warning)),
    [panel, warning],
  )
})
test('Preview resolves normal button, horizontal and vertical strips and nine-slice frames', async () => {
  const { textureParts, drawParts } = await import('../js/interface-preview.mjs')
  const sprites = new Map(
    'btn_e bar_b bar_back bar_e f_lt f_t f_rt f_l f_back f_r f_lb f_b f_rb'
      .split(' ')
      .map((name) => [name, { name, rect: [0, 0, 4, 4] }]),
  )
  assert.equal(textureParts(sprites, 'BTN').cells[0].name, 'btn_e')
  assert.equal(textureParts(sprites, 'bar', true).cols, 1)
  assert.equal(textureParts(sprites, 'bar').cells.length, 3)
  const frame = textureParts(sprites, 'f')
  assert.equal(frame.cells.length, 9)
  const calls = []
  drawParts({ getContext: () => ({ drawImage: (...args) => calls.push(args) }) }, frame, frame.cells, 13, 12)
  assert.equal(calls.length, 12)
  assert.deepEqual(calls.at(-1).slice(-4), [9, 8, 4, 4])
})
test('HUD keeps status indicators and PDA notification on the main layer', async () => {
  const { composeHud } = await import('../js/interface-hud.mjs')
  const { arrange, visible } = await import('../js/interface-preview.mjs')
  const rows = composeHud(
    [
      doc(
        '<window><icons_scroll_view x="940" height="100"/><wound_static y="0"/><radiation_static y="0"/><flashing_icons><flashing_icon x="3"/></flashing_icons><monster_claws x="0"/></window>',
        'config/ui/maingame.xml',
      ),
    ],
    new Map(),
  )
  arrange(rows)
  assert.deepEqual(
    rows.filter((r) => visible(r, null)).map((r) => r.name),
    ['icons_scroll_view', 'wound_static', 'radiation_static', 'flashing_icon'],
  )
  assert.equal(rows[0].iconCount, 2)
})
test('Statistics panel places rows relative to lists without editing XML offsets', async () => {
  const { layout } = await tools
  const { arrange } = await import('../js/interface-preview.mjs')
  const rows = layout(
    doc(
      '<window><main_wnd x="100"/><chicon_frame_window x="10"/><master_list x="1"/><detail_list x="2"/><master_part height="55"/><master_part y="0"/><detail_part_def y="0"/></window>',
    ),
    new Map(),
  )
  arrange(rows)
  assert.equal(rows[5].parent, rows[2])
  assert.equal(rows[2].parent, rows[1])
  assert.equal(rows[5].offsetY, 55)
  assert.equal(rows[5].geom.y.value, '0')
  assert.ok(rows[6].extra)
})
test('Screen defaults prefer full layouts over alphabetically earlier fragments', async () => {
  const { screenRank } = await import('../js/interface-preview.mjs')
  for (const [whole, part] of [
    ['trade', 'buy_menu_item'],
    ['trade', 'trade_16'],
    ['pda_map', 'global_map'],
    ['pda_map', 'map_spots'],
    ['inventory_new', 'actor_item'],
    ['ui_mm_main', 'credits'],
    ['talk', 'dialog_character'],
  ]) {
    assert.ok(screenRank(whole) < screenRank(part, 90), whole)
  }
})
test('Icon picker restricts HUD and other screens to one normalized DDS each', async () => {
  const { linkedSheet } = await import('../js/interface-atlas.mjs')
  const sprites = new Map([
    ['health', { name: 'UI\\ui_HUD' }],
    ['armor', { name: 'textures/ui/ui_hud.dds' }],
    ['button', { name: 'ui/ui_common' }],
  ])
  assert.deepEqual(linkedSheet(sprites, 'button', true).items, [sprites.get('health'), sprites.get('armor')])
  assert.deepEqual(linkedSheet(sprites, 'button').items, [sprites.get('button')])
  assert.deepEqual(linkedSheet(sprites, 'ui/unknown').items, [])
})
