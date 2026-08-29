import { NextRequest, NextResponse } from "next/server"
import { adminAuth, adminDb } from "@/lib/firebase-admin"
import { verifyOtp } from "@/lib/otp"
import { FieldValue } from "firebase-admin/firestore"

export async function POST(req: NextRequest) {
  try {
    const { email, code } = await req.json()
    if (!email || !code) {
      return NextResponse.json({ error: "Email and code are required." }, { status: 400 })
    }

    const result = await verifyOtp(email.toLowerCase(), String(code))
    if (!result.valid) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }

    const draft = result.profileDraft!

    // Create the Firebase Auth account. Passwordless — the OTP itself was
    // the proof of email ownership, so there's nothing further to set here.
    // emailVerified: true because receiving and entering the code IS the
    // verification (this replaces the separate "click the link in your
    // email" step used by the password signup flow).
    const userRecord = await adminAuth().createUser({
      email: email.toLowerCase(),
      displayName: draft.fullName,
      emailVerified: true,
    })

    const db = adminDb()
    await db.collection("users").doc(userRecord.uid).set({
      fullName: draft.fullName,
      email: email.toLowerCase(),
      bloodGroup: draft.bloodGroup,
      phoneNumber: draft.phoneNumber,
      whatsappNumber: draft.whatsappNumber,
      location: draft.location,
      coordinates: draft.coordinates,
      role: draft.role,
      authMethod: "email_otp",
      verificationStatus: "unverified",
      notifyPreference: draft.role === "donor" ? "all" : "urgent_only",
      notificationsEnabled: true,
      lastNudgedAt: null,
      lastDonationConfirmedAt: null,
      donationConfirmationMethod: null,
      eligibleAgainAt: null,
      lastActiveAt: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    })

    // Custom token lets the client finish sign-in with signInWithCustomToken
    // — this is how a server-created account gets a real client session.
    const customToken = await adminAuth().createCustomToken(userRecord.uid)

    return NextResponse.json({ success: true, token: customToken })
  } catch (error: any) {
    console.error("verify-otp error:", error)
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
}
