import { NextRequest, NextResponse } from "next/server"
import { adminAuth } from "@/lib/firebase-admin"
import { verifyOtp } from "@/lib/otp"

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

    const uid = result.profileDraft?.uid
    if (!uid) {
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
    }

    const customToken = await adminAuth().createCustomToken(uid)
    return NextResponse.json({ success: true, token: customToken })
  } catch (error: any) {
    console.error("verify-login-otp error:", error)
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
}
