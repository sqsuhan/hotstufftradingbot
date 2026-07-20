# hotstufftradingbot

Automated **ICT/SMC-style** trading bot for **[Hotstuff](https://www.hotstuff.trade) perpetual markets** — same strategy loop as [lightertradingbot](https://github.com/sqsuhan/lightertradingbot):

- 1H fractal bias  
- 5m change in state of delivery (CSD)  
- Entry when they align  
- SL = 15m swing · TP = **2R** (configurable)  
- Optional **Telegram** alerts  

**By sqsuhan**

---

## ⚠ MAINNET = REAL MONEY

This bot targets **Hotstuff mainnet** (`api.hotstuff.trade`) by default.

| Setting | Meaning |
|---------|---------|
| `DRY_RUN=true` (default) | Signals only — **no orders** |
| `DRY_RUN=false` | **Live** market + SL/TP orders with real USDC |

Start dry-run. Only go live when you understand liquidation risk.

---

## Features

- `@hotstuff-labs/ts-sdk` + viem wallet signing  
- Multi-instrument (`TARGET_INSTRUMENT_IDS`)  
- Dry-run mode  
- Telegram: start / signal / fill / failure  
- `bot.sh` start/stop/logs (like lighter bot)

## Requirements

- Node.js 18+  
- Hotstuff account with USDC on **mainnet**  
- Ethereum private key for that account (or an approved agent key)

## Quick start

```bash
git clone https://github.com/sqsuhan/hotstufftradingbot.git
cd hotstufftradingbot
cp .env.example .env
# edit .env — PRIVATE_KEY, keep DRY_RUN=true first

npm install
npm run build
npm start
# or:
chmod +x bot.sh && ./bot.sh install && ./bot.sh start
```

## Configuration (`.env`)

| Variable | Description |
|----------|-------------|
| `PRIVATE_KEY` | `0x…` key that owns the Hotstuff account |
| `HOTSTUFF_IS_TESTNET` | `false` = mainnet (default for this bot) |
| `TARGET_INSTRUMENT_IDS` | e.g. `1` = BTC-PERP, `2` = ETH-PERP, `1,2` both |
| `TARGET_POSITION_USD` | Notional per trade (default `50`) |
| `LEVERAGE` | Logged / for your reference (set leverage in app too) |
| `DRY_RUN` | `true` = no live orders (default) |
| `TAKE_PROFIT_R` | TP multiple of risk (default `2`) |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | Optional alerts |

### Instrument IDs (mainnet perps)

| ID | Market |
|----|--------|
| 1 | BTC-PERP |
| 2 | ETH-PERP |
| 3 | SOL-PERP |
| 4 | GOLD-PERP |

Confirm anytime via API: `instruments` method on `https://api.hotstuff.trade/info`.

## Strategy (same as lighter bot)

Every ~60s per market:

1. Fetch 1H / 15m / 5m mark candles  
2. New 1H fractal → HTF bias  
3. CSD on 5m vs 15m swings  
4. Bias + CSD align → market entry + SL + TP  

| | Rule |
|--|------|
| **SL** | Recent 15m swing low (long) / high (short) |
| **TP** | `TAKE_PROFIT_R × R` from entry |
| **R** | `\|entry − SL\|` |

Experimental — not financial advice.

## Positions / balance

```bash
npm run positions
```

## Safety

- Default **`DRY_RUN=true`**  
- Never commit `.env`  
- Prefer a dedicated wallet / Hotstuff agent key  
- Size small; leverage liquidates  

## Layout

```
src/
  index.ts      # entry
  config.ts     # env
  client.ts     # Hotstuff SDK + chart/orders
  strategy.ts   # ICT loop
  indicators.ts # fractal / swings / CSD
  telegram.ts
  positions.ts
bot.sh
```

## License

Private / personal use. Trade at your own risk.

**Made by sqsuhan**
