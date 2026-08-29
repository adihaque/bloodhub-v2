import { NextRequest, NextResponse } from "next/server"
import { adminDb } from "@/lib/firebase-admin"
import { notifyMatchingDonors } from "@/lib/donor-matching"

// Called client-side right after an authenticated recipient creates a
// request directly in Firestore (components/recipient-dashboard.tsx).
// Quick (unauthenticated) requests don't need this — /api/quick-request
// sends notifications itself as part of that same call.
export async function POST(req: NextRequest) {
  try {
    const { requestId } = await req.json()
    if (!requestId || typeof requestId !== "string") {
      return NextResponse.json({ error: "requestId is required." }, { status: 400 })
    }

    const db = adminDb()
    const snap = await db.collection("requests").doc(requestId).get()
    if (!snap.exists) {
      return NextResponse.json({ error: "Request not found." }, { status: 404 })
    }

    const data = snap.data()!

    // Avoid re-notifying if this somehow gets called twice for the same request.
    if (data.notifiedAt) {
      return NextResponse.json({ success: true, alreadyNotified: true })
    }

    const notifiedCount = await notifyMatchingDonors(requestId, {
      bloodGroup: data.bloodGroup,
      location: data.location,
      hospital: data.hospital,
      urgency: data.urgency,
      contactPhone: data.contactPhone,
    })

    return NextResponse.json({ success: true, notifiedCount })
  } catch (error: any) {
    console.error("notify-request error:", error)
    // Don't fail the whole request-creation flow just because notification
    // failed — the request itself was already saved successfully.
    return NextResponse.json({ error: "Notification failed, but your request was saved." }, { status: 500 })
  }
}
