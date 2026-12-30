function dialogReader(parent, { speaker, graph, excerpt, choose, attached, greeting, blocked }) {
  const el = lv,
    btn = lvButton
  const history = el(parent, 'div', undefined, 'npHistory')
  history.setAttribute('role', 'log')
  const divider = el(parent, 'div', '', 'npDivider')
  const options = el(parent, 'div', undefined, 'npAnswers')
  function say(npc, line) {
    const row = el(history, 'div', undefined, npc ? 'npSpeaker' : 'npPlayer')
    el(row, 'strong', npc ? speaker : { soc: 'Меченый', cs: 'Шрам', cop: 'Дегтярёв' }[gameId])
    el(row, 'p', line)
    history.scrollTop = history.scrollHeight
    return row
  }
  function choices(label) {
    divider.textContent = label
    options.replaceChildren()
    options.scrollTop = 0
  }
  function answer(line, action) {
    const b = btn(options, '', action)
    el(b, 'b', String(options.children.length).padStart(2, '0'))
    el(b, 'span', line)
  }
  function finish() {
    choices('Диалог завершён')
    if (choose && attached().length > 1) btn(options, 'Выбрать другой диалог', choose)
  }
  function respond(g, turn) {
    g.enter?.(turn)
    say(false, turn.line)
    advance(g, g.expand(turn.next, true))
  }
  function advance(g, turns, seen = new Set()) {
    // Preview one XML dialog. Without game state, use the first available NPC reply.
    const npc = turns.find((t) => t.npc && !seen.has(t.key))
    if (npc && seen.size < 60) {
      seen.add(npc.key)
      g.enter?.(npc)
      say(true, npc.line)
      return advance(g, g.expand(npc.next, false), seen)
    }
    const player = turns.filter((t) => !t.npc)
    if (!player.length) return finish()
    choices('Ваши реплики')
    for (const turn of player) answer(turn.line, () => respond(g, turn))
  }
  return (id, npcFirst) => {
    history.replaceChildren()
    if (!id) {
      choices('Нет диалога')
      el(
        history,
        'p',
        choose ? 'У этого персонажа пока нет диалогов.' : 'Выберите диалог слева, чтобы прочитать его.',
      )
      return
    }
    const g = graph(id)
    const first = g.begin(npcFirst)
    if (first.length) {
      if (greeting && !first.some((t) => t.npc)) say(true, greeting)
      return advance(g, first)
    }
    if (blocked) {
      choices(blocked)
      return
    }
    if (g.script) {
      const info = g.script
      el(history, 'strong', info.title, 'npScriptTitle')
      el(history, 'p', info.description)
      if (!g.xml)
        el(history, 'p', 'В профиле есть ссылка, но XML этого диалога не найден в текущей gamedata.')
      if (info.fn) el(history, 'small', info.fn)
      choices('Скриптовый диалог')
      el(options, 'small', 'Реплики можно увидеть в игре. Просмотрщик не запускает игровые скрипты.')
      return
    }
    el(history, 'p', excerpt(id))
    choices('Просмотр недоступен')
  }
}
function dialogTurns(nodes, available = () => true) {
  // Empty routing phrases still pass the turn to the other speaker.
  function expand(keys, npc) {
    const found = [],
      seen = new Set()
    const stack = keys.map((key) => ({ key, npc, via: [] })).reverse()
    while (stack.length) {
      const turn = stack.pop()
      const node = nodes.get(turn.key)
      const code = turn.npc + ':' + turn.key
      if (!node || seen.has(code) || !available(node, turn.via)) continue
      seen.add(code)
      if (node.line) found.push({ ...turn, ...node })
      else
        for (let i = node.next.length - 1; i >= 0; i--)
          stack.push({ key: node.next[i], npc: !turn.npc, via: [...turn.via, node] })
    }
    return found
  }
  const first = nodes.has('0') ? '0' : nodes.keys().next().value

  return { expand, begin: (npc) => expand([first], npc) }
}
if (typeof module !== 'undefined') module.exports = { dialogTurns, dialogReader }
