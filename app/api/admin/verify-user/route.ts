import { NextRequest, NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin-auth"
import { adminDb } from "@/lib/firebase-admin"
import { sendVerificationApprovedEmail } from "@/lib/email"

export async function POST(req: NextRequest) {
  try {
    await requireAdmin(req)
  } catch (err: any) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const { userId } = await req.json()
    if (!userId || typeof userId !== "string") {
      return NextResponse.json({ error: "userId is required." }, { status: 400 })
    }

    const db = adminDb()
    const userRef = db.collection("users").doc(userId)
    const snap = await userRef.get()
    if (!snap.exists) {
      return NextResponse.json({ error: "User not found." }, { status: 404 })
    }

    await userRef.update({ verificationStatus: "verified", verifiedAt: new Date().toISOString() })

    const data = snap.data()!
    if (data.email) {
      sendVerificationApprovedEmail(data.email, data.fullName || data.name || "there").catch((err) =>
        console.error("Failed to send verification-approved email:", err)
      )
    }

    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error("verify-user error:", error)
    return NextResponse.json({ error: "Failed to verify user." }, { status: 500 })
  }
}
