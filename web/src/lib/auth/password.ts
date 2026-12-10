import "server-only";
import argon2 from "argon2";

// argon2id with OWASP-recommended parameters.
const OPTIONS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, OPTIONS);
}

export async function verifyPassword(hash: string | null, plain: string): Promise<boolean> {
  if (!hash) return false;
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

// Used to spend the same time when the user does not exist (no username enumeration by timing).
let dummy: Promise<string> | null = null;
export async function burnPasswordTime(plain: string): Promise<void> {
  dummy ??= hashPassword("dummy-password-1");
  await verifyPassword(await dummy, plain);
}
