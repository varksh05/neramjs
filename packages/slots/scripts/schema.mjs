/** JSON Schema (2020-12) for a slots config. The engine's own checks are stricter: this is for forms and editors. */
export function schema(version) {
  // 00:00 to 48:00: past 24:00 is the next morning, as in transit timetables
  const clock = '(?:[0-3]?\\d|4[0-7]):[0-5]\\d|48:00'
  const day = 'sun|mon|tue|wed|thu|fri|sat'
  const dayKey = `^(?:daily|(?:${day})(?:-(?:${day}))?)(?:,(?:daily|(?:${day})(?:-(?:${day}))?))*$`
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: `https://unpkg.com/@neramjs/slots@${version}/schema.json`,
    title: '@neramjs/slots config',
    type: 'object',
    required: ['tz'],
    anyOf: [{ required: ['hours'] }, { required: ['sessions'] }, { required: ['recurring'] }],
    additionalProperties: false,
    properties: {
      tz: { type: 'string', description: 'The zone the opening hours are in, such as "Asia/Kolkata".' },
      duration: { $ref: '#/$defs/length', description: 'Default slot length. Left out, slots are one step long. A query can give its own.' },
      gap: { $ref: '#/$defs/length', description: 'Default gap between slots.' },
      step: { $ref: '#/$defs/length', description: 'Default distance between slot starts. Overrides duration + gap.' },
      capacity: { $ref: '#/$defs/capacity' },
      salesOpen: { $ref: '#/$defs/salesOpen' },
      hours: { $ref: '#/$defs/hours' },
      sessions: { type: 'array', items: { $ref: '#/$defs/session' }, description: 'Shows, classes or events at set times: one slot each. With sessions, hours can be left out.' },
      recurring: { type: 'array', items: { $ref: '#/$defs/recurring' }, description: 'Repeat rules (RFC 5545 RRULE) for days a weekly table can\'t say. Needs rrule from @neramjs/recur.' },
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
      clockRange: {
        type: 'string', pattern: `^(?:${clock})-(?:${clock})$`, examples: ['09:00-13:00', '22:00-06:00'],
        description: 'A range that ends before it starts runs into the next day, and belongs to the day it opens.',
      },
      date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', examples: ['2026-12-25'] },
      capacity: {
        description: 'How many bookings each slot holds: a whole number from 1 (1 by default), or places per ticket type such as { "standard": 150, "vip": 20 }.',
        anyOf: [
          { type: 'integer', minimum: 1 },
          { type: 'object', minProperties: 1, maxProperties: 50, additionalProperties: { type: 'integer', minimum: 0 } },
        ],
      },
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
              capacity: { $ref: '#/$defs/capacity' },
              salesOpen: { $ref: '#/$defs/salesOpen' },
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
          capacity: { $ref: '#/$defs/capacity' },
          salesOpen: { $ref: '#/$defs/salesOpen' },
        },
      },
      session: {
        type: 'object',
        required: ['start'],
        additionalProperties: false,
        properties: {
          id: { type: 'string', minLength: 1, description: 'Unique. Bookings name it as { session: id }.' },
          start: { type: ['string', 'number'], description: 'A time in tz, such as "2027-04-09T19:15".', examples: ['2027-04-09T19:15'] },
          duration: { $ref: '#/$defs/length', description: 'Left out, the config\'s duration (or step).' },
          label: { type: 'string' },
          capacity: { $ref: '#/$defs/capacity' },
          salesOpen: { $ref: '#/$defs/salesOpen' },
        },
      },
      recurring: {
        type: 'object',
        required: ['rule', 'from'],
        additionalProperties: false,
        oneOf: [{ required: ['hours'] }, { required: ['closed'] }, { required: ['breaks'] }],
        properties: {
          rule: { type: 'string', examples: ['FREQ=WEEKLY;INTERVAL=2;BYDAY=SA', 'FREQ=MONTHLY;BYDAY=1MO'] },
          from: { $ref: '#/$defs/date', description: 'The first day the rule can hit, and the day it counts from.' },
          until: { anyOf: [{ $ref: '#/$defs/date' }, { type: 'null' }] },
          label: { type: 'string' },
          hours: { $ref: '#/$defs/windows', description: 'The day\'s windows instead of its usual ones.' },
          closed: { const: true },
          breaks: { type: 'array', items: { $ref: '#/$defs/clockRange' }, description: 'Breaks cut from the day\'s usual windows.' },
        },
      },
      resourceConfig: {
        title: '@neramjs/slots resource config',
        description: 'For createResourceEngine(): services and the resources that offer them, each with its own schedule.',
        type: 'object',
        required: ['tz', 'services', 'resources'],
        additionalProperties: false,
        properties: {
          tz: { type: 'string' },
          step: { $ref: '#/$defs/length', description: 'Distance between start times. 15 minutes by default.' },
          minNotice: { $ref: '#/$defs/length' },
          maxAdvance: { anyOf: [{ $ref: '#/$defs/length' }, { type: 'null' }] },
          salesOpen: { $ref: '#/$defs/salesOpen' },
          holidays: { type: 'array', items: { $ref: '#/$defs/date' }, description: 'Days every resource is closed.' },
          assign: { enum: ['first', 'least-busy'], description: 'Who verify() gives a booking to when several are free.' },
          services: {
            type: 'object', minProperties: 1,
            additionalProperties: {
              type: 'object', required: ['duration'], additionalProperties: false,
              properties: { duration: { $ref: '#/$defs/length' }, after: { $ref: '#/$defs/length', description: 'Clean-up time the resource needs after it.' }, label: { type: 'string' } },
            },
          },
          resources: {
            type: 'array', minItems: 1,
            items: {
              type: 'object', required: ['id', 'services'], additionalProperties: false,
              properties: {
                id: { type: 'string', minLength: 1 },
                label: { type: 'string' },
                services: { type: 'array', minItems: 1, items: { type: 'string' } },
                hours: { $ref: '#/$defs/hours' },
                breaks: { $ref: '#/$defs/breaks' },
                holidays: { type: 'array', items: { $ref: '#/$defs/date' } },
                dates: { type: 'object', propertyNames: { $ref: '#/$defs/date' }, additionalProperties: { $ref: '#/$defs/windows' } },
                periods: { type: 'array', items: { $ref: '#/$defs/period' } },
                blocked: { type: 'array', items: { $ref: '#/$defs/timeRange' } },
                capacity: { $ref: '#/$defs/capacity' },
                sessions: { type: 'array', items: { $ref: '#/$defs/session' } },
                recurring: { type: 'array', items: { $ref: '#/$defs/recurring' } },
              },
            },
          },
        },
      },
      salesOpen: {
        type: ['string', 'number'], examples: ['2027-03-01T10:00'],
        description: 'When booking opens, as a time in tz. Before it, slots are not on sale.',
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
