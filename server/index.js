/*
 * Backend-сервис рендеринга виджета (REST).
 *   POST /render[?mode=&scale=&weight=]   тело = payload (формат «как есть») -> HTML для <iframe srcdoc>
 *   GET  /health                          проверка живости для оркестратора
 *
 * Конфиг через ENV: PORT (8080), BODY_LIMIT (5mb), CORS_ORIGIN (*),
 *   ASSET_BASE — URL папки с файлами vis (пусто = vis inline; иначе, напр., http://host:8080/assets).
 */
const express = require('express');
const { payloadSchema, optionsToOpts } = require('./schema');
const { renderHtml, VIS_JS_FILE, VIS_CSS_FILE } = require('./render');

const PORT = parseInt(process.env.PORT, 10) || 8080;
const BODY_LIMIT = process.env.BODY_LIMIT || '5mb';
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';

// zod-ошибка -> компактный машиночитаемый список { path, message }
const issues = (err, prefix) => (err.issues || []).map((i) => ({ path: (prefix || '') + i.path.join('.'), message: i.message }));

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: BODY_LIMIT }));

// ---- CORS (аутентификации нет — сервис за доверенным периметром) ----
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', CORS_ORIGIN);
  res.set('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.get('/health', (req, res) => res.json({ status: 'ok' }));

// ---- self-host ассеты vis (нужны, когда задан ASSET_BASE); кэшируются браузером надолго ----
const asset = (file, type) => (req, res) => {
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.type(type).sendFile(file);
};
app.get('/assets/vis-network.min.js', asset(VIS_JS_FILE, 'application/javascript'));
app.get('/assets/vis-network.min.css', asset(VIS_CSS_FILE, 'text/css'));

// ---- рендер: payload -> самодостаточный HTML ----
app.post('/render', (req, res) => {
  // 1. валидация входа. Ошибка -> 400, граф не строим
  const parsed = payloadSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'validation_error', issues: issues(parsed.error) });

  let opts;
  try { opts = optionsToOpts(req.query); }
  catch (e) { return res.status(400).json({ error: 'validation_error', issues: issues(e, 'query.') }); }

  // 2-3. расчёт графа (общее ядро) + сборка HTML
  try {
    res.type('html').send(renderHtml(parsed.data, opts));
  } catch (e) {
    console.error('render error:', e);        // деталь наружу не отдаём
    res.status(500).json({ error: 'render_error' });
  }
});

// ---- разбор ошибок express: битый/большой JSON -> 4xx, а не 500 ----
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json', message: 'Тело запроса — невалидный JSON' });
  if (err && err.type === 'entity.too.large')    return res.status(413).json({ error: 'payload_too_large' });
  console.error('unexpected error:', err);
  res.status(500).json({ error: 'internal_error' });
});

app.listen(PORT, () => console.log('fininfo-widget render service on :' + PORT));
