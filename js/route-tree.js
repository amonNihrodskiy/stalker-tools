// Visibility belongs to the editor, never to the patrol packet.
const routeViews = new WeakMap()
function routeView() {
  if (!routeViews.has(project)) routeViews.set(project, { hidden: new Set(), expanded: new Set() })
  return routeViews.get(project)
}

function routeOwners(objects, names) {
  const exact = new Map(),
    prefixes = new Map()
  function remember(map, name, owner) {
    if (!name) return
    if (map.has(name) && map.get(name) !== owner) map.set(name, null)
    else map.set(name, owner)
  }
  for (const owner of objects) {
    const { name, v, kind } = owner
    if ([0, 6, 9, 13].includes(kind)) remember(prefixes, name.toLowerCase(), owner)
    for (const line of (v.custom_data || '').split(/[\r\n]+/)) {
      const field = line.match(
        /^\s*(?:path(?:_\w+)?|center_point|point\d+|look\d+|patrol_path)\s*=\s*([^;]+)/i,
      )
      if (!field) continue
      for (const token of field[1].toLowerCase().match(/[\w.-]+/g) || [])
        if (names.has(token)) remember(exact, token, owner)
    }
  }
  return function ownerFor(name) {
    let key = name.toLowerCase()
    if (exact.has(key)) return exact.get(key)
    while (key) {
      if (prefixes.has(key)) return prefixes.get(key)
      const cut = key.lastIndexOf('_')
      if (cut < 0) break
      key = key.slice(0, cut)
    }
    return null
  }
}

function groupRoutes(list) {
  const names = new Set(list.map((t) => t.r.name.toLowerCase()))
  const ownerFor = routeOwners(
    entries('alife').map((r) => {
      const v = values(r)
      return { r, v, name: v.name || r.name, kind: categoryOf(r, v.visual_name) }
    }),
    names,
  )
  const groups = new Map()
  for (const route of list) {
    const owner = ownerFor(route.r.name)
    if (!groups.has(owner)) {
      let title = 'Прочие маршруты'
      if (owner) {
        const { r, v, name, kind } = owner
        const type = { 0: 'Сталкер', 6: 'Лагерь', 13: 'Мутант' }[kind] || kinds[kind][0]
        const label = kind === 6 ? campLabel(v.custom_data) : metadata(r, v).title
        title = type + ' · ' + (label && label !== name ? label : name)
      }
      groups.set(owner, { owner, title, routes: [] })
    }
    groups.get(owner).routes.push(route)
  }
  const sorted = [...groups.values()].sort(
    (a, b) => Number(!a.owner) - Number(!b.owner) || a.title.localeCompare(b.title, 'ru', { numeric: true }),
  )
  const labels = new Set()
  for (const group of sorted) {
    if (labels.has(group.title)) group.title += ' · #' + group.owner.r.id
    labels.add(group.title)
  }
  return sorted
}

function setRouteVisibility(hidden, points, visible) {
  for (const p of points) {
    if (visible) hidden.delete(p.viewKey)
    else hidden.add(p.viewKey)
  }
}

function setAllRoutesVisible(visible) {
  const { hidden } = routeView()
  for (const route of routes) setRouteVisibility(hidden, route.points, visible)
  const scroll = $('categories').scrollTop
  filterRoutes()
  $('categories').scrollTop = scroll
}

function routeTree(groups, query, change) {
  const list = $('categories')
  list.replaceChildren()
  const { hidden, expanded } = routeView()
  const matched = [],
    controls = []
  function sync() {
    for (const [box, points] of controls) {
      const count = points.filter((p) => !hidden.has(p.viewKey)).length
      box.checked = count === points.length
      box.indeterminate = count > 0 && !box.checked
    }
    for (const t of routes) t.visiblePoints = t.points.filter((p) => !hidden.has(p.viewKey))
    change(matched.filter((t) => t.visiblePoints.length))
  }
  function row(parent, title, points, id, action, icon) {
    const head = lv(parent, 'div', '', 'filterHead routeBranch')
    const arrow =
      id &&
      lvButton(head, '', () => {
        if (children.hidden) expanded.add(id)
        else expanded.delete(id)
        expand(!children.hidden)
      })
    const container = action ? head : lv(head, 'label')
    const box = lv(container, 'input')
    box.type = 'checkbox'
    box.setAttribute('aria-label', title)
    controls.push([box, points])
    box.onchange = () => {
      setRouteVisibility(hidden, points, box.checked)
      sync()
    }
    if (icon !== undefined) {
      box.style.setProperty('--check-color', kinds[icon][1])
      container.append(categoryIcon(icon))
    }
    if (action) {
      const text = lvButton(container, title, action)
      text.className = 'routeTitle'
      text.title = title
    } else lv(container, 'span', title)
    if (id) lv(container, 'small', String(points.length))
    const children = id && lv(parent, 'div', '', 'filterTypes routeChildren')
    function expand(collapsed) {
      children.hidden = collapsed
      arrow.textContent = collapsed ? '▸' : '▾'
      arrow.setAttribute('aria-expanded', String(!collapsed))
      arrow.setAttribute('aria-label', title)
    }
    if (id) expand(!query && !expanded.has(id))
    return { head, children }
  }
  for (const group of groups) {
    const { owner, title } = group
    const all = [title, owner?.name, owner?.v.character_profile].join(' ').toLowerCase().includes(query)
    const subset = group.routes.filter(
      (t) =>
        all ||
        t.r.name.toLowerCase().includes(query) ||
        String(t.r.id) === query ||
        t.points.some((p) =>
          (p.name + ' ' + p.key + ' точка ' + (Number(p.key.slice(1)) + 1)).toLowerCase().includes(query),
        ),
    )
    if (!subset.length) continue
    matched.push(...subset)
    const key = fileName('way') + ':' + (owner?.r.id ?? 'other')
    const root = row(
      lv(list, 'div'),
      title,
      group.routes.flatMap((t) => t.points),
      key,
      null,
      owner?.kind,
    )
    if (owner) root.head.title = owner.name
    for (const t of subset) {
      function pick(e, point) {
        const points = point ? [point] : t.visiblePoints
        if ((point && hidden.has(point.viewKey)) || !points.length) return
        if (e.shiftKey) return togglePoints(points)
        selectRoute(t, points[0], point ? 'point' : e.detail > 1)
      }
      const branch = row(root.children, t.r.name, t.points, 'path:' + t.r.name, (e) => pick(e))
      branch.head.dataset.id = t.r.id
      branch.head.style.borderLeft = '3px solid ' + t.color
      for (const p of t.points) {
        const name = p.name?.split('|')[0]
        const title =
          'Точка ' +
          (Number(p.key.slice(1)) + 1) +
          (name && !/^(wp|name)\d+$/i.test(name) ? ' · ' + name : '')
        const leaf = row(branch.children, title, [p], null, (e) => pick(e, p))
        leaf.head.title = p.key + ' · ' + p.name
        leaf.head.dataset.point = t.r.id + ':' + p.key
      }
    }
  }
  if (query && !matched.length) lv(list, 'p', 'Нет совпадений')
  sync()
}
