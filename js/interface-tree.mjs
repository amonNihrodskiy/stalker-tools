function branch(row, caption) {
  let root = row
  while (
    root.parent &&
    !['window', 'w', 'main_wnd'].includes(root.parent.node.name) &&
    !['master_list', 'detail_list'].includes(root.node.name) &&
    !!root.parent.extra === !!row.extra
  )
    root = root.parent
  const tag = root.node.name
  if (root.group || /zone_map|mini_?map/.test(root.path) || tag === 'static_pda_online') return 'Миникарта'
  if (/motion_icon/.test(root.path)) return 'Движение и выносливость'
  if (/icons_scroll_view|flashing_icon|notification|warning/.test(tag) || row.stack != null)
    return 'Состояние и уведомления'
  if (/custom_msgs/.test(root.path)) return 'Сообщения'
  if (/health|armor|radiation|power|progress/.test(tag)) return 'Здоровье и защита'
  if (/weapon|ammo|wpn/.test(tag)) return 'Оружие и боеприпасы'
  if (/slot|dragdrop|equipment/.test(tag)) return 'Ячейки и снаряжение'
  if (/button|btn/.test(tag) || row.menu) return 'Кнопки'
  if (/^(window|w|main_wnd|background|static|auto_static)$/.test(tag)) return 'Оформление окна'
  if (root !== row || root.title || root.hasChildren) return caption(root)
  if (row.parent || row.node.children.some((n) => n.children.length)) return caption(root)
  if (row.label) return 'Надписи'
  if (row.texture) return 'Изображения'
  return 'Области окна'
}
export function tree(list, rows, current, search, caption, get, select, expanded) {
  list.replaceChildren()
  const groups = new Map()
  for (const row of rows) if (row.parent) row.parent.hasChildren = true
  for (const r of rows) {
    const key = branch(r, caption)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(r)
  }
  for (const [key, items] of groups) {
    const filtered = items.filter((r) =>
      [key, caption(r), r.name, r.ref, get(r.texture)].join(' ').toLowerCase().includes(search),
    )
    if (!filtered.length) continue
    const group = lv(list, 'details')
    group.open = !!search || (expanded.get(key) ?? items.includes(current))
    group.ontoggle = () => {
      if (!search && group.isConnected) expanded.set(key, group.open)
    }
    lv(lv(group, 'summary', key), 'small', String(filtered.length))
    for (const r of filtered) {
      const b = (r.button = lvButton(group, caption(r), () => select(r)))
      b.classList.toggle('unresolved', !!r.missing)
      b.classList.toggle('on', r === current)
      b.style.paddingLeft = 8 + Math.min(4, r.depth) * 9 + 'px'
      lv(b, 'small', r.name + (r.ref && r.localized ? ' · ' + r.ref : ''))
    }
  }
  if (!list.children.length) lv(list, 'small', 'Ничего не найдено')
}
