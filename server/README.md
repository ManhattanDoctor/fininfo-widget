# Backend-сервис рендеринга виджета

Принимает данные по REST (в формате виджета) и синхронно возвращает **самодостаточный HTML**
для встраивания в `<iframe srcdoc>`. Расчёт графа выполняет то же ядро `src/graph.js`.

## Запуск

Локально:

```bash
npm install
npm start                 # слушает :8080 (PORT переопределяет)
```

Docker:

```bash
docker compose up --build          # http://localhost:8080
# или вручную:
docker build -f server/Dockerfile -t fininfo-widget-render .
docker run -p 8080:8080 fininfo-widget-render
```

## API

### `POST /render`

Тело запроса — payload **в формате виджета** (`companies`, `relations`, опциональный `style`).
Опции рендера передаются в query-строке (как переключатели стенда):

| Параметр | Значения | По умолчанию | Смысл |
|---|---|---|---|
| `mode` | `turnover` \| `balance` | `turnover` | вес рёбер: обороты / задолженность |
| `scale` | `sqrt` \| `linear` \| `log` | `sqrt` | масштаб толщины рёбер и размера узлов |
| `weight` | `max` \| `sum` \| `credit` \| `debit` | `max` | как считать объём связи |

Ответ: `200 text/html` — готовый документ для `srcdoc`.

```bash
curl -X POST "http://localhost:8080/render?mode=balance&scale=log" \
  -H 'Content-Type: application/json' \
  -d '{
    "companies":[
      {"id":"main","name":"ООО «Наша»","main":true},
      {"id":"a","name":"ООО «Альфа»"}
    ],
    "relations":[
      {"from":"main","to":"a","rows":[
        {"code":"60.01","sumDt":500000,"sumCt":800000,"sumDtEnd":0,"sumCtEnd":300000}
      ]}
    ]
  }' -o widget.html
```

Встраивание на стороне клиента:

```js
const html = await (await fetch('/render', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(payload) })).text();
document.querySelector('iframe').srcdoc = html;
```

### Ошибки

| Код | Когда |
|---|---|
| `400 validation_error` | вход не прошёл zod-валидацию (`issues[].path` + `message`) |
| `400 invalid_json` | тело — не JSON |
| `413 payload_too_large` | тело больше `BODY_LIMIT` |
| `500 render_error` | внутренняя ошибка построения (детали не раскрываются) |

### `GET /assets/vis-network.min.js` · `…​.css`

Библиотека `vis-network` (из npm-пакета) статикой, с `Cache-Control: immutable`.
Нужна, когда задан `ASSET_BASE` — тогда HTML ссылается на неё вместо inline.

### `GET /health`

`200 {"status":"ok"}` — проверка живости для оркестратора.

## Доставка vis: inline vs self-host (`ASSET_BASE`)

| `ASSET_BASE` | Что в HTML | Размер `/render` | Когда |
|---|---|---|---|
| не задан (умолч.) | vis вшит inline | ~930 КБ | автономный HTML, один запрос |
| задан | `<script>/<link>` на `{ASSET_BASE}/vis-network.min.{js,css}` | ~20 КБ | vis кэшируется браузером на все виджеты |

`ASSET_BASE` — **абсолютный URL папки**, где лежат `vis-network.min.js` и `…​.css`
(к нему просто дописываются имена файлов). Абсолютный URL обязателен: у документа
в `<iframe srcdoc>` нет своего base для относительных путей. Варианты:

- **раздаёт сам сервис** (файлы из npm на маршруте `/assets/…`):
  `ASSET_BASE=http://localhost:8080/assets` (в проде за прокси — `https://widget.fininfo.ru/assets`);
- **внешний хост/CDN**, куда файлы выложены отдельно: `ASSET_BASE=https://cdn.example.com/vis`.

```bash
# vis раздаёт сам сервис
docker run -p 8080:8080 -e ASSET_BASE=http://localhost:8080/assets fininfo-widget-render
```

## Переменные окружения

| Переменная | По умолчанию | Описание |
|---|---|---|
| `PORT` | `8080` | порт |
| `BODY_LIMIT` | `5mb` | максимальный размер тела запроса |
| `CORS_ORIGIN` | `*` | разрешённый источник CORS |
| `ASSET_BASE` | *(пусто)* | URL папки с файлами vis; задан → vis грузится ссылкой, пусто → inline |

> Аутентификация не предусмотрена — сервис рассчитан на работу за доверенным периметром.
> Предельный размер графа приложением не ограничивается (только `BODY_LIMIT`).
