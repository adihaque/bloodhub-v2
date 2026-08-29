import { NextRequest, NextResponse } from "next/server"
import { adminDb } from "@/lib/firebase-admin"
import { sendNonDonorNudgeEmail } from "@/lib/email"

const NUDGE_COOLDOWN_DAYS = 30

// Scheduled by vercel.json (see the "crons" section). Vercel sends
// `Authorization: Bearer <CRON_SECRET>` automatically for scheduled
// invocations when CRON_SECRET is set in your environment — this route
// checks that so it can't be triggered by anyone hitting the URL.
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization")
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const db = adminDb()
  const cutoff = new Date(Date.now() - NUDGE_COOLDOWN_DAYS * 24 * 60 * 60 * 1000).toISOString()

  const snapshot = await db
    .collection("users")
    .where("role", "==", "supporter")
    .where("notificationsEnabled", "==", true)
    .get()

  const toNudge = snapshot.docs.filter((doc) => {
    const data = doc.data()
    return !data.lastNudgedAt || data.lastNudgedAt < cutoff
  })

  let sent = 0
  for (const doc of toNudge) {
    const data = doc.data()
    if (!data.email) continue
    const result = await sendNonDonorNudgeEmail(data.email, data.fullName || data.name || "there")
    if (result.success) {
      await doc.ref.update({ lastNudgedAt: new Date().toISOString() })
      sent++
    }
  }

  return NextResponse.json({ success: true, sent, candidatesChecked: snapshot.size })
}
