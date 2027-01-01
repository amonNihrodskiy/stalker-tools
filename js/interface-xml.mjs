// Keep source offsets stable until commit, including comments, #include and fragments.
const decode = (s) =>
  s.replace(
    /&(amp|lt|gt|quot|apos);/g,
    (_, key) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[key],
  )
const escape = (s) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
export function field(file, node, name) {
  let start, end
  if (name) {
    const m = node.tag.match(new RegExp('\\s' + name + '\\s*=\\s*(["\x27])(.*?)\\1'))
    if (!m) return
    end = node.start + m.index + m[0].length - 1
    start = end - m[2].length
  } else {
    if (node.single || node.children.length) return
    const raw = file.text.slice(node.body, node.close)
    if (raw.includes('<') || !raw.trim()) return
    start = node.body + raw.length - raw.trimStart().length
    end = start + raw.trim().length
  }
  return { file, start, end, value: decode(file.text.slice(start, end)), key: file.path + '#' + start }
}
export function translations(file, strings) {
  // Some stock string tables contain unescaped angle brackets inside unrelated text.
  for (const row of file.text.matchAll(
    /<!--[\s\S]*?-->|<string\s+id\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/string\s*>/gi,
  )) {
    const id = row[1]
    if (!id) continue
    const m = /<text\s*>([\s\S]*?)<\/text\s*>/i.exec(row[0])
    if (!m || m[1].includes('<')) continue
    const value = m[1].trim()
    const start = row.index + m.index + m[0].indexOf('>') + 1 + m[1].length - m[1].trimStart().length
    const f = { file, start, end: start + value.length, value: decode(value), key: file.path + '#' + start }
    strings.set(id, strings.has(id) ? null : f)
  }
}
export function layout(file, strings) {
  const rows = []
  function walk(node, parent, depth, owner) {
    const attr = (k) => field(file, node, k)
    const geom = {}
    for (const k of ['x', 'y', 'width', 'height']) {
      const f = attr(k) || (['width', 'height'].includes(k) && attr(k[0]))
      if (f && f.value.trim() && Number.isFinite(+f.value)) geom[k] = f
    }
    const caption =
      attr('caption') ||
      attr('label') ||
      attr('text') ||
      (/^(text|title|caption|label|hint|phrase|btn|button)$/.test(node.name) && field(file, node)) ||
      null
    const child = node.children.find((n) => n.name === 'text' && !field(file, n, 'x') && !field(file, n, 'y'))
    const label = caption || (child && field(file, child))
    const tex =
      node.children.find((n) => n.name === 'texture') ||
      node.children.find((n) => /^(texture_e|texture_enabled|texture_normal)$/.test(n.name)) ||
      node.children.find((n) => n.name === 'progress')?.children.find((n) => n.name === 'texture')
    const texture =
      (tex && (field(file, tex) || field(file, tex, 'name'))) ||
      (attr('texture')?.value.match(/[^0-9]/) ? attr('texture') : null)
    const style = {}
    for (const key of [
      'r',
      'g',
      'b',
      'a',
      'font',
      'align',
      'stretch',
      'btn_height',
      'cell_width',
      'cell_height',
      'rows_num',
      'cols_num',
    ]) {
      const f = (child && field(file, child, key)) || attr(key)
      if (f) style[key] = f
    }
    const row = {
      node,
      style,
      owner,
      parent,
      depth,
      geom,
      texture,
      name: attr('name')?.value || attr('id')?.value || node.name,
    }
    if (label) {
      row.localized = strings.has(label.value)
      row.label = row.localized ? strings.get(label.value) : label
      row.ref = label.value
    }
    if (
      /^texture($|_)/.test(node.name) ||
      (node.name === 'progress' && !Object.keys(geom).length && parent?.texture)
    )
      return
    const visible = Object.keys(geom).length || label || style.btn_height || texture
    if (visible) rows.push(row)
    for (const n of node.children)
      if (n !== child || caption || field(file, n, 'width'))
        walk(n, visible ? row : parent, depth + (visible ? 1 : 0), node)
    if (/^(minimap|zone_map|mini_map)$/.test(node.name) && !geom.x && !geom.y) {
      const parts = rows.filter((r) => node.children.includes(r.node) && r.geom.x && r.geom.y)
      if (parts.length > 1)
        rows.splice(rows.indexOf(parts[0]), 0, {
          group: parts,
          name: 'minimap',
          depth,
          geom: parts[0].geom,
          node,
          parent,
        })
    }
  }
  for (const root of file.roots) walk(root, null, 0)
  return rows
}
export function patch(file, edits) {
  let text = file.text,
    limit = text.length
  for (const { field: f, value } of [...edits.values()]
    .filter((e) => e.field.file === file)
    .sort((a, b) => b.field.start - a.field.start)) {
    if (f.end > limit || /[\0-\x08\x0b\x0c\x0e-\x1f]/.test(value))
      throw Error('Проверьте значение в ' + file.path)
    text = text.slice(0, f.start) + escape(value) + text.slice(f.end)
    limit = f.start
  }
  return text
}
export function move(row, key, value, get) {
  const group = row.group && ['x', 'y'].includes(key) ? row.group : [row]
  const delta = value - Number(get(group[0].geom[key]))
  return group.map((r) => [r.geom[key], String(+(Number(get(r.geom[key])) + delta).toFixed(3))])
}
