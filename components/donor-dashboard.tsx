"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Progress } from "@/components/ui/progress"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { QuickRequestModal } from "@/components/quick-request-modal"
import {
  Droplets,
  Calendar as CalendarIcon,
  MapPin,
  Bell,
  Clock,
  Heart,
  User,
  CheckCircle,
  AlertTriangle,
  AlertCircle,
  LogOut,
  Settings,
  Edit,
} from "lucide-react"
import { auth, db } from "@/app/firebase/config"
import { signOut } from "firebase/auth"
import { doc, updateDoc, collection, query, where, orderBy, getDocs } from "firebase/firestore"
import { useRouter } from "next/navigation"
import { DEFAULT_REST_PERIOD_DAYS, isCurrentlyEligible } from "@/lib/donor-eligibility"
import { sortByProximity, proximityLabel } from "@/lib/location-match"

interface UserData {
  uid: string
  fullName: string
  email: string
  bloodGroup: string
  whatsappNumber: string
  createdAt: any
  lastDonation?: string
  location?: string
  role?: "donor" | "recipient" | "hospital" | "supporter"
  verificationStatus?: "unverified" | "pending" | "verified"
  eligibleAgainAt?: string | null
  lastDonationConfirmedAt?: string | null
  donationConfirmationMethod?: "admin" | "self_reported" | null
  pendingSelfReportedDonation?: boolean
  notificationsEnabled?: boolean
}

interface DonationRecord {
  id: string
  date: string
  location: string
  status: string
  bloodGroup: string
  quantity: string
}

interface DonorDashboardProps {
  user: UserData
}

