/*
 * Ядро виджета: превращает входной payload в структуру { nodes, edges, options } для vis-network.
 * Чистая функция без зависимостей — переедет в backend как есть.
 *
 * Формат входа (общий граф):
 *   {
 *     companies: [ { id, name, inn, image, main } ],   // main: true — «наша» компания (одна)
 *     relations: [ { from, to,                          // связь между парой компаний
 *                    rows: [ { code, sumDt, sumCt, sumDtEnd, sumCtEnd } ] } ],
 *     style: { ... }   // НЕОБЯЗАТЕЛЬНО: переопределение стилей, мёржится с DEFAULT_STYLE
 *   }
 *
 * Семантика: rows — ОСВ со стороны `from` по контрагенту `to`.
 *   sumDtEnd - sumCtEnd > 0  =>  `to` должна `from`. Стрелка указывает на кредитора.
 *   Цвет: связи «нашей» компании — зелёный (нам должны) / красный (мы должны); остальные — серые.
 */
(function (global) {
  'use strict';

  // Фирменный стиль, всё переопределяется через payload.style.
  var FONT = 'Inter, -apple-system, Segoe UI, Roboto, sans-serif';
  var DEFAULT_STYLE = {
    fontFamily: FONT,
    main: {                                    // «наша» компания
      borderWidth: 3,
      border: '#2563EB',
      background: '#E9EFFE',
      // labelBg — сплошная плашка под подписью, чтобы имя читалось поверх рёбер/стрелок
      font: { size: 16, color: '#252C32', bold: true, face: FONT, background: 'rgba(255,255,255,0.9)' },
    },
    node: {                                    // прочие компании — размер пропорционален обороту
      sizeMin: 14,
      sizeMax: 42,
      sizeScale: 'sqrt',                       // 'linear' | 'sqrt' | 'log'
      borderWidth: 2,
      border: '#D2E2FF',
      background: '#F6F8F9',
      font: { size: 14, color: '#252C32', face: FONT, background: 'rgba(255,255,255,0.9)' },
    },
    edge: {
      incoming: '#3FA45B',                     // связь нашей компании, нам должны — зелёный
      outgoing: '#FA3B3B',                     // связь нашей компании, мы должны — красный
      neutral: '#AAB2BD',                      // чужие связи / закрытый счёт — серый
      opacity: 0.9,
      weightBy: 'max',                         // вес связи: 'max' (без задвоения) | 'sum' | 'credit' | 'debit'
      widthMin: 1.5,
      widthMax: 14,
      widthScale: 'sqrt',                      // 'linear' | 'sqrt' | 'log'
      font: { size: 13, color: '#252C32', strokeWidth: 4, strokeColor: '#ffffff', align: 'top', face: FONT },
      labelMode: 'short',                      // 'short' | 'full' | 'none'
    },
    physics: { gravitationalConstant: -9000, springLength: 200, springConstant: 0.03 },
    layout: {
      randomSeed: 42,                          // фикс. зерно → одинаковые данные = одинаковая раскладка
      centerMain: true,                        // закрепить «нашу» компанию в центре (если она есть)
    },
    zoom: {
      min: 0.3,                                // предел отдаления (меньше — мельче нельзя)
      max: 3,                                  // предел приближения (больше — крупнее нельзя)
    },
  };

  // глубокий мёрж простых объектов (override поверх base)
  function mergeStyle(base, override) {
    var out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    if (!override) return out;
    Object.keys(override).forEach(function (k) {
      var ov = override[k];
      if (ov && typeof ov === 'object' && !Array.isArray(ov) && out[k] && typeof out[k] === 'object') {
        out[k] = mergeStyle(out[k], ov);
      } else { out[k] = ov; }
    });
    return out;
  }

  // ---- форматирование сумм ----
  function fmtMoney(value) {
    var n = Number(value) || 0;
    return n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function fmtShort(value) {
    var n = Math.abs(Number(value) || 0);
    if (n >= 1e9) return (n / 1e9).toFixed(1) + ' млрд';
    if (n >= 1e6) return (n / 1e6).toFixed(1) + ' млн';
    if (n >= 1e3) return Math.round(n / 1e3) + ' тыс';
    return String(Math.round(n));
  }

  function rowEndBalance(r) { return (Number(r.sumDtEnd) || 0) - (Number(r.sumCtEnd) || 0); }
  // вес строки = объём связи. По умолчанию max(дт, кт) — не задваивает закрытый оборот.
  function rowWeight(r, by) {
    var dt = Number(r.sumDt) || 0, ct = Number(r.sumCt) || 0;
    if (by === 'sum') return dt + ct;
    if (by === 'credit') return ct;
    if (by === 'debit') return dt;
    return Math.max(dt, ct);                    // 'max' (по умолчанию)
  }

  function companyLabel(c) {
    if (c && c.name) return c.name;
    var id = c && c.id ? String(c.id) : '';
    return id ? 'Компания ' + id.slice(0, 8) : 'Без названия';
  }

  // экранирование текста, попадающего в HTML-тултип (title рендерится через innerHTML)
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  // ---- аватар по первым буквам названия ----
  var ORG_FORMS = { 'ООО': 1, 'АО': 1, 'ПАО': 1, 'ЗАО': 1, 'ОАО': 1, 'НАО': 1, 'ИП': 1, 'НКО': 1, 'АНО': 1, 'ГК': 1, 'ТД': 1 };
  function initials(name) {
    if (!name) return '?';
    var bare = String(name).replace(/[«»"'`().,]/g, ' ').split(/\s+/).filter(Boolean);
    var words = bare.filter(function (w) { return !ORG_FORMS[w.toUpperCase()]; });
    if (!words.length) words = bare;
    var ini = words.slice(0, 2).map(function (w) { return w.charAt(0); }).join('');
    return (ini || String(name).charAt(0) || '?').toUpperCase();
  }
  function colorFromString(s) {
    var h = 0; s = String(s || '');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return 'hsl(' + (h % 360) + ', 52%, 52%)';
  }
  function initialsAvatar(name) {
    var t = initials(name), bg = colorFromString(name), fs = t.length > 2 ? 26 : 34;
    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80">' +
      '<rect width="80" height="80" rx="40" fill="' + bg + '"/>' +
      '<text x="40" y="40" dy="0.35em" text-anchor="middle" font-family="-apple-system,Segoe UI,Roboto,sans-serif" ' +
      'font-size="' + fs + '" font-weight="600" fill="#ffffff">' + t + '</text></svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  // ---- общий масштаб веса в диапазон [min..max] ----
  function scaleRange(weight, maxWeight, min, max, scale) {
    if (maxWeight <= 0) return min;
    var t = weight / maxWeight;                          // 0..1
    scale = scale || 'sqrt';
    if (scale === 'linear') { /* t как есть — строгая пропорция */ }
    else if (scale === 'log') { t = Math.log10(1 + 9 * t); }
    else { t = Math.sqrt(t); }
    return min + (max - min) * t;
  }
  function scaleWidth(weight, maxWeight, e) {
    return scaleRange(weight, maxWeight, e.widthMin, e.widthMax, e.widthScale);
  }

  function blankCode() { return { sumDt: 0, sumCt: 0, sumDtEnd: 0, sumCtEnd: 0 }; }

  /**
   * @param {Object} payload  входные данные
   * @param {Object} [opts]   { mode: 'turnover'|'balance', style: {...} }
   * @returns {{ nodes, edges, options, stats }}
   */
  function buildGraph(payload, opts) {
    opts = opts || {};
    var mode = opts.mode || 'turnover';
    var style = mergeStyle(mergeStyle(DEFAULT_STYLE, payload.style), opts.style);

    var companies = payload.companies || [];
    var relations = payload.relations || [];

    // справочник компаний + «наша»
    var byId = {};
    var mainId = null;
    companies.forEach(function (c) { byId[c.id] = c; if (c.main) mainId = c.id; });

    // агрегируем каждую связь (по субсчетам -> один набор)
    var aggregated = relations.map(function (rel) {
      var rows = rel.rows || [];
      var turnover = 0, balance = 0, byCode = {};
      rows.forEach(function (r) {
        turnover += rowWeight(r, style.edge.weightBy);
        balance += rowEndBalance(r);
        var code = r.code || '—';
        if (!byCode[code]) byCode[code] = blankCode();
        ['sumDt', 'sumCt', 'sumDtEnd', 'sumCtEnd'].forEach(function (k) { byCode[code][k] += Number(r[k]) || 0; });
      });
      return { from: rel.from, to: rel.to, turnover: turnover, balance: balance, byCode: byCode };
    });

    // вес узла = суммарный оборот всех его связей
    var nodeTurnover = {};
    aggregated.forEach(function (a) {
      nodeTurnover[a.from] = (nodeTurnover[a.from] || 0) + a.turnover;
      nodeTurnover[a.to] = (nodeTurnover[a.to] || 0) + a.turnover;
    });
    var maxNodeT = 0;
    Object.keys(nodeTurnover).forEach(function (k) { if (nodeTurnover[k] > maxNodeT) maxNodeT = nodeTurnover[k]; });

    // ---- узлы ----
    var nodes = companies.map(function (c) {
      var size = scaleRange(nodeTurnover[c.id] || 0, maxNodeT, style.node.sizeMin, style.node.sizeMax, style.node.sizeScale);
      return makeNode(c, c.id === mainId, style, size);
    });

    // ---- рёбра ----
    var maxWeight = 0;
    aggregated.forEach(function (a) {
      var w = mode === 'balance' ? Math.abs(a.balance) : a.turnover;
      if (w > maxWeight) maxWeight = w;
    });

    var edges = aggregated.map(function (a) {
      var weight = mode === 'balance' ? Math.abs(a.balance) : a.turnover;
      var width = scaleWidth(weight, maxWeight, style.edge);

      // направление — стрелка к кредитору
      var fromNode, toNode, hasArrow = a.balance !== 0;
      if (a.balance > 0) { fromNode = a.to; toNode = a.from; }       // to должник → стрелка к from
      else { fromNode = a.from; toNode = a.to; }                     // from должник (или ноль) → стрелка к to

      // цвет — только связи «нашей» компании окрашиваются
      var color;
      var involvesMain = mainId && (a.from === mainId || a.to === mainId);
      if (!involvesMain || a.balance === 0) {
        color = style.edge.neutral;
      } else {
        var relBalance = (a.from === mainId) ? a.balance : -a.balance; // знак относительно нашей компании
        color = relBalance > 0 ? style.edge.incoming : style.edge.outgoing;
      }

      var labelVal = mode === 'balance' ? Math.abs(a.balance) : a.turnover;
      var label = style.edge.labelMode === 'none' ? undefined
        : (style.edge.labelMode === 'full' ? fmtMoney(labelVal) : fmtShort(labelVal));

      return {
        from: fromNode,
        to: toNode,
        width: width,
        label: label,
        arrows: hasArrow ? 'to' : '',
        color: { color: color, opacity: style.edge.opacity, highlight: color },
        font: style.edge.font,
        title: relationTooltip(a, byId),
        smooth: { type: 'continuous' },
      };
    });

    return {
      nodes: nodes,
      edges: edges,
      options: buildVisOptions(style),
      // пределы масштаба: vis нативно их не держит — слой рендера зажимает по событию zoom
      zoom: { min: style.zoom.min, max: style.zoom.max },
      stats: { companies: nodes.length, relations: edges.length, maxWeight: maxWeight },
    };
  }

  function makeNode(c, isMain, style, size) {
    var s = isMain ? style.main : style.node;
    var node = {
      id: c.id,
      label: companyLabel(c),
      title: nodeTooltip(c),
      size: size,
      borderWidth: s.borderWidth,
      color: { border: s.border, background: s.background },
      font: {
        size: s.font.size, color: s.font.color, face: s.font.face || style.fontFamily, bold: !!s.font.bold,
        background: s.font.background, strokeWidth: s.font.strokeWidth || 0, strokeColor: s.font.strokeColor || '#ffffff',
      },
      shape: 'circularImage',
      image: c.image || initialsAvatar(companyLabel(c)),
    };
    // центрируем «нашу» компанию: закрепляем в начале координат, остальные раскладываются вокруг
    if (isMain && style.layout && style.layout.centerMain !== false) {
      node.x = 0;
      node.y = 0;
      node.fixed = { x: true, y: true };
    }
    return node;
  }

  function nodeTooltip(c) {
    var lines = ['<b>' + esc(companyLabel(c)) + '</b>'];
    if (c.inn) lines.push('ИНН: ' + esc(c.inn));
    return lines.join('<br>');
  }

  function relationTooltip(a, byId) {
    var fromC = byId[a.from] || { id: a.from };
    var toC = byId[a.to] || { id: a.to };
    var out = ['<b>' + esc(companyLabel(fromC)) + ' → ' + esc(companyLabel(toC)) + '</b>'];
    out.push('Оборот всего: ' + fmtMoney(a.turnover));
    out.push('Сальдо на конец: ' + fmtMoney(a.balance) +
      (a.balance > 0 ? ' (' + esc(companyLabel(toC)) + ' должна ' + esc(companyLabel(fromC)) + ')'
        : a.balance < 0 ? ' (' + esc(companyLabel(fromC)) + ' должна ' + esc(companyLabel(toC)) + ')'
          : ' (закрыт)'));

    Object.keys(a.byCode).sort().forEach(function (code) {
      var x = a.byCode[code];
      out.push('<hr style="margin:5px 0;border:none;border-top:1px solid #E2E8F0">');
      out.push('<b>Счёт ' + esc(code) + '</b>');
      out.push(x.sumDt === x.sumCt
        ? 'Оборот: ' + fmtMoney(x.sumDt)
        : 'Оборот: дт ' + fmtMoney(x.sumDt) + ' / кт ' + fmtMoney(x.sumCt));
      var bal = (Number(x.sumDtEnd) || 0) - (Number(x.sumCtEnd) || 0);
      if (bal !== 0) {
        out.push('Конец: ' + fmtMoney(Math.abs(bal)) +
          (bal > 0 ? ' (' + esc(companyLabel(toC)) + ' должна)' : ' (' + esc(companyLabel(fromC)) + ' должна)'));
      }
    });
    return out.join('<br>');
  }

  function buildVisOptions(style) {
    return {
      layout: { randomSeed: style.layout.randomSeed },
      physics: {
        stabilization: { iterations: 200 },
        barnesHut: {
          gravitationalConstant: style.physics.gravitationalConstant,
          springLength: style.physics.springLength,
          springConstant: style.physics.springConstant,
        },
      },
      nodes: { shadow: true },
      edges: { shadow: false, smooth: { type: 'continuous' } },
      interaction: { hover: true, tooltipDelay: 120, navigationButtons: false },
    };
  }

  var api = { buildGraph: buildGraph, fmtMoney: fmtMoney, fmtShort: fmtShort, DEFAULT_STYLE: DEFAULT_STYLE };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.WidgetGraph = api;
})(typeof window !== 'undefined' ? window : this);
