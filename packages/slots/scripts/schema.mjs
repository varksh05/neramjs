/** JSON Schema (2020-12) for a slots config. The engine's own checks are stricter: this is for forms and editors. */
export function schema(version) {
  const clock = '(?:[01]?\\d|2[0-3]):[0-5]\\d|24:00'
  const day = 'sun|mon|tue|wed|thu|fri|sat'
  const dayKey = `^(?:daily|(?:${day})(?:-(?:${day}))?)(?:,(?:daily|(?:${day})(?:-(?:${day}))?))*$`
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: `https://unpkg.com/@neramjs/slots@${version}/schema.json`,
    title: '@neramjs/slots config',
    type: 'object',
    required: ['tz', 'hours'],
    additionalProperties: false,
    properties: {
      tz: { type: 'string', description: 'The zone the opening hours are in, such as "Asia/Kolkata".' },
      duration: { $ref: '#/$defs/length', description: 'Default slot length.' },
      gap: { $ref: '#/$defs/length', description: 'Default gap between slots.' },
      step: { $ref: '#/$defs/length', description: 'Default distance between slot starts. Overrides duration + gap.' },
      hours: { $ref: '#/$defs/hours' },
      breaks: { $ref: '#/$defs/breaks' },
      holidays: { type: 'array', items: { $ref: '#/$defs/date' }, description: 'Dates that are closed all day.' },
      dates: {
        type: 'object',
        description: 'Special hours for one date. [] closes it.',
        propertyNames: { $ref: '#/$defs/date' },
        additionalProperties: { $ref: '#/$defs/windows' },
      },
      periods: { type: 'array', items: { $ref: '#/$defs/period' }, description: 'Other hours between dates, or from a date onwards.' },
      blocked: { type: 'array', items: { $ref: '#/$defs/timeRange' }, description: 'One-off ranges that can\'t be booked.' },
      minNotice: { $ref: '#/$defs/length', description: 'How soon people can book.' },
      maxAdvance: { anyOf: [{ $ref: '#/$defs/length' }, { type: 'null' }], description: 'How far ahead people can book.' },
    },
    $defs: {
      clockRange: { type: 'string', pattern: `^(?:${clock})-(?:${clock})$`, examples: ['09:00-13:00'] },
      date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', examples: ['2026-12-25'] },
      length: {
        description: 'Whole minutes, an ISO 8601 duration such as "PT2H", or a duration object such as { "hours": 2 }.',
        anyOf: [
          { type: 'integer', minimum: 0 },
          { type: 'string', pattern: '^-?P' },
          {
            type: 'object',
            additionalProperties: false,
            properties: Object.fromEntries(['years', 'months', 'weeks', 'days', 'hours', 'minutes', 'seconds', 'milliseconds'].map((u) => [u, { type: 'number' }])),
          },
        ],
      },
      window: {
        anyOf: [
          { $ref: '#/$defs/clockRange' },
          {
            type: 'object',
            additionalProperties: false,
            properties: {
              time: { $ref: '#/$defs/clockRange' },
              from: { type: 'string', pattern: `^(?:${clock})$` },
              to: { type: 'string', pattern: `^(?:${clock})$` },
              duration: { $ref: '#/$defs/length' },
              gap: { $ref: '#/$defs/length' },
              step: { $ref: '#/$defs/length' },
              label: { type: 'string' },
              breaks: { type: 'array', items: { $ref: '#/$defs/clockRange' } },
            },
          },
        ],
      },
      windows: { type: 'array', items: { $ref: '#/$defs/window' } },
      hours: {
        type: 'object',
        description: 'Windows per group of days, such as "mon-fri" or "sat,sun". Later keys win.',
        propertyNames: { pattern: dayKey },
        additionalProperties: { $ref: '#/$defs/windows' },
      },
      breaks: {
        type: 'object',
        description: 'Breaks per group of days. Every matching key adds its breaks.',
        propertyNames: { pattern: dayKey },
        additionalProperties: { type: 'array', items: { $ref: '#/$defs/clockRange' } },
      },
      period: {
        type: 'object',
        required: ['from', 'hours'],
        additionalProperties: false,
        properties: {
          from: { $ref: '#/$defs/date' },
          until: { anyOf: [{ $ref: '#/$defs/date' }, { type: 'null' }] },
          label: { type: 'string' },
          hours: { $ref: '#/$defs/hours' },
          breaks: { $ref: '#/$defs/breaks' },
          duration: { $ref: '#/$defs/length' },
          gap: { $ref: '#/$defs/length' },
          step: { $ref: '#/$defs/length' },
        },
      },
      timeRange: {
        anyOf: [
          { type: 'object', required: ['start', 'end'], additionalProperties: false, properties: { start: { type: ['string', 'number'] }, end: { type: ['string', 'number'] } } },
          { type: 'array', minItems: 2, maxItems: 2, items: { type: ['string', 'number'] } },
        ],
      },
    },
  }
}
