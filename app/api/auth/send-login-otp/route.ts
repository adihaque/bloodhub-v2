import { NextRequest, NextResponse } from "next/server"
import { adminAuth } from "@/lib/firebase-admin"
import { createOtp } from "@/lib/otp"
import { sendOtpEmail } from "@/lib/email"

// Companion to /api/auth/send-otp (which is signup-only and requires full
// profile fields). This is for an EXISTING account logging back in — e.g.
// someone who originally signed up via the email-OTP method and has no
// password to log in with. Only needs an email.
export async function POST(req: NextRequest) {
  try {
    const { email } = await req.json()
    if (!email || typeof email !== "string" || !/^\S+@\S+\.\S+$/.test(email)) {
      return NextResponse.json({ error: "A valid email is required." }, { status: 400 })
    }

    let uid: string
    try {
      const user = await adminAuth().getUserByEmail(email.toLowerCase())
      uid = user.uid
    } catch {
      return NextResponse.json(
        { error: "No account found with this email. Please sign up first." },
        { status: 404 }
      )
    }

    // profileDraft is unused for login (no new profile to create) — pass
    // just the uid so verify-login-otp knows who to mint a token for.
    const code = await createOtp(email.toLowerCase(), { uid })

    const result = await sendOtpEmail(email, code)
    if (!result.success) {
      return NextResponse.json({ error: "Failed to send code. Please try again." }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error("send-login-otp error:", error)
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
}
