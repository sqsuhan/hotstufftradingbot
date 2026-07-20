import * as dotenv from 'dotenv';

dotenv.config();

export interface BotConfig {
  isTestnet: boolean;
  privateKey: `0x${string}`;
  targetInstrumentIds: number[];
  leverage: number;
  targetPositionUsd: number;
  dryRun: boolean;
  takeProfitR: number;
  loopIntervalSec: number;
  telegramBotToken?: string;
  telegramChatId?: string;
}

export const loadConfig = (): BotConfig => {
  const isTestnet = process.env.HOTSTUFF_IS_TESTNET === 'true';
  const privateKeyRaw = process.env.PRIVATE_KEY?.trim();
  if (!privateKeyRaw) {
    throw new Error('PRIVATE_KEY is required (Ethereum key that owns your Hotstuff account).');
  }
  const privateKey = (
    privateKeyRaw.startsWith('0x') ? privateKeyRaw : `0x${privateKeyRaw}`
  ) as `0x${string}`;

  const rawIds = process.env.TARGET_INSTRUMENT_IDS || '1';
  const targetInstrumentIds = rawIds
    .split(',')
    .map((id) => parseInt(id.trim(), 10))
    .filter((id) => !isNaN(id));

  if (targetInstrumentIds.length === 0) {
    throw new Error('TARGET_INSTRUMENT_IDS must contain at least one instrument id (e.g. 1=BTC-PERP).');
  }

  const leverage = parseInt(process.env.LEVERAGE || '5', 10);
  const targetPositionUsd = parseFloat(process.env.TARGET_POSITION_USD || '50');
  const dryRun = process.env.DRY_RUN !== 'false'; // default true for safety
  const takeProfitR = parseFloat(process.env.TAKE_PROFIT_R || '2');
  const loopIntervalSec = parseInt(process.env.LOOP_INTERVAL_SEC || '60', 10);

  if (!isFinite(targetPositionUsd) || targetPositionUsd <= 0) {
    throw new Error('TARGET_POSITION_USD must be > 0');
  }
  if (!isFinite(takeProfitR) || takeProfitR <= 0) {
    throw new Error('TAKE_PROFIT_R must be > 0');
  }
  if (!isFinite(leverage) || leverage < 1) {
    throw new Error('LEVERAGE must be >= 1');
  }

  return {
    isTestnet,
    privateKey,
    targetInstrumentIds,
    leverage,
    targetPositionUsd,
    dryRun,
    takeProfitR,
    loopIntervalSec,
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || undefined,
    telegramChatId: process.env.TELEGRAM_CHAT_ID || undefined,
  };
};
