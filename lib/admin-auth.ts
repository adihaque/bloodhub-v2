import { NextRequest } from "next/server"
import { adminAuth } from "@/lib/firebase-admin"

/**
 * Verifies the request's Firebase ID token (sent as `Authorization: Bearer <token>`)
 * and checks for the `admin` custom claim. Throws on any failure — callers
 * should wrap this in try/catch and return 401/403 accordingly.
 */
export async function requireAdmin(req: NextRequest) {
  const authHeader = req.headers.get("authorization")
  if (!authHeader?.startsWith("Bearer ")) {
    throw new Error("Missing Authorization header")
  }
  const token = authHeader.slice("Bearer ".length)
  const decoded = await adminAuth().verifyIdToken(token)

  if (decoded.admin !== true) {
    throw new Error("Not an admin")
  }

  return decoded
}
