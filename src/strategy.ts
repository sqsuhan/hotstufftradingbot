import { HotstuffBotClient } from './client';
import { BotConfig } from './config';
import { detectFractal, detectRecentSwingPoints, detectCSD, Fractal, SwingPoint } from './indicators';
import { TelegramNotifier } from './telegram';

interface MarketState {
  currentBias: 'bullish' | 'bearish' | null;
  lastFractal: Fractal | null;
}

interface TradeLevels {
  entry: number;
  stopLoss: number;
  takeProfit: number;
  risk: number;
}

const CANDLE_FETCH_TIMEOUT_MS = 20_000;
const BETWEEN_MARKETS_MS = 500;
const POST_ORDER_COOLDOWN_MS = 3_000;

export class TradingStrategy {
  private client: HotstuffBotClient;
  private config: BotConfig;
  private telegram: TelegramNotifier;
  private intervalId: NodeJS.Timeout | null = null;
  private isProcessing = false;
  private lastOrderAt = 0;
  private marketStates: Map<number, MarketState> = new Map();

  constructor(client: HotstuffBotClient, config: BotConfig) {
    this.client = client;
    this.config = config;
    this.telegram = new TelegramNotifier(config.telegramBotToken, config.telegramChatId);
    for (const id of config.targetInstrumentIds) {
      this.marketStates.set(id, { currentBias: null, lastFractal: null });
    }
  }

  public async start(): Promise<void> {
    console.log(
      `Starting ICT/SMC strategy on Hotstuff ${this.config.isTestnet ? 'TESTNET' : 'MAINNET'} | instruments=${this.config.targetInstrumentIds.join(',')}`
    );
    await this.client.initialize();

    await this.telegram.send(
      [
        'hotstufftradingbot started',
        `Network: ${this.config.isTestnet ? 'TESTNET' : 'MAINNET (REAL MONEY)'}`,
        `Wallet: ${this.client.address}`,
        `Instruments: ${this.config.targetInstrumentIds.join(', ')}`,
        `Size: ~$${this.config.targetPositionUsd} | Lev: ${this.config.leverage}x`,
        `SL: 15m swing | TP: ${this.config.takeProfitR}R`,
        `Dry run: ${this.config.dryRun}`,
      ].join('\n')
    );

    const ms = this.config.loopIntervalSec * 1000;
    this.intervalId = setInterval(() => {
      this.runAnalysisLoop().catch((err) => console.error('Error in scheduled loop:', err));
    }, ms);

    await this.runAnalysisLoop();
  }

