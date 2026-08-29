import { NextRequest, NextResponse } from "next/server"
import { adminDb } from "@/lib/firebase-admin"
import { checkAndRecordRateLimit } from "@/lib/rate-limit"
import { FieldValue } from "firebase-admin/firestore"

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { name, bloodGroup, phone, whatsappNumber, location, deviceId } = body

    if (!name || typeof name !== "string" || name.trim().length < 2) {
      return NextResponse.json({ error: "A valid name is required." }, { status: 400 })
    }
    if (!BLOOD_GROUPS.includes(bloodGroup)) {
      return NextResponse.json({ error: "A valid blood group is required." }, { status: 400 })
    }
    if (!phone || typeof phone !== "string" || phone.trim().length < 6) {
      return NextResponse.json({ error: "A valid phone number is required." }, { status: 400 })
    }
    if (!location || typeof location !== "string") {
      return NextResponse.json({ error: "Location is required." }, { status: 400 })
    }
    if (!deviceId || typeof deviceId !== "string") {
      return NextResponse.json({ error: "Missing device identifier." }, { status: 400 })
    }

    const { allowed } = await checkAndRecordRateLimit(deviceId, "register")
    if (!allowed) {
      return NextResponse.json(
        { error: "Too many registrations from this device today. Please try again tomorrow." },
        { status: 429 }
      )
    }

    const db = adminDb()
    const docRef = await db.collection("users").add({
      name: name.trim(),
      bloodGroup,
      phone: phone.trim(),
      whatsappNumber: (whatsappNumber || phone).trim(),
      location: location.trim(),
      coordinates: null,
      registeredAt: FieldValue.serverTimestamp(),
      type: "quick",
      visibility: "public",
      deviceId,
      // Admin moderation fields (see /api/admin/verify-user)
      verificationStatus: "unverified", // 'unverified' | 'pending' | 'verified'
      // Quick registrations are meant to auto-expire — see
      // /api/cron/cleanup-quick-users. This is the field that job reads.
      expiresAt: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString(),
    })

    return NextResponse.json({ success: true, id: docRef.id })
  } catch (error: any) {
    console.error("quick-register error:", error)
    return NextResponse.json({ error: "Registration failed. Please try again." }, { status: 500 })
  }
}
