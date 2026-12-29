// A SoC UI texture descriptor has one file_name shared by every rectangle.
const QuestAtlas = (() => {
  const path = 'config/ui/ui_iconstotal.xml'
  const name = (id) => 'ui_iconsTotal_' + id
  const sheet = (s) =>
    s
      .replaceAll('/', '\\')
      .replace(/\.dds$/i, '')
      .toLowerCase()
  const keys = ['x', 'y', 'width', 'height']
  const attr = (node, key) => node.tag.match(new RegExp('\\s' + key + '\\s*=\\s*["\\x27]([^"\\x27]+)'))?.[1]
  function read(doc, id) {
    const root = doc?.roots.find((r) => r.name === 'ui_texture')
    const file = root?.children.find((n) => n.name === 'file_name')
    if (!file) return
    const texture = doc.text.slice(file.body, file.close).trim()
    const key = name(id)
    const matches = root.children.filter(
      (n) => n.name === 'texture' && attr(n, 'id')?.toLowerCase() === key.toLowerCase(),
    )

    const node = matches[0]
    const rect = node && keys.map((k) => Number(attr(node, k)))
    const marker = node && doc.text.slice(0, node.start).match(/<!-- COMPASS news (new|[\d., ]+) -->$/)
    return { root, texture, key, node, rect, marker, duplicate: matches.length > 1 }
  }
  function plan(doc, id, sprite, sprites, keepJournal) {
    const info = read(doc, id)
    if (!info || (sprite && sheet(sprite.name) !== sheet(info.texture))) return null
    const { texture, key, node, rect, marker, root } = info
    if (info.duplicate) throw Error('Повторяется ID текстуры ' + key)
    const next = sprite?.rect || (marker && marker[1] !== 'new' ? marker[1].split(',').map(Number) : null)
    const valid = (r) =>
      r.length === 4 && r.every((v) => Number.isFinite(v) && v >= 0) && r[2] > 0 && r[3] > 0
    if (!sprite && !marker) return { text: doc.text }
    if ((rect && !valid(rect)) || (next && !valid(next))) throw Error('Некорректные координаты значка ' + key)
    if (sprite && rect && String(rect) === String(next)) return { text: doc.text }
    const tag = (k, r) =>
      '<texture id="' + k + '" ' + keys.map((a, i) => a + '="' + r[i] + '"').join(' ') + ' />'
    const nl = doc.text.includes('\r\n') ? '\r\n' : '\n'
    let text = doc.text,
      journal
    if (node && keepJournal && String(rect) !== String(next)) {
      const base = key + '_journal'
      journal = base
      for (let i = 1; ; i++) {
        const old = sprites.get(journal.toLowerCase())
        if (!old) {
          text = text.slice(0, root.close) + '    ' + tag(journal, rect) + nl + text.slice(root.close)
          break
        }
        if (sheet(old.name) === sheet(texture) && String(old.rect) === String(rect)) break
        journal = base + '_' + i
      }
    }
    const prefix = sprite ? '<!-- COMPASS news ' + (marker?.[1] || rect?.join(',') || 'new') + ' -->' : ''
    if (node) {
      const updated = next
        ? node.tag.replace(
            /(\s(x|y|width|height)\s*=\s*["'])[^"']+(["'])/g,
            (_, a, k, q) => a + next[keys.indexOf(k)] + q,
          )
        : ''
      let start = marker?.index ?? node.start,
        end = node.end
      if (!next && text.slice(start - 4, start) === '    ' && text.startsWith(nl, end)) {
        start -= 4
        end += nl.length
      }
      text = text.slice(0, start) + prefix + updated + text.slice(end)
    } else text = text.slice(0, root.close) + '    ' + prefix + tag(key, next) + nl + text.slice(root.close)
    return { text, journal }
  }
  return { path, name, read, plan }
})()