  public async stop(): Promise<void> {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  private async withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`timeout after ${ms}ms: ${label}`)), ms);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }

  private computeLevels(
    isShort: boolean,
    entry: number,
    m15Swings: { high: SwingPoint | null; low: SwingPoint | null }
  ): TradeLevels | null {
    if (isShort) {
      if (!m15Swings.high) {
        console.log('Skip SHORT: no 15m swing high for SL');
        return null;
      }
      const stopLoss = m15Swings.high.price;
      const risk = stopLoss - entry;
      if (risk <= 0) {
        console.log(`Skip SHORT: SL ${stopLoss} not above entry ${entry}`);
        return null;
      }
      return {
        entry,
        stopLoss,
        takeProfit: entry - this.config.takeProfitR * risk,
        risk,
      };
    }
    if (!m15Swings.low) {
      console.log('Skip LONG: no 15m swing low for SL');
      return null;
    }
    const stopLoss = m15Swings.low.price;
    const risk = entry - stopLoss;
    if (risk <= 0) {
      console.log(`Skip LONG: SL ${stopLoss} not below entry ${entry}`);
      return null;
    }
    return {
      entry,
      stopLoss,
      takeProfit: entry + this.config.takeProfitR * risk,
      risk,
    };
  }

  private computeSize(instrumentId: number, entryPrice: number): { human: number; sizeStr: string; notional: number } {
    const meta = this.client.getInstrument(instrumentId);
    const minNotional = meta?.minNotionalUsd ?? 10;
    const notional = Math.max(this.config.targetPositionUsd, minNotional);
    if (entryPrice <= 0) throw new Error('entry price is 0');
    const human = notional / entryPrice;
    const sizeStr = this.client.formatSize(instrumentId, human);
    const finalHuman = parseFloat(sizeStr);
    return { human: finalHuman, sizeStr, notional: finalHuman * entryPrice };
  }

  private async runAnalysisLoop(): Promise<void> {
    if (this.isProcessing) {
      console.log('[loop] skip — previous cycle still running');
      return;
    }
    this.isProcessing = true;
    console.log(`[loop] begin instruments=${this.config.targetInstrumentIds.join(',')}`);

    try {
      for (const instrumentId of this.config.targetInstrumentIds) {
        const state = this.marketStates.get(instrumentId);
        if (!state) continue;
        const name = this.client.getInstrument(instrumentId)?.name ?? String(instrumentId);

        try {
          console.log(`[${name}] fetching candles...`);
          const [h1Candles, m15Candles, m5Candles] = await Promise.all([
            this.withTimeout(this.client.getCandles(instrumentId, '60'), CANDLE_FETCH_TIMEOUT_MS, `${name} 1h`),
            this.withTimeout(this.client.getCandles(instrumentId, '15'), CANDLE_FETCH_TIMEOUT_MS, `${name} 15m`),
            this.withTimeout(this.client.getCandles(instrumentId, '5'), CANDLE_FETCH_TIMEOUT_MS, `${name} 5m`),
          ]);
          console.log(
            `[${name}] candles ok h1=${h1Candles.length} m15=${m15Candles.length} m5=${m5Candles.length}`
          );

          const h1Fractal = detectFractal(h1Candles);
          if (h1Fractal && h1Fractal.time !== state.lastFractal?.time) {
            state.lastFractal = h1Fractal;
            state.currentBias = h1Fractal.type;
            console.log(
              `[${name}] [HTF BIAS] new 1H ${h1Fractal.type} fractal @ ${new Date(h1Fractal.time * 1000).toLocaleString()}`
            );
          }

          const m15Swings = detectRecentSwingPoints(m15Candles);
          const csd = detectCSD(m5Candles, m15Swings);
          if (csd) console.log(`[${name}] [CSD] ${csd} on 5m`);

          if (state.currentBias && csd) {
            if (state.currentBias === 'bearish' && csd === 'bearish') {
              console.log(`[${name}] >>> ICT aligned BEARISH — SELL`);
              const entry = m5Candles[m5Candles.length - 1].close;
              const levels = this.computeLevels(true, entry, m15Swings);
              if (levels) {
                const ok = await this.executeTrade(instrumentId, true, levels);
                if (ok) state.currentBias = null;
              }
            } else if (state.currentBias === 'bullish' && csd === 'bullish') {
              console.log(`[${name}] >>> ICT aligned BULLISH — BUY`);
              const entry = m5Candles[m5Candles.length - 1].close;
              const levels = this.computeLevels(false, entry, m15Swings);
              if (levels) {
                const ok = await this.executeTrade(instrumentId, false, levels);
                if (ok) state.currentBias = null;
              }
            }
          }
        } catch (err) {
          console.error(`Error processing ${name}:`, err);
        }

        await this.sleep(BETWEEN_MARKETS_MS);
      }
    } catch (err) {
      console.error('Error during analysis loop:', err);
    } finally {
      this.isProcessing = false;
      console.log('[loop] end');
    }
  }

  private async awaitOrderCooldown(): Promise<void> {
    if (this.lastOrderAt <= 0) return;
    const remaining = POST_ORDER_COOLDOWN_MS - (Date.now() - this.lastOrderAt);
    if (remaining > 0) {
      console.log(`[order] cooldown ${remaining}ms`);
      await this.sleep(remaining);
    }
  }

  /** isShort=true → sell, isShort=false → buy */
  private async executeTrade(instrumentId: number, isShort: boolean, levels: TradeLevels): Promise<boolean> {
    const name = this.client.getInstrument(instrumentId)?.name ?? String(instrumentId);
    const side = isShort ? 'SELL' : 'BUY';
    const { entry, stopLoss, takeProfit, risk } = levels;
    const sizing = this.computeSize(instrumentId, entry);

    const levelSummary = [
      `Market: ${name} (${instrumentId})`,
      `Side: ${side}`,
      `Entry ~ ${entry}`,
      `SL (15m swing) ${stopLoss}`,
      `TP (${this.config.takeProfitR}R) ${takeProfit}`,
      `R=${risk.toFixed(4)}`,
      `Size: ${sizing.sizeStr} (~$${sizing.notional.toFixed(2)})`,
      `Network: ${this.config.isTestnet ? 'TESTNET' : 'MAINNET'}`,
      `Dry run: ${this.config.dryRun}`,
    ].join('\n');

    if (this.config.dryRun) {
      const msg = `[DRY RUN]\n${levelSummary}`;
      console.log(msg);
      await this.telegram.send(msg);
      return true;
    }

    await this.awaitOrderCooldown();

    const entryPx = this.client.formatPrice(instrumentId, entry);
    const slPx = this.client.formatPrice(instrumentId, stopLoss);
    const tpPx = this.client.formatPrice(instrumentId, takeProfit);

    console.log(`[${name}] LIVE order ${side} size=${sizing.sizeStr} entry=${entryPx} sl=${slPx} tp=${tpPx}`);

    try {
      const result = await this.client.placeEntryWithSlTp({
        instrumentId,
        side: isShort ? 's' : 'b',
        size: sizing.sizeStr,
        entryPrice: entryPx,
        stopLoss: slPx,
        takeProfit: tpPx,
      });
      this.lastOrderAt = Date.now();
      console.log(`[${name}] order result:`, JSON.stringify(result).slice(0, 500));
      await this.telegram.send(`[FILLED / SUBMITTED]\n${levelSummary}\nResult: ${JSON.stringify(result).slice(0, 300)}`);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[${name}] order failed:`, msg);
      await this.telegram.send(`[ORDER FAILED]\n${levelSummary}\nError: ${msg}`);
      return false;
    }
  }
}
