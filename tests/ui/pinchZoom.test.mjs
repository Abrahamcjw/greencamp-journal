import test from 'node:test'
import assert from 'node:assert/strict'
import { computeRubberBandScale, resolveTargetCols } from '../../src/ui/pinchZoom.ts'

test('computeRubberBandScale tracks 1:1 within bounds and applies soft rubber-band beyond bounds', () => {
  // Within [0.5, 2.0]: exact 1:1 tracking so stopping fingers mid-pinch holds exact scale
  assert.equal(computeRubberBandScale(1.0, 0.5, 2.0), 1.0)
  assert.equal(computeRubberBandScale(1.37, 0.5, 2.0), 1.37)
  assert.equal(computeRubberBandScale(0.73, 0.5, 2.0), 0.73)

  // Beyond max bound: damped rubber-band (> maxScale, < rawRatio)
  const over = computeRubberBandScale(3.2, 0.5, 2.0)
  assert.ok(over > 2.0 && over < 2.5, `expected damped over-scale, got ${over}`)

  // Below min bound: damped rubber-band (< minScale, >= 0.45)
  const under = computeRubberBandScale(0.2, 0.5, 2.0)
  assert.ok(under < 0.5 && under >= 0.45, `expected damped under-scale, got ${under}`)

  // PhotoViewer continuous zoom range [1, 4]: holds exact intermediate scale
  assert.equal(computeRubberBandScale(1.85, 1, 4), 1.85)
  assert.equal(computeRubberBandScale(3.42, 1, 4), 3.42)
})

test('resolveTargetCols respects deadzone and resolves single or multi-step pinch transitions', () => {
  const levels = [1, 2, 3, 4]

  // Inside deadzone (0.88..1.14): stays at current column count
  assert.equal(resolveTargetCols(2, 1.08, levels), 2)
  assert.equal(resolveTargetCols(2, 0.92, levels), 2)

  // Cross zoom-in threshold (>= 1.14): steps to fewer columns (larger cards)
  assert.equal(resolveTargetCols(2, 1.2, levels), 1)
  assert.equal(resolveTargetCols(4, 1.2, levels), 3)
  // Big zoom-in pinch jumps multiple levels smoothly
  assert.equal(resolveTargetCols(4, 2.2, levels), 2)
  assert.equal(resolveTargetCols(4, 3.8, levels), 1)

  // Cross zoom-out threshold (<= 0.88): steps to more columns (smaller cards)
  assert.equal(resolveTargetCols(2, 0.8, levels), 3)
  assert.equal(resolveTargetCols(1, 0.8, levels), 2)
  // Big zoom-out pinch jumps multiple levels smoothly
  assert.equal(resolveTargetCols(1, 0.34, levels), 3)
  assert.equal(resolveTargetCols(1, 0.24, levels), 4)

  // At boundaries: clamps cleanly
  assert.equal(resolveTargetCols(1, 1.8, levels), 1)
  assert.equal(resolveTargetCols(4, 0.5, levels), 4)

  // RecordsView 3-level [1, 2, 3]
  assert.equal(resolveTargetCols(1, 0.78, [1, 2, 3]), 2)
  assert.equal(resolveTargetCols(1, 0.36, [1, 2, 3]), 3)
  assert.equal(resolveTargetCols(3, 1.4, [1, 2, 3]), 2)
  assert.equal(resolveTargetCols(3, 2.8, [1, 2, 3]), 1)
})
