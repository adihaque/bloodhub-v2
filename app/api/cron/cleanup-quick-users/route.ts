import { NextRequest, NextResponse } from "next/server"
import { adminDb } from "@/lib/firebase-admin"

// The quick-register modal tells users their entry "will be archived within
// 15 days" — this cron job is what actually makes that true. Previously
// nothing enforced it.
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization")
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const db = adminDb()
  const nowIso = new Date().toISOString()

  const expiredUsers = await db
    .collection("users")
    .where("type", "==", "quick")
    .where("expiresAt", "<=", nowIso)
    .get()

  const batch = db.batch()
  expiredUsers.docs.forEach((doc) => batch.delete(doc.ref))
  if (expiredUsers.size > 0) await batch.commit()

  return NextResponse.json({ success: true, deleted: expiredUsers.size })
}
