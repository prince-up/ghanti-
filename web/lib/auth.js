import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const COST = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 32, COST);
  return `${salt.toString('base64')}.${key.toString('base64')}`;
}

export async function checkPassword(password, stored) {
  const [salt, key] = stored.split('.').map((s) => Buffer.from(s, 'base64'));
  return crypto.timingSafeEqual(await scrypt(password, salt, 32, COST), key);
}

export const newToken = () => crypto.randomBytes(32).toString('base64url');
export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const sameText = (a, b) => crypto.timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));

// No letters or digits that look alike, because these get read out and written down.
const ABC = 'abcdefghjkmnpqrstuvwxyz23456789';
export const firstPassword = () => Array.from({ length: 10 }, () => ABC[crypto.randomInt(ABC.length)]).join('');
