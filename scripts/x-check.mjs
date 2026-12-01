// Usage: npm run x:check
// Makes ONE real, read-only X API call (user lookup) to prove the configured credentials work.
// It costs one request from the X quota, so it only runs when you ask for it.
import { loadConfig, loadDotEnv } from '@agen-007/config';
import { ProviderRegistry, createProviders } from '@agen-007/x-connectors';

loadDotEnv();
const config = loadConfig(process.env);
const providers = createProviders(config.x);
if (providers.length === 0) {
  console.error(
    'WAITING_FOR_CREDENTIALS: isi X_BEARER_TOKEN, atau X_API_KEY + X_API_SECRET, di .env',
  );
  process.exit(2);
}

const handle = process.argv[2] ?? 'XDevelopers';
const registry = new ProviderRegistry(providers);
try {
  const { result, provider } = await registry.run((p) => p.getProfile(handle));
  if (!result) {
    console.log(`Kredensial diterima oleh ${provider.name}, tapi @${handle} tidak ditemukan.`);
  } else {
    console.log(
      `OK — ${provider.name} mengembalikan @${result.username} (${result.displayName}), ` +
        `pengikut: ${result.followers ?? 'n/a'}`,
    );
  }
} catch (error) {
  const health = registry
    .snapshot()
    .map((h) => `${h.name}=${h.status}`)
    .join(', ');
  console.error(`GAGAL: ${error instanceof Error ? error.message : error} [${health}]`);
  process.exit(1);
}
