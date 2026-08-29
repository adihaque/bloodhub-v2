import { adminDb } from "@/lib/firebase-admin"

const WINDOW_MS = 24 * 60 * 60 * 1000 // 24 hours
const MAX_PER_WINDOW = 3 // max quick registrations/requests per device per day

/**
 * Checks + records a rate-limit hit for a given device, keyed by kind
 * ("register" | "request") so the two limits don't share a bucket.
 * Backed by the `rateLimits` collection, which Firestore rules deny all
 * direct client access to — only this server code (via the Admin SDK,
 * which bypasses rules) can read/write it, so it can't be reset by clearing
 * localStorage the way the old client-side cooldown could be.
 *
 * Keyed by a client-generated deviceId, not IP — deliberate, since a whole
 * hostel's wifi can share one public IP and we don't want to rate-limit the
 * building. This means it's not airtight (a determined person can clear
 * their deviceId), but it stops casual/accidental flooding, which is the
 * actual goal for a pilot.
 */
export async function checkAndRecordRateLimit(
  deviceId: string,
  kind: "register" | "request"
): Promise<{ allowed: boolean; remaining: number }> {
  const db = adminDb()
  const docRef = db.collection("rateLimits").doc(`${kind}_${deviceId}`)
  const now = Date.now()

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(docRef)
    const data = snap.exists ? snap.data()! : { hits: [] as number[] }
    const recentHits = (data.hits || []).filter((t: number) => now - t < WINDOW_MS)

    if (recentHits.length >= MAX_PER_WINDOW) {
      return { allowed: false, remaining: 0 }
    }

    recentHits.push(now)
    tx.set(docRef, { hits: recentHits, updatedAt: now })
    return { allowed: true, remaining: MAX_PER_WINDOW - recentHits.length }
  })
}
