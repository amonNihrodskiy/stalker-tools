// Keep source spans for X-Ray extensions, comments and script callbacks.
const DialogData = (() => {
  const id = (n) => n.tag.match(/\bid\s*=\s*["']([^"']+)/)?.[1]
  const fields = [
    'has_info',
    'dont_has_info',
    'give_info',
    'disable_info',
    'precondition',
    'action',
    'is_final',
    'next',
    'text',
  ]
  const esc = (s) =>
    s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
  function block(doc, node, key, strings) {
    const data = { id: key, node }
    for (const name of fields)
      data[name] = (node?.children || [])
        .filter((c) => c.name === name)
        .map((c) => doc.text.slice(c.body, c.close).trim())
    data.original = Object.fromEntries(fields.map((f) => [f, [...data[f]]]))
    const ref = data.text[0]
    data.value = data.before = strings?.get(ref) ?? (ref && !/^[\w.-]+$/.test(ref) ? ref : '')
    data.dynamic = node?.children.some((c) => c.name === 'script_text')
    return data
  }
  function parse(doc, node, strings) {
    const d = block(doc, node, id(node))
    d.list = node.children.find((n) => n.name === 'phrase_list')
    d.phrases = (d.list?.children || [])
      .filter((n) => n.name === 'phrase')
      .map((n) => block(doc, n, id(n), strings))
    d.removed = []
    return d
  }
  function layout(d) {
    const map = new Map(d.phrases.map((p) => [p.id, p])),
      levels = [],
      seen = new Set()
    for (const root of [map.get('0'), ...d.phrases]) {
      if (!root || seen.has(root)) continue
      const queue = [[root, levels.length]]
      for (const [p, i] of queue) {
        if (!p || seen.has(p)) continue
        seen.add(p)
        ;(levels[i] ??= []).push(p)
        p.detached = root.id !== '0'
        p.depth = i
        for (const k of p.next) queue.push([map.get(k), i + 1])
      }
    }
    return levels
  }
  function build(doc, d, strings) {
    const changes = [],
      edits = Object.create(null)
    const nl = doc.text.includes('\r\n') ? '\r\n' : '\n'
    const ids = new Set(d.phrases.map((p) => p.id))
    check(ids.has('0') && ids.size === d.phrases.length, 'Проверьте номера реплик и начало разговора')
    function update(b, indent, at) {
      let extra = ''
      for (const f of fields) {
        let values = b[f]
        if (f === 'text' && b !== d && (b.before !== b.value || !b.node)) {
          check(b.value.trim(), 'Введите текст реплики № ' + b.id)
          const base = 'compass_dialog_' + d.id + '_' + b.id
          let k = base,
            i = 0
          while (strings.has(k) || Object.hasOwn(edits, k)) k = base + '_' + ++i
          edits[k] = b.value
          values = [k]
        }
        if (JSON.stringify(values) === JSON.stringify(b.original[f])) continue
        const old = b.node?.children.filter((c) => c.name === f) || []
        const tags = values.map((v) => '<' + f + '>' + esc(v) + '</' + f + '>')
        for (const n of old) changes.push([n.start, n.end, tags.shift() || ''])
        for (const t of tags) extra += nl + indent + t
      }
      if (!b.node) return extra
      if (extra) {
        check(!b.node.single, 'Самозакрывающийся блок недоступен')
        changes.push([at, at, extra + nl + indent.slice(1)])
      }
    }
    const rules = update(d, '        ', d.list?.start)
    let fresh = ''
    for (const p of d.phrases) {
      check(
        p.next.every((i) => ids.has(i)),
        'Нет связанной реплики в блоке № ' + p.id,
      )
      if (p.node && p.id !== id(p.node)) {
        check(p.id === '0', 'Некорректный номер начального блока')
        changes.push([
          p.node.start,
          p.node.body,
          p.node.tag.replace(/(\bid\s*=\s*["'])[^"']+/, (_, prefix) => prefix + '0'),
        ])
      }
      const body = update(p, '                ', p.node?.close)
      if (!p.node)
        fresh += nl + '            <phrase id="' + esc(p.id) + '">' + body + nl + '            </phrase>'
    }
    for (const n of d.removed) changes.push([n.start, n.end, ''])
    if (d.node) {
      if (fresh) changes.push([d.list.close, d.list.close, fresh + nl + '        '])
    } else {
      const root = doc.roots.find((n) => n.name === 'game_dialogs')
      check(root && !root.single, 'Не найден основной файл диалогов')
      changes.push([
        root.close,
        root.close,
        nl +
          '    <dialog id="' +
          esc(d.id) +
          '">' +
          rules +
          nl +
          '        <phrase_list>' +
          fresh +
          nl +
          '        </phrase_list>' +
          nl +
          '    </dialog>' +
          nl,
      ])
    }
    let text = doc.text
    for (const [a, b, v] of changes.sort((a, b) => b[0] - a[0] || b[1] - a[1]))
      text = text.slice(0, a) + v + text.slice(b)
    return { text, edits }
  }
  return { block, parse, layout, build }
})()
if (typeof module !== 'undefined') module.exports = DialogData
