# Universal Reservation Service

Node.js веб-сервис бронирования ресурсов. Изначально это был один файл-набросок
со смесью типов, чистых утилит, замыкания-фасада и демо-скрипта; набросок
разложен по слоям, фасад стал ядром HTTP API, а сам файл из дерева удалён —
весь его код живёт в `src/domain`, `src/application` и `src/http`.

## Требования

- Node.js >= 22.18 (используется встроенное стирание типов: `.ts` запускается напрямую, сборка не нужна).
- Зависимостей в рантайме нет. `typescript` и `@types/node` — только для `npm run typecheck`.

## Запуск

```bash
npm start          # сервер на http://127.0.0.1:3000
npm run dev        # то же с автоперезапуском
npm run demo       # консольный сценарий через фасад, без HTTP
npm test           # 40 тестов: домен, приложение, HTTP
npm run typecheck  # tsc --noEmit
```

Переменные окружения: `HOST` (по умолчанию `127.0.0.1`), `PORT` (`3000`),
`SEED_DEMO_DATA` (`true` — создать демо-пользователей и ресурсы).

## Распределение по ответственности

| Файл | Ответственность |
| --- | --- |
| `src/domain/types.ts` | Публичные типы и DTO. Только типы и константы, рантайма нет |
| `src/domain/errors.ts` | `DomainError` с кодами и конструкторы `ok`/`fail` |
| `src/domain/validation.ts` | Чистые проверки: интервалы и диапазоны, ресурсы, пользователи, правила повторения, машина статусов |
| `src/domain/recurrence.ts` | Разворачивание правила повторения в набор интервалов |
| `src/domain/events.ts` | `EventBus` — подписка, рассылка, изоляция падающих подписчиков |
| `src/domain/functional.ts` | `compose`/`pipe`/`curry` из наброска |
| `src/application/contracts.ts` | Контракт фасада: `ReservationSystem`, `Actor`, `SystemStats` (`TimeRange` — из домена) |
| `src/application/reservationSystem.ts` | Реализация фасада: приватные хранилища, конфликты, серии, статусы, права |
| `src/application/seed.ts` | Начальные данные для демо |
| `src/http/router.ts` | Маршрутизатор с параметрами пути, различает 404 и 405 |
| `src/http/context.ts` | Аутентификация вызывающего (`x-user-id` → права) |
| `src/http/guards.ts` | Проверки прав и обязательных query-параметров |
| `src/http/json.ts` | Чтение тела с лимитом 64 КБ и проверкой «тело — объект», отправка JSON и ошибок |
| `src/http/errorMapper.ts` | `DomainError.code` → HTTP-статус |
| `src/http/routes/catalog.ts` | Маршруты ресурсов и пользователей |
| `src/http/routes/reservations.ts` | Маршруты бронирований |
| `src/http/routes/events.ts` | Поток событий (SSE) |
| `src/http/server.ts` | Сборка маршрутов и обработчик запроса |
| `src/config.ts` | Чтение конфигурации из окружения |
| `src/index.ts` | Корень сборки: связывает слои и поднимает сервер |

Зависимости направлены в одну сторону: `http` → `application` → `domain`.
Домен не знает ни про HTTP, ни про хранилища; HTTP-слой работает только
через контракт `ReservationSystem`.

## Аутентификация

Заголовок `x-user-id` с идентификатором пользователя. Неизвестный или
отсутствующий идентификатор — `401`. Права берутся из записи пользователя
(`manage_resources`, `manage_users`, `create_reservation`,
`cancel_reservation`, `view_reservations`). Пользователь без
`manage_resources` видит только свои брони.

Первый пользователь создаётся без аутентификации — иначе bootstrap
невозможен; последующие — только с правом `manage_users`.

## Маршруты

