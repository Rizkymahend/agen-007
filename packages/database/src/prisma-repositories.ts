import { Prisma, PrismaClient } from '@prisma/client';
import type { WalletEntry } from '@agen-007/shared';
import { createPrismaXRepositories } from './prisma-x.js';
import { DEFAULT_SETTINGS, DuplicateError, type Repositories } from './repositories.js';

const SETTINGS_ID = 1;
const UNIQUE_VIOLATION = 'P2002';

type WalletRow = Omit<WalletEntry, 'createdAt' | 'updatedAt'> & {
  createdAt: Date;
  updatedAt: Date;
};

const toWallet = (w: WalletRow): WalletEntry => ({
  ...w,
  createdAt: w.createdAt.toISOString(),
  updatedAt: w.updatedAt.toISOString(),
});

const withIsoDate = <T extends { createdAt: Date }>(row: T) => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
});

export function createPrismaRepositories(databaseUrl: string): Repositories {
  const prisma = new PrismaClient({ datasourceUrl: databaseUrl });

  return {
    ...createPrismaXRepositories(prisma),
    settings: {
      async get() {
        const row = await prisma.agentSettings.findUnique({ where: { id: SETTINGS_ID } });
        if (!row) return { ...DEFAULT_SETTINGS };
        const { agentEnabled, pollIntervalSeconds, maxGasGwei, notes } = row;
        return { agentEnabled, pollIntervalSeconds, maxGasGwei, notes };
      },
      async update(next) {
        await prisma.agentSettings.upsert({
          where: { id: SETTINGS_ID },
          create: { id: SETTINGS_ID, ...next },
          update: next,
        });
        return { ...next };
      },
    },
    wallets: {
      async list() {
        const rows = await prisma.wallet.findMany({ orderBy: { createdAt: 'asc' } });
        return rows.map(toWallet);
      },
      async create(input) {
        try {
          return toWallet(await prisma.wallet.create({ data: { ...input, watchOnly: true } }));
        } catch (error) {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === UNIQUE_VIOLATION
          ) {
            throw new DuplicateError('Wallet address already registered');
          }
          throw error;
        }
      },
      async rename(id, label) {
        const found = await prisma.wallet.findUnique({ where: { id } });
        if (!found) return null;
        return toWallet(await prisma.wallet.update({ where: { id }, data: { label } }));
      },
      async remove(id) {
        const { count } = await prisma.wallet.deleteMany({ where: { id } });
        return count > 0;
      },
    },
    logs: {
      async list({ limit, offset, level }) {
        const where = level ? { level } : {};
        const [rows, total] = await prisma.$transaction([
          prisma.logEntry.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            take: limit,
            skip: offset,
          }),
          prisma.logEntry.count({ where }),
        ]);
        return { items: rows.map(withIsoDate), total };
      },
      async append({ level, source, message, context }) {
        const row = await prisma.logEntry.create({
          data: {
            level,
            source,
            message,
            context: context === undefined ? undefined : (context as Prisma.InputJsonValue),
          },
        });
        return withIsoDate(row);
      },
      async prune(before) {
        const { count } = await prisma.logEntry.deleteMany({
          where: { createdAt: { lt: before } },
        });
        return count;
      },
    },
    transactions: {
      async list({ limit, offset, wallet }) {
        const where = wallet ? { walletAddress: wallet } : {};
        const [rows, total] = await prisma.$transaction([
          prisma.transaction.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            take: limit,
            skip: offset,
          }),
          prisma.transaction.count({ where }),
        ]);
        return { items: rows.map(withIsoDate), total };
      },
    },
    async ping() {
      try {
        await prisma.$queryRaw`SELECT 1`;
        return true;
      } catch {
        return false;
      }
    },
    close: () => prisma.$disconnect(),
  };
}
