import { Router } from 'express';
import { getNativeBalance, normalizeAddress } from '@agen-007/blockchain';
import { DuplicateError } from '@agen-007/database';
import {
  AppError,
  evmAddressSchema,
  ok,
  walletCreateSchema,
  walletUpdateSchema,
} from '@agen-007/shared';
import type { AppDeps } from '../deps.js';

export function walletsRouter(deps: AppDeps): Router {
  const router = Router();

  router.get('/wallets', async (_req, res) => {
    res.json(ok(await deps.repos.wallets.list()));
  });

  router.post('/wallets', async (req, res) => {
    const input = walletCreateSchema.parse(req.body);
    try {
      const wallet = await deps.repos.wallets.create({
        label: input.label,
        address: normalizeAddress(input.address),
      });
      res.status(201).json(ok(wallet));
    } catch (error) {
      if (error instanceof DuplicateError) {
        throw new AppError(409, 'WALLET_EXISTS', 'Alamat wallet sudah terdaftar');
      }
      throw error;
    }
  });

  router.patch('/wallets/:id', async (req, res) => {
    const { label } = walletUpdateSchema.parse(req.body);
    const wallet = await deps.repos.wallets.rename(req.params.id, label);
    if (!wallet) throw new AppError(404, 'WALLET_NOT_FOUND', 'Wallet tidak ditemukan');
    res.json(ok(wallet));
  });

  router.delete('/wallets/:id', async (req, res) => {
    const removed = await deps.repos.wallets.remove(req.params.id);
    if (!removed) throw new AppError(404, 'WALLET_NOT_FOUND', 'Wallet tidak ditemukan');
    res.json(ok({ removed: true }));
  });

  /** Live on-chain read. Refuses instead of inventing data when no RPC is configured. */
  router.get('/wallets/balance/:address', async (req, res) => {
    const address = evmAddressSchema.parse(req.params.address);
    if (!deps.chain) {
      throw new AppError(503, 'RPC_NOT_CONFIGURED', 'RPC_URL belum diatur di .env');
    }
    try {
      res.json(ok(await getNativeBalance(deps.chain, address)));
    } catch (error) {
      deps.logger.warn({ err: error }, 'balance lookup failed');
      throw new AppError(502, 'RPC_ERROR', 'Gagal membaca saldo dari RPC');
    }
  });

  return router;
}
