import { adminDb } from "@/lib/firebase-admin"
import crypto from "crypto"

const OTP_TTL_MS = 10 * 60 * 1000 // 10 minutes
const MAX_ATTEMPTS = 5

function hashCode(code: string) {
  return crypto.createHash("sha256").update(code).digest("hex")
}

function generateCode(): string {
  return crypto.randomInt(100000, 999999).toString()
}

/**
 * Creates and stores a one-time code for the given email, along with the
 * draft profile data collected in the signup form (so we don't ask for it
 * twice — once the code is verified, this draft becomes the real profile).
 * Returns the plaintext code to email to the user; only the hash is stored.
 */
export async function createOtp(email: string, profileDraft: Record<string, any>) {
  const code = generateCode()
  const db = adminDb()
  await db.collection("otpRequests").doc(email.toLowerCase()).set({
    codeHash: hashCode(code),
    profileDraft,
    createdAt: Date.now(),
    expiresAt: Date.now() + OTP_TTL_MS,
    attempts: 0,
  })
  return code
}

interface VerifyResult {
  valid: boolean
  error?: string
  profileDraft?: Record<string, any>
}

/**
 * Verifies a submitted code against the stored hash. Deletes the OTP
 * request on success (single use) or once attempts are exhausted.
 */
export async function verifyOtp(email: string, submittedCode: string): Promise<VerifyResult> {
  const db = adminDb()
  const ref = db.collection("otpRequests").doc(email.toLowerCase())
  const snap = await ref.get()

  if (!snap.exists) {
    return { valid: false, error: "No verification code found for this email. Please request a new one." }
  }

  const data = snap.data()!

  if (Date.now() > data.expiresAt) {
    await ref.delete()
    return { valid: false, error: "This code has expired. Please request a new one." }
  }

  if (data.attempts >= MAX_ATTEMPTS) {
    await ref.delete()
    return { valid: false, error: "Too many incorrect attempts. Please request a new code." }
  }

  if (hashCode(submittedCode) !== data.codeHash) {
    await ref.update({ attempts: (data.attempts || 0) + 1 })
    return { valid: false, error: "Incorrect code. Please try again." }
  }

  await ref.delete()
  return { valid: true, profileDraft: data.profileDraft }
}
