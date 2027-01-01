// Layouts describe templates as well as visible widgets. Preview relationships only;
// original XML ancestry and offsets stay untouched.
const temporary =
  /(?:^|_)(?:price_mt_static|tooltip|tips?|hint|popup|properties_box|context_menu|notification|alert|warning|message|error|confirm|loading|tutorial|flashing|quick_info|pick_up_item|speech_menu|car_panel|hit|damage|blood|wound|claws|danger|jammed|autosave|game_saved|cant_walk|not_enough|controller_fx\d*|sleep|invincible|starvation|weapon_jammed|icons_scroll_view|iconed|highlight|hover|pressed|disabled|selected|focus|updated_section)(?:_|$)/i
const overlayFiles =
  /(?:custom_msgs|msglog|pda_msg|hit_marker|damage|car_panel|hud_timer|hud_battery|maingame_battery|notification|tutorial|debug|measurement_hud)/
const links = {
  dragdrop_bag: 'bag_static',
  time_static_str: 'time_static',
  progress_bar_rank: 'progress_back_rank',
  our_money_static: 'our_bag_static',
  other_money_static: 'others_bag_static',
  price_mt_static: 'desc_static',
  actor_answer_item: 'answers_list',
  other_answer_item: 'answers_list',
  question_item: 'questions_list',
  iconed_answer_item: 'answers_list',
  iconed_trade_info: 'answers_list',
}
export function arrange(rows) {
  const find = (name) => rows.find((r) => r.node.name === name)
  const frames = rows.filter((r) => r.node.name === 'frame_line_window')
  const menus = rows.filter((r) => r.style?.btn_height)
  const stats = find('master_list') && find('detail_list')
  let masterY = 0
  let bag,
    immunity = 0
  for (const r of rows) {
    const tag = r.node.name
    if (!r.path) {
      let parent
      if (stats) {
        if (/^(info_frame_window|chicon_frame_window)$/.test(tag)) parent = find('main_wnd')
        if (/^(info_frame_line|detail_list|article_header_static|left_auto_static|list)$/.test(tag))
          parent = find('info_frame_window')
        if (/^(chicon_frame_line|character_info|master_list|right_auto_static|a_static)$/.test(tag))
          parent = find('chicon_frame_window')
        if (tag === 'master_part') {
          parent = find('master_list')
          r.offsetY = masterY
          masterY += Number(r.geom.height?.value) || 25
        }
        if (tag.startsWith('detail_part')) {
          parent = find('detail_list')
          r.extra = r
        }
      }
      if (Object.hasOwn(links, tag)) parent = find(links[tag])
      if (tag === 'answers_list') parent = frames[0]
      if (tag === 'questions_list') parent = frames[1]
      if (tag === 'actor_answer_item') r.offsetY = 70
      if (/^progress_bar_(health|psy|radiation)$/.test(tag)) parent = find('progress_background')
      if (/^(our_bag_static|others_bag_static|static)$/.test(tag)) bag = r
      if (tag === 'dragdrop_list') parent = bag
      if (/^static_.*_immunity$/.test(tag) && r.parent?.name === 'outfit_info') {
        parent = find('scroll_view')
        r.offsetY = immunity++ * 16
      }
      for (let ancestor = parent; ancestor; ancestor = ancestor.parent) if (ancestor === r) parent = null
      if (
        parent &&
        (!r.parent || r.parent.name === 'window' || r.parent.name === 'outfit_info') &&
        parent !== r
      ) {
        r.parent = parent
        r.depth = parent.depth + 1
      }
    }
    if (
      r.group ||
      r.stack != null ||
      (r.path &&
        /^(icons_scroll_view|flashing_icons?|notification|quick_info|(?:static|icon|indicator)_(?:bleeding|wound|radiation|hunger|thirst|starvation|psy_health|weapon_jammed)|(?:radiation|psy_health|artefact|wound|starvation|weapon_jammed)_static)$/.test(
          tag,
        )) ||
      /^static_.*_immunity$/.test(tag)
    )
      continue
    if (
      temporary.test(tag) ||
      temporary.test(r.name) ||
      overlayFiles.test(r.path || '') ||
      (r.pose && tag !== 'state_normal') ||
      (menus.includes(r) && r !== menus[0]) ||
      (r.path && +r.geom.width?.value >= 900 && +r.geom.height?.value >= 600 && r.texture)
    )
      r.extra = r
  }
  for (const r of rows) {
    if (r.extra) continue
    let parent = r.parent
    while (parent && !parent.extra) parent = parent.parent
    if (parent) r.extra = parent.extra
  }
}
export function visible(row, selected) {
  if (!row.extra) return true
  for (let r = selected; r; r = r.parent) if (r.extra === row.extra) return true
  return false
}

