// X-Ray passes only task ID and objective index. Parameterized conditions
// therefore need a named callback with its item and threshold bound in Lua.
const QuestLua = (() => {
  const module = 'compass_quests'
  const file = module + '.script'
  const header = '-- COMPASS quest callbacks v1\r\n'
  const names = {
    escape_tasks: {
      task_lager_complete: 'Помощь лагерю новичков завершена',
      task_fox_complete: 'Игрок помог Лису или получил следующую задачу',
      task_volk_fail: 'Волк погиб',
      petruha_talk: 'Состоялся разговор с Петрухой',
      is_actor_enemy_lager: 'Новички враждебны или Фанат погиб',
      kill_tutorial_bandits: 'Оба новичка погибли',
    },
    garbage_tasks: {
      task_hellcar_complete: 'Помощь Бесу завершена',
      task_hellcar_fail: 'Бес погиб',
      task_hellcar_fail2: 'Бес погиб или его отряд понёс потери до начала помощи',
    },
    agroprom_tasks: {
      have_quest_case_02: 'У игрока кейс с документами',
      have_krots_flash: 'У игрока флешка Крота',
      have_gunslingers_flash: 'У игрока флешка Стрелка',
      agr_actor_enemy: 'Проверка враждебности на Агропроме',
      agr_trader_documents: 'Сообщение торговца о документах на Агропроме',
      ghost_tips: 'Подсказка Призрака и отметка о флешке Стрелка',
    },
    bar_rostok_tasks: {
      has_hunter_rifle: 'У игрока ружьё Охотника',
      has_lucky_pda: 'У игрока КПК Счастливчика',
      has_tiran_pda: 'У игрока КПК Тирана',
      has_x16_documents: 'У игрока документы из X16',
      has_professor_research: 'У игрока исследования профессора',
      has_dolg_arhive_documents: 'У игрока архив «Долга»',
    },
    darkvalley_tasks: {
      has_darklab_key: 'У игрока ключ от лаборатории',
      has_darklab_documents: 'У игрока документы лаборатории',
      escort_task_done: 'Сопровождение завершено',
      escort_task_fail: 'Сопровождение провалено',
    },
    yantar_tasks: {
      has_labx16_documents: 'Документы X16 у игрока · выдаёт две сюжетные отметки',
      has_kruglov_flash: 'У игрока флешка Круглова',
      yan_scientist_task_fail: 'Провал задания учёных',
      yantar_vasilyev_spam: 'Сообщение о Васильеве',
      yan_labx16_mapspot: 'Отметить лабораторию X16 на карте',
      switchers_off: 'Рубильники отключены',
    },
    mil_tasks: {
      switch_mutants_online: 'Снять отметку отключения мутантов',
      mil_task_rg6_have: 'У игрока РГ-6',
      mil_task_crazy_flash_have: 'Флешка сумасшедшего · выдаёт отметку для Макса',
      bloodsuckers_dead: 'Кровососы уничтожены',
      is_actor_enemy_freedom: 'Вражда со «Свободой»',
      is_actor_enemy_dolg: 'Вражда с «Долгом»',
      set_cook_mapspot: 'Отметить Повара на карте',
      final_subtask_dolg_main: 'Последний этап задания «Долга»',
      ...Object.fromEntries(
        Object.entries({
          courier_job_failed: 'курьера',
          dolg_job_fail1: '«Долга» · 1',
          dolg_job_fail2: '«Долга» · 2',
          fail_rg6_task: 'на РГ-6',
          fblockpost_job_failed: 'на блокпосту',
          lukash_job_fail: 'Лукаша',
          max_job_failed: 'Макса',
          miser_task_failed: 'Скряги',
          sniper_task_fail: 'со снайпером',
        }).map(([key, title]) => [key, 'Провал задания ' + title]),
      ),
    },
    task_manager: {
      task_complete: 'Выполнение циклического задания',
      task_fail: 'Провал циклического задания',
    },
  }
  const actions = new Set([
    'agroprom_tasks.agr_trader_documents',
    'agroprom_tasks.ghost_tips',
    'mil_tasks.switch_mutants_online',
    'mil_tasks.set_cook_mapspot',
    'yantar_tasks.yantar_vasilyev_spam',
    'yantar_tasks.yan_labx16_mapspot',
  ])
  // Escape punctuation without allowing the section name to become Lua syntax.
  function itemKey(action, count, item) {
    if (!/^[\w.-]+$/.test(item) || !Number.isInteger(count) || count < 1 || count > 999)
      throw Error('Проверьте предмет и количество')
    const suffix = item.replace(/_/g, '_u').replace(/-/g, '_h').replace(/\./g, '_d')
    return module + '.' + (action ? 'give_' : 'count_') + count + '_' + suffix
  }
  function parse(key) {
    const m = /^compass_quests\.(has|count|give)_([1-9]\d{0,2})_([a-zA-Z0-9_]+)$/.exec(key)
    if (m) {
      const item = m[3].replace(/_([uhd])/g, (_, code) => ({ u: '_', h: '-', d: '.' })[code])
      if (
        itemKey(m[1] === 'give', +m[2], item) === key.replace('compass_quests.has_', 'compass_quests.count_')
      )
        return { action: m[1] === 'give', count: Number(m[2]), item }
    }
  }
  function generate(key) {
    const spec = parse(key)
    if (!spec) throw Error('Некорректная функция предмета')
    const { action, count, item } = spec
    return [
      'function ' + key.split('.')[1] + '(task_id, objective)',
      '    local actor = db.actor',
      '    if not actor then return false end',
      ...(action
        ? [
            '    for i = 1, ' + count + ' do',
            '        alife():create("' +
              item +
              '", actor:position(), actor:level_vertex_id(), actor:game_vertex_id(), actor:id())',
            '    end',
            '    return true',
          ]
        : [
            '    local n = 0',
            key.startsWith('compass_quests.has_')
              ? '    actor:inventory_for_each(function(obj)'
              : '    actor:iterate_inventory(function(_,obj)',
            '        if obj:section() == "' + item + '" then n = n + 1 end',
            key.startsWith('compass_quests.has_') ? '    end)' : '    end, actor)',
            '    return n >= ' + count,
          ]),
      'end',
      '',
    ].join('\r\n')
  }
  async function plan(root, task, blocks = new Map()) {
    const keys = new Set(
      [...task.querySelectorAll('*')]
        .filter((n) => /^function_(call_)?(complete|fail)$/.test(n.tagName))
        .map((n) => n.textContent.trim())
        .filter(parse),
    )
    for (const key of blocks.keys()) keys.add(key)
    if (!keys.size) return
    const dir = await child(root, 'scripts', true).catch((e) => {
      if (e.name !== 'NotFoundError') throw e
      return root.getDirectoryHandle('scripts', { create: true })
    })
    let handle,
      bytes = new Uint8Array(),
      text = header
    try {
      handle = await child(dir, file)
      bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer())
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      check(text.startsWith(header), 'Файл ' + file + ' уже используется другим скриптом.')
    } catch (e) {
      if (e.name !== 'NotFoundError') throw e
    }
    let added = ''
    for (const key of keys) {
      const block = blocks.has(key) ? blocks.get(key).replace(/\r?\n/g, '\r\n') + '\r\n' : generate(key)
      if (text.replace(/\r?\n/g, '\r\n').includes(block)) continue
      check(!text.includes('function ' + key.split('.')[1] + '('), 'Функция изменена вручную · ' + key)
      added += '\r\n' + block
    }
    if (!added) return
    const created = !handle
    if (created) handle = await dir.getFileHandle(file, { create: true })
    return {
      p: 'scripts/' + file,
      handle,
      before: { bytes },
      next: { bytes: new TextEncoder().encode(text + added) },
      created,
      dir,
    }
  }
  function library(tasks, files) {
    const result = [new Map(), new Map()]
    for (const [p, records] of tasks) {
      const doc = files.get(p)
      for (const { node } of records)
        for (const obj of node.children.filter((c) => c.name === 'objective'))
          for (const field of obj.children) {
            const tag = /^function_(call_)?(complete|fail)$/.exec(field.name)
            if (!tag) continue
            const key = doc.text.slice(field.body, field.close).trim()
            if (/^[\w.]+$/.test(key) && !parse(key)) result[Number(!!tag[1])].set(key, sectionLabel(p))
          }
    }
    return result
  }
  async function discover(src, result) {
    await src.pool(Object.keys(names), async (ns) => {
      try {
        const script = decodeConfig(await src.read('scripts/' + ns + '.script')).replace(
          /--\[\[[\s\S]*?\]\]|--[^\n]*/g,
          '',
        )
        for (const match of script.matchAll(/^\s*function\s+(\w+)\s*\(/gm)) {
          const key = ns + '.' + match[1]
          if (!Object.hasOwn(names[ns], match[1])) continue
          const group = result[Number(actions.has(key))]
          if (!group.has(key))
            group.set(
              key,
              sectionLabel(
                { mil: 'military', bar_rostok: 'bar', task_manager: 'game_tasks_by_vendor' }[
                  ns.replace(/_tasks$/, '')
                ] || ns.replace(/_tasks$/, ''),
              ),
            )
        }
      } catch {}
    })
  }
  function title(src, key) {
    const spec = parse(key)
    if (spec)
      return (
        (spec.action ? 'Выдать' : 'В инвентаре не менее') +
        ' ' +
        spec.count +
        ' × ' +
        itemInfo(src, spec.item).title
      )
    const [ns, fn] = key.split('.')
    return Object.hasOwn(names, ns) && Object.hasOwn(names[ns], fn) ? names[ns][fn] : key
  }
  function itemInfo(src, cls) {
    const meta = metadata({ cls, fields: new Map() }, null, src.cat)
    return {
      cls,
      title: meta.title || cls,
      sprite: meta.sprite,
      category: inventoryCategories.find(([, re]) => re.test(cls))[0],
    }
  }
  function items(src) {
    const rows = []
    for (const cls of src.cat.sections.keys()) {
      if (
        !/^[\w.-]+$/.test(cls) ||
        /_(base|hud|immunities|bones|protection|animation|animations|sounds|params|particles)(_|$)/.test(cls)
      )
        continue
      const cfg = settingsFor(src.cat, cls)
      if (!cfg.inv_name && !cfg.inv_name_short && cfg.inv_grid_x == null) continue
      if (!['item', 'weapon', 'shotgun', 'ammo', 'outfit'].includes(inferKind(cls, cfg))) continue
      rows.push(itemInfo(src, cls))
    }
    return rows.sort((a, b) => a.title.localeCompare(b.title, 'ru'))
  }
  return { library, discover, itemKey, parse, generate, plan, title, items }
})()
