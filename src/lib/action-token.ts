import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed token carried by a push notification, so its 완료 / 실패 buttons can record the
 * answer without relying on the browser's login cookie (which may be stale while the app is closed).
 * Valid only for that user, item and date.
 */
export function signAction(secret: string, userId: string, itemId: string, date: string): string {
  return createHmac("sha256", secret).update(`reminder|${userId}|${itemId}|${date}`).digest("base64url");
}

export function verifyAction(secret: string, userId: string, itemId: string, date: string, token: string): boolean {
  const a = Buffer.from(signAction(secret, userId, itemId, date));
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}
