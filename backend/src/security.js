import { Buffer } from 'node:buffer';
import { argon2, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(argon2);
const params = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export class Failure extends Error {
  constructor(status = 401) {
    super('Request rejected');
    this.status = status;
  }
}

export function keys(env) {
  if (!/^[a-f0-9]{64}$/i.test(env.PHONE_HMAC_KEY_V1 ?? '') ||
      !/^[A-Z2-7]{32}$/.test(env.OWNER_TOTP_SECRET ?? '')) {
    throw new Error('Check PHONE_HMAC_KEY_V1 and OWNER_TOTP_SECRET.');
  }
  const bits = Array.from(env.OWNER_TOTP_SECRET, c =>
    alphabet.indexOf(c).toString(2).padStart(5, '0')).join('');
  return {
    phone: Buffer.from(env.PHONE_HMAC_KEY_V1, 'hex'),
    totp: Buffer.from(bits.match(/.{8}/g).map(byte => parseInt(byte, 2))),
  };
}

export function lookup(key, phone) {
  if (typeof phone !== 'string' || !/^\+91[6-9]\d{9}$/.test(phone)) throw new Failure(400);
  return createHmac('sha256', key).update('cosmos-phone:' + phone).digest('hex');
}

export const token = () => randomBytes(32).toString('base64url');
export function digest(value) {
  if (typeof value !== 'string' || !/^[\w-]{43}$/.test(value)) throw new Failure();
  return createHash('sha256').update(value).digest('hex');
}

let hashing = 0;
export async function credential(passphrase, stored) {
  if (typeof passphrase !== 'string' || passphrase.length < 12 ||
      Buffer.byteLength(passphrase) > 256) throw new Failure(400);
  if (hashing >= 2) throw new Failure(429);
  hashing++;
  try {
    const salt = stored?.salt ?? randomBytes(16).toString('hex');
    const options = stored?.params ?? params;
    const hash = await derive('argon2id', {
      ...options, message: passphrase, nonce: Buffer.from(salt, 'hex'),
    });
    if (stored && !timingSafeEqual(hash, Buffer.from(stored.hash, 'hex'))) throw new Failure();
    return { algorithm: 'argon2id', params: options, salt, hash: hash.toString('hex') };
  } finally {
    hashing--;
  }
}

// RFC 6238, six digits, SHA-1, 30-second steps. The caller consumes the step atomically.
export function verifyCode(key, code) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new Failure(403);
  const now = Math.floor(Date.now() / 30000);
  for (const step of [now, now - 1, now + 1]) {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const mac = createHmac('sha1', key).update(counter).digest();
    const n = mac.readUInt32BE(mac[19] & 15) & 0x7fffffff;
    const expected = String(n % 1000000).padStart(6, '0');
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(code))) return step;
  }
  throw new Failure(403);
}
