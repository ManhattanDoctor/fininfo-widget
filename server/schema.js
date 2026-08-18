/*
 * Валидация входа сервиса рендеринга (zod) — единый источник истины по формату payload.
 * Согласовано с моделью данных ТЗ 0.3 (разделы 7 и 8).
 *
 *   POST /render        тело  = payload (companies, relations, style) — формат «как есть»
 *   POST /render?...     query = опции рендера (flow, mode) — фильтр потоков и подпись у дуги
 */
const { z } = require('zod');

// строка ОСВ: суммы необязательны (ядро подставит 0)
const row = z.object({
  code:     z.string().optional(),
  sumDt:    z.number().optional(),
  sumCt:    z.number().optional(),
  sumDtEnd: z.number().optional(),
  sumCtEnd: z.number().optional(),
});

const company = z.object({
  id:    z.string().min(1, 'company.id обязателен'),
  name:  z.string().optional(),
  inn:   z.string().optional(),
  image: z.string().optional(),
  main:  z.boolean().optional(),
});

const relation = z.object({
  from: z.string().min(1, 'relation.from обязателен'),
  to:   z.string().min(1, 'relation.to обязателен'),
  rows: z.array(row).default([]),
});

// style — свободное переопределение фирменных стилей; ядро мёржит его поверх DEFAULT_STYLE
const style = z.record(z.any());

const payloadSchema = z.object({
  companies: z.array(company).default([]),
  relations: z.array(relation).default([]),
  style:     style.optional(),
});

// опции рендера из query. Фильтры продукта (поиск, суммы, период) сюда не входят —
// они живут в панели ФинИнфо и приезжают уже отфильтрованным payload.
const optionsSchema = z.object({
  flow: z.enum(['all', 'goods', 'money']).default('all'),      // что показываем: всё / товар / деньги
  mode: z.enum(['turnover', 'balance']).default('turnover'),   // какая цифра подписана у дуги
});

// query приходит строками -> opts для buildGraph
const optionsToOpts = (query) => {
  const o = optionsSchema.parse(query || {});
  return { flow: o.flow, mode: o.mode };
};

module.exports = { payloadSchema, optionsSchema, optionsToOpts };