| Метод и путь | Коды | Назначение |
| --- | --- | --- |
| `GET /health` | 200 | Статус и счётчики |
| `GET /resources` | 200 | Список, фильтры `type`, `active` |
| `GET /resources/:id` | 200, 404 | Ресурс |
| `POST /resources` | 201, 400, 403 | Создать ресурс |
| `PATCH /resources/:id` | 200, 400, 403, 404 | Изменить (`id` и `createdAt` игнорируются) |
| `DELETE /resources/:id` | 200, 403, 404 | Деактивировать ресурс |
| `GET /users`, `GET /users/:id` | 200, 404 | Пользователи |
| `POST /users` | 201, 400 | Bootstrap первого или создание админом |
| `PATCH /users/:id` | 200, 400, 403 | Изменить профиль |
| `GET /reservations` | 200 | Список; фильтры `resourceId`, `userId`, `status`, `from`, `to` |
| `GET /reservations/:id` | 200, 403, 404 | Бронь |
| `GET /reservations/series/:seriesId` | 200 | Все брони серии |
| `GET /reservations/availability` | 200, 400, 404 | Свободен ли интервал (`resourceId`, `start`, `end`) |
| `POST /reservations` | 201, 400, 403, 404, 409 | Создать бронь или серию |
| `PATCH /reservations/:id` | 200, 400, 403, 409 | Изменить бронь |
| `POST /reservations/:id/status` | 200, 400, 403, 409 | Смена статуса по машине состояний |
| `DELETE /reservations/:id` | 200, 403, 404 | Отменить (`reason` в query) |
| `GET /events` | 200, 403 | SSE-поток событий, фильтр `resourceId` |
| любой другой путь | 404 | — |
| неверный метод | 405 | Со списком допустимых методов |

Ошибки всегда в одном формате: `{"error":{"code":"CONFLICT","message":"..."}}`.
Коды: `VALIDATION_ERROR` (400), `NOT_FOUND` (404), `CONFLICT` и `INVALID_STATE`
(409), `UNAUTHORIZED` (401), `FORBIDDEN` (403).

## Что исправлено относительно наброска

- `BinaryFunction` был объявлен как `=> number extends 1 ? R : R`; теперь это `(a: T, b: U) => R`.
- `validateTimeSlot` в наброске отклонял прошедшие интервалы; проверка разделена — домен
  валидирует форму, а фасад отклоняет бронь в прошлом (иначе правило повторения
  без `occurrences` разворачивалось в сотни прошедших интервалов).
- `findReservationsByResource/ByUser` сравнивали только концы диапазона;
  теперь считается пересечение интервалов.
- Не было правил переходов статусов — добавлена машина состояний
  (`pending → confirmed → active → completed`, отмена из любого активного состояния).
- Не было повторений — добавлено разворачивание правил с ограничителями
  (`occurrences`, `endDate`, жёсткий потолок 366).
- `updateResource` принимал сырой `Partial<Resource>` вместе с `id` и `createdAt`;
  служебные поля вырезаются перед применением.
- Ошибки стали типизированными (`DomainError` с кодом), чтобы HTTP-слой
  не угадывал статус по тексту сообщения.
- Состояние фасада по-прежнему приватно, возвращаемый объект заморожен.

## Что сделано на этом проходе рефакторинга

- HTTP-маршруты не собирают тела ошибок вручную: «нет прав», «не найдено» и
  «нет параметра» брошивают `DomainError`, а статус и код берёт `errorMapper`.
- Форма тела запроса проверяется один раз в `readJsonObject`: массив или
  скаляр — `400`, поэтому в маршрутах не остаётся приведений `as Record<...>`.
- `TimeRange` и предикат пересечения `overlapsRange` переехали в домен и
  общие для фасада (`findReservationsByResource/ByUser`) и фильтра
  `GET /reservations`.
- Проверки query-параметров сведены к одному `requireRaw`, `assertVisible`
  берёт имя права из `Permissions`, а не из строкового литерала.
- Часы фасада подменяются через `createReservationSystem({ now })`, поэтому
  тесты приложения не зависят от текущего времени.

## Примеры

```bash
curl http://127.0.0.1:3000/health

curl -H "x-user-id: <adminId>" http://127.0.0.1:3000/users
curl -H "x-user-id: <adminId>" http://127.0.0.1:3000/resources

curl -X POST http://127.0.0.1:3000/reservations \
  -H "content-type: application/json" -H "x-user-id: <guestId>" \
  -d '{"resourceId":"<id>","userId":"<guestId>","timeSlot":{"start":1893456000000,"end":1893459600000},"purpose":"Interview"}'

curl -X POST http://127.0.0.1:3000/reservations/<id>/status \
  -H "content-type: application/json" -H "x-user-id: <adminId>" \
  -d '{"status":"confirmed"}'

curl -N -H "x-user-id: <adminId>" http://127.0.0.1:3000/events
```

## Данные

Хранилища in-memory в процессе. Это осознанно: сервис следует наброску,
а не заменяет его БД. Чтобы подключить постоянное хранилище, достаточно
реализовать `ReservationSystem` с другими внутренними map и подставить
её в `src/index.ts`.