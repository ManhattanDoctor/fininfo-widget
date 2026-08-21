/*
 * Сборка самодостаточного HTML для встраивания в <iframe srcdoc>.
 *   renderHtml(payload, opts) -> строка полного HTML-документа
 *
 * Внутрь inline вшиты: vis-network (js+css), ядро src/graph.js, конкретные данные и опции.
 * Никаких внешних зависимостей на рантайме клиента, никакого серверного хранения.
 * Граф считает то же ядро WidgetGraph.buildGraph — бизнес-логика не дублируется.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// vis берём из npm-пакета (версия пиненая в package.json), не из руками скачанного блоба
const VIS_JS_FILE  = require.resolve('vis-network/standalone/umd/vis-network.min.js');
const VIS_CSS_FILE = require.resolve('vis-network/styles/vis-network.min.css');

// читаем один раз при старте — файлы неизменны в пределах образа
const GRAPH_JS = read('src/graph.js');
const VIS_JS   = fs.readFileSync(VIS_JS_FILE, 'utf8');
const VIS_CSS  = fs.readFileSync(VIS_CSS_FILE, 'utf8');   // ~220 КБ: внутри base64-иконки навигации

// доставка vis: задан ASSET_BASE -> ссылкой (кэшируется), иначе inline-фолбэк (офлайн).
// ASSET_BASE — абсолютный URL ПАПКИ с файлами vis (к нему дописываются имена):
//   http://localhost:8080/assets  (раздаёт сам сервис)  |  https://cdn.example.com/vis  (внешний хост)
const ASSET_BASE = (process.env.ASSET_BASE || '').replace(/\/+$/, '');

// безопасная вставка JS в <script> (закрывающий тег в строках не должен рвать разметку)
const safeInline = (js) => js.replace(/<\/script>/gi, '<\\/script>');
// безопасная вставка JSON в <script>: '<' экранируем, чтобы '</script>' и '<!--' не ломали страницу
const safeJson = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c');

// теги подключения vis: абсолютный URL обязателен — у srcdoc-документа нет своего base для относительных путей
const visJsTag = ASSET_BASE
  ? '<script src="' + ASSET_BASE + '/vis-network.min.js"></script>'
  : '<script>' + safeInline(VIS_JS) + '</script>';
const visCssTag = ASSET_BASE
  ? '<link rel="stylesheet" href="' + ASSET_BASE + '/vis-network.min.css">'
  : '<style>' + VIS_CSS + '</style>';

// ---- клиентский бутстрап: строит граф из вшитых данных + подсветка по клику ----
// повторяет поведение стенда (public/index.html), но без редактора — только полотно графа
const BOOTSTRAP = `
(function () {
  'use strict';
  var payload = window.__PAYLOAD__, opts = window.__OPTS__;

  // ядро отдаёт title строкой (для переносимости) — vis рендерит HTML только из DOM-элемента
  function htmlTitle(html) {
    var el = document.createElement('div');
    el.className = 'vis-tooltip-html';
    el.innerHTML = html;
    return el;
  }

  var data = WidgetGraph.buildGraph(payload, opts);
  data.nodes.forEach(function (n) { if (typeof n.title === 'string') n.title = htmlTitle(n.title); });
  data.edges.forEach(function (e) { if (typeof e.title === 'string') e.title = htmlTitle(e.title); });

  var nodesDS = new vis.DataSet(data.nodes);
  var edgesDS = new vis.DataSet(data.edges);
  var network = new vis.Network(document.getElementById('graph'), { nodes: nodesDS, edges: edgesDS }, data.options);

  // логотипы приводим к квадрату уже после отрисовки: ждать загрузки картинок незачем,
  // а с исходными пропорциями vis ставит наконечник дуги далеко от узла
  WidgetGraph.squareImages(data.nodes, function (patch) { if (patch.length) nodesDS.update(patch); });

  // раскладка считается один раз: физика сошлась — глушим её.
  // Граф не пружинит, но узел можно перетащить, и он останется на новом месте.
  if (data.freezeAfterStabilize) {
    network.once('stabilizationIterationsDone', function () { network.setOptions({ physics: false }); });
  }

  // ограничение масштаба: vis нативно не умеет, ловим zoom и возвращаем в [min..max]
  if (data.zoom) {
    var busy = false;                          // moveTo сам шлёт zoom — не зацикливаемся
    network.on('zoom', function (p) {
      if (busy) return;
      if (p.scale < data.zoom.min || p.scale > data.zoom.max) {
        busy = true;
        network.moveTo({ position: network.getViewPosition(), scale: p.scale < data.zoom.min ? data.zoom.min : data.zoom.max });
        busy = false;
      }
    });
  }

  // запоминаем исходные цвет/подпись рёбер, чтобы восстанавливать после фокуса
  var origEdges = {};
  edgesDS.forEach(function (e) { origEdges[e.id] = { color: e.color, label: e.label }; });

  // фокус на узле: он и соседи яркие, остальное приглушено
  function highlightNode(id) {
    var conn = network.getConnectedNodes(id); conn.push(id);
    var nodeOn = {}; conn.forEach(function (n) { nodeOn[n] = true; });
    var edgeOn = {}; network.getConnectedEdges(id).forEach(function (e) { edgeOn[e] = true; });
    nodesDS.update(nodesDS.map(function (n) { return { id: n.id, opacity: nodeOn[n.id] ? 1 : 0.12 }; }));
    edgesDS.update(edgesDS.map(function (e) {
      return edgeOn[e.id]
        ? { id: e.id, color: origEdges[e.id].color, label: origEdges[e.id].label }
        : { id: e.id, color: { color: '#E2E8F0', opacity: 0.2 }, label: '' };
    }));
  }
  function clearHighlight() {
    nodesDS.update(nodesDS.map(function (n) { return { id: n.id, opacity: 1 }; }));
    edgesDS.update(edgesDS.map(function (e) { return { id: e.id, color: origEdges[e.id].color, label: origEdges[e.id].label }; }));
  }

  // клик по узлу — фокус, клик по пустому — сброс
  network.on('click', function (p) {
    if (p.nodes && p.nodes.length) highlightNode(p.nodes[0]); else clearHighlight();
  });

  // вписать граф в область: снаружи виджета этого не вызвать, поэтому кнопка своя
  document.getElementById('fit').addEventListener('click', function () {
    network.fit({ animation: true });
  });
})();
`;

/**
 * @param {Object} payload  валидированные данные (companies, relations, style)
 * @param {Object} opts     опции рендера ({ mode, style })
 * @returns {string} полный самодостаточный HTML-документ
 */
const renderHtml = (payload, opts) => `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Граф взаимодействия компаний</title>
${visCssTag}
<style>html,body{height:100%;margin:0;font-family:Inter,-apple-system,Segoe UI,Roboto,sans-serif}#graph{position:absolute;inset:0;background:#fff}.vis-tooltip{max-width:380px;white-space:normal !important;line-height:1.45}#fit{position:absolute;right:12px;bottom:12px;z-index:2;padding:7px 12px;border:1px solid #E2E8F0;border-radius:8px;background:#fff;color:#252C32;font:500 13px/1 inherit;font-family:inherit;cursor:pointer;box-shadow:0 1px 3px rgba(0,0,0,.08)}#fit:hover{background:#F6F8F9}</style>
</head>
<body>
<div id="graph"></div>
<button id="fit" type="button">По центру</button>
${visJsTag}
<script>${safeInline(GRAPH_JS)}</script>
<script>window.__PAYLOAD__=${safeJson(payload)};window.__OPTS__=${safeJson(opts || {})};</script>
<script>${safeInline(BOOTSTRAP)}</script>
</body>
</html>
`;

module.exports = { renderHtml, VIS_JS_FILE, VIS_CSS_FILE };
