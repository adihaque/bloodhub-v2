"use client"

import { useEffect, useState } from "react"
import { useRouter, usePathname } from "next/navigation"
import { auth } from "@/app/firebase/config"
import { onAuthStateChanged } from "firebase/auth"

// Routes that don't require authentication at all.
// Note: /admin routes are intentionally listed here — they use a separate
// AdminGuard (components/admin-guard.tsx) that checks the Firebase Auth
// "admin" custom claim instead of the regular donor/recipient/hospital
// login flow below.
const PUBLIC_ROUTES = [
  "/",
  "/auth/login",
  "/auth/signup",
  "/auth/verify-email",
  "/auth/forgot-password",
  "/admin",
  "/legal"
]

// Routes that need a signed-in AND email-verified user (a subset of
// "everything not in PUBLIC_ROUTES" — see requiresAuth below).
const verifiedRoutes = [
  "/dashboard",
  "/incident"
]

// Exact match for "/", prefix match (on a path boundary) for everything
// else. Previously this used a plain pathname.startsWith(route) check,
// which meant "/" — being a prefix of literally every path — made every
// route match as "public" and silently disabled auth protection
// everywhere. This also fixes a second bug: routes outside both
// PUBLIC_ROUTES and verifiedRoutes (e.g. /profile/edit) previously had no
// redirect at all for a logged-out visitor — just an indefinite blank page.
function matchesRoute(pathname: string, route: string) {
  if (route === "/") return pathname === "/"
  return pathname === route || pathname.startsWith(route + "/")
}

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const [isLoading, setIsLoading] = useState(true)
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [isEmailVerified, setIsEmailVerified] = useState(false)
  const router = useRouter()
  const pathname = usePathname()

  const isPublic = PUBLIC_ROUTES.some((route) => matchesRoute(pathname, route))
  const requiresEmailVerification = verifiedRoutes.some((route) => matchesRoute(pathname, route))

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        setIsAuthenticated(true)
        setIsEmailVerified(user.emailVerified)

        if (!user.emailVerified && requiresEmailVerification) {
          router.push(`/auth/verify-email?email=${encodeURIComponent(user.email || "")}`)
          setIsLoading(false)
          return
        }

        if (user.emailVerified && pathname.startsWith("/auth/")) {
          router.push("/dashboard")
          setIsLoading(false)
          return
        }
      } else {
        setIsAuthenticated(false)
        setIsEmailVerified(false)

        // Any non-public route needs a signed-in user — not just the
        // email-verification-required subset.
        if (!isPublic) {
          router.push("/auth/login")
          setIsLoading(false)
          return
        }
      }

      setIsLoading(false)
    })

    return unsubscribe
  }, [router, pathname, isPublic, requiresEmailVerification])

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
          <p className="text-muted-foreground">Loading...</p>
        </div>
      </div>
    )
  }

  if (isPublic) {
    return <>{children}</>
  }

  if (!isAuthenticated) {
    return null // redirect in flight
  }

  if (!isEmailVerified && requiresEmailVerification) {
    return null // redirect in flight
  }

  return <>{children}</>
}
