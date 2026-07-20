export interface Candlestick {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume0: number;
  volume1: number;
  last_trade_id: number;
}

export interface Fractal {
  type: 'bullish' | 'bearish';
  price: number;
  time: number;
  confirmed: boolean;
}

export interface SwingPoint {
  type: 'high' | 'low';
  price: number;
  time: number;
}

/**
 * Detects a 5-bar fractal.
 * A bullish fractal (swing low) has the middle bar low lower than 2 bars on left and right.
 * A bearish fractal (swing high) has the middle bar high higher than 2 bars on left and right.
 * "candle 2 closure" means we need to evaluate this on the close of the 5th candle (index 4).
 */
export const detectFractal = (candles: Candlestick[]): Fractal | null => {
  if (candles.length < 5) return null;

  // We look at the most recently completed 5 candles.
  // indices: 0, 1, 2 (middle), 3, 4
  const c = candles.slice(-5);
  
  const middle = c[2];

  // Bearish Fractal (High)
  if (
    middle.high > c[0].high &&
    middle.high > c[1].high &&
    middle.high > c[3].high &&
    middle.high > c[4].high
  ) {
    return {
      type: 'bearish',
      price: middle.high,
      time: middle.timestamp,
      confirmed: true // Confirmed because candle 4 has closed
    };
  }

  // Bullish Fractal (Low)
  if (
    middle.low < c[0].low &&
    middle.low < c[1].low &&
    middle.low < c[3].low &&
    middle.low < c[4].low
  ) {
    return {
      type: 'bullish',
      price: middle.low,
      time: middle.timestamp,
      confirmed: true
    };
  }

  return null;
};

/**
 * Detects recent 15m swing points (3-bar patterns).
 * Scans backwards to find the most recent swing high and swing low.
 */
export const detectRecentSwingPoints = (candles: Candlestick[]): { high: SwingPoint | null, low: SwingPoint | null } => {
  let recentHigh: SwingPoint | null = null;
  let recentLow: SwingPoint | null = null;

  if (candles.length < 3) return { high: null, low: null };

  // Loop backwards through the candles, looking at 3-bar chunks
  for (let i = candles.length - 2; i >= 1; i--) {
    const left = candles[i - 1];
    const mid = candles[i];
    const right = candles[i + 1];

    if (!recentHigh && mid.high > left.high && mid.high > right.high) {
      recentHigh = { type: 'high', price: mid.high, time: mid.timestamp };
    }

    if (!recentLow && mid.low < left.low && mid.low < right.low) {
      recentLow = { type: 'low', price: mid.low, time: mid.timestamp };
    }

    if (recentHigh && recentLow) break;
  }

  return { high: recentHigh, low: recentLow };
};

/**
 * Detects Change in State of Delivery (CSD) on the 5m chart against 15m swing points.
 * Returns 'bullish' if 5m closes above 15m swing high.
 * Returns 'bearish' if 5m closes below 15m swing low.
 */
export const detectCSD = (
  m5Candles: Candlestick[],
  m15Swings: { high: SwingPoint | null, low: SwingPoint | null }
): 'bullish' | 'bearish' | null => {
  if (m5Candles.length === 0) return null;
  const lastClosed = m5Candles[m5Candles.length - 1];

  // Bullish CSD: 5m candle closes ABOVE the most recent 15m swing high
  if (m15Swings.high && lastClosed.close > m15Swings.high.price) {
    // Ensure the 5m candle actually happened AFTER the swing high was formed
    if (lastClosed.timestamp > m15Swings.high.time) {
      return 'bullish';
    }
  }

  // Bearish CSD: 5m candle closes BELOW the most recent 15m swing low
  if (m15Swings.low && lastClosed.close < m15Swings.low.price) {
    // Ensure the 5m candle actually happened AFTER the swing low was formed
    if (lastClosed.timestamp > m15Swings.low.time) {
      return 'bearish';
    }
  }

  return null;
};
