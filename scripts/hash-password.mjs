// Usage: npm run auth:hash -- "password"
import { randomBytes, scryptSync } from 'node:crypto';

const password = process.argv[2];
if (!password || password.length < 10) {
  console.error('Provide a password of at least 10 characters: npm run auth:hash -- "password"');
  process.exit(1);
}
const salt = randomBytes(16).toString('hex');
const hash = scryptSync(password, salt, 64).toString('hex');
console.log(`DASHBOARD_PASSWORD_HASH=scrypt$${salt}$${hash}`);
