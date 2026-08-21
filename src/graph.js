/*
 * Ядро виджета: превращает входной payload в структуру { nodes, edges, options } для vis-network.
 * Чистая функция без зависимостей — один и тот же код работает в браузере и на сервере.
 *
 * Формат входа:
 *   {
 *     companies: [ { id, name, inn, image, main } ],   // main: true — «наша» компания (одна)
 *     relations: [ { from, to,                          // связь между парой компаний
 *                    rows: [ { code, sumDt, sumCt, sumDtEnd, sumCtEnd } ] } ],
 *     style: { ... }   // НЕОБЯЗАТЕЛЬНО: переопределение стилей, мёржится с DEFAULT_STYLE
 *   }
 *
 * Семантика (ТЗ 0.3): rows — ОСВ со стороны `from` по контрагенту `to`.
 * Цвет дуги = тип потока (синий товар / красный деньги), направление = факт движения.
 * Между парой компаний до четырёх дуг: товар туда и обратно, деньги туда и обратно.
 * Задолженность на общий вид не выносится — только в подсказке денежной дуги.
 */
(function (global) {
  'use strict';

  // Фирменный стиль, всё переопределяется через payload.style.
  var FONT = 'Inter, -apple-system, Segoe UI, Roboto, sans-serif';
  var DEFAULT_STYLE = {
    fontFamily: FONT,
    main: {                                    // «наша» компания — зелёный контур и подпись
      borderWidth: 4,
      border: '#3FA45B',
      background: '#FFFFFF',
      badge: 'Ваша компания',                  // вторая строка подписи; '' — убрать
      avatarBg: '#252C32',                     // нейтральный аватар: на нём зелёный контур читается
      font: { size: 16, color: '#252C32', bold: true, face: FONT, background: 'rgba(255,255,255,0.9)' },
    },
    node: {                                    // прочие компании — размер у всех одинаковый
      size: 26,
      borderWidth: 2,
      border: '#D2E2FF',
      background: '#F6F8F9',
      font: { size: 14, color: '#252C32', face: FONT, background: 'rgba(255,255,255,0.9)' },
    },
    edge: {
      goods: '#2563EB',                        // движение товара — синий
      money: '#FA3B3B',                        // движение денег — красный
      width: 2,                                // одинаковая у всех дуг
      opacity: 0.9,
      roundnessSingle: 0.2,                    // дуга одна в своём направлении — изгиб общий для товара и денег
      roundnessGoods: 0.15,                    // товар и деньги идут в одну сторону: товарная дуга ближе к прямой
      roundnessMoney: 0.35,                    // а денежная — снаружи
      font: { size: 13, color: '#252C32', strokeWidth: 4, strokeColor: '#ffffff', align: 'top', face: FONT },
      labelMode: 'short',                      // 'short' | 'full' | 'none'
    },
    physics: { gravitationalConstant: -9000, springLength: 200, springConstant: 0.03 },
    layout: {
      randomSeed: 42,                          // фикс. зерно → одинаковые данные = одинаковая раскладка
      stabilizationIterations: 300,            // раскладка считается один раз и замораживается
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
  // зелёный сектор оттенков зарезервирован за «нашей» компанией — аватары контрагентов из него уводим
  function colorFromString(s) {
    var h = 0; s = String(s || '');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    var hue = h % 360;
    if (hue >= 70 && hue <= 185) hue = (hue + 150) % 360;
    return 'hsl(' + hue + ', 52%, 52%)';
  }
  function initialsAvatar(name, bgOverride) {
    var t = initials(name), bg = bgOverride || colorFromString(name), fs = t.length > 2 ? 26 : 34;
    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80">' +
      '<rect width="80" height="80" rx="40" fill="' + bg + '"/>' +
      '<text x="40" y="40" dy="0.35em" text-anchor="middle" font-family="-apple-system,Segoe UI,Roboto,sans-serif" ' +
      'font-size="' + fs + '" font-weight="600" fill="#ffffff">' + t + '</text></svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  // ---- приведение логотипа к квадрату ----
  // vis у shape:'circularImage' рисует кружок радиусом size, а границу узла — точку, куда
  // ставится наконечник дуги, — считает как size * пропорции картинки. У широкого логотипа
  // наконечник повисает в пустоте на полпути к узлу, а сам логотип обрезается кружком.
  // Поэтому внешние картинки заранее вписываем в квадрат; делает это слой рендера в браузере.
  var AVATAR_PX = 80;

  // вписываем по диагонали, а не по стороне: vis клипует картинку кружком, углы квадрата срезало бы
  function drawInSquare(img) {
    var c = document.createElement('canvas');
    c.width = c.height = AVATAR_PX;
    var k = AVATAR_PX * 0.94 / Math.sqrt(img.width * img.width + img.height * img.height);
    var w = img.width * k, h = img.height * k;
    c.getContext('2d').drawImage(img, (AVATAR_PX - w) / 2, (AVATAR_PX - h) / 2, w, h);
    return c.toDataURL('image/png');
  }

  /**
   * Приводит логотипы узлов к квадрату 80x80. Асинхронно: слой рендера строит граф сразу,
   * а патч применяет по готовности — nodesDS.update(patch).
   * @param {Array} nodes    узлы из buildGraph
   * @param {Function} done  получает массив { id, image }: что обновить (пустой — обновлять нечего)
   */
  function squareImages(nodes, done) {
    // ядро работает и на сервере: canvas там нет, да и незачем — картинки грузит клиент
    if (typeof document === 'undefined' || typeof Image === 'undefined') return done([]);

    var targets = nodes.filter(function (n) { return n.fallbackImage; });   // только заданные извне
    if (!targets.length) return done([]);

    var patch = [], left = targets.length;
    function step() { if (--left === 0) done(patch); }
    function fallback(n) { patch.push({ id: n.id, image: n.fallbackImage }); step(); }

    targets.forEach(function (n) {
      // первый заход без crossOrigin: квадратную картинку трогать не нужно, а CORS у хоста может и не быть
      var probe = new Image();
      probe.onload = function () {
        if (Math.abs(probe.width - probe.height) <= probe.width * 0.02) return step();
        var img = new Image();
        img.crossOrigin = 'anonymous';        // без этого canvas «пачкается» и toDataURL кидает
        img.onload = function () {
          try { patch.push({ id: n.id, image: drawInSquare(img) }); step(); }
          catch (e) { fallback(n); }          // чужой хост без CORS: логотип не вытащить
        };
        img.onerror = function () { fallback(n); };
        img.src = n.image;
      };
      probe.onerror = function () { fallback(n); };
      probe.src = n.image;
    });
  }

  // ================= разбор ОСВ =================
  // Работаем только со счетами расчётов с контрагентами; всё прочее (76, 66, 58, 71) отбрасываем.
  var ACCOUNTS = { '60': 1, '62': 1 };

  function num(v) { return Number(v) || 0; }
  function blank() { return { dt: 0, ct: 0, dtEnd: 0, ctEnd: 0 }; }
  function addRow(acc, r) {
    acc.dt += num(r.sumDt); acc.ct += num(r.sumCt);
    acc.dtEnd += num(r.sumDtEnd); acc.ctEnd += num(r.sumCtEnd);
    return acc;
  }

  // Авансовый субсчёт — тот, чей номер оканчивается на 2: 60.02, 62.02, а также валютные 60.22, 60.32.
  // Всё остальное с точкой — расчёты по поставкам (60.01, 62.01, 60.21 …).
  function isAdvance(code) {
    var dot = String(code).indexOf('.');
    return dot >= 0 && /2$/.test(String(code).slice(dot + 1));
  }

  /**
   * Сводит строки ОСВ к двум наборам на каждый счёт: расчёты по поставкам и авансы.
   * Правило разбивки: если по счёту пришёл хотя бы один субсчёт — голову счёта отбрасываем,
   * иначе она задвоит суммы своих субсчетов.
   */
  function splitRows(rows) {
    var heads = {};                                    // '60' -> { hasSub, rows: [] }
    (rows || []).forEach(function (r) {
      var code = String(r.code == null ? '' : r.code).trim();
      var head = code.split('.')[0];
      if (!ACCOUNTS[head]) return;                     // прочие счета на граф не выводим
      if (!heads[head]) heads[head] = { hasSub: false, rows: [] };
      if (code !== head) heads[head].hasSub = true;
      heads[head].rows.push({ code: code, head: head, row: r });
    });

    var out = {};
    Object.keys(heads).forEach(function (head) {
      var h = heads[head];
      var calc = blank(), adv = blank();
      h.rows.forEach(function (x) {
        if (h.hasSub && x.code === head) return;       // голова счёта при наличии субсчетов — задвоение
        addRow(isAdvance(x.code) ? adv : calc, x.row);
      });
      out[head] = { calc: calc, adv: adv };
    });
    return out;
  }

  /**
   * Раскладывает связь на потоки. Возвращает до четырёх штук:
   *   goods from→to (отгрузка по 62), money to→from (оплата покупателя),
   *   goods to→from (поставка по 60), money from→to (оплата поставщику).
   * Остатки в потоки не суммируются — они висят на денежной дуге отдельным списком долгов.
   */
  function relationFlows(rel) {
    var acc = splitRows(rel.rows);
    var a = rel.from, b = rel.to;

    var flows = {
      goodsFwd:  { kind: 'goods', from: a, to: b, turnover: 0, debts: [] },   // товар от нас к контрагенту
      moneyBack: { kind: 'money', from: b, to: a, turnover: 0, debts: [] },   // деньги от контрагента к нам
      goodsBack: { kind: 'goods', from: b, to: a, turnover: 0, debts: [] },   // товар от контрагента к нам
      moneyFwd:  { kind: 'money', from: a, to: b, turnover: 0, debts: [] },   // деньги от нас к контрагенту
    };

    // ---- счёт 62: `from` продаёт, `to` покупает ----
    if (acc['62']) {
      var s62 = acc['62'].calc, a62 = acc['62'].adv;
      flows.goodsFwd.turnover += s62.dt;                       // Дт 62.01 — отгрузили покупателю
      flows.moneyBack.turnover += s62.ct;                      // Кт 62.01 — покупатель заплатил

      var b62 = s62.dtEnd - s62.ctEnd;                         // свёрнутое сальдо расчётов
      if (b62 > 0) flows.moneyBack.debts.push(debt(b62, b, 'оплата за отгрузку не поступила'));
      if (b62 < 0) flows.moneyBack.debts.push(debt(-b62, a, 'аванс получен, отгрузки нет'));

      var adv62 = a62.ctEnd - a62.dtEnd;                       // кредитовый остаток аванса = мы должны отгрузить
      if (adv62 > 0) flows.moneyBack.debts.push(debt(adv62, a, 'аванс получен, отгрузки нет'));
      if (adv62 < 0) flows.moneyBack.debts.push(debt(-adv62, b, 'оплата за отгрузку не поступила'));
    }

    // ---- счёт 60: `from` покупает, `to` поставляет ----
    if (acc['60']) {
      var s60 = acc['60'].calc, a60 = acc['60'].adv;
      flows.goodsBack.turnover += s60.ct;                      // Кт 60.01 — поставщик поставил
      flows.moneyFwd.turnover += s60.dt;                       // Дт 60.01 — заплатили поставщику

      var b60 = s60.ctEnd - s60.dtEnd;                         // кредитовое сальдо = наш долг поставщику
      if (b60 > 0) flows.moneyFwd.debts.push(debt(b60, a, 'оплата за поставку не прошла'));
      if (b60 < 0) flows.moneyFwd.debts.push(debt(-b60, b, 'аванс выдан, поставки нет'));

      var adv60 = a60.dtEnd - a60.ctEnd;                       // дебетовый остаток аванса = деньги ушли вперёд товара
      if (adv60 > 0) flows.moneyFwd.debts.push(debt(adv60, b, 'аванс выдан, поставки нет'));
      if (adv60 < 0) flows.moneyFwd.debts.push(debt(-adv60, a, 'оплата за поставку не прошла'));
    }

    // дуга рисуется, если по ней был оборот или на ней висит незакрытый расчёт
    return [flows.goodsFwd, flows.moneyBack, flows.goodsBack, flows.moneyFwd].filter(function (f) {
      return f.turnover > 0 || f.debts.length;
    });
  }

  function debt(amount, debtorId, reason) {
    return { amount: amount, debtor: debtorId, reason: reason };
  }

  function debtsTotal(flow) {
    return flow.debts.reduce(function (s, d) { return s + Math.abs(d.amount); }, 0);
  }

  // ================= раскладка дуг =================
  // Изгиб нужен только чтобы развести дуги, лежащие друг на друге, а это лишь сонаправленные:
  // встречные потоки curvedCW и так уводит по разные стороны прямой. Поэтому одиночной в своём
  // направлении дуге даём общий изгиб, а пары (товар и деньги в одну сторону) разводим.
  function assignRoundness(flows, style) {
    var e = style.edge, step = e.roundnessMoney - e.roundnessGoods;

    var dirs = {};
    flows.forEach(function (f) {
      var k = f.from + '>' + f.to;
      (dirs[k] || (dirs[k] = [])).push(f);
    });

    Object.keys(dirs).forEach(function (group) {
      var g = dirs[group];
      if (g.length === 1) { g[0].roundness = e.roundnessSingle; return; }
      // товар ближе к прямой, деньги снаружи; если на пару пришло несколько связей и дуг одного
      // типа больше одной — уводим их дальше тем же шагом, чтобы опять не легли друг на друга
      var seen = {};
      g.forEach(function (f) {
        var base = f.kind === 'goods' ? e.roundnessGoods : e.roundnessMoney;
        f.roundness = base + (seen[f.kind] || 0) * step;
        seen[f.kind] = (seen[f.kind] || 0) + 1;
      });
    });
  }

  // ================= построение графа =================
  /**
   * @param {Object} payload  входные данные
   * @param {Object} [opts]   { flow: 'all'|'goods'|'money', mode: 'turnover'|'balance', style: {...} }
   * @returns {{ nodes, edges, options, zoom, stats }}
   */
  function buildGraph(payload, opts) {
    opts = opts || {};
    var mode = opts.mode || 'turnover';
    var flowFilter = opts.flow || 'all';
    var style = mergeStyle(mergeStyle(DEFAULT_STYLE, payload.style), opts.style);

    var companies = payload.companies || [];
    var relations = payload.relations || [];

    var byId = {}, mainId = null;
    companies.forEach(function (c) { byId[c.id] = c; if (c.main) mainId = c.id; });

    // связи -> плоский список потоков.
    // Связь на компанию, которой нет в списке, пропускаем: дуга на несуществующий узел роняет vis.
    var flows = [], skipped = 0;
    relations.forEach(function (rel) {
      if (!byId[rel.from] || !byId[rel.to]) { skipped++; return; }
      relationFlows(rel).forEach(function (f) {
        if (flowFilter === 'goods' && f.kind !== 'goods') return;
        if (flowFilter === 'money' && f.kind !== 'money') return;
        flows.push(f);
      });
    });

    assignRoundness(flows, style);             // изгиб зависит от соседей по направлению, а не от типа дуги

    var nodes = companies.map(function (c) { return makeNode(c, c.id === mainId, style); });
    var edges = flows.map(function (f) { return makeEdge(f, byId, style, mode); });

    return {
      nodes: nodes,
      edges: edges,
      options: buildVisOptions(style),
      // раскладка считается один раз и замораживается — слой рендера глушит физику по этому событию
      freezeAfterStabilize: true,
      // пределы масштаба: vis нативно их не держит — слой рендера зажимает по событию zoom
      zoom: { min: style.zoom.min, max: style.zoom.max },
      stats: { companies: nodes.length, relations: relations.length, flows: edges.length, skipped: skipped },
    };
  }

  function makeNode(c, isMain, style) {
    var s = isMain ? style.main : style.node;
    var label = companyLabel(c);
    if (isMain && s.badge) label += '\n' + s.badge;
    var avatar = initialsAvatar(companyLabel(c), isMain ? s.avatarBg : null);
    var node = {
      id: c.id,
      label: label,
      title: nodeTooltip(c, isMain),
      size: style.node.size,                     // размер одинаковый у всех, оборот на него не влияет
      borderWidth: s.borderWidth,
      color: { border: s.border, background: s.background },
      font: {
        size: s.font.size, color: s.font.color, face: s.font.face || style.fontFamily, bold: !!s.font.bold,
        background: s.font.background, strokeWidth: s.font.strokeWidth || 0, strokeColor: s.font.strokeColor || '#ffffff',
      },
      shape: 'circularImage',
      image: c.image || avatar,
    };
    // логотип приходит любых пропорций: слой рендера впишет его в квадрат (см. squareImages),
    // а если картинку не достать — откатится на аватар из инициалов
    if (c.image) node.fallbackImage = avatar;
    return node;
  }

  function makeEdge(f, byId, style, mode) {
    var isGoods = f.kind === 'goods';
    var color = isGoods ? style.edge.goods : style.edge.money;
    // у товарной дуги остатка не бывает: в режиме «остатки» она продолжает показывать оборот
    var value = (mode === 'balance' && !isGoods) ? debtsTotal(f) : f.turnover;
    var label = style.edge.labelMode === 'none' ? undefined
      : (style.edge.labelMode === 'full' ? fmtMoney(value) : fmtShort(value));

    return {
      from: f.from,
      to: f.to,
      width: style.edge.width,
      label: label,
      arrows: 'to',                              // стрелка есть всегда, даже когда расчёты закрыты
      // hover/highlight красим тем же цветом: при наведении дуга не должна терять свой тип
      color: { color: color, opacity: style.edge.opacity, highlight: color, hover: color },
      font: style.edge.font,
      title: flowTooltip(f, byId),
      // кривизна разводит до четырёх дуг между парой: встречные потоки уходят по разные стороны
      // (curvedCW считается от направления линии), сонаправленные — разной высотой дуги (assignRoundness)
      smooth: { enabled: true, type: 'curvedCW', roundness: f.roundness },
    };
  }

  function nodeTooltip(c, isMain) {
    var lines = ['<b>' + esc(companyLabel(c)) + '</b>'];
    if (c.inn) lines.push('ИНН: ' + esc(c.inn));
    if (isMain) lines.push('<i>Ваша компания</i>');
    return lines.join('<br>');
  }

  function flowTooltip(f, byId) {
    var fromC = byId[f.from] || { id: f.from };
    var toC = byId[f.to] || { id: f.to };
    var isGoods = f.kind === 'goods';

    var out = ['<b>' + (isGoods ? 'Товар' : 'Деньги') + ': ' +
      esc(companyLabel(fromC)) + ' → ' + esc(companyLabel(toC)) + '</b>'];
    out.push('Оборот за период: ' + fmtMoney(f.turnover));

    if (isGoods) return out.join('<br>');       // остатка у товара нет — весь долг на денежной дуге

    out.push('<hr style="margin:5px 0;border:none;border-top:1px solid #E2E8F0">');
    if (!f.debts.length) {
      out.push('Расчёты закрыты: 0,00');
    } else {
      out.push('<b>Незакрытые расчёты</b>');
      // долги по разным основаниям не сворачиваем — каждый своей строкой
      f.debts.forEach(function (d) {
        var who = byId[d.debtor] || { id: d.debtor };
        out.push(esc(companyLabel(who)) + ' должна ' + fmtMoney(d.amount) + ' — ' + esc(d.reason));
      });
    }
    return out.join('<br>');
  }

  function buildVisOptions(style) {
    return {
      layout: { randomSeed: style.layout.randomSeed },
      // физика работает только на первичную раскладку: посчитали — заморозили, граф не пружинит
      physics: {
        enabled: true,
        stabilization: { enabled: true, iterations: style.layout.stabilizationIterations, fit: true },
        barnesHut: {
          gravitationalConstant: style.physics.gravitationalConstant,
          springLength: style.physics.springLength,
          springConstant: style.physics.springConstant,
        },
      },
      nodes: { shadow: true },
      edges: { shadow: false },
      interaction: { hover: true, tooltipDelay: 120, navigationButtons: false, dragNodes: true },
    };
  }

  var api = { buildGraph: buildGraph, squareImages: squareImages, fmtMoney: fmtMoney, fmtShort: fmtShort, DEFAULT_STYLE: DEFAULT_STYLE };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.WidgetGraph = api;
})(typeof window !== 'undefined' ? window : this);
