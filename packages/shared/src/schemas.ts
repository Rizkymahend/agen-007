import { z } from 'zod';
import { LOG_LEVELS } from './types.js';

export const evmAddressSchema = z
  .string()
  .trim()
  .regex(/^0x[0-9a-fA-F]{40}$/, 'Must be a 0x-prefixed 20-byte hex address');

export const settingsSchema = z
  .object({
    agentEnabled: z.boolean(),
    pollIntervalSeconds: z.number().int().min(5).max(3600),
    maxGasGwei: z.number().positive().max(10_000).nullable(),
    notes: z.string().max(2000),
  })
  .strict();

export const walletCreateSchema = z
  .object({
    label: z.string().trim().min(1).max(64),
    address: evmAddressSchema,
  })
  .strict();

export const walletUpdateSchema = z.object({ label: z.string().trim().min(1).max(64) }).strict();

export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const logQuerySchema = paginationSchema.extend({
  level: z.enum(LOG_LEVELS).optional(),
});

export const loginSchema = z.object({ password: z.string().min(1).max(256) }).strict();
