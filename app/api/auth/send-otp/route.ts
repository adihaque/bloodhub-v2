import { NextRequest, NextResponse } from "next/server"
import { adminAuth } from "@/lib/firebase-admin"
import { createOtp } from "@/lib/otp"
import { sendOtpEmail } from "@/lib/email"

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { email, fullName, bloodGroup, phoneNumber, whatsappNumber, location, coordinates, wantsToBeDonor } = body

    if (!email || typeof email !== "string" || !/^\S+@\S+\.\S+$/.test(email)) {
      return NextResponse.json({ error: "A valid email is required." }, { status: 400 })
    }
    if (!fullName || typeof fullName !== "string" || fullName.trim().length < 2) {
      return NextResponse.json({ error: "A valid name is required." }, { status: 400 })
    }
    if (!BLOOD_GROUPS.includes(bloodGroup)) {
      return NextResponse.json({ error: "A valid blood group is required." }, { status: 400 })
    }
    if (!phoneNumber || typeof phoneNumber !== "string") {
      return NextResponse.json({ error: "A valid phone number is required." }, { status: 400 })
    }

    // If an account with this email already exists, this should be a login,
    // not a new signup — send them to the right place instead of silently
    // overwriting an existing profile.
    try {
      await adminAuth().getUserByEmail(email.toLowerCase())
      return NextResponse.json(
        { error: "An account with this email already exists. Please log in instead." },
        { status: 409 }
      )
    } catch {
      // getUserByEmail throws if no user exists — that's the expected/good path here.
    }

    const code = await createOtp(email.toLowerCase(), {
      fullName: fullName.trim(),
      bloodGroup,
      phoneNumber: phoneNumber.trim(),
      whatsappNumber: (whatsappNumber || phoneNumber).trim(),
      location: location || "",
      coordinates: coordinates || null,
      role: wantsToBeDonor === false ? "supporter" : "donor",
    })

    const result = await sendOtpEmail(email, code)
    if (!result.success) {
      return NextResponse.json({ error: "Failed to send verification email. Please try again." }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error("send-otp error:", error)
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 })
  }
}
