// Subgroups describe gameplay roles. Section names and model paths stay unchanged.
const flatCategories = new Set([1, 3, 4, 6, 7, 8, 11])
const communityLabels = new Map(
  Object.entries({
    stalker: 'Сталкеры',
    loner: 'Сталкеры',
    neutral: 'Сталкеры',
    trader: 'Торговцы',
    bandit: 'Бандиты',
    digger: 'Диггеры',
    diggers: 'Диггеры',
    killer: 'Наёмники',
    merc: 'Наёмники',
    mercenary: 'Наёмники',
    military: 'Военные',
    army: 'Военные',
    soldier: 'Военные',
    dolg: 'Долг',
    duty: 'Долг',
    freedom: 'Свобода',
    svoboda: 'Свобода',
    monolith: 'Монолит',
    monolit: 'Монолит',
    ecolog: 'Учёные',
    scientist: 'Учёные',
    zombied: 'Зомбированные',
    zombie: 'Зомбированные',
    actor: 'Главный герой',
    osoznanie: 'О-Сознание',
    greh: 'Грех',
    renegade: 'Ренегаты',
    csky: 'Чистое небо',
    clear_sky: 'Чистое небо',
  }),
)
function factionLabel(it, cat) {
  const code = it.meta.community?.trim().toLowerCase()
  if (code) {
    const translated =
      cat.strings.get('community_' + code) || cat.strings.get('st_' + code) || cat.strings.get(code)
    return (
      communityLabels.get(code) ||
      (/[а-яё]/i.test(translated || '') ? translated : /[а-яё]/i.test(code) ? code : 'Другие группировки')
    )
  }
  if (it.meta.factionSource) return 'Не определено'
  const role = [it.v.specific_character, it.v.character_profile, it.name, it.r.cls]
    .join('_')
    .toLowerCase()
    .split('_')
  if (it.r.cls === 'actor') return 'Главный герой'
  if (role.includes('trader') || role.includes('barman')) return 'Торговцы'
  if (role.includes('sakharov')) return 'Учёные'
  for (const id of role) if (id !== 'stalker' && communityLabels.has(id)) return communityLabels.get(id)
  return role.includes('stalker') ? 'Сталкеры' : 'Без группировки'
}
const cacheTypes = [
  [/rucksack|backpack|ryukzak/, 'Рюкзаки'],
  [/cross/, 'Кресты'],
  [/pipe|truba/, 'Трубы'],
  [/seif|safe/, 'Сейфы'],
  [/hatch|lyuk|luk_0/, 'Люки'],
  [/stump|trees_log|penek/, 'Пни и брёвна'],
  [/zaz|car_body/, 'Тайники в машинах'],
  [/instrument|briefcase|chemodan/, 'Дипломаты'],
  [/electric_box/, 'Электрощиты'],
  [/equipment_box/, 'Ящики'],
  [/box_metal|metal_box/, 'Кейсы'],
  [/box_wood|wood_box|box_1[a-c]|yashik/, 'Деревянные ящики'],
  [/box_lab/, 'Лабораторные ящики'],
  [/box/, 'Другие ящики'],
  [/case/, 'Дипломаты'],
]
const vehicleTypes = [
  [/helicopter|mi24|mi_24|heli_/, 'Вертолёт'],
  [/btr|apc/, 'БТР'],
  [/kamaz|zil_|ural_|truck/, 'Грузовик'],
  [/uaz|jeep|niva/, 'Внедорожник'],
  [/zaz|vaz|moskvich|volga|trabant/, 'Легковой автомобиль'],
  [/bus|ikarus/, 'Автобус'],
  [/tank/, 'Танк'],
]
const physicalTypes = [
  [/bochka|barrel/, 'Бочки'],
  [/explosive|bomb_|dinamit/, 'Взрывчатка'],
  [/balon_|kanistra|konteyner|vedro|banka_/, 'Баллоны и ёмкости'],
  [/cabinet|bookcase|tumba|stol_|stul_|krovat|taburet|locker/, 'Мебель'],
  [/door|vorota/, 'Двери и ворота'],
  [/butil|bottle|drink_|kitchen_|teapot|posuda/, 'Посуда и бутылки'],
  [/skelet|dead_body|trupik|trofey/, 'Останки и трофеи'],
  [
    /komp_|tv_|radio|priemnik|transiver|notebook|rupor|projector|generator|pribor|ventil|switcher|freezer/,
    'Техника и приборы',
  ],
  [/doski|poddon|wood_|zabor|wall_|shifer|truba/, 'Конструкции и стройматериалы'],
  [/sign_|plakat|kartina/, 'Знаки и плакаты'],
  [/wpn_|suit|equipments/, 'Снаряжение'],
]
const mutantTypes = [
  [/^psy_dog/, 'Пси-собака'],
  [/^pseudodog/, 'Псевдособака'],
  [/^dog/, 'Слепая собака'],
  [/^boar/, 'Кабан'],
  [/^flesh/, 'Плоть'],
  [/^crow/, 'Ворона'],
  [/^bloodsucker/, 'Кровосос'],
  [/^controller/, 'Контролёр'],
  [/^gigant|^giant/, 'Псевдогигант'],
  [/^poltergeist/, 'Полтергейст'],
  [/^snork/, 'Снорк'],
  [/^tushkano/, 'Тушкан'],
  [/^burer/, 'Бюрер'],
  [/^chimera/, 'Химера'],
  [/^zombie/, 'Зомби'],
  [/^cat/, 'Кот'],
  [/^rat/, 'Крыса'],
  [/^fracture|^izlom/, 'Излом'],
]
const weapons = [
  [/^grenade_/, 'Гранаты'],
  [/^wpn_addon/, 'Обвесы'],
  [/binoc/, 'Бинокли'],
  [/knife/, 'Ножи'],
  [/rg[-_]?6|rpg|grenade_launcher/, 'Гранатомёты'],
  [/svd|svu|vintorez|gauss|sniper|m82|vssk/, 'Снайперские винтовки'],
  [/bm16|toz_?34|winche|spas|protecta|saiga|shotgun/, 'Дробовики'],
  [/mp5|mp7|p90|bizon|ump|uzi/, 'Пистолеты-пулемёты'],
  [/^wpn_(pm|pb|fort|hpsa|walther|usp|colt|sig220|beretta|desert_eagle|glock|tt|pistol)/, 'Пистолеты'],
  [/^wpn_(pkm|pkp|rpk|m249)/, 'Пулемёты'],
  [/^wpn_(ak|abakan|lr300|groza|val|fn2000|g36|sig550|l85|m4|m16|famas|scar|an94)/, 'Автоматы'],
]
const supplies = [
  [/outfit|helmet|armor/, 'Броня'],
  [/medkit|bandage|antirad|drug_|medicine|antidot|stimpack/, 'Медицина'],
  [/vodka|drink|water|beer/, 'Напитки'],
  [/bread|kolbasa|conserva|food|sausage|tushenka/, 'Еда'],
  [/document|quest|decoder|flash|_key|_pda/, 'Квестовые предметы'],
  [/detector|device_|radio|torch/, 'Приборы'],
  [/^mutant_/, 'Части мутантов'],
]
function subgroup(it, cat) {
  const { kind, r, model, meta } = it
  const cls = r.cls.toLowerCase(),
    match = (rules, key, fallback = 'Прочее') => rules.find(([re]) => re.test(key))?.[1] || fallback
  if (kind === 0) return factionLabel(it, cat)
  if (kind === 2) return match(cacheTypes, model || cls, 'Другие тайники')
  if (kind === 9) return match(vehicleTypes, cls + ' ' + model, 'Другой транспорт')
  if (kind === 12) {
    if (
      /explosive/i.test(cls + ' ' + (it.name || '') + ' ' + (model || '')) ||
      meta.sign === 'barrel' ||
      meta.sign === 'cylinder'
    )
      return 'Взрывные объекты'
    return (
      {
        canister: 'Канистры',
        ladder: 'Лестницы',
        breakable: 'Разрушаемые объекты',
      }[meta.sign] || match(physicalTypes, cls + ' ' + model)
    )
  }
  if (kind === 13) return match(mutantTypes, cls.replace(/^m_/, ''), 'Другие мутанты')
  if (kind === 10 || kind === 14) {
    const cfg = settingsFor(cat, cls)
    const ids = [cls, ...(cat.sections.get(cls)?.parents || [])]
    for (const id of ids) {
      const label = match(kind === 10 ? weapons : supplies, id, '')
      if (label) return label
    }
    if (kind === 10) {
      const ammo = cfg.ammo_class || ''
      if (/^ammo_(12x|12_)/.test(ammo)) return 'Дробовики'
      if (/^ammo_(7\.62x54|gauss)/.test(ammo)) return 'Снайперские винтовки'
      if (/^ammo_(og-|vog-|m209)/.test(ammo)) return 'Гранатомёты'
      if (cfg.slot === '1') return 'Пистолеты'
      if (/^ammo_(5\.45|5\.56|7\.62x39)/.test(ammo)) return 'Автоматы'
    } else {
      if (cfg.immunities_sect && cfg.burn_protection) return 'Броня'
      if (+cfg.eat_health > 0 || +cfg.eat_wounds_heal > 0) return 'Медицина'
      if (+cfg.eat_satiety > 0) return 'Еда'
    }
    return 'Прочее'
  }
}
