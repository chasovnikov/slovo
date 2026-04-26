import { generateRegistrationKeys, formatSafetyNumbers, toBase64, fromBase64 } from '../src/index.js';

describe('generateRegistrationKeys', () => {
  it('returns keys with correct structure', () => {
    const keys = generateRegistrationKeys(5);

    expect(keys.registrationId).toBeGreaterThanOrEqual(1);
    expect(keys.registrationId).toBeLessThanOrEqual(16380);

    expect(keys.identityKeyPair.publicKey).toBeInstanceOf(Uint8Array);
    expect(keys.identityKeyPair.privateKey).toBeInstanceOf(Uint8Array);
    expect(keys.identityKeyPair.publicKey.length).toBeGreaterThan(0);

    expect(keys.signedPreKey.keyId).toBe(1);
    expect(keys.signedPreKey.publicKey).toBeInstanceOf(Uint8Array);
    expect(keys.signedPreKey.privateKey).toBeInstanceOf(Uint8Array);
    expect(keys.signedPreKey.signature).toBeInstanceOf(Uint8Array);
    expect(keys.signedPreKey.signature.length).toBe(64);

    expect(keys.oneTimePreKeys).toHaveLength(5);
    for (const [i, otk] of keys.oneTimePreKeys.entries()) {
      expect(otk.keyId).toBe(i + 1);
      expect(otk.publicKey).toBeInstanceOf(Uint8Array);
      expect(otk.privateKey).toBeInstanceOf(Uint8Array);
    }
  });

  it('generates unique keys each call', () => {
    const a = generateRegistrationKeys(1);
    const b = generateRegistrationKeys(1);
    expect(toBase64(a.identityKeyPair.publicKey)).not.toBe(toBase64(b.identityKeyPair.publicKey));
  });
});

describe('formatSafetyNumbers', () => {
  it('returns a 60-digit fingerprint string', () => {
    const a = generateRegistrationKeys(0);
    const b = generateRegistrationKeys(0);

    const fp = formatSafetyNumbers(
      a.identityKeyPair.publicKey,
      b.identityKeyPair.publicKey,
      'user-a',
      'user-b',
    );

    // Signal safety numbers: 60 digits
    expect(fp).toMatch(/^\d{60}$/);
    expect(fp).toHaveLength(60);
  });

  it('is deterministic for same keys', () => {
    const a = generateRegistrationKeys(0);
    const b = generateRegistrationKeys(0);

    const fp1 = formatSafetyNumbers(a.identityKeyPair.publicKey, b.identityKeyPair.publicKey, 'user-a', 'user-b');
    const fp2 = formatSafetyNumbers(a.identityKeyPair.publicKey, b.identityKeyPair.publicKey, 'user-a', 'user-b');
    expect(fp1).toBe(fp2);

    const fpBA = formatSafetyNumbers(b.identityKeyPair.publicKey, a.identityKeyPair.publicKey, 'user-b', 'user-a');
    // Both are valid 60-digit fingerprints
    expect(fpBA).toMatch(/^\d{60}$/);
  });
});

describe('base64 helpers', () => {
  it('round-trips bytes through base64', () => {
    const original = new Uint8Array([1, 2, 3, 255, 0, 128]);
    expect(fromBase64(toBase64(original))).toEqual(original);
  });
});
