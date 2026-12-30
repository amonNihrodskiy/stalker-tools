# COMPASS

[Открыть редактор](https://amonNihrodskiy.github.io/stalker-tools/) · [Данные ЧН и ЗП](https://github.com/amonNihrodskiy/stalker-tools/tree/gamedata) · [Сравнение форматов](docs/games.md)

Вкладки [ТЧ](https://amonNihrodskiy.github.io/stalker-tools/), [ЧН](https://amonNihrodskiy.github.io/stalker-tools/?game=cs) и [ЗП](https://amonNihrodskiy.github.io/stalker-tools/?game=cop) используют общие редакторы. ЧН и ЗП при первом запуске загружают исходные данные из GitHub. Сохранение меняет рабочую копию в браузере. Чтобы перенести изменения, выберите корневую папку игры в настройках и нажмите «Записать в игру». Для записи нужен Chrome или Edge на компьютере. Перед очисткой данных сайта перенесите правки в игру.

## Запуск

Из корня проекта запустите `python -m http.server 8000` и откройте [localhost](http://localhost:8000/). Для проверки кода используйте `node --test tests/*.test.cjs`. Дополнительная проверка на собственном спавне ТЧ запускается командой `node tests/test.cjs путь/к/all.spawn`.

## Структура

- `index.html` — общая точка входа.
- `js/` — редакторы, обработчики форматов и фоновые задачи.
- `css/` — стили интерфейса.
- `assets/images/`, `assets/fonts/` — изображения, портреты и шрифты.
- `vendor/` — сторонние библиотеки и лицензии.
- `tests/` — автоматические проверки.
- `docs/` — [логика объектов](docs/LOCAL-LOGIC.md), исследование форматов и прежние заметки.
