"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Droplets, User, Heart, Mail, Eye, EyeOff, AlertCircle, Phone, MapPin, Loader2 } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { auth, db } from "@/app/firebase/config"
import { useCreateUserWithEmailAndPassword, useSignInWithGoogle } from "react-firebase-hooks/auth"
import { updateProfile } from "firebase/auth"
import { doc, setDoc, getDoc, serverTimestamp } from "firebase/firestore"
import { sendEmailVerification, signInWithCustomToken } from "firebase/auth"
import { 
  createSecureUserData, 
  getFriendlyErrorMessage, 
  logSecurityEvent 
} from "@/lib/security"
import LocationSelector from "@/components/LocationSelector"

interface FormData {
  fullName: string
  email: string
  password: string
  confirmPassword: string
  bloodGroup: string
  phoneNumber: string
  whatsappNumber: string
  useSameNumber: boolean
  agreeTerms: boolean
  location: string
  coordinates?: { lat: number; lng: number }
  wantsToBeDonor: boolean
}

interface FormErrors {
  fullName?: string
  email?: string
  password?: string
  confirmPassword?: string
  bloodGroup?: string
  phoneNumber?: string
  whatsappNumber?: string
  useSameNumber?: string
  agreeTerms?: string
  location?: string
  coordinates?: string
  wantsToBeDonor?: string
  general?: string
}

const bloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]

