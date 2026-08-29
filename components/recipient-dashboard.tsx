"use client"

import type React from "react"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import {
  Plus,
  MapPin,
  Clock,
  Phone,
  MessageCircle,
  Search,
  Filter,
  CheckCircle,
  AlertTriangle,
  Users,
  LogOut,
  Settings,
  Edit,
  User,
} from "lucide-react"
import { auth, db } from "@/app/firebase/config"
import { signOut } from "firebase/auth"
import { collection, query, where, orderBy, getDocs, addDoc, doc, updateDoc, serverTimestamp } from "firebase/firestore"
import { useRouter } from "next/navigation"
import { sortByProximity } from "@/lib/location-match"

interface UserData {
  uid: string
  fullName: string
  email: string
  bloodGroup: string
  whatsappNumber: string
  location?: string
  createdAt: any
  lastDonation?: string
  role?: "donor" | "recipient" | "hospital" | "supporter"
  verificationStatus?: "unverified" | "pending" | "verified"
}

interface BloodRequest {
  id: string
  bloodGroup: string
  quantity: string
  urgency: string
  location: string
  status: string
  notes: string
  incidentTag?: string
  createdAt: any
  responses: number
}

interface RecipientDashboardProps {
  user: UserData
}

export function RecipientDashboard({ user }: RecipientDashboardProps) {
  const router = useRouter()
  const [showRequestForm, setShowRequestForm] = useState(false)
  const [myRequests, setMyRequests] = useState<BloodRequest[]>([])
  const [isLoadingRequests, setIsLoadingRequests] = useState(true)
  const [updatingRequestId, setUpdatingRequestId] = useState<string | null>(null)
  const [searchBloodGroup, setSearchBloodGroup] = useState("")
  const [matchedDonors, setMatchedDonors] = useState<any[]>([])
  const [isSearchingDonors, setIsSearchingDonors] = useState(false)
  const [hasSearchedDonors, setHasSearchedDonors] = useState(false)
  const [requestForm, setRequestForm] = useState({
    bloodGroup: "",
    quantity: "",
    urgency: "",
    location: "",
    notes: "",
    incidentTag: "",
  })

  // Fetch user's blood requests from Firestore
  useEffect(() => {
    const fetchMyRequests = async () => {
      try {
        const requestsRef = collection(db, "requests")
        const q = query(
          requestsRef,
          where("recipientId", "==", user.uid),
          orderBy("createdAt", "desc")
        )
        const querySnapshot = await getDocs(q)
        
        const requests: BloodRequest[] = []
        querySnapshot.forEach((doc) => {
          const data = doc.data()
          requests.push({
            id: doc.id,
            bloodGroup: data.bloodGroup,
            quantity: data.quantity,
            urgency: data.urgency,
            location: data.location,
            status: data.status,
            notes: data.notes,
            incidentTag: data.incidentTag,
            createdAt: data.createdAt,
            responses: data.responses || 0
          })
        })
        
        setMyRequests(requests)
      } catch (error) {
        console.error("Error fetching blood requests:", error)
      } finally {
        setIsLoadingRequests(false)
      }
    }

    if (user?.uid) {
      fetchMyRequests()
    }
  }, [user?.uid])

  const handleFindDonors = async () => {
    if (!searchBloodGroup) return
    setIsSearchingDonors(true)
    setHasSearchedDonors(true)
    try {
      const q = query(
        collection(db, "users"),
        where("role", "==", "donor"),
        where("bloodGroup", "==", searchBloodGroup)
      )
      const snap = await getDocs(q)
      const donors = snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as any))
        .filter((d) => {
          // Skip donors currently in their post-donation rest period.
          if (d.eligibleAgainAt && new Date(d.eligibleAgainAt).getTime() > Date.now()) return false
          // Respect a donor's own opt-out of notifications/contact.
          if (d.notificationsEnabled === false) return false
          return true
        })
      const ranked = sortByProximity(donors, user.location, (d) => d.location)
      setMatchedDonors(ranked)
    } catch (error) {
      console.error("Error finding donors:", error)
    } finally {
      setIsSearchingDonors(false)
    }
  }

  // Lets a recipient mark their own request as fulfilled once they've
  // gotten the blood they needed — previously the only way this could
  // happen was an admin doing it by hand from /admin. Firestore rules
  // (firestore.rules) only allow this when resource.data.recipientId
  // matches the caller's own uid, so this can't be used to close anyone
  // else's request.
  const handleMarkFulfilled = async (requestId: string) => {
    setUpdatingRequestId(requestId)
    try {
      await updateDoc(doc(db, "requests", requestId), {
        status: "fulfilled",
        completedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
      setMyRequests((prev) =>
        prev.map((r) => (r.id === requestId ? { ...r, status: "fulfilled" } : r))
      )
    } catch (error) {
      console.error("Error marking request as fulfilled:", error)
      alert("Couldn't update the request. Please try again.")
    } finally {
      setUpdatingRequestId(null)
    }
  }

  const handleLogout = async () => {
    try {
      await signOut(auth)
      router.push('/auth/login')
    } catch (error) {
      console.error("Error signing out:", error)
    }
  }

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault()
    
    try {
      // Add blood request to Firestore. Uses the same schema/collection as
      // quick-request-modal and donor-dashboard so donors and hospitals
      // actually see requests submitted from here.
      const requestData = {
        ...requestForm,
        patientName: user.fullName,
        recipientId: user.uid,
        recipientName: user.fullName,
        recipientPhone: user.whatsappNumber,
        contactPhone: user.whatsappNumber,
        status: "active",
        responses: 0,
        type: "recipient",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }

      const newRequestRef = await addDoc(collection(db, "requests"), requestData)

      // Fire-and-forget: notify matching donors by email. Don't block the
      // UI on this — the request itself is already saved either way.
      fetch("/api/notify-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: newRequestRef.id }),
      }).catch((err) => console.error("Failed to trigger donor notifications:", err))
      
      // Reset form and close modal
      setRequestForm({
        bloodGroup: "",
        quantity: "",
        urgency: "",
        location: "",
        notes: "",
        incidentTag: "",
      })
      setShowRequestForm(false)
      
      // Refresh requests list
      window.location.reload()
      
    } catch (error) {
      console.error("Error submitting blood request:", error)
    }
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="border-b bg-card">
        <div className="max-w-6xl mx-auto px-4 py-6">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-foreground">Recipient Dashboard</h1>
              <p className="text-muted-foreground">Welcome back, {user?.fullName}</p>
            </div>
            <div className="flex items-center space-x-4">
              <Button variant="outline" size="sm" onClick={() => setShowRequestForm(true)}>
                <AlertTriangle className="h-4 w-4 mr-2" />
                Request Blood
              </Button>
              <Badge variant={user.verificationStatus === "verified" ? "default" : "secondary"} className="flex items-center">
                <CheckCircle className="h-3 w-3 mr-1" />
                {user.verificationStatus === "verified" ? "Verified" : "Unverified"}
              </Badge>
              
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

      <div className="max-w-6xl mx-auto px-4 py-8">
        {/* Create Blood Request */}
        <Card className="mb-8">
          <CardHeader>
            <CardTitle className="flex items-center">
              <Plus className="mr-2 h-5 w-5" />
              Create Blood Request
            </CardTitle>
            <CardDescription>Request blood from donors in your area</CardDescription>
          </CardHeader>
          <CardContent>
            {showRequestForm ? (
              <form onSubmit={handleSubmitRequest} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="bloodGroup">Blood Group Required</Label>
                    <Select value={requestForm.bloodGroup} onValueChange={(value) => setRequestForm(prev => ({ ...prev, bloodGroup: value }))}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select blood group" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="A+">A+</SelectItem>
                        <SelectItem value="A-">A-</SelectItem>
                        <SelectItem value="B+">B+</SelectItem>
                        <SelectItem value="B-">B-</SelectItem>
                        <SelectItem value="AB+">AB+</SelectItem>
                        <SelectItem value="AB-">AB-</SelectItem>
                        <SelectItem value="O+">O+</SelectItem>
                        <SelectItem value="O-">O-</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="quantity">Quantity Required</Label>
                    <Select value={requestForm.quantity} onValueChange={(value) => setRequestForm(prev => ({ ...prev, quantity: value }))}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select quantity" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1 unit">1 unit</SelectItem>
                        <SelectItem value="2 units">2 units</SelectItem>
                        <SelectItem value="3 units">3 units</SelectItem>
                        <SelectItem value="4+ units">4+ units</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="urgency">Urgency Level</Label>
                    <Select value={requestForm.urgency} onValueChange={(value) => setRequestForm(prev => ({ ...prev, urgency: value }))}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select urgency" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Normal">Normal</SelectItem>
                        <SelectItem value="Urgent">Urgent</SelectItem>
                        <SelectItem value="Critical">Critical</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="location">Location</Label>
                    <Input
                      id="location"
                      placeholder="Hospital or location"
                      value={requestForm.location}
                      onChange={(e) => setRequestForm(prev => ({ ...prev, location: e.target.value }))}
                      required
                    />
                  </div>
                </div>
                <div>
                  <Label htmlFor="notes">Additional Notes</Label>
                  <Textarea
                    id="notes"
                    placeholder="Any additional information about your request..."
                    value={requestForm.notes}
                    onChange={(e) => setRequestForm(prev => ({ ...prev, notes: e.target.value }))}
                    rows={3}
                  />
                </div>
                <div>
                  <Label htmlFor="incidentTag">Incident Tag (Optional)</Label>
                  <Input
                    id="incidentTag"
                    placeholder="e.g., #JetCrash, #Accident"
                    value={requestForm.incidentTag}
                    onChange={(e) => setRequestForm(prev => ({ ...prev, incidentTag: e.target.value }))}
                  />
                </div>
                <div className="flex gap-2">
                  <Button type="submit">Submit Request</Button>
                  <Button type="button" variant="outline" onClick={() => setShowRequestForm(false)}>
                    Cancel
                  </Button>
                </div>
              </form>
            ) : (
              <Button onClick={() => setShowRequestForm(true)}>
                <Plus className="mr-2 h-4 w-4" />
                Create New Request
              </Button>
            )}
          </CardContent>
        </Card>

        {/* Find Nearby Donors */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center"><Search className="mr-2 h-5 w-5" />Find Donors</CardTitle>
            <CardDescription>
              Search registered donors by blood group, sorted by how close they are to your location.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex gap-2 mb-4">
              <Select value={searchBloodGroup} onValueChange={setSearchBloodGroup}>
                <SelectTrigger className="w-40"><SelectValue placeholder="Blood group" /></SelectTrigger>
                <SelectContent>
                  {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((bg) => (
                    <SelectItem key={bg} value={bg}>{bg}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button onClick={handleFindDonors} disabled={!searchBloodGroup || isSearchingDonors}>
                {isSearchingDonors ? "Searching..." : "Search"}
              </Button>
            </div>

            {hasSearchedDonors && !isSearchingDonors && (
              matchedDonors.length === 0 ? (
                <p className="text-sm text-muted-foreground">No available donors found for {searchBloodGroup} yet.</p>
              ) : (
                <div className="space-y-2">
                  {matchedDonors.map((donor) => {
                    const tierLabel = { same_subdistrict: "Same area", same_district: "Same district", same_division: "Same division", other: "Other area" }[donor.proximityTier as string]
                    const tierVariant = donor.proximityTier === "same_subdistrict" ? "default" : "secondary"
                    return (
                      <div key={donor.id} className="border rounded-md p-3 flex items-center justify-between gap-2 flex-wrap">
                        <div>
                          <div className="font-medium flex items-center gap-2">
                            {donor.fullName}
                            <Badge variant={tierVariant as any}>{tierLabel}</Badge>
                          </div>
                          <div className="text-sm text-muted-foreground flex items-center gap-1">
                            <MapPin className="h-3 w-3" />{donor.location || "Location not set"}
                          </div>
                        </div>
                        <Button size="sm" variant="outline" asChild>
                          <a href={`tel:${donor.whatsappNumber}`}>
                            <Phone className="h-3 w-3 mr-1" />Contact
                          </a>
                        </Button>
                      </div>
                    )
                  })}
                </div>
              )
            )}
          </CardContent>
        </Card>

        {/* My Blood Requests */}
        <Card>
          <CardHeader>
            <CardTitle>My Blood Requests</CardTitle>
            <CardDescription>Track your blood donation requests</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoadingRequests ? (
              <div className="text-center py-8">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-4"></div>
                <p className="text-muted-foreground">Loading your requests...</p>
              </div>
            ) : myRequests.length > 0 ? (
              <div className="space-y-4">
                {myRequests.map((request) => (
                  <div key={request.id} className="border rounded-lg p-4">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center space-x-2">
                        <div className="w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-sm font-bold">
                          {request.bloodGroup}
                        </div>
                        <span className="font-medium">{request.quantity}</span>
                      </div>
                      <Badge variant={request.urgency === "Critical" ? "destructive" : request.urgency === "Urgent" ? "secondary" : "default"}>
                        {request.urgency}
                      </Badge>
                    </div>
                    <div className="text-sm text-muted-foreground space-y-1">
                      <div className="flex items-center">
                        <MapPin className="h-3 w-3 mr-1" />
                        {request.location}
                      </div>
                      <div className="flex items-center">
                        <Clock className="h-3 w-3 mr-1" />
                        {request.createdAt?.toDate?.()?.toLocaleDateString() || "Recently"}
                      </div>
                      {request.incidentTag && (
                        <div className="flex items-center">
                          <AlertTriangle className="h-3 w-3 mr-1" />
                          {request.incidentTag}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center justify-between mt-3">
                      <div className="flex items-center space-x-2">
                        <Users className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm text-muted-foreground">
                          {request.responses} donor{request.responses !== 1 ? 's' : ''} responded
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={request.status === "active" ? "default" : "secondary"}>
                          {request.status}
                        </Badge>
                        {request.status === "active" && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs"
                            disabled={updatingRequestId === request.id}
                            onClick={() => handleMarkFulfilled(request.id)}
                          >
                            {updatingRequestId === request.id ? "Saving..." : "Mark Fulfilled"}
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                <Plus className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>No blood requests yet</p>
                <p className="text-sm">Create your first blood request above</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
