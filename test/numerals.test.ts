import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
const { neram }: typeof import('../src/index.ts') = await import(process.env.NERAM_DIST ? '../dist/index.js' : '../src/index.ts')

const d = neram.tz('2026-12-04 09:05', 'UTC')

describe('numerals', () => {
  test('tokens write 0-9 by default, so machine formats stay machine-readable in any locale', () => {
    assert.equal(d.locale('ar-EG').format('YYYY-MM-DD'), '2026-12-04')
    assert.equal(d.locale('ar-EG').format('D MMMM'), '4 ديسمبر')
  })

  test("{ numerals: 'locale' } writes the locale's digits, as Intl and the L tokens do", () => {
    const ar = d.locale('ar-EG')
    assert.equal(ar.format('D MMMM YYYY', { numerals: 'locale' }), '٤ ديسمبر ٢٠٢٦')
    assert.equal(ar.format('D MMMM YYYY', { numerals: 'locale' }), ar.format('LL'))
    assert.equal(ar.format('HH:mm', { numerals: 'locale' }), '٠٩:٠٥')
    assert.equal(d.locale('bn').format('D MMMM', { numerals: 'locale' }), '৪ ডিসেম্বর')
  })

  test('locales that use 0-9, -u-nu- extensions, literal text and Unix timestamps', () => {
    assert.equal(d.locale('en-GB').format('D MMM YYYY', { numerals: 'locale' }), '4 Dec 2026')
    assert.equal(d.locale('hi-u-nu-deva').format('D', { numerals: 'locale' }), '४')
    assert.equal(d.locale('ar-EG').format('[Room 12] D', { numerals: 'locale' }), 'Room 12 ٤')
    assert.equal(d.locale('ar-EG').format('X', { numerals: 'locale' }), String(d.unix()))
  })

  test("neram.config({ numerals: 'locale' }) sets the default; anything else throws", () => {
    try {
      neram.config({ numerals: 'locale' })
      assert.equal(d.locale('ar-EG').format('D'), '٤')
      assert.equal(d.locale('ar-EG').format('D', { numerals: 'latn' }), '4')
    } finally {
      neram.config({ numerals: 'latn' })
    }
    assert.throws(() => neram.config({ numerals: 'arab' as never }), RangeError)
  })
})
