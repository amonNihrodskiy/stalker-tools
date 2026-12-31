// Statically inspect Lua 5.1. Never evaluate code from a mod in the editor.
import lua from '../vendor/luaparse.mjs'

const parse = (text) => lua.parse(text, { ranges: true, scope: true, comments: false })
const slice = (text, node) => text.slice(...node.range)
const nameOf = (n) =>
  n?.type === 'Identifier'
    ? n.name
    : n?.type === 'MemberExpression'
      ? nameOf(n.base) + n.indexer + n.identifier.name
      : ''
const literal = (n) => (n?.type === 'StringLiteral' ? n.raw.slice(1, -1).replaceAll('\\\\', '\\') : '')
function* walk(node) {
  if (!node || typeof node !== 'object') return
  if (node.type) yield node
  for (const [key, value] of Object.entries(node))
    if (key !== 'range' && key !== 'globals') yield* walk(value)
}
const mentions = (node, id) => [...walk(node)].some((n) => literal(n).toLowerCase() === id)
const usage = /(?:use_inventory_item|item_use|use_item|use_object|on_use|item_used|item_eat|eat_item)$/i
export const battery =
  /(?:batter|accum|akkum|power_?cell|power_?supply|exo_?(?:power|charge|energy)|аккум|батаре)/i
export function standalone(id, cfg) {
  return (
    /exo|экзо/i.test([id, cfg.inv_name, cfg.visual].join(' ')) &&
    (/outfit|armor|suit|экзо/i.test(id + ' ' + cfg.visual) ||
      /stlk/i.test(cfg.class || '') ||
      cfg.bones_koeff_protection != null)
  )
}
function index(text, file) {
  let tree
  try {
    tree = parse(text)
  } catch (e) {
    throw Error('Не удалось разобрать ' + file + ' · ' + e.message)
  }
  const defs = new Map()
  for (const node of tree.body) {
    const names =
      node.type === 'FunctionDeclaration'
        ? [nameOf(node.identifier)]
        : node.type === 'LocalStatement' || node.type === 'AssignmentStatement'
          ? node.variables.map(nameOf)
          : []
    for (const name of names) if (name) defs.set(name, defs.has(name) ? null : node)
  }
  return { text, defs, tree }
}
export async function readScripts(dir, progress) {
  const files = new Map()
  if (dir)
    for await (const entry of dir.values()) {
      if (entry.kind !== 'file' || !entry.name.toLowerCase().endsWith('.script')) continue
      const key = entry.name.slice(0, -7).toLowerCase()
      progress('Проверка скриптов · ' + entry.name)
      files.set(key, decodeConfig(await (await entry.getFile()).arrayBuffer()))
    }
  return files
}