export function DonorDashboard({ user }: DonorDashboardProps) {
  const router = useRouter()
  const [notificationsEnabled, setNotificationsEnabled] = useState(user.notificationsEnabled !== false)
  const [isTogglingNotifications, setIsTogglingNotifications] = useState(false)
  const [donationHistory, setDonationHistory] = useState<DonationRecord[]>([])
  const [isLoadingHistory, setIsLoadingHistory] = useState(true)
  const [historyLoadFailed, setHistoryLoadFailed] = useState(false)
  const [showQuickRequest, setShowQuickRequest] = useState(false)
  const [nearbyRequests, setNearbyRequests] = useState<any[]>([])
  const [isLoadingRequests, setIsLoadingRequests] = useState(true)
  const [showReportDonation, setShowReportDonation] = useState(false)
  const [reportedDonationDate, setReportedDonationDate] = useState("")
  const [isReportingDonation, setIsReportingDonation] = useState(false)

  // Eligibility is derived entirely from the backend-owned fields set by an
  // admin confirming a donation (lastDonationConfirmedAt / eligibleAgainAt,
  // via /api/admin/confirm-donation and lib/donor-eligibility.ts) — the same
  // fields that actually drive whether this donor gets contacted for new
  // requests (lib/donor-matching.ts). This card previously ran its own,
  // separate, self-editable "last donation" date on a hardcoded 56-day
  // cycle that had no connection to the real matching system and could show
  // a contradictory status right next to the rest-period banner above.
  const lastDonationConfirmedDate = user.lastDonationConfirmedAt ? new Date(user.lastDonationConfirmedAt) : null
  const eligibleAgainDate = user.eligibleAgainAt ? new Date(user.eligibleAgainAt) : null
  const isEligible = isCurrentlyEligible(user.eligibleAgainAt)
  const daysSinceLastDonation = lastDonationConfirmedDate
    ? Math.floor((Date.now() - lastDonationConfirmedDate.getTime()) / (1000 * 60 * 60 * 24))
    : null
  const daysUntilEligible = eligibleAgainDate && !isEligible
    ? Math.max(0, Math.ceil((eligibleAgainDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
    : 0
  const eligibilityProgress = lastDonationConfirmedDate && daysSinceLastDonation !== null
    ? Math.min(100, (daysSinceLastDonation / DEFAULT_REST_PERIOD_DAYS) * 100)
    : 100 // No confirmed donation on record = eligible now

  // Fetch donation history from Firestore
  useEffect(() => {
    const fetchDonationHistory = async () => {
      try {
        const donationsRef = collection(db, "donations")
        const q = query(
          donationsRef,
          where("donorId", "==", user.uid),
          orderBy("date", "desc")
        )
        const querySnapshot = await getDocs(q)
        
        const history: DonationRecord[] = []
        querySnapshot.forEach((doc) => {
          const data = doc.data()
          history.push({
            id: doc.id,
            date: data.date,
            location: data.location,
            status: data.status,
            bloodGroup: data.bloodGroup,
            quantity: data.quantity
          })
        })
        
        setDonationHistory(history)
        setHistoryLoadFailed(false)
      } catch (error: any) {
        // Firestore throws with a console link when a required composite
        // index is missing (see firestore.indexes.json). That's actionable
        // for whoever is running this deployment, so it stays in the
        // console for them — but a regular donor can't do anything with a
        // Firebase Console link, so the UI just shows a plain, generic
        // message instead of leaking internal infrastructure details.
        console.error("Error fetching donation history:", error)
        setDonationHistory([])
        setHistoryLoadFailed(true)
      } finally {
        setIsLoadingHistory(false)
      }
    }

    if (user?.uid) {
      fetchDonationHistory()
    }
  }, [user?.uid])

  // Fetch nearby blood requests from Firestore, ranked by proximity to this
  // donor's own location using the same tiered (sub-district > district >
  // division) matching already used for email notifications and the
  // recipient dashboard's "Find Donors" search — previously this just
  // listed every active request nationwide in creation order, despite being
  // labeled "Nearby Requests".
  useEffect(() => {
    const fetchNearbyRequests = async () => {
      try {
        const requestsRef = collection(db, "requests")
        const q = query(
          requestsRef,
          where("status", "==", "active"),
          orderBy("createdAt", "desc")
        )
        const querySnapshot = await getDocs(q)
        
        const requests: any[] = []
        querySnapshot.forEach((doc) => {
          const data = doc.data()
          requests.push({
            id: doc.id,
            ...data
          })
        })
        
        const ranked = sortByProximity(requests, user.location, (r) => r.location)
        setNearbyRequests(ranked)
      } catch (error) {
        console.error("Error fetching nearby requests:", error)
        setNearbyRequests([])
      } finally {
        setIsLoadingRequests(false)
      }
    }

    fetchNearbyRequests()
  }, [user.location])

  const handleLogout = async () => {
    try {
      await signOut(auth)
      router.push('/auth/login')
    } catch (error) {
      console.error("Error signing out:", error)
    }
  }
 
  const getLastDonationText = () => {
    if (!lastDonationConfirmedDate) {
      return "No confirmed donations yet"
    }
    if (daysSinceLastDonation === 0) {
      return "Today"
    } else if (daysSinceLastDonation === 1) {
      return "Yesterday"
    } else {
      return `${daysSinceLastDonation} days ago`
    }
  }

  const getEligibilityText = () => {
    if (isEligible) {
      return "Eligible now!"
    }
    return `${daysUntilEligible} day${daysUntilEligible === 1 ? "" : "s"} remaining`
  }

  const handleReportDonation = async () => {
    if (!reportedDonationDate) return
    setIsReportingDonation(true)
    try {
      const userRef = doc(db, "users", user.uid)
      await updateDoc(userRef, {
        pendingSelfReportedDonation: true,
        selfReportedDonationDate: reportedDonationDate,
      })
      setShowReportDonation(false)
      alert("Thanks! An admin will confirm this shortly, and your rest period will start once confirmed.")
    } catch (error) {
      console.error("Error reporting donation:", error)
      alert("Failed to submit. Please try again.")
    } finally {
      setIsReportingDonation(false)
    }
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="border-b bg-card">
        <div className="max-w-6xl mx-auto px-4 py-6">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-foreground">Donor Dashboard</h1>
              <p className="text-muted-foreground">Welcome back, {user?.fullName}</p>
            </div>
            
            {/* Prominent Request Blood Button - Centered */}
            <div className="flex-1 flex justify-center">
              <Button 
                size="lg" 
                className="bg-red-500 hover:bg-red-600 text-white px-8 py-3 text-lg font-semibold shadow-md hover:shadow-lg transition-all duration-200"
                onClick={() => setShowQuickRequest(true)}
              >
                <AlertTriangle className="h-5 w-5 mr-2" />
                Request Blood
              </Button>
            </div>

            <div className="flex items-center space-x-4">
              <Badge variant={user.verificationStatus === "verified" ? "default" : "secondary"} className="flex items-center">
                <CheckCircle className="h-3 w-3 mr-1" />
                {user.verificationStatus === "verified" ? "Verified" : "Unverified"}
              </Badge>
              <div className="flex items-center space-x-2" title="Pause to stop being contacted for new requests, without deleting your profile">
                <Bell className="h-4 w-4" />
                <Switch
                  checked={notificationsEnabled}
                  disabled={isTogglingNotifications}
                  onCheckedChange={async (checked) => {
                    setNotificationsEnabled(checked)
                    setIsTogglingNotifications(true)
                    try {
                      await updateDoc(doc(db, "users", user.uid), { notificationsEnabled: checked })
                    } catch (error) {
                      console.error("Failed to update notification setting:", error)
                      setNotificationsEnabled(!checked) // revert on failure
                    } finally {
                      setIsTogglingNotifications(false)
                    }
                  }}
                />
              </div>
              
              {/* Profile Menu */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" className="h-8 w-8 rounded-full">
                    <User className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => router.push('/profile/edit')}>
                    <Edit className="mr-2 h-4 w-4" />
                    Edit Profile
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => router.push('/profile/appearance')}>
                    <Settings className="mr-2 h-4 w-4" />
                    Appearance
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleLogout} className="text-red-600">
                    <LogOut className="mr-2 h-4 w-4" />
                    Logout
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>
      </div>

      {/* Eligibility / rest-period banner */}
      {user.role !== "supporter" && (
        <div className="max-w-6xl mx-auto px-4 pt-4">
          {user.eligibleAgainAt && new Date(user.eligibleAgainAt).getTime() > Date.now() ? (
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 flex items-center text-sm text-blue-800">
              <Clock className="h-4 w-4 mr-2 flex-shrink-0" />
              You're in your post-donation rest period — thank you for donating. We won't contact you for new
              requests until <strong className="mx-1">{new Date(user.eligibleAgainAt).toLocaleDateString()}</strong>.
            </div>
          ) : user.pendingSelfReportedDonation ? (
            <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 flex items-center text-sm text-yellow-800">
              <Clock className="h-4 w-4 mr-2 flex-shrink-0" />
              Your reported donation is awaiting admin confirmation.
            </div>
          ) : (
            <div className="flex items-center justify-between bg-muted rounded-lg p-3">
              <p className="text-sm text-muted-foreground flex items-center">
                <Heart className="h-4 w-4 mr-2 flex-shrink-0" />
                You're eligible to donate. Recently gave blood?
              </p>
              <Button size="sm" variant="outline" onClick={() => setShowReportDonation(true)}>
                Report a donation
              </Button>
            </div>
          )}
        </div>
      )}

      <Dialog open={showReportDonation} onOpenChange={setShowReportDonation}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report a completed donation</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              This flags your donation for admin confirmation. Once confirmed, we'll pause request
              notifications during your rest period.
            </p>
            <div>
              <label className="text-sm font-medium">Donation date</label>
              <Input
                type="date"
                max={new Date().toISOString().split("T")[0]}
                value={reportedDonationDate}
                onChange={(e) => setReportedDonationDate(e.target.value)}
              />
            </div>
            <Button className="w-full" onClick={handleReportDonation} disabled={!reportedDonationDate}>
              Submit for confirmation
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <div className="max-w-6xl mx-auto px-4 py-8">
        {/* Top Bar with Blood Group, Last Donation, and Eligibility */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          {/* Left Side - Blood Group and Last Donation */}
          <div className="grid grid-cols-2 gap-4">
            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center space-x-2">
                  <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold">
                    {user?.bloodGroup}
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Blood Group</p>
                    <p className="font-semibold">{user?.bloodGroup}</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center space-x-2">
                  <CalendarIcon className="h-8 w-8 text-primary" />
                  <div>
                    <p className="text-sm text-muted-foreground">Last Donation</p>
                    <p className="font-semibold">{getLastDonationText()}</p>
                    {!user.lastDonationConfirmedAt && (
                      <p className="text-xs text-muted-foreground">
                        Use "Report a donation" above once you've given blood
                      </p>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Right Side - Donation Eligibility */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center">
                <Clock className="mr-2 h-5 w-5" />
                Donation Eligibility
              </CardTitle>
              <CardDescription>You can donate blood every {DEFAULT_REST_PERIOD_DAYS} days</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <Progress value={eligibilityProgress} className="w-full" />
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span>
                    {lastDonationConfirmedDate ? `Last donation: ${lastDonationConfirmedDate.toLocaleDateString()}` : "No confirmed donations yet"}
                  </span>
                  <span className={isEligible ? "text-green-600 font-medium" : ""}>
                    {getEligibilityText()}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Nearby Requests */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center">
                <MapPin className="mr-2 h-5 w-5" />
                Nearby Requests ({nearbyRequests.length})
              </CardTitle>
              <CardDescription>Active requests, closest to you first</CardDescription>
            </CardHeader>
            <CardContent>
              {isLoadingRequests ? (
                <div className="text-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-4"></div>
                  <p className="text-muted-foreground">Loading requests...</p>
                </div>
              ) : nearbyRequests.length > 0 ? (
                <div className="space-y-4 max-h-96 overflow-y-auto">
                  {nearbyRequests.slice(0, 5).map((request) => (
                    <div key={request.id} className="border rounded-lg p-4 hover:bg-muted/50 transition-colors">
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center space-x-2">
                          <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold text-sm">
                            {request.bloodGroup}
                          </div>
                          <div>
                            <p className="font-medium text-sm">{request.patientName || 'Emergency Case'}</p>
                            <p className="text-xs text-muted-foreground">{request.quantity || 1} units needed</p>
                          </div>
                        </div>
                        <Badge variant={request.urgency === 'Critical' ? 'destructive' : 'secondary'} className="text-xs">
                          {request.urgency}
                        </Badge>
                      </div>
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <div className="flex items-center">
                          <MapPin className="h-3 w-3 mr-1" />
                          <span className="truncate max-w-32">{request.location || 'Location not specified'}</span>
                          {request.proximityTier && request.proximityTier !== 'other' && (
                            <Badge variant="outline" className="ml-2 text-[10px] px-1.5 py-0">
                              {proximityLabel(request.proximityTier)}
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center space-x-2">
                          {request.contactPhone && (
                            <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => window.open(`tel:${request.contactPhone}`, '_self')}>
                              Call
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                  {nearbyRequests.length > 5 && (
                    <div className="text-center pt-2">
                      <Button variant="ghost" size="sm" onClick={() => router.push('/')}>
                        View All Requests
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-center py-8 text-muted-foreground">
                  <MapPin className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p>No active blood requests at the moment</p>
                  <p className="text-sm">New requests will appear here</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Donation History */}
          <Card>
            <CardHeader>
              <CardTitle>Donation History</CardTitle>
              <CardDescription>Your past blood donations</CardDescription>
            </CardHeader>
            <CardContent>
              {isLoadingHistory ? (
                <div className="text-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-4"></div>
                  <p className="text-muted-foreground">Loading donation history...</p>
                </div>
              ) : donationHistory.length > 0 ? (
                <div className="space-y-4">
                  {donationHistory.map((donation) => (
                    <div key={donation.id} className="flex items-center justify-between p-4 border rounded-lg">
                      <div className="flex items-center space-x-4">
                        <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                          <Droplets className="h-5 w-5 text-primary" />
                        </div>
                        <div>
                          <p className="font-medium">{donation.location}</p>
                          <p className="text-sm text-muted-foreground">{donation.date}</p>
                          <p className="text-xs text-muted-foreground">
                            {donation.bloodGroup} • {donation.quantity}
                          </p>
                        </div>
                      </div>
                      <Badge variant="default">{donation.status}</Badge>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-8 text-muted-foreground">
                  <Heart className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  {historyLoadFailed ? (
                    <>
                      <p>Couldn't load your donation history right now</p>
                      <p className="text-sm">Please try refreshing the page in a moment</p>
                    </>
                  ) : (
                    <>
                      <p>No donation history yet</p>
                      <p className="text-sm">Your donations will appear here</p>
                    </>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Quick Request Modal */}
      <QuickRequestModal open={showQuickRequest} onOpenChange={setShowQuickRequest} />
    </div>
  )
}
