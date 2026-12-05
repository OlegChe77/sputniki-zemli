// Два языка интерфейса: словарь ru/en, T(ключ, параметры), разметка — атрибуты data-i18n*.
// Язык — localStorage 'sat.lang'; первый запуск — по языку системы (ru* → русский, иначе английский).
// Подключается обычным скриптом в <head>: title и lang ставятся сразу, разметка — I18N.apply() сразу после неё.
(function () {
  'use strict';
  const D = {
    ru: {
      'app.name': 'Спутники Земли',
      'app.title': 'Спутники Земли — трекер в реальном времени',
      'lang.t': 'Язык интерфейса: русский / English',
      'load.earth': 'Загрузка Земли…',
      'load.earthNasa': 'Загрузка Земли (NASA Blue Marble)…',
      'load.data': 'Загрузка орбитальных данных CelesTrak…',
      'load.noData': 'Нет данных: CelesTrak недоступен и кэша нет.',
      'load.retry': ' Повтор через 2 минуты…',
      'load.noGL': 'Не удалось включить 3D-графику (WebGL). Обновите драйвер видеокарты или включите аппаратное ускорение в настройках системы/браузера и перезапустите программу.',
      'load.glLost': 'Видеокарта сбросила 3D-графику — перезапускаю вид…',
      'net.timeout': 'нет ответа за {s} с',

      'search.sub': '— реальные данные CelesTrak',
      'search.ph': 'Объект или место: МКС, 25544, Москва, Япония, 55.75 37.62',
      'search.none': 'Ничего не найдено',
      'search.range': 'Координаты вне диапазона: широта −90…90, долгота −180…180',
      'search.places': 'Места',
      'search.objs': 'Объекты на орбите',
      'kind.country': 'страна',
      'kind.xy': 'координаты',
      'quick.iss': 'МКС', 'quick.css': 'Тяньгун', 'quick.hst': 'Хаббл', 'quick.glo': 'ГЛОНАСС', 'quick.stl': 'Starlink',

      'card.close': 'Снять выбор',
      'card.city': 'Ближайший город:',
      'card.city.t': 'Отметить это место',
      'card.farCity': ' (вдали от городов)',
      'card.follow': 'Следить', 'card.following': 'Слежу ✓',
      'card.more': 'Подробнее ↗', 'card.eyes': 'В NASA Eyes ↗',
      'card.model': 'Модель', 'card.modelOn': 'Модель ✓',
      'card.model.t': 'Простая 3D-модель объекта в настоящем масштабе, развёрнута по направлению движения',
      'card.fly': 'Лететь вместе', 'card.flyOn': 'Лечу рядом ✓',
      'card.fly.t': 'Камера летит по орбите рядом с объектом и смотрит на него и на Землю под ним',
      'card.passTo': 'Следующие пролёты над: {p}', 'card.passAny': 'Следующие пролёты над…',
      'card.passHint': 'Введите город, страну или координаты — покажу, когда объект пролетит над этим местом',
      'dl.status': 'Статус', 'dl.noSol': 'нет решения — объект, вероятно, сошёл с орбиты',
      'dl.tleOld': 'элементы устарели — положение неточно',
      'dl.alt': 'Высота', 'dl.speed': 'Скорость', 'dl.over': 'Над точкой', 'dl.pa': 'Перигей / апогей',
      'dl.inc': 'Наклонение', 'dl.per': 'Период', 'dl.tle': 'Данные (TLE)',
      'ago': '{t} назад',

      'u.m': 'м', 'u.km': 'км', 'u.kms': 'км/с', 'u.kmh': 'км/ч', 'u.s': 'с', 'u.min': 'мин', 'u.h': 'ч', 'u.d': 'сут',
      'u.au': 'а. е.', 'u.mkm': 'млн км',
      'll.n': 'с. ш.', 'll.s': 'ю. ш.', 'll.e': 'в. д.', 'll.w': 'з. д.',
      'map.n': 'с.ш.', 'map.s': 'ю.ш.', 'map.e': 'в.д.', 'map.w': 'з.д.',
      'az': ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'],

      'kind.iss': 'МКС', 'kind.css': 'Тяньгун', 'kind.hst': 'телескоп Хаббл', 'kind.starlink': 'Starlink', 'kind.glonass': 'ГЛОНАСС',
      'kind.gnss': 'навигационный спутник', 'kind.geo': 'геостационарный спутник', 'kind.stage': 'ступень ракеты',
      'kind.debris': 'обломок (форма условная)', 'kind.eo': 'спутник съёмки Земли', 'kind.small': 'спутник (типовая модель)',
      'hud.exit': 'Выйти', 'hud.exit.t': 'Вернуться к виду на Землю (Esc)',
      'hud.alt': '{h} км над Землёй',
      'hud.fly': '<b>Летим рядом с {n}</b> · {h} · до объекта {d}<br><span class="dim">колесо — ближе/дальше · мышь — ракурс · клик по точке — лететь с другим · Esc — выйти</span>',
      'hud.model': '<b>Модель: {n}</b> · {k}, ≈ {s} м · до неё {d}<br><span class="dim">в настоящем масштабе · колесо — ближе/дальше · мышь — вращать · Esc — выйти</span>',

      'place.close': 'Убрать место',
      'place.now': 'Сейчас над горизонтом:',
      'place.el.t': 'Минимальный угол над горизонтом',
      'place.from': 'от {d}°',
      'place.passes': 'Следующие пролёты',
      'place.localTime': 'время вашего компьютера',
      'place.star': '— объект освещён Солнцем, а у вас сумерки или ночь: можно увидеть глазом (если объект крупный).',
      'place.country': 'страна · столица {c}',
      'place.near': 'рядом: {c}, {k} — {d} км',
      'vis.more': '…и ещё {n}. Сверху — самые высокие над горизонтом.',
      'vis.none': 'Сейчас над этим местом нет объектов выше выбранного угла.',
      'pass.calc': 'считаю…',
      'pass.always': 'Всё время над горизонтом (геостационарная орбита).',
      'pass.start': 'Начало', 'pass.dur': 'Длительность', 'pass.max': 'Макс.',
      'pass.tmax': 'Наивысшая точка в {t}',
      'pass.nowUntil': 'сейчас, до {t}',
      'pass.none': 'Нет пролётов в ближайшие 2–3 суток (орбита не проходит над этим местом).',
      'pass.more': 'показать ещё {n}',
      'pass.sel': 'выбран',
      'dur.s': '{s} с', 'dur.ms': '{m} мин {s} с',

      'top.deep': 'Луна и NASA', 'top.deep.t': 'Луна и межпланетные миссии NASA (данные JPL Horizons)',
      'top.st.t': 'Полный каталог Space-Track.org',
      'top.contacts': 'Контакты', 'top.contacts.t': 'Telegram-канал автора',
      'top.help': 'Помощь проекту',

      'upd.avail': 'Доступна версия', 'upd.go': 'Обновить и перезапустить', 'upd.later': 'Позже',
      'upd.dl': 'Скачиваю…', 'upd.dlp': 'Скачиваю… {p}%', 'upd.err': 'Ошибка — повторить',
      'upd.noWrite': 'Нет прав на запись в папку программы ({dir}). Похоже, она в Program Files: перенесите папку Orbivia в свою, например D:\\Orbivia или «Документы», запустите Orbivia.exe оттуда и обновите снова. Данные и настройки не потеряются.',
      'upd.fail': 'Не удалось обновить: {e}. Можно скачать ZIP новой версии вручную и распаковать поверх (не в Program Files).',

      'time.pause.t': 'Пауза', 'time.now': 'Сейчас',
      'time.live': '● В РЕАЛЬНОМ ВРЕМЕНИ', 'time.sim': '▶ Симуляция ×{s}', 'time.paused': '⏸ Пауза',
      'map.show': 'Карта ▲', 'map.hide': 'Карта ▼',
      'map.tip': '{lat}°, {lon}° — клик: отметить место · колесо: масштаб',

      'f.show': 'Показать:', 'f.all': 'Все',
      'f.size': 'Размер точек', 'f.size.t': 'Насколько крупнее рисовать точки (при любом приближении, вдали — сильнее; 0 — исходный размер). Силуэты вблизи не меняются',
      'f.orb': 'Все орбиты', 'f.orb.t': 'Линии орбит всех объектов, которые сейчас показаны (с учётом фильтров)',
      'f.nm': 'Названия вблизи', 'f.nm.t': 'Подписывать объекты, которые на экране уже не сливаются с соседними (при приближении их становится больше)',
      'cat.act': 'Действующие', 'cat.act.t': 'Группа CelesTrak «active» (без объектов, добавленных только из Space-Track)',
      'cat.deb': 'Мусор', 'cat.deb.t': 'Обломки и отработавшие ступени ракет',
      'cat.stl': 'Starlink', 'cat.stl.t': 'Группировка Starlink (по имени)',
      'cat.mil': 'Военные', 'cat.mil.t': 'Группа CelesTrak «military»',
      'cat.sci': 'Научные', 'cat.sci.t': 'Группа CelesTrak «science»',
      'cat.com': 'Связь', 'cat.com.t': 'Intelsat, SES, Iridium, OneWeb, Globalstar, Orbcomm и др. (без Starlink)',
      'type.0': 'Спутники (низкая орбита)', 'type.1': 'Полярные / съёмка Земли', 'type.2': 'Навигация (GPS, ГЛОНАСС)',
      'type.3': 'Геостационар', 'type.4': 'Мусор', 'type.5': 'Ступени ракет', 'type.6': 'Станции (МКС, Тяньгун)',

      'status.loading': 'Загрузка…', 'status.updating': 'Обновление…',
      'status.st': 'Space-Track: <b>{u}</b>', 'status.stAdded': ' · сверх CelesTrak: +{n}', 'status.cached': '(из кэша)', 'status.err': '· ошибка',
      'status.ct': 'Объектов CelesTrak: <b>{n}</b><br>данные обновлены {t} назад',
      'status.ctFail': 'Объектов CelesTrak: <b>{n}</b><br><span style="color:#ffcf5a">CelesTrak не отвечает, данные из кэша ({t})</span>',
      'status.partCached': '(часть из кэша)',
      'status.snap': 'Объектов CelesTrak: <b>{n}</b><br><span style="color:#ffcf5a">встроенный набор данных ({t}), свежие ждут сети</span>',
      'status.mirror': ' · через зеркало',
      'status.missing.t': 'Не загружено: {g}',
      'status.missing': 'CelesTrak недоступен, кэша нет: {w} — повтор раз в 10 мин',
      'status.mAct': 'действующих спутников', 'status.mActDeb': 'действующих спутников и части мусора', 'status.mDeb': 'части мусора',
      'status.reload': 'Обновить', 'status.reload.t': 'CelesTrak разрешает обновление раз в 2 часа',
      'status.cities': 'Города:', 'status.earth': 'Земля:', 'status.close': 'вблизи —', 'status.lights': 'огни', 'status.relief': 'рельеф',

      'st.h': 'Space-Track.org — полный каталог',
      'st.p': 'Около 30 тысяч объектов: весь мусор и ступени ракет, которых нет у CelesTrak. Нужна бесплатная учётная запись Space-Track: <a href="https://www.space-track.org/auth/createAccount" target="_blank" rel="noopener">зарегистрироваться ↗</a>. Без входа используется каталог CelesTrak.',
      'st.web': 'В браузерной версии это недоступно: Space-Track не разрешает запросы из браузера. Войти можно в настольной версии программы.',
      'st.user': 'Логин (e-mail учётной записи)', 'st.pass': 'Пароль', 'st.rem': 'Запомнить на этом компьютере',
      'st.note': 'Пароль хранится только у вас, зашифрованно (защита Windows), и отправляется только на space-track.org. Каталог запрашивается не чаще раза в час, между запусками он лежит в кэше.',
      'st.go': 'Войти', 'st.again': 'Войти заново', 'st.out': 'Выйти и забыть данные',
      'st.connected': 'Подключено: {u}', 'st.inCat': ' · объектов в каталоге: {n}, новых для CelesTrak: {a}',
      'st.saved': ' · вход сохранён на этом компьютере', 'st.notSaved': ' · вход не сохранён (до закрытия программы)',
      'st.noCrypt': 'Шифрование Windows недоступно: вход нельзя сохранить, он будет жить до закрытия программы.',
      'st.checking': 'Проверяю вход…', 'st.accepted': 'Вход принят. Загружаю каталог (до 3 минут)…',
      'st.noCat': 'Вход принят, но каталог не загружен: {e}',
      'st.done': 'Готово. Объектов Space-Track: {n}, новых для CelesTrak: {a}. Всего на экране: {t}.',
      'st.forgot': 'Вход и сохранённые данные удалены. Возвращаю каталог CelesTrak…', 'st.left': 'Вы вышли из Space-Track.',
      'st.e.net': 'Нет связи со Space-Track: {a}', 'st.e.badLogin': 'Space-Track не принял логин или пароль.',
      'st.e.denied': 'Space-Track отказал в доступе (HTTP {a}).', 'st.e.rate': 'Space-Track просит не спешить (слишком много запросов).',
      'st.e.http': 'Space-Track вернул ошибку HTTP {a}.', 'st.e.format': 'Неожиданный ответ Space-Track: {a}',
      'st.e.empty': 'Введите логин и пароль.', 'st.e.long': 'Слишком длинные логин или пароль.',
      'st.e.noLogin': 'Сначала войдите в Space-Track.', 'st.e.hour': 'Каталог запрашивали меньше часа назад.',

      'dp.h': 'Луна и миссии NASA',
      'dp.p': 'Положения берутся из <b>JPL Horizons</b> — открытой службы эфемерид NASA/JPL (та же основа, что у NASA Eyes). Лёгкие аппараты видны в 3D: близкие — на своём месте, дальние — по направлению на небе.',
      'dp.web': 'Луна считается по запасной формуле (точность около 0,3°). Миссии доступны в настольной версии: сервер JPL не разрешает запросы из браузера.',
      'dp.ref': 'Обновить данные',
      'dp.desk': 'в настольной версии', 'dp.err': 'ошибка', 'dp.loading': 'загрузка…', 'dp.outside': 'нет данных на это время',
      'dp.avail': 'Доступно {n} из {t}.', 'dp.failed': ' Не удалось: {l} — {e}', 'dp.busy': ' Загружаю…',
      'dd.r': 'От Земли', 'dd.re': ' ({n} радиуса Земли)', 'dd.light': 'Свет идёт', 'dd.speed': 'Скорость (отн. Земли)',
      'dd.dir': 'Направление', 'dd.radec': 'прям. восх. {ra}, скл. {dec}°', 'dd.ra': '{h} ч {m} м',
      'dd.shown': 'Показано', 'dd.far': 'по направлению на небе (слишком далеко для масштаба)', 'dd.near': 'на своём месте в масштабе',
      'dd.data': 'Данные', 'dd.approx': 'запасная формула (точность ≈ 0,3°); точные — в настольной версии', 'dd.table': 'JPL Horizons, таблица от {t} UTC',
      'dd.extrap': 'вне таблицы JPL Horizons (от {t} UTC) — продолжение по прямой, неточно', 'dd.outside': 'вне таблицы JPL Horizons — на это время положение неизвестно (вернитесь к «Сейчас»)',
      'dd.about': 'О нём',
    },
    en: {
      'app.name': 'Orbivia',
      'app.title': 'Orbivia — real-time satellite tracker',
      'lang.t': 'Interface language: русский / English',
      'load.earth': 'Loading the Earth…',
      'load.earthNasa': 'Loading the Earth (NASA Blue Marble)…',
      'load.data': 'Loading CelesTrak orbital data…',
      'load.noData': 'No data: CelesTrak is unavailable and there is no cache.',
      'load.retry': ' Retrying in 2 minutes…',
      'load.noGL': 'Could not start 3D graphics (WebGL). Update your graphics driver or turn on hardware acceleration in the system/browser settings, then restart the program.',
      'load.glLost': 'The graphics card reset 3D graphics — restarting the view…',
      'net.timeout': 'no response in {s} s',

      'search.sub': '— live CelesTrak data',
      'search.ph': 'Object or place: ISS, 25544, London, Japan',
      'search.none': 'Nothing found',
      'search.range': 'Coordinates out of range: latitude −90…90, longitude −180…180',
      'search.places': 'Places',
      'search.objs': 'Objects in orbit',
      'kind.country': 'country',
      'kind.xy': 'coordinates',
      'quick.iss': 'ISS', 'quick.css': 'Tiangong', 'quick.hst': 'Hubble', 'quick.glo': 'GLONASS', 'quick.stl': 'Starlink',

      'card.close': 'Clear selection',
      'card.city': 'Nearest city:',
      'card.city.t': 'Mark this place',
      'card.farCity': ' (far from cities)',
      'card.follow': 'Follow', 'card.following': 'Following ✓',
      'card.more': 'Details ↗', 'card.eyes': 'In NASA Eyes ↗',
      'card.model': 'Model', 'card.modelOn': 'Model ✓',
      'card.model.t': 'A simple 3D model of the object at true scale, oriented along its motion',
      'card.fly': 'Fly alongside', 'card.flyOn': 'Flying alongside ✓',
      'card.fly.t': 'The camera flies along the orbit next to the object, looking at it and the Earth below',
      'card.passTo': 'Next passes over: {p}', 'card.passAny': 'Next passes over…',
      'card.passHint': 'Enter a city, country or coordinates — I will show when the object passes over that place',
      'dl.status': 'Status', 'dl.noSol': 'no solution — the object has probably decayed',
      'dl.tleOld': 'elements are outdated — the position is inaccurate',
      'dl.alt': 'Altitude', 'dl.speed': 'Speed', 'dl.over': 'Ground point', 'dl.pa': 'Perigee / apogee',
      'dl.inc': 'Inclination', 'dl.per': 'Period', 'dl.tle': 'Data (TLE)',
      'ago': '{t} ago',

      'u.m': 'm', 'u.km': 'km', 'u.kms': 'km/s', 'u.kmh': 'km/h', 'u.s': 's', 'u.min': 'min', 'u.h': 'h', 'u.d': 'd',
      'u.au': 'AU', 'u.mkm': 'million km',
      'll.n': 'N', 'll.s': 'S', 'll.e': 'E', 'll.w': 'W',
      'map.n': 'N', 'map.s': 'S', 'map.e': 'E', 'map.w': 'W',
      'az': ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],

      'kind.iss': 'ISS', 'kind.css': 'Tiangong', 'kind.hst': 'Hubble telescope', 'kind.starlink': 'Starlink', 'kind.glonass': 'GLONASS',
      'kind.gnss': 'navigation satellite', 'kind.geo': 'geostationary satellite', 'kind.stage': 'rocket stage',
      'kind.debris': 'debris (shape is arbitrary)', 'kind.eo': 'Earth observation satellite', 'kind.small': 'satellite (generic model)',
      'hud.exit': 'Exit', 'hud.exit.t': 'Back to the Earth view (Esc)',
      'hud.alt': '{h} km above the Earth',
      'hud.fly': '<b>Flying alongside {n}</b> · {h} · {d} to the object<br><span class="dim">wheel — closer/farther · mouse — view angle · click a point — fly with another · Esc — exit</span>',
      'hud.model': '<b>Model: {n}</b> · {k}, ≈ {s} m · {d} away<br><span class="dim">true scale · wheel — closer/farther · mouse — rotate · Esc — exit</span>',

      'place.close': 'Remove place',
      'place.now': 'Above the horizon now:',
      'place.el.t': 'Minimum elevation above the horizon',
      'place.from': 'from {d}°',
      'place.passes': 'Next passes',
      'place.localTime': 'your computer’s time',
      'place.star': '— the object is sunlit while it is twilight or night for you: you may see it with the naked eye (if it is large).',
      'place.country': 'country · capital {c}',
      'place.near': 'near {c}, {k} — {d} km',
      'vis.more': '…and {n} more. The highest above the horizon are on top.',
      'vis.none': 'No objects above this place higher than the chosen angle right now.',
      'pass.calc': 'calculating…',
      'pass.always': 'Always above the horizon (geostationary orbit).',
      'pass.start': 'Start', 'pass.dur': 'Duration', 'pass.max': 'Max',
      'pass.tmax': 'Highest point at {t}',
      'pass.nowUntil': 'now, until {t}',
      'pass.none': 'No passes in the next 2–3 days (the orbit does not pass over this place).',
      'pass.more': 'show {n} more',
      'pass.sel': 'selected',
      'dur.s': '{s} s', 'dur.ms': '{m} min {s} s',

      'top.deep': 'Moon & NASA', 'top.deep.t': 'The Moon and NASA interplanetary missions (JPL Horizons data)',
      'top.st.t': 'Full Space-Track.org catalog',
      'top.contacts': 'Contacts', 'top.contacts.t': 'Author’s Telegram channel',
      'top.help': 'Support the project',

      'upd.avail': 'New version', 'upd.go': 'Update and restart', 'upd.later': 'Later',
      'upd.dl': 'Downloading…', 'upd.dlp': 'Downloading… {p}%', 'upd.err': 'Error — retry',
      'upd.noWrite': 'No permission to write to the program folder ({dir}). It is probably in Program Files: move the Orbivia folder somewhere of your own, e.g. D:\\Orbivia or Documents, run Orbivia.exe from there and update again. Your data and settings are kept.',
      'upd.fail': 'Update failed: {e}. You can download the new version ZIP manually and unpack it over the old one (not into Program Files).',

      'time.pause.t': 'Pause', 'time.now': 'Now',
      'time.live': '● LIVE', 'time.sim': '▶ Simulation ×{s}', 'time.paused': '⏸ Paused',
      'map.show': 'Map ▲', 'map.hide': 'Map ▼',
      'map.tip': '{lat}°, {lon}° — click: mark place · wheel: zoom',

      'f.show': 'Show:', 'f.all': 'All',
      'f.size': 'Point size', 'f.size.t': 'How much larger to draw the points (at any zoom, more when far away; 0 — original size). Close-up silhouettes do not change',
      'f.orb': 'All orbits', 'f.orb.t': 'Orbit lines of all objects shown now (filters applied)',
      'f.nm': 'Names up close', 'f.nm.t': 'Label objects that no longer merge with their neighbours on screen (more appear as you zoom in)',
      'cat.act': 'Active', 'cat.act.t': 'CelesTrak “active” group (without objects added only from Space-Track)',
      'cat.deb': 'Debris', 'cat.deb.t': 'Fragments and spent rocket stages',
      'cat.stl': 'Starlink', 'cat.stl.t': 'Starlink constellation (by name)',
      'cat.mil': 'Military', 'cat.mil.t': 'CelesTrak “military” group',
      'cat.sci': 'Science', 'cat.sci.t': 'CelesTrak “science” group',
      'cat.com': 'Comms', 'cat.com.t': 'Intelsat, SES, Iridium, OneWeb, Globalstar, Orbcomm and others (without Starlink)',
      'type.0': 'Satellites (low orbit)', 'type.1': 'Polar / Earth observation', 'type.2': 'Navigation (GPS, GLONASS)',
      'type.3': 'Geostationary', 'type.4': 'Debris', 'type.5': 'Rocket stages', 'type.6': 'Stations (ISS, Tiangong)',

      'status.loading': 'Loading…', 'status.updating': 'Updating…',
      'status.st': 'Space-Track: <b>{u}</b>', 'status.stAdded': ' · +{n} objects beyond CelesTrak', 'status.cached': '(cached)', 'status.err': '· error',
      'status.ct': 'CelesTrak data: <b>{n}</b> objects<br>updated {t} ago',
      'status.ctFail': 'CelesTrak data: <b>{n}</b> objects<br><span style="color:#ffcf5a">CelesTrak is not responding, cached data ({t} old)</span>',
      'status.partCached': '(partly cached)',
      'status.snap': 'CelesTrak data: <b>{n}</b> objects<br><span style="color:#ffcf5a">built-in data set ({t} old), waiting for network</span>',
      'status.mirror': ' · via mirror',
      'status.missing.t': 'Not loaded: {g}',
      'status.missing': 'CelesTrak unavailable, no cache: {w} — retrying every 10 min',
      'status.mAct': 'active satellites', 'status.mActDeb': 'active satellites and some debris', 'status.mDeb': 'some debris',
      'status.reload': 'Refresh', 'status.reload.t': 'CelesTrak allows refreshing once every 2 hours',
      'status.cities': 'Cities:', 'status.earth': 'Earth:', 'status.close': 'close up —', 'status.lights': 'lights', 'status.relief': 'terrain',

      'st.h': 'Space-Track.org — full catalog',
      'st.p': 'About 30 thousand objects: all the debris and rocket stages that CelesTrak does not have. A free Space-Track account is required: <a href="https://www.space-track.org/auth/createAccount" target="_blank" rel="noopener">sign up ↗</a>. Without signing in, the CelesTrak catalog is used.',
      'st.web': 'Not available in the browser version: Space-Track does not allow requests from a browser. You can sign in from the desktop app.',
      'st.user': 'Login (account e-mail)', 'st.pass': 'Password', 'st.rem': 'Remember on this computer',
      'st.note': 'The password is stored only on your computer, encrypted (Windows protection), and is sent only to space-track.org. The catalog is requested at most once an hour and is cached between launches.',
      'st.go': 'Sign in', 'st.again': 'Sign in again', 'st.out': 'Sign out and forget',
      'st.connected': 'Connected: {u}', 'st.inCat': ' · {n} objects in the catalog, {a} new to CelesTrak',
      'st.saved': ' · sign-in saved on this computer', 'st.notSaved': ' · sign-in not saved (until the program closes)',
      'st.noCrypt': 'Windows encryption is unavailable: the sign-in cannot be saved and lasts until the program closes.',
      'st.checking': 'Checking sign-in…', 'st.accepted': 'Signed in. Loading the catalog (up to 3 minutes)…',
      'st.noCat': 'Signed in, but the catalog was not loaded: {e}',
      'st.done': 'Done: {n} Space-Track objects, {a} new to CelesTrak. {t} on screen in total.',
      'st.forgot': 'Sign-in and saved data removed. Restoring the CelesTrak catalog…', 'st.left': 'You have signed out of Space-Track.',
      'st.e.net': 'Cannot reach Space-Track: {a}', 'st.e.badLogin': 'Space-Track did not accept the login or password.',
      'st.e.denied': 'Space-Track denied access (HTTP {a}).', 'st.e.rate': 'Space-Track asks to slow down (too many requests).',
      'st.e.http': 'Space-Track returned HTTP error {a}.', 'st.e.format': 'Unexpected Space-Track response: {a}',
      'st.e.empty': 'Enter your login and password.', 'st.e.long': 'Login or password is too long.',
      'st.e.noLogin': 'Sign in to Space-Track first.', 'st.e.hour': 'The catalog was requested less than an hour ago.',

      'dp.h': 'The Moon and NASA missions',
      'dp.p': 'Positions come from <b>JPL Horizons</b>, the open NASA/JPL ephemeris service (the same source as NASA Eyes). Spacecraft are shown in 3D: nearby ones at their true place, distant ones by their direction in the sky.',
      'dp.web': 'The Moon is computed with a fallback formula (accuracy about 0.3°). Missions are available in the desktop app: the JPL server does not allow requests from a browser.',
      'dp.ref': 'Refresh data',
      'dp.desk': 'in the desktop app', 'dp.err': 'error', 'dp.loading': 'loading…', 'dp.outside': 'no data for this time',
      'dp.avail': '{n} of {t} available.', 'dp.failed': ' Failed: {l} — {e}', 'dp.busy': ' Loading…',
      'dd.r': 'From Earth', 'dd.re': ' ({n} Earth radii)', 'dd.light': 'Light time', 'dd.speed': 'Speed (rel. to Earth)',
      'dd.dir': 'Direction', 'dd.radec': 'RA {ra}, Dec {dec}°', 'dd.ra': '{h}h {m}m',
      'dd.shown': 'Shown', 'dd.far': 'by direction in the sky (too far for the scale)', 'dd.near': 'at its true place, to scale',
      'dd.data': 'Data', 'dd.approx': 'fallback formula (accuracy ≈ 0.3°); precise data in the desktop app', 'dd.table': 'JPL Horizons, table from {t} UTC',
      'dd.extrap': 'outside the JPL Horizons table (from {t} UTC) — straight-line extrapolation, inaccurate', 'dd.outside': 'outside the JPL Horizons table — position unknown for this time (go back to “Now”)',
      'dd.about': 'About',
    },
  };

  const LANGS = ['ru', 'en'];
  const store = {
    get() { try { return localStorage.getItem('sat.lang'); } catch (_) { return null; } },
    set(v) { try { localStorage.setItem('sat.lang', v); } catch (_) { /* без localStorage — только до перезапуска */ } },
  };
  const sys = () => { const l = (navigator.languages && navigator.languages[0]) || navigator.language || ''; return /^ru\b/i.test(l) ? 'ru' : 'en'; };
  let lang = store.get();
  if (!LANGS.includes(lang)) lang = sys();

  function T(key, p) {
    let s = D[lang][key];
    if (s === undefined) s = D.ru[key];
    if (s === undefined) return key;
    if (p && typeof s === 'string') s = s.replace(/\{(\w+)\}/g, (m, n) => (p[n] !== undefined ? p[n] : m));
    return s;
  }

  // data-i18n-init — только начальный текст (дальше его меняет программа), при смене языка не трогается
  function apply(root, again) {
    const r = root || document;
    const each = (attr, fn) => r.querySelectorAll('[' + attr + ']').forEach((el) => {
      let p; const a = el.getAttribute('data-i18n-args');
      if (a) { try { p = JSON.parse(a); } catch (_) { /* без параметров */ } }
      fn(el, T(el.getAttribute(attr), p));
    });
    each('data-i18n', (el, s) => { el.textContent = s; });
    if (!again) each('data-i18n-init', (el, s) => { el.textContent = s; });
    each('data-i18n-html', (el, s) => { el.innerHTML = s; });
    each('data-i18n-title', (el, s) => { el.title = s; });
    each('data-i18n-ph', (el, s) => { el.placeholder = s; });
    document.documentElement.lang = lang;
    document.title = T('app.title');
    r.querySelectorAll('[data-lang]').forEach((el) => el.classList.toggle('on', el.getAttribute('data-lang') === lang));
  }

  function setLang(l) {
    if (!LANGS.includes(l) || l === lang) return;
    lang = l; store.set(l);
    apply(null, true);
    window.dispatchEvent(new CustomEvent('langchange', { detail: l }));
  }

  document.documentElement.lang = lang;
  document.title = T('app.title');
  window.T = T;
  window.I18N = {
    D, LANGS, T, apply, setLang,
    get lang() { return lang; },
    get locale() { return lang === 'ru' ? 'ru-RU' : 'en-US'; },
  };
})();
