import { createHash, randomInt } from 'node:crypto';
import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';

const BCRYPT_ROUNDS = 10;

export function hashPhone(phone: string): string {
  return createHash('sha256').update(phone).digest('hex');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateOtpCode(): string {
  return String(randomInt(100000, 999999));
}

export async function hashCode(code: string): Promise<string> {
  return bcrypt.hash(code, BCRYPT_ROUNDS);
}

export async function verifyCode(code: string, hash: string): Promise<boolean> {
  return bcrypt.compare(code, hash);
}

export function generateRefreshToken(): string {
  return randomUUID() + randomUUID(); // 72 chars of entropy
}
