# Настольная версия (Electron)

Оболочка вокруг `index.html`: локальный сервер на 127.0.0.1 + окно Electron + самообновление с GitHub.

## Сборка и запуск
- Один раз: `cd desktop; npm install`.
- Из исходников: `cd desktop; npm start` (обновление в этом режиме отключено).
- Релиз: `powershell -File desktop\build.ps1` (или `cd desktop; npm run build`). Результат:
  - `dist/Orbivia/` — готовая программа (`Orbivia.exe`, `resources/app` без asar);
  - `dist/Orbivia-<версия>.zip` — релизный ассет для GitHub.
- Перед упаковкой сборка обновляет встроенный набор TLE `vendor/tle/` (`desktop/tools/tle-snapshot.js`: CelesTrak → зеркало → самый свежий кэш программы в `%APPDATA%`). Набор старше 30 суток — предупреждение в выводе сборки.
- Версия берётся из файла `VERSION` в корне проекта. Перед сборкой поменять её, затем собрать и выложить релиз с тегом `v<версия>`, приложив ZIP.
- Что попадает в программу из корня: `index.html`, `VERSION`, `vendor/` (список `ROOT_ITEMS` в `desktop/build.js`; новые файлы в корне — дописать туда).
- Тесты: `cd desktop; npm test` (без сети).

## Структура ZIP
```
Orbivia/                         <- единственная верхняя папка (апдейтер её снимает)
  Orbivia.exe, *.dll, *.pak, locales/ ...   (Electron)
  resources/app/
    index.html, VERSION, vendor/        (сама программа)
    main.js, preload.js, updater.js, server.js, zip.js, spacetrack.js, nasa.js, horizons.js, package.json, icon.png
```
Имена в архиве — UTF-8. Апдейтер требует в архиве `resources/app/index.html`, `resources/app/VERSION`, `resources/app/main.js`; `VERSION` в архиве должна совпасть с тегом релиза.

## Установка у пользователя
- Распаковать ZIP в свою папку — `D:\Orbivia`, `C:\Users\<имя>\Orbivia`, «Документы», — **не в `Program Files`**: туда без прав администратора писать нельзя, и самообновление не сможет заменить файлы (программа покажет совет перенести папку). Данные лежат отдельно (`%APPDATA%\sputniki-zemli`), при переносе папки не теряются.
- **SmartScreen.** Exe не подписан сертификатом, поэтому при первом запуске Windows может показать «Система Windows защитила ваш компьютер». Нажать «Подробнее» → «Выполнить в любом случае» (один раз). Чтобы предупреждений было меньше: до распаковки — свойства ZIP → галка «Разблокировать» (или `Unblock-File` в PowerShell).
- Без видеокарты (виртуальная машина, удалённый рабочий стол, нет драйвера) WebGL работает на процессоре — SwiftShader, флаг `enable-unsafe-swiftshader` в `main.js` (Chromium берёт его, только если видеокарты нет). Медленнее, но Земля и объекты видны.

## TLE: запасные источники
CelesTrak бывает недоступен (блокировка, сбой). Порядок в `loadGroup` (index.html): кэш → CelesTrak → зеркало `raw.githubusercontent.com/OlegChe77/sputniki-zemli/tle/<группа>.txt` (без кэша — уже через 8 с молчания CelesTrak) → встроенный набор `vendor/tle/` (только если данных нет совсем; при старте без кэша — сразу, сеть догружает фоном). Зеркало обновляет GitHub Actions `.github/workflows/tle-mirror.yml` раз в 6 ч (ветка `tle`, одна версия без истории); заработает после публикации репозитория — первый раз запустить вручную: Actions → TLE mirror → Run workflow.

## Данные пользователя
Лежат вне папки программы, обновление их не трогает: `%APPDATA%\sputniki-zemli\` — IndexedDB-кэш (CelesTrak), `main.log` (журнал, там же порт), `port.txt` (порт прошлого запуска: origin должен быть постоянным, иначе кэш IndexedDB пропадёт), `update\` (рабочая папка обновления), `spacetrack.cred` (логин и пароль Space-Track, зашифрованы через Electron safeStorage/DPAPI; создаётся только по галке «Запомнить»), `spacetrack.json` (время последнего запроса каталога — защита от запросов чаще раза в час).

## Источники данных (preload: `appSpaceTrack`, `appNasa`)
Сервера Space-Track и JPL Horizons не отдают CORS — запросы идут из main-процесса (`spacetrack.js`, `nasa.js`, IPC `st:*`, `nasa:horizons`), в браузерной версии эти кнопки показывают пояснение. Ответ IPC всегда `{ok, ...}`; пароль в страницу не возвращается. `nasa.js` принимает только числовой id и время и сам собирает адрес `ssd.jpl.nasa.gov/api/horizons.api`.

## Самообновление
- Репозиторий релизов — константа `GITHUB_REPO` в `desktop/updater.js`.
- Контракт для интерфейса (preload, `window.appUpdater`):
  - `version` — строка;
  - `check()` → `Promise<null | {version, notes}>` (`notes` — пункты из раздела «## Что нового» тела релиза, по строке; `null` — новой версии нет или нет сети). Одна сверка на запуск: main.js и страница получают один запрос; повтор в течение 15 мин (`CHECK_TTL`) отдаётся из кэша, `check({force: true})` — ручная проверка заново;
  - `install()` → `Promise<void>`: скачивает первый `.zip` релиза (адрес обязан начинаться с `https://github.com/<репозиторий>/releases/download/`), проверяет архив, закрывает программу, PowerShell-скрипт подменяет файлы (`resources/app` зеркалится, остальное накладывается) и запускает exe заново; при ошибке подмены `resources/app` возвращается из резервной копии. Ошибки (нет сети, битый архив, нет прав на запись) — отклонённый промис, программа остаётся открытой;
  - `onProgress(cb)` — `cb({stage: 'download'|'unpack'|'apply', received, total, percent})`, возвращает функцию отписки;
  - `onAvailable(cb)` — необязательно: событие после фоновой проверки через ~4 с после запуска.
- Если программу распаковали в защищённую папку (Program Files), обновление откажет с ошибкой `[NOWRITE]` до закрытия программы, а на плашке появится совет перенести папку (`upd.noWrite`).
