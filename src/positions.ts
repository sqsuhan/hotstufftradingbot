import { loadConfig } from './config';
import { HotstuffBotClient } from './client';

async function main() {
  const config = loadConfig();
  const client = new HotstuffBotClient(config);
  await client.initialize();

  console.log('Address:', client.address);
  console.log('\n=== account_summary ===');
  console.log(JSON.stringify(await client.accountSummary(), null, 2));
  console.log('\n=== positions ===');
  console.log(JSON.stringify(await client.positions(), null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
