/**
 * Tests for StreamOutlierDetector
 * Run with: node --experimental-vm-modules node_modules/.bin/jest utils/streamOutlierDetector.test.js
 */
import { StreamOutlierDetector, detectOutliers } from './streamOutlierDetector.js';

describe('StreamOutlierDetector – Z-score', () => {
  test('flags a spike far from the mean', () => {
    const detector = new StreamOutlierDetector({ method: 'zscore', zThreshold: 3 });
    const normal = Array.from({ length: 50 }, () => Math.random()); // 0–1
    normal.forEach((v) => detector.process(v));
    const result = detector.process(100); // massive spike
    expect(result.isOutlier).toBe(true);
    expect(Math.abs(result.zScore)).toBeGreaterThan(3);
  });

  test('does not flag values within normal range', () => {
    const detector = new StreamOutlierDetector({ method: 'zscore', warmup: 5 });
    const values = [10, 11, 10.5, 9.8, 10.2, 10.1];
    const results = values.map((v) => detector.process(v));
    const outliers = results.filter((r) => r.isOutlier);
    expect(outliers).toHaveLength(0);
  });
});

describe('StreamOutlierDetector – IQR', () => {
  test('flags extreme low/high values', () => {
    const detector = new StreamOutlierDetector({ method: 'iqr', windowSize: 20, warmup: 5 });
    const normal = Array.from({ length: 20 }, (_, i) => i + 1); // 1..20
    normal.forEach((v) => detector.process(v));
    const outlier = detector.process(1000);
    expect(outlier.iqrOutlier).toBe(true);
  });
});

describe('detectOutliers convenience function', () => {
  test('returns correct outlier indices', () => {
    const stream = [...Array.from({ length: 50 }, () => 5 + Math.random()), 500, -500];
    const outliers = detectOutliers(stream, { warmup: 10 });
    const indices = outliers.map((o) => o.index);
    expect(indices).toContain(50); // 500
    expect(indices).toContain(51); // -500
  });
});