export default function SignupPage() {
  const router = useRouter()
  
  const [createUserWithEmailAndPassword, user, loading, error] = useCreateUserWithEmailAndPassword(auth)
  const [signInWithGoogle, googleUser, googleLoading, googleError] = useSignInWithGoogle(auth)
  const [needsGoogleProfile, setNeedsGoogleProfile] = useState(false)
  const [googleProfileForm, setGoogleProfileForm] = useState({
    bloodGroup: "", phoneNumber: "", whatsappNumber: "", location: "", wantsToBeDonor: true
  })
  const [isSavingGoogleProfile, setIsSavingGoogleProfile] = useState(false)

  // Which signup method is active. 'password' is the default so existing
  // tested behavior doesn't change unless the user picks something else.
  const [authMethod, setAuthMethod] = useState<'password' | 'otp'>('password')
  const [otpStep, setOtpStep] = useState<'form' | 'code'>('form')
  const [otpCode, setOtpCode] = useState('')
  const [isSendingOtp, setIsSendingOtp] = useState(false)
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false)

  // Handle Google user state changes. Google sign-in only proves identity —
  // it doesn't collect blood group/phone/location, so a brand-new Google
  // user needs one more step before they have a usable profile. Returning
  // Google users (who already completed that step before) skip straight to
  // the dashboard.
  useEffect(() => {
    const handleGoogleUser = async () => {
      if (!(googleUser && 'user' in googleUser && googleUser.user)) return
      const fbUser = googleUser.user
      const userDocRef = doc(db, "users", fbUser.uid)
      const existing = await getDoc(userDocRef)
      if (existing.exists()) {
        router.push('/dashboard')
      } else {
        setNeedsGoogleProfile(true)
      }
    }
    handleGoogleUser()
  }, [googleUser, router])

  const handleCompleteGoogleProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!googleUser || !('user' in googleUser) || !googleUser.user) return
    if (!googleProfileForm.bloodGroup || !googleProfileForm.phoneNumber || !googleProfileForm.location) {
      setFormErrors({ general: "Please fill in blood group, phone number, and location." })
      return
    }
    setIsSavingGoogleProfile(true)
    try {
      const fbUser = googleUser.user
      await setDoc(doc(db, "users", fbUser.uid), {
        fullName: fbUser.displayName || "User",
        email: fbUser.email || "",
        bloodGroup: googleProfileForm.bloodGroup,
        phoneNumber: googleProfileForm.phoneNumber,
        whatsappNumber: googleProfileForm.whatsappNumber || googleProfileForm.phoneNumber,
        location: googleProfileForm.location,
        coordinates: null,
        role: googleProfileForm.wantsToBeDonor ? "donor" : "supporter",
        authMethod: "google",
        verificationStatus: "unverified",
        notifyPreference: googleProfileForm.wantsToBeDonor ? "all" : "urgent_only",
        notificationsEnabled: true,
        lastNudgedAt: null,
        lastDonationConfirmedAt: null,
        donationConfirmationMethod: null,
        eligibleAgainAt: null,
        lastActiveAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      })
      router.push('/dashboard')
    } catch (error: any) {
      setFormErrors({ general: getFriendlyErrorMessage(error) })
    } finally {
      setIsSavingGoogleProfile(false)
    }
  }
  
  // Handle regular user state changes - redirect to dashboard
  useEffect(() => {
    if (user && !loading) {
      console.log("Regular signup successful, user:", user)
      // Regular signup users have already provided all required info
      // They will be redirected to email verification in handleSubmit
    }
  }, [user, loading])
  
  const [formData, setFormData] = useState<FormData>({
    fullName: "",
    email: "",
    password: "",
    confirmPassword: "",
    bloodGroup: "",
    phoneNumber: "",
    whatsappNumber: "",
    useSameNumber: true,
    agreeTerms: false,
    location: "",
    wantsToBeDonor: true,
  })
  
  const [formErrors, setFormErrors] = useState<FormErrors>({})
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitToken, setSubmitToken] = useState<string | null>(null)
  const [selectedLocation, setSelectedLocation] = useState<{
    division: string;
    district: string;
    subDistrict: string;
  } | null>(null)

  const handleLocationChange = (location: any) => {
    setSelectedLocation(location);
    if (location?.subDistrict) {
      setFormData(prev => ({ 
        ...prev, 
        location: `${location.subDistrict}, ${location.district}, ${location.division}` 
      }));
    }
  };

  const validateForm = (): boolean => {
    const errors: FormErrors = {}
    
    if (!formData.fullName.trim()) {
      errors.fullName = "Full name is required"
    }
    
    if (!formData.email.trim()) {
      errors.email = "Email is required"
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      errors.email = "Please enter a valid email address"
    }
    
    if (!formData.password) {
      errors.password = "Password is required"
    } else if (formData.password.length < 6) {
      errors.password = "Password must be at least 6 characters"
    }
    
    if (!formData.confirmPassword) {
      errors.confirmPassword = "Please confirm your password"
    } else if (formData.password !== formData.confirmPassword) {
      errors.confirmPassword = "Passwords do not match"
    }
    
    if (!formData.bloodGroup) {
      errors.bloodGroup = "Blood group is required"
    }
    
    if (!formData.phoneNumber.trim()) {
      errors.phoneNumber = "Phone number is required"
    }
    
    // If useSameNumber is true, WhatsApp number should be the same as phone number
    if (formData.useSameNumber) {
      if (!formData.phoneNumber.trim()) {
        errors.whatsappNumber = "Phone number is required to use as WhatsApp number"
      } else {
        // Set WhatsApp number to phone number when using same number
        setFormData(prev => ({ ...prev, whatsappNumber: prev.phoneNumber }))
      }
    } else if (!formData.whatsappNumber.trim()) {
      errors.whatsappNumber = "WhatsApp number is required"
    }
    
    if (!formData.location.trim()) {
      errors.location = "Location is required"
    }
    
    if (!formData.agreeTerms) {
      errors.agreeTerms = "You must agree to the terms and conditions"
    }
    
    setFormErrors(errors)
    return Object.keys(errors).length === 0
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (!validateForm()) {
      return
    }
    
    // Prevent double-submit with token-based protection
    if (isSubmitting || submitToken) {
      return
    }
    
    const token = Math.random().toString(36).substring(7)
    setSubmitToken(token)
    setIsSubmitting(true)
    
    try {
      // Use security utilities to sanitize and validate input
      const secureUserData = createSecureUserData({
        fullName: formData.fullName,
        email: formData.email,
        bloodGroup: formData.bloodGroup,
        phoneNumber: formData.phoneNumber,
        whatsappNumber: formData.whatsappNumber,
      })
      
      // Add location data and ensure all fields are included
      const userDataWithLocation = {
        fullName: secureUserData.fullName,
        email: secureUserData.email,
        bloodGroup: formData.bloodGroup,
        phoneNumber: secureUserData.phoneNumber,
        whatsappNumber: secureUserData.whatsappNumber,
        location: formData.location,
        coordinates: formData.coordinates,
        locationDetails: selectedLocation,
        role: formData.wantsToBeDonor ? "donor" : "supporter",
        // Admin moderation (see /api/admin/verify-user)
        verificationStatus: "unverified", // 'unverified' | 'pending' | 'verified'
        // Notification preference: donors get matching-request alerts,
        // supporters only get high-urgency broadcasts + occasional nudges.
        // Either can opt fully out at any time from their profile.
        notifyPreference: formData.wantsToBeDonor ? "all" : "urgent_only",
        notificationsEnabled: true,
        lastNudgedAt: null,
        // Donation / rest-period tracking (see lib/donor-eligibility.ts)
        lastDonationConfirmedAt: null,
        donationConfirmationMethod: null, // 'admin' | 'self_reported'
        eligibleAgainAt: null,
        lastActiveAt: serverTimestamp(),
      }
      
      console.log("Creating user with complete data:", userDataWithLocation)
      
      // Log security event
      logSecurityEvent('signup_attempt', {
        email: secureUserData.email,
        hasValidData: true
      })
      
      const userCredential = await createUserWithEmailAndPassword(secureUserData.email, formData.password)
      
      if (userCredential?.user) {
        // Update user profile with sanitized display name
        await updateProfile(userCredential.user, {
          displayName: secureUserData.fullName,
        })
        
        // Save sanitized user data to Firestore
        const userData = {
          ...userDataWithLocation,
          createdAt: serverTimestamp(),
        }
        
        try {
          await setDoc(doc(db, "users", userCredential.user.uid), userData)
          console.log("User data saved to Firestore successfully:", userData)
          
          // Log successful signup
          logSecurityEvent('signup_success', {
            uid: userCredential.user.uid,
            email: secureUserData.email
          }, userCredential.user.uid)
          
        } catch (firestoreError: any) {
          console.error("Failed to save user data to Firestore:", firestoreError)
          logSecurityEvent('signup_firestore_error', {
            error: firestoreError.message,
            uid: userCredential.user.uid
          }, userCredential.user.uid)
          
          // Continue with email verification even if Firestore fails
        }
        
        // Send email verification
        try {
          await sendEmailVerification(userCredential.user);
          console.log("Email verification sent successfully");
          
          // Sign out the user immediately after signup
          await auth.signOut()
          console.log("User signed out after signup - must verify email to login")
          
          // Redirect to email verification page
          router.push(`/auth/verify-email?email=${encodeURIComponent(secureUserData.email)}`);
        } catch (emailError: any) {
          console.error("Failed to send email verification:", emailError);
          logSecurityEvent('signup_email_error', {
            error: emailError.message,
            uid: userCredential.user.uid
          }, userCredential.user.uid)
          
          // Still redirect but show error
          setFormErrors({
            general: "Account created but email verification failed. Please check your email manually."
          });
          router.push(`/auth/verify-email?email=${encodeURIComponent(secureUserData.email)}`);
        }
      }
    } catch (error: any) {
      console.error("Signup error raw:", error)
      
      // Log security event for failed signup
      logSecurityEvent('signup_failure', {
        error: error?.code || error?.message,
        email: formData.email
      })
      
      // Use friendly error messages
      const friendlyMessage = getFriendlyErrorMessage(error)
      
      setFormErrors({
        general: friendlyMessage
      })
    } finally {
      setIsSubmitting(false)
      setSubmitToken(null)
    }
  }

  const handleSendOtp = async () => {
    // Reuse the same required-field checks as the password flow, minus password itself.
    const errors: FormErrors = {}
    if (!formData.fullName.trim()) errors.fullName = "Full name is required"
    if (!formData.email.trim()) errors.email = "Email is required"
    if (!formData.bloodGroup) errors.bloodGroup = "Blood group is required"
    if (!formData.phoneNumber.trim()) errors.phoneNumber = "Phone number is required"
    if (!formData.location.trim()) errors.location = "Location is required"
    if (Object.keys(errors).length > 0) {
      setFormErrors(errors)
      return
    }
    setIsSendingOtp(true)
    setFormErrors({})
    try {
      const res = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: formData.email,
          fullName: formData.fullName,
          bloodGroup: formData.bloodGroup,
          phoneNumber: formData.phoneNumber,
          whatsappNumber: formData.useSameNumber ? formData.phoneNumber : formData.whatsappNumber,
          location: formData.location,
          coordinates: formData.coordinates,
          wantsToBeDonor: formData.wantsToBeDonor,
        }),
      })
      const result = await res.json()
      if (!res.ok) {
        setFormErrors({ general: result.error || 'Failed to send code.' })
        return
      }
      setOtpStep('code')
    } catch (err) {
      setFormErrors({ general: 'Failed to send code. Please try again.' })
    } finally {
      setIsSendingOtp(false)
    }
  }

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    if (otpCode.length !== 6) return
    setIsVerifyingOtp(true)
    setFormErrors({})
    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: formData.email, code: otpCode }),
      })
      const result = await res.json()
      if (!res.ok) {
        setFormErrors({ general: result.error || 'Verification failed.' })
        return
      }
      await signInWithCustomToken(auth, result.token)
      router.push('/dashboard')
    } catch (err) {
      setFormErrors({ general: 'Verification failed. Please try again.' })
    } finally {
      setIsVerifyingOtp(false)
    }
  }

  const handleGoogleSignup = async () => {
    try {
      await signInWithGoogle()
      // Redirect is handled by useEffect when googleUser changes
    } catch (error: any) {
      console.error("Google signup error:", error)
      logSecurityEvent('google_signup_failure', {
        error: error?.message || 'Unknown error'
      })
      
      setFormErrors({
        general: getFriendlyErrorMessage(error)
      })
    }
  }

  const handleInputChange = (field: keyof FormData, value: string | boolean) => {
    let processedValue = value
    
    // Auto-format phone numbers
    if ((field === "phoneNumber" || field === "whatsappNumber") && typeof value === "string") {
      let phone = value.replace(/\D/g, '') // Remove non-digits
      if (phone.startsWith('880')) {
        phone = phone.substring(3) // Remove 880 if already there
      }
      if (phone.startsWith('0')) {
        phone = phone.substring(1) // Remove leading 0
      }
      if (phone.length > 0) {
        processedValue = `+880${phone}` as any
      }
    }
    
    setFormData(prev => ({ ...prev, [field]: processedValue }))
    
    // If phone number changes and useSameNumber is true, update WhatsApp number
    if (field === "phoneNumber" && formData.useSameNumber) {
      setFormData(prev => ({ ...prev, whatsappNumber: processedValue as string }))
    }
    
    // Clear error when user starts typing
    if (formErrors[field]) {
      setFormErrors(prev => ({ ...prev, [field]: undefined }))
    }
  }

  const isLoading = loading || googleLoading || isSubmitting

  // A brand-new Google user needs to fill in donor-specific info before
  // they have a usable profile — everything else on this page is skipped
  // until that's done.
  if (needsGoogleProfile && googleUser && 'user' in googleUser && googleUser.user) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <CardTitle>Almost done, {googleUser.user.displayName?.split(" ")[0] || "there"}!</CardTitle>
            <CardDescription>A few more details to finish your BloodHub profile.</CardDescription>
          </CardHeader>
          <CardContent>
            {formErrors.general && (
              <Alert variant="destructive" className="mb-4">
                <AlertDescription>{formErrors.general}</AlertDescription>
              </Alert>
            )}
            <form onSubmit={handleCompleteGoogleProfile} className="space-y-4">
              <div>
                <Label>Blood Group</Label>
                <Select
                  value={googleProfileForm.bloodGroup}
                  onValueChange={(v) => setGoogleProfileForm(p => ({ ...p, bloodGroup: v }))}
                >
                  <SelectTrigger><SelectValue placeholder="Select blood group" /></SelectTrigger>
                  <SelectContent>
                    {bloodGroups.map(bg => <SelectItem key={bg} value={bg}>{bg}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>I want to</Label>
                <Select
                  value={googleProfileForm.wantsToBeDonor ? "donor" : "supporter"}
                  onValueChange={(v) => setGoogleProfileForm(p => ({ ...p, wantsToBeDonor: v === "donor" }))}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="donor">Register as an active blood donor</SelectItem>
                    <SelectItem value="supporter">Just stay informed — not currently a donor</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Phone Number</Label>
                <Input
                  placeholder="+8801XXXXXXXXX"
                  value={googleProfileForm.phoneNumber}
                  onChange={(e) => setGoogleProfileForm(p => ({ ...p, phoneNumber: e.target.value }))}
                />
              </div>
              <div>
                <Label>WhatsApp Number (if different)</Label>
                <Input
                  placeholder="Leave blank to use phone number"
                  value={googleProfileForm.whatsappNumber}
                  onChange={(e) => setGoogleProfileForm(p => ({ ...p, whatsappNumber: e.target.value }))}
                />
              </div>
              <div>
                <LocationSelector
                  onLocationChange={(loc: any) => {
                    if (loc?.subDistrict) {
                      setGoogleProfileForm(p => ({ ...p, location: `${loc.subDistrict}, ${loc.district}, ${loc.division}` }))
                    }
                  }}
                  required={true}
                  showAutoDetect={false}
                />
              </div>
              <Button type="submit" className="w-full" disabled={isSavingGoogleProfile}>
                {isSavingGoogleProfile ? "Saving..." : "Finish Setting Up"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="flex justify-center mb-4">
            <div className="w-12 h-12 rounded-full bg-primary flex items-center justify-center">
              <Droplets className="h-6 w-6 text-primary-foreground" />
            </div>
          </div>
          <CardTitle className="text-2xl">Join BloodLink</CardTitle>
          <CardDescription>Create your account to save lives</CardDescription>
        </CardHeader>
        
        <CardContent>
          {/* Error Alert */}
          {(error || googleError || formErrors.general) && (
            <Alert variant="destructive" className="mb-4">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                {formErrors.general || 
                 getFriendlyErrorMessage(error) || 
                 getFriendlyErrorMessage(googleError) || 
                 "An error occurred"}
              </AlertDescription>
            </Alert>
          )}

          {/* Google Sign-up — bypasses the form below entirely */}
          <Button
            type="button"
            variant="outline"
            className="w-full mb-4"
            onClick={handleGoogleSignup}
            disabled={isLoading}
          >
            <svg className="mr-2 h-4 w-4" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
            </svg>
            Continue with Google
          </Button>

          <div className="relative mb-4">
            <div className="absolute inset-0 flex items-center"><span className="w-full border-t" /></div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-background px-2 text-muted-foreground">or</span>
            </div>
          </div>

          {/* Password vs. one-time email code */}
          <div className="flex gap-2 mb-4">
            <Button
              type="button"
              variant={authMethod === 'password' ? 'default' : 'outline'}
              size="sm"
              className="flex-1"
              onClick={() => setAuthMethod('password')}
            >
              Password
            </Button>
            <Button
              type="button"
              variant={authMethod === 'otp' ? 'default' : 'outline'}
              size="sm"
              className="flex-1"
              onClick={() => setAuthMethod('otp')}
            >
              Email Code (no password)
            </Button>
          </div>

          {authMethod === 'otp' && otpStep === 'code' ? (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <p className="text-sm text-muted-foreground">
                We sent a 6-digit code to <strong>{formData.email}</strong>. Enter it below.
              </p>
              <Input
                placeholder="6-digit code"
                inputMode="numeric"
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                className="text-center text-2xl tracking-widest"
                autoFocus
              />
              <Button type="submit" className="w-full" disabled={isVerifyingOtp || otpCode.length !== 6}>
                {isVerifyingOtp ? "Verifying..." : "Verify & Create Account"}
              </Button>
              <Button type="button" variant="ghost" className="w-full" onClick={() => setOtpStep('form')}>
                &larr; Back
              </Button>
            </form>
          ) : (
          <form onSubmit={authMethod === 'otp' ? (e) => { e.preventDefault(); handleSendOtp(); } : handleSubmit} className="space-y-4">
            {/* Full Name */}
            <div>
              <Label htmlFor="fullName">Full Name</Label>
              <div className="relative">
                <User className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  id="fullName"
                  placeholder="Enter your full name"
                  value={formData.fullName}
                  onChange={(e) => handleInputChange("fullName", e.target.value)}
                  className={`pl-10 ${formErrors.fullName ? "border-destructive" : ""}`}
                  disabled={isLoading}
                />
              </div>
              {formErrors.fullName && (
                <p className="text-sm text-destructive mt-1">{formErrors.fullName}</p>
              )}
            </div>

            {/* Email */}
            <div>
              <Label htmlFor="email">Email Address</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  id="email"
                  type="email"
                  placeholder="Enter your email"
                  value={formData.email}
                  onChange={(e) => handleInputChange("email", e.target.value)}
                  className={`pl-10 ${formErrors.email ? "border-destructive" : ""}`}
                  disabled={isLoading}
                />
              </div>
              {formErrors.email && (
                <p className="text-sm text-destructive mt-1">{formErrors.email}</p>
              )}
            </div>

            {/* Blood Group */}
            <div>
              <Label htmlFor="bloodGroup">Blood Group</Label>
              <Select 
                value={formData.bloodGroup} 
                onValueChange={(value) => handleInputChange("bloodGroup", value)}
                disabled={isLoading}
              >
                <SelectTrigger className={formErrors.bloodGroup ? "border-destructive" : ""}>
                  <SelectValue placeholder="Select blood group" />
                </SelectTrigger>
                <SelectContent>
                  {bloodGroups.map((group) => (
                    <SelectItem key={group} value={group}>
                      <div className="flex items-center">
                        <span className="mr-2">{group}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {formErrors.bloodGroup && (
                <p className="text-sm text-destructive mt-1">{formErrors.bloodGroup}</p>
              )}
            </div>

            {/* Donor vs Supporter role */}
            <div>
              <Label htmlFor="wantsToBeDonor">I want to</Label>
              <Select
                value={formData.wantsToBeDonor ? "donor" : "supporter"}
                onValueChange={(value) => handleInputChange("wantsToBeDonor", value === "donor")}
                disabled={isLoading}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="donor">Register as an active blood donor</SelectItem>
                  <SelectItem value="supporter">Just stay informed — not currently a donor</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground mt-1">
                {formData.wantsToBeDonor
                  ? "You'll be notified when nearby requests match your blood type."
                  : "We'll only reach out for critical, high-urgency emergencies, plus an occasional gentle reminder — nothing more."}
              </p>
            </div>

            {/* Phone Number */}
            <div>
              <Label htmlFor="phoneNumber">Phone Number</Label>
              <div className="relative">
                <Phone className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  id="phoneNumber"
                  type="tel"
                  placeholder="01XXXXXXXXX"
                  value={formData.phoneNumber}
                  onChange={(e) => handleInputChange("phoneNumber", e.target.value)}
                  className={`pl-10 ${formErrors.phoneNumber ? "border-destructive" : ""}`}
                  disabled={isLoading}
                />
              </div>
              {formErrors.phoneNumber && (
                <p className="text-sm text-destructive mt-1">{formErrors.phoneNumber}</p>
              )}
            </div>

            {/* WhatsApp Number */}
            <div>
              <Label htmlFor="whatsappNumber">WhatsApp Number</Label>
              <div className="space-y-3">
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="useSameNumber"
                    checked={formData.useSameNumber}
                    onCheckedChange={(checked) => {
                      handleInputChange("useSameNumber", checked as boolean)
                      if (checked) {
                        setFormData(prev => ({ ...prev, whatsappNumber: prev.phoneNumber }))
                      }
                    }}
                    disabled={isLoading}
                  />
                  <Label htmlFor="useSameNumber" className="text-sm">
                    Same as phone number
                  </Label>
                </div>
                
                {!formData.useSameNumber && (
                  <div className="relative">
                    <Phone className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="whatsappNumber"
                      type="tel"
                      placeholder="01XXXXXXXXX"
                      value={formData.whatsappNumber}
                      onChange={(e) => handleInputChange("whatsappNumber", e.target.value)}
                      className={`pl-10 ${formErrors.whatsappNumber ? "border-destructive" : ""}`}
                      disabled={isLoading}
                    />
                  </div>
                )}
                
                {formData.useSameNumber && (
                  <div className="text-sm text-muted-foreground p-3 bg-muted rounded-md">
                    WhatsApp number will be the same as your phone number: {formData.phoneNumber || "Not set"}
                  </div>
                )}
              </div>
              {formErrors.whatsappNumber && (
                <p className="text-sm text-destructive mt-1">{formErrors.whatsappNumber}</p>
              )}
            </div>
           
            <div>
              <LocationSelector
                onLocationChange={handleLocationChange}
                required={true}
                showAutoDetect={false}
                className="signup-location"
              />
              {formErrors.location && (
                <p className="text-sm text-destructive mt-1">{formErrors.location}</p>
              )}
            </div>

            {authMethod === 'password' && (
            <>
            {/* Password */}
            <div>
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Create a password"
                  value={formData.password}
                  onChange={(e) => handleInputChange("password", e.target.value)}
                  className={`pr-10 ${formErrors.password ? "border-destructive" : ""}`}
                  disabled={isLoading}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-3 text-muted-foreground hover:text-foreground"
                  disabled={isLoading}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {formErrors.password && (
                <p className="text-sm text-destructive mt-1">{formErrors.password}</p>
              )}
            </div>

            {/* Confirm Password */}
            <div>
              <Label htmlFor="confirmPassword">Confirm Password</Label>
              <div className="relative">
                <Input
                  id="confirmPassword"
                  type={showConfirmPassword ? "text" : "password"}
                  placeholder="Confirm your password"
                  value={formData.confirmPassword}
                  onChange={(e) => handleInputChange("confirmPassword", e.target.value)}
                  className={`pr-10 ${formErrors.confirmPassword ? "border-destructive" : ""}`}
                  disabled={isLoading}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-3 text-muted-foreground hover:text-foreground"
                  disabled={isLoading}
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {formErrors.confirmPassword && (
                <p className="text-sm text-destructive mt-1">{formErrors.confirmPassword}</p>
              )}
            </div>
            </>
            )}

            {/* Terms Checkbox */}
            <div className="space-y-3">
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="agreeTerms"
                  checked={formData.agreeTerms}
                  onCheckedChange={(checked) => handleInputChange("agreeTerms", checked as boolean)}
                  disabled={isLoading}
                />
                <Label htmlFor="agreeTerms" className="text-sm">
                  I agree to the{" "}
                  <Link href="/legal/terms" className="text-primary hover:underline">
                    Terms of Service
                  </Link>{" "}
                  and{" "}
                  <Link href="/legal/privacy" className="text-primary hover:underline">
                    Privacy Policy
                  </Link>
                </Label>
              </div>
              {formErrors.agreeTerms && (
                <p className="text-sm text-destructive">{formErrors.agreeTerms}</p>
              )}
            </div>

            {/* Submit Button */}
            <Button 
              type="submit" 
              className="w-full" 
              disabled={isLoading || isSendingOtp || !formData.agreeTerms}
            >
              {authMethod === 'otp'
                ? (isSendingOtp ? "Sending Code..." : "Send Verification Code")
                : (isLoading ? "Creating Account..." : "Create Account")}
            </Button>
          </form>
          )}

          {/* Login Link */}
          <div className="mt-6 text-center">
            <div className="text-sm text-muted-foreground">
              Already have an account?{" "}
              <Link href="/auth/login" className="text-primary hover:underline font-medium">
                Sign in
              </Link>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