// Only transplant a self-contained item guard. Preserve the receiving callback and
// its parameter names. Never copy the surrounding dispatcher or other item cases.
function branch(doc, fn, id) {
  const raw = (n) => slice(doc.text, n)
  const find = (body) => {
    const locals = []
    for (const stmt of body) {
      if (stmt.type === 'LocalStatement') {
        locals.push(stmt)
        continue
      }
      if (stmt.type !== 'IfStatement' || !mentions(stmt, id)) continue
      for (const clause of stmt.clauses) {
        const cond = clause.condition
        if (!cond || !mentions(clause, id) || !clause.body.length) continue
        let code
        if (mentions(cond, id)) {
          // Only equality, possibly inside an AND guard, can select this item alone.
          function matches(n) {
            if (n.operator === 'and') return matches(n.left) || matches(n.right)
            return n.operator === '==' && [n.left, n.right].some((x) => literal(x).toLowerCase() === id)
          }
          if (!matches(cond)) continue
          code = doc.text.slice(clause.body[0].range[0], clause.body.at(-1).range[1])
        } else if (stmt.clauses.length === 1) code = find(clause.body)
        if (!code) continue
        code = 'if ' + raw(cond) + ' then\n' + code + '\nend'
        for (const local of [...locals].reverse())
          if (local.variables.some((v) => new RegExp('\\b' + v.name + '\\b').test(code)))
            code = raw(local) + '\n' + code
        return code
      }
    }
  }
  return find(fn.body)
}
export async function scriptPlan({ files, ids, bindings, plain, plan, warn, read, link, progress }) {
  const docs = new Map(),
    pending = new Map(),
    seen = new Set(),
    summary = []
  function source(key) {
    if (!docs.has(key)) docs.set(key, index(files.get(key), key + '.script'))
    return docs.get(key)
  }
  async function target(key) {
    if (!pending.has(key)) {
      const path = 'scripts/' + key + '.script',
        data = await read(path)
      pending.set(key, {
        path,
        data,
        add: new Set(),
        hooks: [],
        dest: data ? index(decodeConfig(data), path) : null,
      })
    }
    return pending.get(key)
  }
  async function dependencies(key, node) {
    const doc = source(key)
    for (const n of walk(node)) {
      const s = literal(n)
      if (s) {
        if (!plain || !battery.test(s)) await link(s)
        const callback = s.match(/^(\w+)\.(\w+)$/)
        if (callback && files.has(callback[1]) && source(callback[1]).defs.has(callback[2]))
          await include(callback[1], callback[2])
      }
      if (
        n.type === 'CallExpression' ||
        n.type === 'StringCallExpression' ||
        n.type === 'TableCallExpression'
      ) {
        const call = nameOf(n.base),
          [mod, fn] = call.split('.')
        if (call === 'sound_object' && literal(n.arguments?.[0])) await link(literal(n.arguments[0]), 'sound')
        if (fn && files.has(mod) && call === mod + '.' + fn) await include(mod, fn)
        else if (doc.defs.has(call)) await include(key, call)
      }
      if (n.type === 'Identifier' && doc.defs.get(n.name)?.type === 'LocalStatement')
        await include(key, n.name)
      if (
        n.type === 'Identifier' &&
        n.isLocal === false &&
        doc.defs.get(n.name)?.type === 'AssignmentStatement'
      )
        await include(key, n.name)
      if (n.type === 'MemberExpression' && n.indexer === '.' && files.has(nameOf(n.base))) {
        const mod = nameOf(n.base),
          field = n.identifier.name
        if (source(mod).defs.get(field)?.type === 'FunctionDeclaration') await include(mod, field)
      }
    }
  }
  async function include(key, name) {
    const ref = key + '.' + name
    if (seen.has(ref)) return
    seen.add(ref)
    const t = await target(key)
    if (t.whole) return
    if (!files.has(key)) {
      if (!t.dest?.defs.get(name)) throw Error('Не найден обработчик · ' + ref)
      return
    }
    const doc = source(key),
      node = doc.defs.get(name)
    if (t.dest?.defs.has(name)) {
      if (!t.dest.defs.get(name)) throw Error('Неоднозначная функция · ' + ref)
      if (node && slice(doc.text, node) !== slice(t.dest.text, t.dest.defs.get(name)))
        warn('Оставлена местная реализация · ' + ref)
      return
    }
    if (!node) throw Error('Не удалось выделить функцию или переменную · ' + ref)
    if (plain && battery.test(slice(doc.text, node)))
      throw Error('Нельзя отделить питание от функции · ' + ref)
    if (
      !t.dest &&
      doc.tree.body.some((n) => n.type === 'CallStatement' && nameOf(n.expression.base?.base) === 'class')
    ) {
      // A binder class needs its class declaration and lifecycle methods together.
      t.whole = true
      if (plain && battery.test(doc.text)) throw Error('Скрипт требует аккумулятор · ' + key)
      await dependencies(key, doc.tree.body)
      return
    }
    if (node.type === 'FunctionDeclaration' && node.identifier.type !== 'Identifier')
      throw Error('Нужен класс из мода · ' + ref)
    if (node.variables?.some((v) => t.dest?.defs.has(nameOf(v)))) throw Error('Конфликт переменных · ' + ref)
    t.add.add(node)
    await dependencies(key, node)
  }
  for (const ref of bindings) {
    const [key, name] = ref.split('.')
    await include(key, name)
  }
  for (const [key, text] of files) {
    const match = [...ids].filter((id) => text.includes('"' + id + '"') || text.includes("'" + id + "'"))
    if (!match.length || !/^\w+$/.test(key)) continue
    progress('Связи предмета · ' + key + '.script')
    let doc
    try {
      doc = source(key)
    } catch (e) {
      warn(e.message)
      continue
    }
    for (const id of match) {
      if (!mentions(doc.tree.body, id)) continue
      if (plain) {
        warn('Не подключена внешняя логика экзоскелета · ' + key + '.script')
        continue
      }
      let found = false
      for (const [name, fn] of doc.defs) {
        if (fn?.type !== 'FunctionDeclaration' || !usage.test(name) || !mentions(fn, id)) continue
        const part = branch(doc, fn, id)
        if (!part) continue
        const t = await target(key),
          local = t.dest?.defs.get(name)
        if (
          local?.type !== 'FunctionDeclaration' ||
          local.parameters.length !== fn.parameters.length ||
          [...local.parameters, ...fn.parameters].some((p) => !p.name)
        )
          continue
        found = true
        if (mentions(local, id)) {
          warn('Уже есть местный обработчик · ' + name)
          continue
        }
        const aliases = fn.parameters
          .map((p, i) =>
            p.name === local.parameters[i].name ? '' : 'local ' + p.name + ' = ' + local.parameters[i].name,
          )
          .filter(Boolean)
        const code = ['do', ...aliases, part, 'end'].join('\n')
        const pos = local.body[0]?.range[0] ?? local.range[1] - 3
        t.hooks.push({ pos, code, name })
        await dependencies(key, parse(code).body)
      }
      if (
        !found &&
        !pending.get(key)?.whole &&
        ![...(pending.get(key)?.add || [])].some((node) => mentions(node, id))
      )
        warn('Проверьте упоминание [' + id + '] · ' + key + '.script')
    }
  }
  for (const ref of bindings) {
    const [key, name] = ref.split('.')
    await include(key, name)
  }
  for (const [key, t] of pending) {
    if (!t.whole && !t.add.size && !t.hooks.length) continue
    const doc = source(key)
    let text = t.dest?.text || ''
    for (const { pos, code, name } of t.hooks.sort((a, b) => b.pos - a.pos)) {
      text = text.slice(0, pos) + code + '\n' + text.slice(pos)
      summary.push(key + '.' + name + ' · обработчик предмета')
    }
    if (t.whole) {
      text = doc.text
      summary.push(key + '.script · весь класс')
    } else {
      const nodes = doc.tree.body.filter((n) => t.add.has(n))
      // Local declarations must precede callbacks that refer to them.
      const extra = nodes.map((n) => slice(doc.text, n)).join('\n')
      if (extra) {
        text = extra + '\n' + text
        for (const [name, n] of doc.defs) if (t.add.has(n)) summary.push(key + '.' + name)
      }
    }
    index(text, t.path)
    if (t.data) plan.before.set(t.path, t.data)
    plan.writes.set(t.path, LevelImport.encodeLike(t.data || new Uint8Array(), text))
  }
  plan.functions = summary
}
