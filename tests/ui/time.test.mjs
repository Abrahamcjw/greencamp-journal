import assert from 'node:assert/strict'
import test from 'node:test'
import { formatRelativeTime, timeGroupKey, toDatetimeLocal, fromDatetimeLocal, validTimestamp } from '../../shared/time.ts'

test('native iPhone relative time formatting and grouping', () => {
  const now = new Date(2026, 11, 10, 16, 0, 0) // 2026-12-10 16:00 local
  assert.equal(formatRelativeTime('2026-12-10T14:30:00', now), '今天 14:30')
  assert.equal(formatRelativeTime('2026-12-09T09:15:00', now), '昨天 09:15')
  assert.equal(formatRelativeTime('2026-12-07T18:05:00', now), '3天前 18:05')
  assert.equal(formatRelativeTime('2026-11-20T08:00:00', now), '11月20日 08:00')
  assert.equal(formatRelativeTime('2025-05-01', now), '2025年5月1日')

  assert.equal(timeGroupKey('2026-12-10T14:30:00', now).label, '今天')
  assert.equal(timeGroupKey('2026-12-09T09:15:00', now).label, '昨天')
  assert.equal(timeGroupKey('2026-12-07T18:05:00', now).label, '本周')
  assert.equal(timeGroupKey('2026-11-20T08:00:00', now).label, '2026年11月')

  assert.equal(validTimestamp('2026:12:10 14:30:00'), true)
  assert.equal(validTimestamp('not-a-date'), false)
  const local = toDatetimeLocal('2026-12-10T14:30:00')
  assert.equal(local, '2026-12-10T14:30')
  assert.ok(fromDatetimeLocal(local)?.includes('2026-12-10'))
})