// X-Ray uses either a single sprite, a normal button state, three strips, or nine tiles.
export function textureParts(sprites, id, vertical = false) {
  const key = id.trim().toLowerCase()
  for (const prefix of [key, key + '_e', key + '_enabled', key + '_normal']) {
    const get = (s) => sprites.get(prefix + s)
    if (get('')) return { cells: [get('')], cols: 1 }
    const frame = ['_lt', '_t', '_rt', '_l', '_back', '_r', '_lb', '_b', '_rb'].map(get)
    if (frame.every(Boolean)) return { cells: frame, cols: 3 }
    const strip = ['_b', '_back', '_e'].map(get)
    if (strip.every(Boolean)) return { cells: strip, cols: vertical ? 1 : 3 }
  }
}
export function drawParts(canvas, parts, images, width, height) {
  const { cells, cols } = parts
  const rows = cells.length / cols
  const size = (v, first, last) => {
    const scale = Math.min(1, v / (first + last))
    const a = Math.floor(first * scale),
      b = Math.floor(last * scale)
    return [a, v - a - b, b]
  }
  const w = Math.round(width),
    h = Math.round(height)
  if (!(w > 0 && h > 0 && w * h <= 16777216 && w <= 8192 && h <= 8192)) return
  canvas.width = w
  canvas.height = h
  const widths = cols === 1 ? [w] : size(w, cells[0].rect[2], cells[2].rect[2])
  const heights = rows === 1 ? [h] : size(h, cells[0].rect[3], cells.at(-1).rect[3])
  const ctx = canvas.getContext('2d')
  let y = 0,
    i = 0
  for (const ch of heights) {
    let x = 0
    for (const cw of widths) {
      const [sx, sy, sw, sh] = cells[i].rect
      const image = images[i++]
      if (!(sw >= 1 && sh >= 1)) {
        x += cw
        continue
      }
      for (let py = 0; py < ch; py += sh)
        for (let px = 0; px < cw; px += sw) {
          const dx = Math.min(sw, cw - px),
            dy = Math.min(sh, ch - py)
          ctx.drawImage(image, sx, sy, dx, dy, x + px, y + py, dx, dy)
        }
      x += cw
    }
    y += ch
  }
}

// Prefer the actual screen over alphabetically earlier item templates.
const primary = [
  'zone_map',
  'maingame',
  'inventory_new',
  'actor_menu',
  'inventory',
  'ui_mm_main',
  'main_menu',
  'talk',
  'dialog',
  'trade',
  'trade_new',
  'actor_menu_trade',
  'shop',
  'pda_map',
  'pda',
  'pda_new',
  'map',
  'global_map',
  'actor_statistic',
  'game_tutorials',
  'loading',
  'settings',
]
export function screenRank(id, weight = 0) {
  const name = id.replace(/_(16|21|16x9|16x10)$/, '')
  const index = primary.indexOf(name)
  if (index >= 0) return 2 * index + Number(id !== name)
  return (
    100 +
    (/(?:^|_)(?:item|icon|spot|spots|hint|desc|button|buttons|character|template)(?:_|$)/.test(name)
      ? 100
      : 0) -
    Math.min(80, weight)
  )
}
