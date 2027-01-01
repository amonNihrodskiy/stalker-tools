import { layout, field } from './interface-xml.mjs?v=142'

const variant = /_(16x10|16x9|16|21)\.xml$/i
const layouts = { '': '4:3', 16: '16:9', '16x9': '16:9', '16x10': '16:10', 21: '21:9' }
export function hudPages(paths) {
  const families = new Map(),
    suffixes = new Set()
  for (const path of paths) {
    const suffix = path.match(variant)?.[1] || '',
      family = path.replace(variant, '.xml')
    if (!families.has(family)) families.set(family, new Map())
    families.get(family).set(suffix, path)
    suffixes.add(suffix)
  }
  const pages = new Map()
  for (const suffix of [...suffixes].sort()) {
    const key = layouts[suffix]
    if (pages.has(key)) continue
    const files = []
    for (const options of families.values()) {
      const file =
        options.get(suffix) || [...options].find(([k]) => layouts[k] === key)?.[1] || options.get('')
      if (file) files.push(file)
    }
    pages.set(key, files)
  }
  return pages
}

const linked = {
  progress_bar_health: 'static_health',
  progress_bar_armor: 'static_armor',
  static_ammo: 'static_weapon',
  static_wpn_icon: 'static_weapon',
}
const warnings =
  /^(weapon_jammed|radiation|wound|starvation|psy_health|invincible|can_sleep|artefact)_static$/
export function composeHud(files, strings) {
  const result = []
  for (const file of files) {
    const motion = /motion_icon/.test(file.path)
    const items = layout(file, strings).filter(
      (r) =>
        !(r.depth === 0 && /^(window|w)$/.test(r.name)) &&
        !(r.name === 'progress' && !Object.keys(r.geom).length),
    )
    const byName = (name) => items.find((r) => r.node.name === name)
    let index = 0
    for (const r of items) {
      r.path = file.path
      if (motion && r.name === 'background') r.title = 'Движение и выносливость'
      if (r.owner?.name === 'minimap' && r.name === 'background') r.title = 'Рамка миникарты'
      if (r.name === 'auto_static' && r.parent)
        r.title = { static_health: 'Значок здоровья', static_armor: 'Значок брони' }[r.parent.name]
      if (r.parent && !items.includes(r.parent)) r.parent = null
      if (!r.parent) {
        if (Object.hasOwn(linked, r.name)) r.parent = byName(linked[r.name])
        if (motion && r.name !== 'background' && r !== byName('background')) r.parent = byName('background')
        if (warnings.test(r.name) && byName('icons_scroll_view')) {
          r.parent = byName('icons_scroll_view')
          r.stack = index++
          r.parent.iconCount = index
        }
        if (r.name === 'center' && byName('level_frame')) {
          r.parent = byName('level_frame')
          r.center = true
        }
      }
      if (motion && r.name.startsWith('state_')) r.pose = true
      const progress = r.node.children.find((n) => n.name === 'progress')
      const texture = progress?.children.find((n) => n.name === 'texture')
      if (texture) {
        r.texture = field(file, texture)
        r.bar = true
      }
      if (r.parent) r.depth = r.parent.depth + 1
      result.push(r)
    }
  }
  const group = result.find((r) => r.group)
  if (group) {
    for (const r of result)
      if (r.name === 'static_pda_online' && r.geom.x && r.geom.y && !group.group.includes(r))
        group.group.push(r)
  }
  // Keep the map behind contacts and warnings while the group handle stays on top.
  return result.sort(
    (a, b) => Number(/zone_map|mini_?map/.test(b.path)) - Number(/zone_map|mini_?map/.test(a.path)),
  )
}
