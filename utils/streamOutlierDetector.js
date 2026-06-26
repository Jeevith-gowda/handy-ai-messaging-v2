/**
 * Global Outlier Detector for Streaming Data
 *
 * Uses two complementary methods:
 *  1. Z-score via Welford's online algorithm (O(1) memory, exact mean/variance)
 *  2. Sliding-window IQR for robust, distribution-agnostic detection
 */

// ── Welford Online Statistics ─────────────────────────────────────────────────

class WelfordStats {
  constructor() {
    this.n = 0;
    this.mean = 0;
    this._M2 = 0; // sum of squared deviations
  }

  update(value) {
    this.n++;
    const delta = value - this.mean;
    this.mean += delta / this.n;
    const delta2 = value - this.mean;
    this._M2 += delta * delta2;
  }

  get variance() {
    return this.n < 2 ? 0 : this._M2 / (this.n - 1);
  }

  get stddev() {
    return Math.sqrt(this.variance);
  }
}

// ── Sliding Window (for IQR) ──────────────────────────────────────────────────

class SlidingWindow {
  constructor(size) {
    this.size = size;
    this.buffer = [];
  }

  push(value) {
    this.buffer.push(value);
    if (this.buffer.length > this.size) this.buffer.shift();
  }

  get sorted() {
    return [...this.buffer].sort((a, b) => a - b);
  }

  percentile(p) {
    const s = this.sorted;
    if (s.length === 0) return 0;
    const idx = (p / 100) * (s.length - 1);
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    return s[lo] + (s[hi] - s[lo]) * (idx - lo);
  }

  get q1() { return this.percentile(25); }
  get q3() { return this.percentile(75); }
  get iqr() { return this.q3 - this.q1; }
  get full() { return this.buffer.length >= this.size; }
}

// ── StreamOutlierDetector ─────────────────────────────────────────────────────

/**
 * Detects global outliers from a numeric data stream.
 *
 * @param {object} options
 * @param {number} [options.zThreshold=3]      - Z-score threshold (|z| > threshold → outlier)
 * @param {number} [options.iqrMultiplier=1.5] - IQR fence multiplier
 * @param {number} [options.windowSize=100]    - Sliding window size for IQR
 * @param {number} [options.warmup=10]         - Minimum points before flagging
 * @param {'zscore'|'iqr'|'both'} [options.method='both'] - Detection method
 */
export class StreamOutlierDetector {
  constructor(options = {}) {
    this.zThreshold    = options.zThreshold    ?? 3;
    this.iqrMultiplier = options.iqrMultiplier ?? 1.5;
    this.windowSize    = options.windowSize    ?? 100;
    this.warmup        = options.warmup        ?? 10;
    this.method        = options.method        ?? 'both';

    this._stats  = new WelfordStats();
    this._window = new SlidingWindow(this.windowSize);
    this._count  = 0;
  }

  /**
   * Feed a single value into the detector.
   *
   * @param {number} value
   * @returns {{ value: number, isOutlier: boolean, zScore: number|null, iqrOutlier: boolean|null, reason: string[] }}
   */
  process(value) {
    this._stats.update(value);
    this._window.push(value);
    this._count++;

    const result = {
      value,
      isOutlier: false,
      zScore: null,
      iqrOutlier: null,
      reason: [],
    };

    if (this._count < this.warmup) return result;

    // Z-score detection
    if (this.method === 'zscore' || this.method === 'both') {
      const sd = this._stats.stddev;
      if (sd > 0) {
        const z = (value - this._stats.mean) / sd;
        result.zScore = z;
        if (Math.abs(z) > this.zThreshold) {
          result.isOutlier = true;
          result.reason.push(`z-score=${z.toFixed(3)} (threshold ±${this.zThreshold})`);
        }
      }
    }

    // IQR detection (only once window is full)
    if ((this.method === 'iqr' || this.method === 'both') && this._window.full) {
      const { q1, q3, iqr } = this._window;
      const fence = this.iqrMultiplier * iqr;
      const lo = q1 - fence;
      const hi = q3 + fence;
      const isIqrOutlier = value < lo || value > hi;
      result.iqrOutlier = isIqrOutlier;
      if (isIqrOutlier) {
        result.isOutlier = true;
        result.reason.push(`iqr-fence=[${lo.toFixed(3)}, ${hi.toFixed(3)}]`);
      }
    }

    return result;
  }

  /**
   * Process an array of values and return only the outliers.
   *
   * @param {number[]} values
   * @returns {Array}
   */
  processAll(values) {
    return values
      .map((v, i) => ({ index: i, ...this.process(v) }))
      .filter((r) => r.isOutlier);
  }

  /** Reset state (start a new stream). */
  reset() {
    this._stats  = new WelfordStats();
    this._window = new SlidingWindow(this.windowSize);
    this._count  = 0;
  }

  get stats() {
    return {
      count:  this._count,
      mean:   this._stats.mean,
      stddev: this._stats.stddev,
    };
  }
}

// ── Convenience factory ───────────────────────────────────────────────────────

/**
 * Create a detector and process a stream in one call.
 *
 * @param {number[]} stream
 * @param {object}  options  - Same as StreamOutlierDetector constructor
 * @returns {Array}          - Detected outlier records
 */
export function detectOutliers(stream, options = {}) {
  return new StreamOutlierDetector(options).processAll(stream);
}
