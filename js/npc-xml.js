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
  function decodeFile(data) {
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
    return { text, bytes, encoding }
  }
  function open(data) {
    const file = decodeFile(data)
    return { ...file, ...parse(file.text) }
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
    const order = 'name icon bio class community terrain_sect rank reputation money snd_config crouch_type visual supplies start_dialog actor_dialog'.split(' ')
    const insertions = new Map()
    for (const tag of add) {
      const k = tag.match(/^<(\w+)/)[1]
      const next = p.children.find(n => order.indexOf(n.name) > order.indexOf(k))
      const at = next?.start ?? p.close
      if (!insertions.has(at)) insertions.set(at, [])
      insertions.get(at).push({k, tag})
    }
    for (const [at, items] of insertions) {
      const chunk = items.sort((a,b) => order.indexOf(a.k)-order.indexOf(b.k)).map(i=>i.tag).join(pad)
      edits.push([at,at,at===p.close ? '\t'+chunk+nl+indent : chunk+pad])
    }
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
    let result = open(encode(text, doc.encoding))
    assert(
      result.people.length === doc.people.length + Number(newId !== undefined),
      'Не удалось проверить структуру XML',
    )
    const idx = doc.people.indexOf(p) + Number(newId !== undefined)
    // Repair late fields from older editor versions only in the saved profile.
    for (const [key,before] of [['icon',['bio','class']],['bio',['class']],['snd_config',['crouch_type','visual','supplies','start_dialog','actor_dialog']]]) {
      const selected=result.people[idx]
      const node=selected.fields[key]?.node
      const anchor=selected.children.find(n=>before.includes(n.name))
      if (!node || !anchor || node.start<anchor.start || selected.locked.has(key)) continue
      const text=result.text
      const ws=text.slice(0,anchor.start).match(/[ \t]*$/)[0]
      const line=text.slice(0,node.start).match(/(?:\r\n|\n|\r)[ \t]*$/)?.[0] || ''
      const moved=text.slice(0,anchor.start)+text.slice(node.start,node.end)+nl+ws+
        text.slice(anchor.start,node.start-line.length)+text.slice(node.end)
      result=open(encode(moved,doc.encoding))
    }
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
  function profileBlock(id, values, nl, critical) {
    return [
      '<specific_character id="' + id + '" team_default = "1">',
      '\t<name>GENERATE_NAME_stalker</name>',
      !!values.icon && '\t<icon/>',
      !!values.bio && '\t<bio/>',
      '',
      '\t<class>stalker</class>',
      '\t<community>stalker</community> <terrain_sect>stalker_terrain</terrain_sect>',
      '',
      '\t<rank>0</rank>',
      '\t<reputation>0</reputation>',
      '\t<money min="0" max="0" infinitive="0"/>',
      '',
      !!values.snd_config && '\t<snd_config/>',
      '\t<crouch_type>-1</crouch_type>',
      '',
      '\t<visual/>',
      !!values.supplies && '\t<supplies/>',
      critical && '#include "gameplay\\character_criticals_4.xml"',
      '',
      '</specific_character>',
    ].filter(line=>typeof line==='string')
      .map((line,i)=>i && line && !line.startsWith('#') ? '\t'+line : line).join(nl)
  }
  function blank(doc) {
    const root = doc.roots[0]
    assert(
      doc.roots.length === 1 && root.name === 'xml' && !root.single,
      'Для нового персонажа нужен корневой тег <xml>. Можно создать копию существующего НПС.',
    )
    const nl = doc.text.match(/\r\n|\n|\r/)?.[0] || '\n'
    const block = profileBlock('new_stalker', {}, nl, false)
    const p = parse(block).people[0]
    p.template = block
    return p
  }
  function create(doc, template, values, id, critical = false) {
    const root = doc.roots[0]
    assert(
      values.name && values.class && values.community && values.visual,
      'Заполните имя, класс, группировку и модель',
    )
    assert(/^[\w.-]+$/.test(id) && !doc.people.some((p) => p.id === id), 'Введите уникальный ID без пробелов')
    const nl = doc.text.match(/\r\n|\n|\r/)?.[0] || '\n'
    const lines = profileBlock(id, values, nl, critical)
    const block = doc.text.slice(0,root.close)+nl+'\t'+lines+nl+doc.text.slice(root.close)
    const staged = open(encode(block, doc.encoding))
    const result = build(staged, staged.people.at(-1), values)
    const supplies = result.people.at(-1).fields.supplies
    if (!supplies) return result
    const {start,end} = supplies
    const contents = result.text.slice(start,end).split(/\r?\n/).map(line =>
      (line.trimStart().startsWith('#include') ? '' : '\t\t\t')+line.trim()).join(nl)
    return open(encode(result.text.slice(0,start)+nl+contents+nl+'\t\t'+result.text.slice(end),doc.encoding))
  }
  function remove(doc,p) {
    assert(doc.people.includes(p),'Персонаж не найден')
    let before=doc.text.slice(0,p.start), after=doc.text.slice(p.end)
    if (/(?:^|\n)[ \t]*$/.test(before) && /^[ \t]*\r?\n/.test(after)) {
      before=before.replace(/[ \t]*$/,'')
      after=after.replace(/^[ \t]*\r?\n/,'')
    }
    const result=open(encode(before+after,doc.encoding))
    assert(result.people.length===doc.people.length-1,'Не удалось проверить удаление')
    return result
  }
  function stringValues(doc) {
    const root=doc.roots.find(r=>r.name==='string_table' || r.name==='xml')
    const values=new Map()
    for (const row of root?.children || doc.roots) {
      if (row.name!=='string') continue
      const key=row.tag.match(/\sid\s*=\s*["']([^"']+)/)?.[1]
      const node=row.children.find(n=>n.name==='text')
      if (key && node) values.set(key,decode(doc.text.slice(node.body,node.close).trim()))
    }
    return values
  }
  function translations(doc, id, edits) {
    const root=doc.roots.find(r=>r.name==='string_table' || r.name==='xml')
    assert(!root || !root.single,'Пустой самозакрывающийся корневой тег таблицы')
    const rows=root?.children || doc.roots
    const nl=doc.text.includes('\r\n')?'\r\n':'\n'
    const keys={}, changes=[]
    let extra=''
    for (const [field,value] of Object.entries(edits)) {
      if (!value) { keys[field]=''; continue }
      if (id===null) assert(/^[\w.-]+$/.test(field),'Проверьте ID группировки')
      else assert(/^[\w.-]+$/.test(id) && ['name','bio'].includes(field),'Проверьте ID персонажа')
      assert(!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value),'Недопустимый символ в тексте')
      const key=keys[field]=id===null?field:id+'_'+field
      const content=escape(value).replace(/\r?\n/g,'\\n')
      const matches=rows.filter(n=>n.name==='string' && n.tag.match(/\sid\s*=\s*["']([^"']+)/)?.[1]===key)
      assert(matches.length<=1,'Дубликат строки '+key)
      if (matches.length) {
        const node=matches[0].children.find(n=>n.name==='text')
        assert(node && !node.children.length,'Проверьте строку '+key)
        changes.push(node.single?[node.start,node.end,'<text>'+content+'</text>']:[node.body,node.close,content])
      } else extra+='\t<string id="'+key+'">'+nl+'\t\t<text>'+content+'</text>'+nl+'\t</string>'+nl
    }
    const at=root?.close ?? doc.text.length
    if (extra) changes.push([at,at,(at && doc.text[at-1]!=='\n'?nl:'')+extra])
    let text=doc.text
    for (const [a,b,v] of changes.sort((a,b)=>b[0]-a[0])) text=text.slice(0,a)+v+text.slice(b)
    return {keys,result:text===doc.text?doc:open(encode(text,doc.encoding))}
  }
  return { open, decodeFile, build, encode, blank, create, remove, translations, stringValues }
})()
if (typeof module !== 'undefined') module.exports = NpcXml
