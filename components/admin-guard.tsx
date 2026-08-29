"use client"

import { useEffect, useState } from "react"
import { useRouter, usePathname } from "next/navigation"
import { auth } from "@/app/firebase/config"
import { onAuthStateChanged } from "firebase/auth"

// Protects /admin/* pages (except /admin/login) by checking for a Firebase
// Auth custom claim `admin: true` on the signed-in user's ID token.
//
// This is a client-side gate for UX only (fast redirect, no flash of admin
// content). The real enforcement lives in firestore.rules, which checks the
// same `request.auth.token.admin == true` claim server-side before allowing
// any admin-only read/write. Never trust this component alone.
//
// The `admin` claim itself can only be granted from a trusted machine using
// the Firebase Admin SDK (see scripts/set-admin-claim.js) — nothing in the
// deployed app can grant it, so it can't be self-escalated from the browser.
export function AdminGuard({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<"checking" | "allowed" | "denied">("checking")
  const router = useRouter()
  const pathname = usePathname()

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setStatus("denied")
        router.replace(`/admin/login?redirect=${encodeURIComponent(pathname)}`)
        return
      }

      try {
        const tokenResult = await user.getIdTokenResult(true) // force refresh, claims can change
        if (tokenResult.claims.admin === true) {
          setStatus("allowed")
        } else {
          setStatus("denied")
          router.replace("/admin/login")
        }
      } catch (error) {
        console.error("Failed to check admin claim:", error)
        setStatus("denied")
        router.replace("/admin/login")
      }
    })

    return unsubscribe
  }, [router, pathname])

  if (status === "checking") {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
          <p className="text-muted-foreground">Checking admin access...</p>
        </div>
      </div>
    )
  }

  if (status === "denied") {
    return null // redirect in flight
  }

  return <>{children}</>
}
