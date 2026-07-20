// SDK types are loose in beta; runtime API matches docs
// eslint-disable-next-line @typescript-eslint/no-require-imports
import { HttpTransport, InfoClient, ExchangeClient } from '@hotstuff-labs/ts-sdk';
import { createWalletClient, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { mainnet } from 'viem/chains';
import { BotConfig } from './config';
import { Candlestick } from './indicators';

export interface InstrumentMeta {
  id: number;
  name: string;
  lotSize: number;
  tickSize: number;
  maxLeverage: number;
  minNotionalUsd: number;
}

export class HotstuffBotClient {
  public info: any;
  public exchange: any = null;
  public address: `0x${string}`;
  private config: BotConfig;
  private instrumentCache = new Map<number, InstrumentMeta>();

  constructor(config: BotConfig) {
    this.config = config;
    const account = privateKeyToAccount(config.privateKey);
    this.address = account.address;

    // Default SDK timeout is 3s — mainnet instruments/chart often need more
    const transport = new HttpTransport({ isTestnet: config.isTestnet, timeout: 30_000 });
    this.info = new InfoClient({ transport } as any);

    const wallet = createWalletClient({
      account,
      chain: mainnet,
      transport: http(),
    });

    this.exchange = new ExchangeClient({ transport, wallet } as any);
  }

  public async initialize(): Promise<void> {
    console.log(
      `Hotstuff client ready | network=${this.config.isTestnet ? 'TESTNET' : 'MAINNET'} | wallet=${this.address}`
    );
    // Warm instrument metadata
    await this.loadInstruments(this.config.targetInstrumentIds);
  }

  public async loadInstruments(ids: number[]): Promise<void> {
    const res: any = await this.info.instruments({ type: 'perps' } as any);
    const list: any[] = res?.perps || res || [];
    for (const p of list) {
      const id = Number(p.id);
      if (!ids.includes(id) && ids.length > 0) {
        // still cache all for convenience
      }
      this.instrumentCache.set(id, {
        id,
        name: String(p.name),
        lotSize: Number(p.lot_size),
        tickSize: Number(p.tick_size),
        maxLeverage: Number(p.max_leverage),
        minNotionalUsd: Number(p.min_notional_usd ?? 10),
      });
    }
    for (const id of ids) {
      if (!this.instrumentCache.has(id)) {
        console.warn(`Instrument id ${id} not found in perps list`);
      } else {
        const m = this.instrumentCache.get(id)!;
        console.log(`  market ${id}: ${m.name} lot=${m.lotSize} tick=${m.tickSize} maxLev=${m.maxLeverage}`);
      }
    }
  }

  public getInstrument(id: number): InstrumentMeta | undefined {
    return this.instrumentCache.get(id);
  }

  /**
   * Fetch OHLCV. symbol = instrument id as string (Hotstuff chart API).
   * resolution: "5" | "15" | "60" | ...
   */
  public async getCandles(
    instrumentId: number,
    resolution: string,
    lookbackDays = 7
  ): Promise<Candlestick[]> {
    const to = Date.now();
    const from = Math.floor((to - lookbackDays * 24 * 3600 * 1000) / 1000);

    const raw: any = await this.info.chart({
      symbol: String(instrumentId),
      chart_type: 'mark',
      resolution,
      from,
      to,
    } as any);

    const rows: any[] = Array.isArray(raw) ? raw : raw?.data || raw?.candles || [];
    return rows
      .map((r) => ({
        timestamp: Math.floor(Number(r.time) / 1000), // indicators use seconds
        open: Number(r.open),
        high: Number(r.high),
        low: Number(r.low),
        close: Number(r.close),
        volume0: Number(r.volume ?? 0),
        volume1: 0,
        last_trade_id: 0,
      }))
      .filter((c) => isFinite(c.close) && c.timestamp > 0)
      .sort((a, b) => a.timestamp - b.timestamp);
  }

  public async getMarkPrice(instrumentId: number): Promise<number> {
    const meta = this.getInstrument(instrumentId);
    const symbol = meta?.name || String(instrumentId);
    try {
      const t: any = await this.info.ticker({ symbol } as any);
      const row = Array.isArray(t) ? t[0] : t;
      const px = Number(row?.mark_price ?? row?.mid_price ?? row?.index_price);
      if (isFinite(px) && px > 0) return px;
    } catch {
      /* fall through */
    }
    const candles = await this.getCandles(instrumentId, '5', 1);
    return candles[candles.length - 1]?.close ?? 0;
  }

  public async accountSummary(): Promise<unknown> {
    return this.info.accountSummary({
      user: this.address,
      collateralID: 1,
    } as any);
  }

  public async positions(): Promise<unknown> {
    return this.info.positions({
      user: this.address,
      collateralID: 1,
    } as any);
  }

  /** Round size to lot_size multiples as string. */
  public formatSize(instrumentId: number, humanSize: number): string {
    const meta = this.getInstrument(instrumentId);
    const lot = meta?.lotSize ?? 0.00001;
    const steps = Math.max(1, Math.round(humanSize / lot));
    const sized = steps * lot;
    // avoid float junk
    const decimals = Math.max(0, (lot.toString().split('.')[1] || '').length);
    return sized.toFixed(decimals);
  }

  /** Round price to tick_size. */
  public formatPrice(instrumentId: number, price: number): string {
    const meta = this.getInstrument(instrumentId);
    const tick = meta?.tickSize ?? 1;
    const rounded = Math.round(price / tick) * tick;
    const decimals = Math.max(0, (tick.toString().split('.')[1] || '').length);
    return rounded.toFixed(decimals);
  }

  /**
   * Market entry + reduce-only SL + TP (Hotstuff placeOrder batch).
   */
  public async placeEntryWithSlTp(args: {
    instrumentId: number;
    side: 'b' | 's'; // buy / sell
    size: string;
    entryPrice: string; // reference for market
    stopLoss: string;
    takeProfit: string;
  }): Promise<unknown> {
    if (!this.exchange) throw new Error('Exchange client not ready');

    const expiresAfter = Date.now() + 60_000;
    const cloidBase = `hs-${Date.now().toString(16)}`;

    // Entry market
    const entryOrder = {
      instrumentId: args.instrumentId,
      side: args.side,
      positionSide: 'BOTH' as const,
      price: args.entryPrice,
      size: args.size,
      tif: 'IOC' as const,
      ro: false,
      po: false,
      cloid: `${cloidBase}-e`,
      triggerPx: '',
      isMarket: true,
      tpsl: '',
      grouping: '',
    };

    // Stop loss (trigger, reduce-only, opposite side)
    const slSide = args.side === 'b' ? 's' : 'b';
    const slOrder = {
      instrumentId: args.instrumentId,
      side: slSide as 'b' | 's',
      positionSide: 'BOTH' as const,
      price: args.stopLoss,
      size: args.size,
      tif: 'IOC' as const,
      ro: true,
      po: false,
      cloid: `${cloidBase}-sl`,
      triggerPx: args.stopLoss,
      isMarket: true,
      tpsl: 'sl',
      grouping: 'position',
    };

    const tpOrder = {
      instrumentId: args.instrumentId,
      side: slSide as 'b' | 's',
      positionSide: 'BOTH' as const,
      price: args.takeProfit,
      size: args.size,
      tif: 'IOC' as const,
      ro: true,
      po: false,
      cloid: `${cloidBase}-tp`,
      triggerPx: args.takeProfit,
      isMarket: true,
      tpsl: 'tp',
      grouping: 'position',
    };

    return this.exchange.placeOrder({
      orders: [entryOrder, slOrder, tpOrder],
      expiresAfter,
    } as any);
  }
}
