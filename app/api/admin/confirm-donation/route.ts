import { NextRequest, NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin-auth"
import { adminDb } from "@/lib/firebase-admin"
import { sendDonationConfirmedEmail } from "@/lib/email"
import { calculateEligibleAgainDate, DEFAULT_REST_PERIOD_DAYS } from "@/lib/donor-eligibility"

export async function POST(req: NextRequest) {
  try {
    await requireAdmin(req)
  } catch (err: any) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const { userId, donationDate, restPeriodDays } = await req.json()
    if (!userId || typeof userId !== "string") {
      return NextResponse.json({ error: "userId is required." }, { status: 400 })
    }

    const db = adminDb()
    const userRef = db.collection("users").doc(userId)
    const snap = await userRef.get()
    if (!snap.exists) {
      return NextResponse.json({ error: "User not found." }, { status: 404 })
    }

    const confirmedDate = donationDate ? new Date(donationDate) : new Date()
    const eligibleAgain = calculateEligibleAgainDate(
      confirmedDate,
      typeof restPeriodDays === "number" ? restPeriodDays : DEFAULT_REST_PERIOD_DAYS
    )

    await userRef.update({
      lastDonationConfirmedAt: confirmedDate.toISOString(),
      donationConfirmationMethod: "admin",
      eligibleAgainAt: eligibleAgain.toISOString(),
      pendingSelfReportedDonation: false,
    })

    // Also log it as a donation record for the donor's history view.
    await db.collection("donations").add({
      donorId: userId,
      date: confirmedDate.toISOString(),
      confirmedBy: "admin",
      createdAt: new Date().toISOString(),
    })

    const data = snap.data()!
    if (data.email) {
      sendDonationConfirmedEmail(
        data.email,
        data.fullName || data.name || "there",
        eligibleAgain.toDateString()
      ).catch((err) => console.error("Failed to send donation-confirmed email:", err))
    }

    return NextResponse.json({ success: true, eligibleAgainAt: eligibleAgain.toISOString() })
  } catch (error: any) {
    console.error("confirm-donation error:", error)
    return NextResponse.json({ error: "Failed to confirm donation." }, { status: 500 })
  }
}
