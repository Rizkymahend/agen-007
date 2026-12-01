import { JsonRpcProvider, formatEther, getAddress, isAddress } from 'ethers';

const DEFAULT_RPC_TIMEOUT_MS = 3000;

export interface ChainClient {
  provider: JsonRpcProvider;
  chainId: number | null;
}

/** Returns null when no RPC is configured so callers report "disabled" instead of faking data. */
export function createChainClient(
  rpcUrl: string | null,
  chainId: number | null,
): ChainClient | null {
  if (!rpcUrl) return null;
  const provider = new JsonRpcProvider(rpcUrl, chainId ?? undefined, {
    staticNetwork: chainId !== null,
  });
  return { provider, chainId };
}

export function normalizeAddress(address: string): string {
  if (!isAddress(address)) throw new Error('Invalid EVM address');
  return getAddress(address);
}

export interface NativeBalance {
  address: string;
  chainId: number;
  blockNumber: number;
  wei: string;
  formatted: string;
}

export async function getNativeBalance(
  client: ChainClient,
  address: string,
): Promise<NativeBalance> {
  const checksummed = normalizeAddress(address);
  const [network, blockNumber] = await Promise.all([
    client.provider.getNetwork(),
    client.provider.getBlockNumber(),
  ]);
  const wei = await client.provider.getBalance(checksummed, blockNumber);
  return {
    address: checksummed,
    chainId: Number(network.chainId),
    blockNumber,
    wei: wei.toString(),
    formatted: formatEther(wei),
  };
}

export async function pingRpc(
  client: ChainClient | null,
  timeoutMs = DEFAULT_RPC_TIMEOUT_MS,
): Promise<boolean> {
  if (!client) return false;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('rpc timeout')), timeoutMs);
  });
  try {
    await Promise.race([client.provider.getBlockNumber(), timeout]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function destroyChainClient(client: ChainClient | null): void {
  client?.provider.destroy();
}
