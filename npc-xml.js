// X-Ray XML is not always standards-compliant. Index source spans, never serialize a DOM.
const NpcXml = (() => {
  const assert = (ok, msg) => {
    if (!ok) throw Error(msg)
  }
  const win = new TextDecoder('windows-1251')
  const table = new Map(Array.from({ length: 256 }, (_, i) => [win.decode(Uint8Array.of(i)), i]))
  function encode(text, encoding) {
    if (encoding === 'utf-8') return new TextEncoder().encode(text)
    return Uint8Array.from(
      Array.from(text, (c) => {
        assert(table.has(c), 'Символ «' + c + '» не поддерживается Windows-1251')
        return table.get(c)
      }),
    )
  }
  function open(data) {
    const bytes = new Uint8Array(data)
    const enc = win
      .decode(bytes.subarray(0, 200))
      .match(/<\?xml[^>]*encoding\s*=\s*['"]([^'"]+)/i)?.[1]
      .toLowerCase()
    assert(!enc || /^(windows-1251|cp1251|utf-8|utf8)$/.test(enc), 'Неизвестная кодировка XML')
    let encoding = 'utf-8',
      text
    if (!enc?.includes('1251')) {
      try {
        text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
      } catch {
        assert(!enc, 'Некорректная кодировка UTF-8')
      }
    }
    if (text === undefined) {
      encoding = 'windows-1251'
      text = win.decode(bytes)
    }
    const copy = encode(text, encoding)
    assert(
      copy.length === bytes.length && copy.every((v, i) => bytes[i] === v),
      'Кодировка не прошла проверку',
    )
    return { text, bytes, encoding, ...parse(text) }
  }
  const escape = (s) =>
    s
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&apos;')
  const decode = (s) =>
    s.replace(
      /&(amp|lt|gt|apos|quot|#\d+|#x[\da-f]+);/gi,
      (_, k) =>
        ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[k] ??
        String.fromCodePoint(Number(k.slice(1).replace(/^x/, '0x'))),
    )
  const dialogs = ['start_dialog', 'actor_dialog']
  const scalar =
    'name icon bio class community visual rank reputation supplies snd_config'.split(' ')
  function parse(text) {
    const people = [],
      stack = [],
      roots = []
    const tags =
      /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/?[\w:.-]+(?:[^<>"']|"[^"]*"|'[^']*')*>/g
    let last = 0
    for (const m of text.matchAll(tags)) {
      assert(!text.slice(last, m.index).includes('<'), 'Нераспознанная разметка XML')
      const tag = m[0],
        end = m.index + tag.length
      last = end
      if (/^<[!?]/.test(tag)) continue
      const name = tag.match(/^<\/?([\w:.-]+)/)[1]
      if (tag.startsWith('</')) {
        const node = stack.pop()
        assert(node?.name === name, 'Нарушена вложенность XML около ' + tag)
        node.close = m.index
        node.end = end
        continue
      }
      const node = {
        name,
        start: m.index,
        body: end,
        close: end,
        end,
        tag,
        children: [],
        single: tag.endsWith('/>'),
      }
      ;(stack.at(-1)?.children || roots).push(node)
      if (!node.single) stack.push(node)
      if (name === 'specific_character' && /\sid\s*=/.test(tag)) {
        assert(!node.single, 'Пустая самозакрывающаяся секция персонажа')
        people.push(node)
      }
    }
    assert(!stack.length && !text.slice(last).includes('<'), 'Незакрытый тег XML')
    function attr(node, key) {
      const m = node?.tag.match(new RegExp('\\s' + key + '\\s*=\\s*(["\\\'])(.*?)\\1'))
      if (m) {
        const end = node.start + m.index + m[0].length - 1
        return { start: end - m[2].length, end, value: decode(m[2]) }
      }
    }
    for (const p of people) {
      p.id = attr(p, 'id').value
      p.fields = {}
      p.locked = new Set()
      p.values = {}
      for (const k of [...scalar, ...dialogs]) {
        const nodes = p.children.filter((n) => n.name === k)
        const spans = nodes.map((n) => {
          const raw = text.slice(n.body, n.close)
          if (
            (!n.single && n.tag.trim() !== '<' + k + '>') ||
            (n.single && dialogs.includes(k)) ||
            (n.single && n.tag !== '<' + k + '/>') ||
            raw.includes('<') ||
            /&(?!(?:amp|lt|gt|apos|quot|#\d+|#x[\da-f]+);)/i.test(raw)
          )
            p.locked.add(k)
          const start = n.body + raw.length - raw.trimStart().length
          return {
            node: n,
            start,
            end: start + raw.trim().length,
            value: decode(raw.trim()).replace(/\r\n?/g, '\n'),
          }
        })
        if (dialogs.includes(k)) {
          p.fields[k] = spans
          p.values[k] = spans.map((s) => s.value)
        } else {
          if (nodes.length > 1) p.locked.add(k)
          p.fields[k] = spans[0]
          p.values[k] = spans[0]?.value || ''
        }
      }
      const money = p.children.filter((n) => n.name === 'money')
      p.money = money[0]
      for (const key of ['min', 'max', 'infinitive']) {
        if (money.length > 1) p.locked.add(key)
        const field = attr(p.money, key)
        p.fields[key] = field
        p.values[key] = field?.value || ''
      }
    }
    return { people, roots }
  }
  function build(doc, p, values, newId) {
    const edits = [],
      add = []
    const nl = doc.text.match(/\r\n|\n|\r/)?.[0] || '\n'
    const safe = (v) => {
      assert(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v), 'Недопустимый символ XML')
      return escape(v).replace(/\r?\n/g, nl)
    }
    const write = (s, v) => edits.push([s.start, s.end, safe(v)])
    const changed = (k) => JSON.stringify(values[k]) !== JSON.stringify(p.values[k])
    for (const k of p.locked) assert(!changed(k), 'Сложная структура поля ' + k)
    for (const k of scalar) {
      if (!changed(k)) continue
      const v = values[k]
      if (['rank', 'reputation'].includes(k) && v) assert(/^-?\d+$/.test(v), 'Ожидается целое число')
      // X-Ray expands #include before the XML reader resolves entities.
      const content = k === 'supplies' ? safe(v).replaceAll('&quot;', '"') : safe(v)
      const s = p.fields[k]
      if (!s) {
        if (v) add.push('<' + k + '>' + content + '</' + k + '>')
      } else if (s.node.single)
        edits.push([s.node.start, s.node.end, '<' + k + '>' + content + '</' + k + '>'])
      else if (!v) edits.push([s.node.start, s.node.end, ''])
      else edits.push([s.start, s.end, content])
    }
    const money = ['min', 'max', 'infinitive']
    if (money.some(changed)) {
      assert(
        /^\d+$/.test(values.min) && /^\d+$/.test(values.max) && +values.max >= +values.min,
        'Проверьте минимум и максимум денег',
      )
      const attrs = []
      for (const k of money)
        if (changed(k)) {
          if (p.fields[k]) write(p.fields[k], values[k])
          else attrs.push(k + '="' + safe(values[k]) + '"')
        }
      if (!p.money) add.push('<money ' + attrs.join(' ') + '/>')
      else if (attrs.length) {
        const at = p.money.body - (p.money.single ? 2 : 1)
        edits.push([at, at, ' ' + attrs.join(' ')])
      }
    }
    for (const key of dialogs) {
      if (!changed(key)) continue
      const ids = values[key]
      assert(
        ids.every((id) => /^[\w.:-]+$/.test(id)),
        'Проверьте ID диалога',
      )
      const spans = p.fields[key]
      spans.forEach((s, i) => {
        if (i >= ids.length) edits.push([s.node.start, s.node.end, ''])
        else if (ids[i] !== s.value) write(s, ids[i])
      })
      for (const id of ids.slice(spans.length)) add.push('<' + key + '>' + id + '</' + key + '>')
    }
    const indent = doc.text.slice(0, p.start).match(/[ \t]*$/)[0]
    const pad = nl + indent + '\t'
    if (add.length) edits.push([p.close, p.close, '\t' + add.join(pad) + nl + indent])
    let text = doc.text
    for (const [a, b, v] of edits.sort((a, b) => b[0] - a[0])) text = text.slice(0, a) + v + text.slice(b)
    if (newId !== undefined) {
      assert(
        /^[\w.-]+$/.test(newId) && !doc.people.some((n) => n.id === newId),
        'Введите уникальный ID без пробелов',
      )
      const clone = text
        .slice(p.start, p.end + text.length - doc.text.length)
        .replace(/(\sid\s*=\s*["'])[^"']+/, (_, prefix) => prefix + newId)
      text = doc.text.slice(0, p.end) + nl + indent + clone + doc.text.slice(p.end)
    }
    const result = open(encode(text, doc.encoding))
    assert(
      result.people.length === doc.people.length + Number(newId !== undefined),
      'Не удалось проверить структуру XML',
    )
    const idx = doc.people.indexOf(p) + Number(newId !== undefined)
    const saved = result.people[idx]
    assert(saved.id === (newId ?? p.id), 'Ошибка проверки персонажа')
    for (const k in values)
      if (changed(k))
        assert(
          JSON.stringify(saved.values[k]) === JSON.stringify(values[k]),
          'Проверьте поле ' + k + ' и пробелы по краям',
        )
    return result
  }
  function blank(doc) {
    const root = doc.roots[0]
    assert(
      doc.roots.length === 1 && root.name === 'xml' && !root.single,
      'Для нового персонажа нужен корневой тег <xml>. Можно создать копию существующего НПС.',
    )
    const nl = doc.text.match(/\r\n|\n|\r/)?.[0] || '\n'
    const block = [
      '<specific_character id="new_stalker" no_random="1">',
      '\t<name>GENERATE_NAME_stalker</name>',
      '\t<class>stalker</class>',
      '\t<community>stalker</community>',
      '\t<rank>0</rank>',
      '\t<reputation>0</reputation>',
      '\t<money min="0" max="0" infinitive="0"/>',
      '</specific_character>',
    ].join(nl + '\t')
    const p = parse(block).people[0]
    p.template = block
    return p
  }
  function create(doc, template, values, id) {
    const root = doc.roots[0]
    assert(
      values.name && values.class && values.community && values.visual,
      'Заполните имя, класс, группировку и модель',
    )
    assert(/^[\w.-]+$/.test(id) && !doc.people.some((p) => p.id === id), 'Введите уникальный ID без пробелов')
    const nl = doc.text.match(/\r\n|\n|\r/)?.[0] || '\n'
    const block =
      doc.text.slice(0, root.close) +
      nl +
      '\t' +
      template.template.replace('id="new_stalker"', 'id="' + id + '"') +
      nl +
      doc.text.slice(root.close)
    const staged = open(encode(block, doc.encoding))
    return build(staged, staged.people.at(-1), values)
  }
  function translations(doc, id, edits, strings) {
    const root = doc.roots.find((r) => r.name === 'string_table')
    assert(root && !root.single, 'В stable_bio_name.xml не найдена таблица русских текстов')
    const nl = doc.text.includes('\r\n') ? '\r\n' : '\n'
    const keys = {}
    let extra = ''
    for (const [field, value] of Object.entries(edits)) {
      if (!value) {
        keys[field] = ''
        continue
      }
      assert(!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value), 'Недопустимый символ в тексте')
      const base = 'npc_' + id.replace(/[^\w.-]/g, '_').toLowerCase() + '_' + field
      let key = base, i = 1
      while (strings.has(key) && strings.get(key) !== value) key = base + '_' + ++i
      keys[field] = key
      if (!strings.has(key))
        extra += '\t<string id="' + key + '"><text>' + escape(value).replace(/\r?\n/g, '\\n') + '</text></string>' + nl
    }
    if (!extra) return { keys, result: doc }
    const text = doc.text.slice(0, root.close) + nl + extra + doc.text.slice(root.close)
    return { keys, result: open(encode(text, doc.encoding)) }
  }
  return { open, build, encode, blank, create, translations }
})()
if (typeof module !== 'undefined') module.exports = NpcXml
