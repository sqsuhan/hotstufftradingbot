import { loadConfig } from './config';
import { HotstuffBotClient } from './client';
import { TradingStrategy } from './strategy';

try {
  // @ts-expect-error best-effort line buffering when redirected
  process.stdout._handle?.setBlocking?.(true);
  // @ts-expect-error
  process.stderr._handle?.setBlocking?.(true);
} catch {
  /* ignore */
}

async function main() {
  console.log('Initializing Hotstuff trading bot (lighter-style ICT/SMC)...');

  const config = loadConfig();
  console.log(`Instruments: ${config.targetInstrumentIds.join(', ')}`);
  console.log(`Dry run: ${config.dryRun}`);
  console.log(`Network: ${config.isTestnet ? 'TESTNET' : 'MAINNET — REAL MONEY'}`);

  if (!config.dryRun && !config.isTestnet) {
    console.warn('⚠ LIVE MAINNET MODE — real orders will be placed with real USDC');
  }

  const client = new HotstuffBotClient(config);
  const strategy = new TradingStrategy(client, config);
  await strategy.start();

  process.on('SIGINT', async () => {
    console.log('\nShutting down...');
    await strategy.stop();
    process.exit(0);
  });
  process.on('SIGTERM', async () => {
    await strategy.stop();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
