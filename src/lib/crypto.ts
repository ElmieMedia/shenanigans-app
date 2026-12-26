import { createCipheriv, createDecipheriv, randomBytes } from "crypto";
function key() {
  const k = process.env.SECRETS_ENCRYPTION_KEY ?? process.env.WIFI_ENCRYPTION_KEY;
  if (!k || !/^[0-9a-f]{64}$/i.test(k)) throw new Error("SECRETS_ENCRYPTION_KEY (or WIFI_ENCRYPTION_KEY) isn't set. It must be 64 hex characters (see README).");
  return Buffer.from(k, "hex");
}
export function encrypt(text: string): string {
  const iv = randomBytes(12); const c = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
}
export function decrypt(b64: string): string {
  const b = Buffer.from(b64, "base64"); const d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}
