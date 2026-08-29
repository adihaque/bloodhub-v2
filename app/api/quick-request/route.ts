import { NextRequest, NextResponse } from "next/server"
import { adminDb } from "@/lib/firebase-admin"
import { checkAndRecordRateLimit } from "@/lib/rate-limit"
import { notifyMatchingDonors } from "@/lib/donor-matching"
import { FieldValue } from "firebase-admin/firestore"

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]
const URGENCY_LEVELS = ["Critical", "Urgent", "Moderate"]

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const {
      patientName, bloodGroup, quantity, urgency, location,
      hospital, hospitalAddress, coordinates, contactPhone, notes, deviceId,
    } = body

    if (!patientName || typeof patientName !== "string") {
      return NextResponse.json({ error: "Patient name is required." }, { status: 400 })
    }
    if (!BLOOD_GROUPS.includes(bloodGroup)) {
      return NextResponse.json({ error: "A valid blood group is required." }, { status: 400 })
    }
    if (!URGENCY_LEVELS.includes(urgency)) {
      return NextResponse.json({ error: "A valid urgency level is required." }, { status: 400 })
    }
    if (!contactPhone || typeof contactPhone !== "string") {
      return NextResponse.json({ error: "A contact phone number is required." }, { status: 400 })
    }
    if (!deviceId || typeof deviceId !== "string") {
      return NextResponse.json({ error: "Missing device identifier." }, { status: 400 })
    }

    const { allowed } = await checkAndRecordRateLimit(deviceId, "request")
    if (!allowed) {
      return NextResponse.json(
        { error: "Too many requests submitted from this device today. If this is a real emergency, please call your local emergency line directly." },
        { status: 429 }
      )
    }

    const db = adminDb()
    const requestData = {
      patientName: String(patientName).trim(),
      bloodGroup,
      quantity: parseInt(quantity) || 1,
      urgency,
      location: location || "",
      hospital: hospital || "",
      hospitalAddress: hospitalAddress || "",
      coordinates: coordinates || null,
      contactPhone: String(contactPhone).trim(),
      notes: notes || "",
      status: "active",
      responses: 0,
      createdAt: FieldValue.serverTimestamp(),
      type: "quick",
    }

    const docRef = await db.collection("requests").add(requestData)

    // Fire the notification but don't let a slow/failed email block the
    // response to the person submitting the request.
    notifyMatchingDonors(docRef.id, requestData).catch((err) =>
      console.error("notifyMatchingDonors failed:", err)
    )

    return NextResponse.json({ success: true, id: docRef.id })
  } catch (error: any) {
    console.error("quick-request error:", error)
    return NextResponse.json({ error: "Request submission failed. Please try again." }, { status: 500 })
  }
}
