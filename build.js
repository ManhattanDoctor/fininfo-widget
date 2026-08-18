/*
 * Сборка одностраничного playground для заказчика — ОТДЕЛЬНЫЙ файл, ничего в проекте не меняет.
 *   - берёт код прямо из public/index.html (инлайновый скрипт стенда) + src/graph.js + public/sample.js
 *   - склеивает и обфусцирует их через javascript-obfuscator
 *   - вшивает vis-network (js+css) inline → файл работает офлайн
 *   - выдаёт один самодостаточный dist/playground.html
 *
 * Запуск: npm run build:playground
 */
const fs = require('fs');
const path = require('path');
const JavaScriptObfuscator = require('javascript-obfuscator');

const root = __dirname;
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// безопасное вставление JS внутрь <script> (закрывающий тег в строках не должен рвать разметку)
const safeInline = (js) => js.replace(/<\/script>/gi, '<\\/script>');

// ---- 1. достаём логику стенда из index.html (инлайновый <script> без src) ----
let html = read('public/index.html');
const appMatch = html.match(/<script>([\s\S]*?)<\/script>/);
if (!appMatch) throw new Error('Не найден инлайновый скрипт стенда в index.html');
const appCode = appMatch[1];

// ---- 2. собираем нашу логику в один блок ----
const combined = [
  '/* graph */',  read('src/graph.js'),
  '/* sample */', read('public/sample.js'),
  '/* app */',    appCode,
].join('\n');

// ---- 3. обфусцируем ----
console.log('Обфускация...');
const obfuscated = JavaScriptObfuscator.obfuscate(combined, {
  compact: true,
  controlFlowFlattening: true,
  controlFlowFlatteningThreshold: 0.75,
  deadCodeInjection: true,
  deadCodeInjectionThreshold: 0.4,
  numbersToExpressions: true,
  simplify: true,
  splitStrings: true,
  splitStringsChunkLength: 8,
  stringArray: true,
  stringArrayThreshold: 0.8,
  stringArrayEncoding: ['base64'],
  transformObjectKeys: true,
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,        // важно: window.WidgetGraph / window.SAMPLE должны остаться
  unicodeEscapeSequence: false,
}).getObfuscatedCode();

// ---- 4. вшиваем vis-network (для playground баннер убираем — лицензия будет в основной версии) ----
const stripLeadingComments = (s) => {
  s = s.replace(/^﻿/, '');
  let prev;
  do { prev = s; s = s.replace(/^\s*\/\*[\s\S]*?\*\//, '').replace(/^\s*\/\/[^\n]*\n/, ''); } while (s !== prev);
  return s.replace(/^\s+/, '');
};
// vis берём из npm-пакета (тот же источник, что у сервиса), в playground он вшивается inline
const visJs = stripLeadingComments(read('node_modules/vis-network/standalone/umd/vis-network.min.js'));
const visCss = read('node_modules/vis-network/styles/vis-network.min.css');

// ---- 5. переписываем подключения на плейсхолдеры (в КОПИИ разметки, сам index.html не трогаем) ----
// функции-заменители, чтобы спецсимволы ($, и т.п.) в коде не трактовались как шаблон replace
const sub = (str) => () => str;

html = html
  .replace(appMatch[0], '__APP__')
  .replace(/<link rel="stylesheet" href="https:\/\/unpkg\.com\/vis-network[^>]*>/, '__VISCSS__')
  .replace(/<script src="https:\/\/unpkg\.com\/vis-network[^>]*><\/script>/, '__VISJS__')
  .replace(/\s*<script src="\.\.\/src\/graph\.js"><\/script>/, '')
  .replace(/\s*<script src="\.\/sample\.js"><\/script>/, '')
  .replace(/<title>[^<]*<\/title>/, '<title>ФинИнфо — граф взаимодействия компаний</title>')
  .replace('Тестовый стенд. Вставьте JSON в формате виджета и нажмите «Построить».',
           'Демо. Отредактируйте JSON и нажмите «Построить», меняйте режимы и стиль.');

// ---- 6. минификация разметки (тяжёлых скриптов внутри ещё нет — только плейсхолдеры) ----
const minifyCss = (css) => css
  .replace(/\/\*[\s\S]*?\*\//g, '')        // комментарии CSS
  .replace(/\s+/g, ' ')
  .replace(/\s*([{}:;,])\s*/g, '$1')
  .replace(/;}/g, '}')
  .trim();

html = html
  .replace(/<style>([\s\S]*?)<\/style>/g, (m, css) => '<style>' + minifyCss(css) + '</style>')
  .replace(/<!--[\s\S]*?-->/g, '')          // комментарии HTML
  .replace(/>\s+</g, '><')                  // пробелы между тегами
  .replace(/\s{2,}/g, ' ')                  // прочие пробельные серии
  .trim();

// ---- 7. вставляем тяжёлые блоки (уже минифицированный vis + обфусцированный код) ----
html = html
  .replace('__VISCSS__', sub('<style>' + visCss + '</style>'))        // уже минифицирован, лицензию не трогаем
  .replace('__VISJS__', sub('<script>' + safeInline(visJs) + '</script>'))
  .replace('__APP__', sub('<script>' + safeInline(obfuscated) + '</script>'));

const out = path.join(root, 'dist', 'playground.html');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);

const kb = (s) => (Buffer.byteLength(s) / 1024).toFixed(0) + ' КБ';
console.log('Готово: dist/playground.html');
console.log('  обфусцированная логика:', kb(obfuscated));
console.log('  итоговый файл:', kb(html));
