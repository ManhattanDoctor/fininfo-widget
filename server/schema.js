/*
 * Валидация входа сервиса рендеринга (zod) — единый источник истины по формату payload.
 * Согласовано с моделью данных ТЗ (раздел 2).
 *
 *   POST /render        тело  = payload (companies, relations, style) — формат «как есть»
 *   POST /render?...     query = опции рендера (mode, scale, weight) — как переключатели стенда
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

// опции рендера из query — совпадают с переключателями стенда
const optionsSchema = z.object({
  mode:   z.enum(['turnover', 'balance']).default('turnover'),
  scale:  z.enum(['sqrt', 'linear', 'log']).default('sqrt'),
  weight: z.enum(['max', 'sum', 'credit', 'debit']).default('max'),
});

// query приходит строками -> opts для buildGraph (перекрывает payload.style, как в стенде)
const optionsToOpts = (query) => {
  const o = optionsSchema.parse(query || {});
  return {
    mode: o.mode,
    style: { edge: { widthScale: o.scale, weightBy: o.weight }, node: { sizeScale: o.scale } },
  };
};

module.exports = { payloadSchema, optionsSchema, optionsToOpts };
