// Validates .env using the same schema the API and worker use.
import { loadConfig, loadDotEnv } from '@agen-007/config';

loadDotEnv();

try {
  const config = loadConfig(process.env);
  console.log(
    `OK - api ${config.api.host}:${config.api.port}, rpc ${config.chain.rpcUrl ? 'set' : 'not set'}`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
