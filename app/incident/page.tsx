"use client"

import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { AlertTriangle, MapPin, Clock, Users, Phone, CheckCircle, X, Siren, Activity } from "lucide-react"
import { useApp } from "@/components/providers"
import { db, auth } from "@/app/firebase/config"
import {
  collection,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  addDoc,
  deleteDoc,
  doc,
  serverTimestamp,
} from "firebase/firestore"

interface Incident {
  id: string
  title: string
  description?: string
  location?: string
  tag?: string
  estimatedCasualties?: string
  bloodNeeds?: string
  createdAt?: any
}

interface RequestDoc {
  id: string
  bloodGroup: string
  quantity: number
  status: string
  incidentTag?: string
  createdAt?: any
}

export default function IncidentModePage() {
  const { user } = useApp()
  const [incident, setIncident] = useState<Incident | null>(null)
  const [isLoadingIncident, setIsLoadingIncident] = useState(true)
  const [taggedRequests, setTaggedRequests] = useState<RequestDoc[]>([])
  const [nearbyDonorCount, setNearbyDonorCount] = useState(0)
  const [myResponseId, setMyResponseId] = useState<string | null>(null)
  const [respondedCount, setRespondedCount] = useState(0)
  const [isSubmittingResponse, setIsSubmittingResponse] = useState(false)

  // Subscribe to whichever incident is currently marked active (set by
  // hospital-dashboard or the admin dashboard). Real-time, so it updates
  // for everyone as soon as an admin/hospital changes it.
  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, "incidents"), where("active", "==", true), orderBy("createdAt", "desc"), limit(1)),
      (snap) => {
        if (!snap.empty) {
          const d = snap.docs[0]
          setIncident({ id: d.id, ...d.data() } as Incident)
        } else {
          setIncident(null)
        }
        setIsLoadingIncident(false)
      },
      (error) => {
        console.error("Error loading active incident:", error)
        setIsLoadingIncident(false)
      }
    )
    return unsub
  }, [])

  // Blood requests tagged to this incident (recipients can optionally tag
  // their request with the incident's #tag when submitting).
  useEffect(() => {
    if (!incident?.tag) {
      setTaggedRequests([])
      return
    }
    const unsub = onSnapshot(
      query(collection(db, "requests"), where("incidentTag", "==", incident.tag)),
      (snap) => setTaggedRequests(snap.docs.map((d) => ({ id: d.id, ...d.data() })) as RequestDoc[]),
      (error) => console.error("Error loading incident-tagged requests:", error)
    )
    return unsub
  }, [incident?.tag])

  // Count of publicly-registered donors, as a rough "nearby donors" figure —
  // same source the homepage uses for its donor count.
  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, "users"), where("type", "==", "quick")),
      (snap) => setNearbyDonorCount(snap.size),
      (error) => console.error("Error loading donor count:", error)
    )
    return unsub
  }, [])

  // Real donor responses for this incident (not simulated). Hospital
  // dashboard reads the same collection.
  useEffect(() => {
    if (!incident?.id) {
      setRespondedCount(0)
      setMyResponseId(null)
      return
    }
    const unsub = onSnapshot(
      query(collection(db, "donorResponses"), where("incidentId", "==", incident.id)),
      (snap) => {
        setRespondedCount(snap.size)
        const mine = snap.docs.find((d) => d.data().donorId === auth.currentUser?.uid)
        setMyResponseId(mine ? mine.id : null)
      },
      (error) => console.error("Error loading donor responses:", error)
    )
    return unsub
  }, [incident?.id])

  const bloodGroupBreakdown = (() => {
    const groups: Record<string, { needed: number; fulfilled: number }> = {}
    for (const r of taggedRequests) {
      if (!r.bloodGroup) continue
      if (!groups[r.bloodGroup]) groups[r.bloodGroup] = { needed: 0, fulfilled: 0 }
      groups[r.bloodGroup].needed += Number(r.quantity) || 0
      if (r.status === "fulfilled") groups[r.bloodGroup].fulfilled += Number(r.quantity) || 0
    }
    return Object.entries(groups).map(([type, v]) => ({ type, ...v }))
  })()

  const handleAcceptDonation = async () => {
    if (!incident || !user || !auth.currentUser) return
    setIsSubmittingResponse(true)
    try {
      await addDoc(collection(db, "donorResponses"), {
        incidentId: incident.id,
        incidentTitle: incident.title,
        donorId: auth.currentUser.uid,
        donorName: user.name,
        donorPhone: user.phone,
        bloodGroup: user.bloodGroup,
        status: "accepted",
        createdAt: serverTimestamp(),
      })
    } catch (error) {
      console.error("Failed to record donation response:", error)
      alert("Something went wrong recording your response. Please try again.")
    } finally {
      setIsSubmittingResponse(false)
    }
  }

  const handleCancelDonation = async () => {
    if (!myResponseId) return
    setIsSubmittingResponse(true)
    try {
      await deleteDoc(doc(db, "donorResponses", myResponseId))
    } catch (error) {
      console.error("Failed to cancel donation response:", error)
    } finally {
      setIsSubmittingResponse(false)
    }
  }

  if (isLoadingIncident) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
      </div>
    )
  }

  if (!incident) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <Card className="max-w-md text-center">
          <CardHeader>
            <CardTitle>No Active Incident</CardTitle>
            <CardDescription>
              There's no emergency incident active right now. Check back here if one is declared.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Emergency Header */}
      <div className="emergency-gradient text-white">
        <div className="max-w-6xl mx-auto px-4 py-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <div className="w-12 h-12 rounded-full bg-white/20 flex items-center justify-center">
                <Siren className="h-6 w-6 animate-pulse" />
              </div>
              <div>
                <h1 className="text-2xl font-bold">EMERGENCY MODE ACTIVE</h1>
                <p className="text-red-100">{incident.title}</p>
              </div>
            </div>
            <Badge variant="destructive" className="animate-pulse text-lg px-4 py-2">
              CRITICAL
            </Badge>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 py-8">
        {/* Incident Overview */}
        <Card className="mb-8 border-l-4 border-l-destructive">
          <CardHeader>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <CardTitle className="text-xl flex items-center">
                  <AlertTriangle className="mr-2 h-6 w-6 text-destructive" />
                  {incident.title}
                </CardTitle>
                {incident.description && (
                  <CardDescription className="mt-2">{incident.description}</CardDescription>
                )}
                {incident.location && (
                  <CardDescription className="flex items-center mt-2">
                    <MapPin className="mr-2 h-4 w-4" />
                    {incident.location}
                  </CardDescription>
                )}
              </div>
              {incident.tag && (
                <Badge variant="destructive" className="text-lg px-4 py-2">
                  {incident.tag}
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              <div className="text-center">
                <div className="text-3xl font-bold text-destructive">
                  {incident.estimatedCasualties || "—"}
                </div>
                <p className="text-sm text-muted-foreground">Est. Casualties</p>
              </div>
              <div className="text-center">
                <div className="text-3xl font-bold text-primary">{nearbyDonorCount}</div>
                <p className="text-sm text-muted-foreground">Registered Donors</p>
              </div>
              <div className="text-center">
                <div className="text-3xl font-bold text-blue-600">{respondedCount}</div>
                <p className="text-sm text-muted-foreground">Responded</p>
              </div>
              <div className="text-center">
                <div className="text-3xl font-bold text-green-600">{taggedRequests.length}</div>
                <p className="text-sm text-muted-foreground">Requests Linked</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Blood Requirements */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center">
                <Activity className="mr-2 h-5 w-5" />
                Blood Requirements
              </CardTitle>
              <CardDescription>
                {incident.bloodNeeds
                  ? incident.bloodNeeds
                  : "Based on requests tagged to this incident"}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {bloodGroupBreakdown.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No blood requests have been tagged to this incident yet.
                  {incident.tag && ` Recipients can tag their request with ${incident.tag}.`}
                </p>
              ) : (
                <div className="space-y-6">
                  {bloodGroupBreakdown.map((blood) => {
                    const percentage = blood.needed > 0 ? (blood.fulfilled / blood.needed) * 100 : 0
                    const isShortage = percentage < 50

                    return (
                      <div key={blood.type}>
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center space-x-2">
                            <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold text-sm">
                              {blood.type}
                            </div>
                            <span className="font-medium">
                              {blood.fulfilled} / {blood.needed} units fulfilled
                            </span>
                          </div>
                          {isShortage && (
                            <Badge variant="destructive" className="animate-pulse">
                              SHORTAGE
                            </Badge>
                          )}
                        </div>
                        <Progress value={percentage} className={`w-full ${isShortage ? "bg-red-100" : ""}`} />
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Donor Action Panel */}
          {user?.role === "donor" && (
            <Card className="border-l-4 border-l-primary">
              <CardHeader>
                <CardTitle className="flex items-center">
                  <Users className="mr-2 h-5 w-5" />
                  Emergency Response
                </CardTitle>
                <CardDescription>Your immediate action can save lives</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="bg-muted p-4 rounded-lg">
                    <p className="font-medium mb-2">Your Blood Type: {user.bloodGroup}</p>
                    <p className="text-sm text-muted-foreground">
                      {bloodGroupBreakdown.find((b) => b.type === user.bloodGroup)
                        ? "Your blood type is currently requested for this incident"
                        : "Your blood type is not currently linked to a request for this incident"}
                    </p>
                  </div>

                  {!myResponseId ? (
                    <div className="space-y-3">
                      <Button
                        className="w-full"
                        size="lg"
                        onClick={handleAcceptDonation}
                        disabled={isSubmittingResponse}
                      >
                        <CheckCircle className="mr-2 h-5 w-5" />
                        {isSubmittingResponse ? "Submitting..." : "Accept Emergency Donation"}
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                        <div className="flex items-center">
                          <CheckCircle className="h-5 w-5 text-green-600 mr-2" />
                          <span className="font-medium text-green-800">Donation Accepted!</span>
                        </div>
                        {incident.location && (
                          <p className="text-sm text-green-700 mt-1">
                            Please proceed to {incident.location} when contacted.
                          </p>
                        )}
                      </div>
                      <Button variant="outline" className="w-full bg-transparent">
                        <Phone className="mr-2 h-4 w-4" />
                        Call Emergency Coordinator
                      </Button>
                      <Button
                        variant="destructive"
                        className="w-full"
                        onClick={handleCancelDonation}
                        disabled={isSubmittingResponse}
                      >
                        <X className="mr-2 h-5 w-5" />
                        Cancel Donation
                      </Button>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Emergency Contact */}
        <Card className="mt-8 bg-destructive/5 border-destructive/20">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between flex-wrap gap-4">
              <div>
                <h3 className="font-semibold text-lg">Emergency Hotline</h3>
                <p className="text-muted-foreground">24/7 emergency coordination center</p>
              </div>
              <Button size="lg" variant="destructive" asChild>
                <a href="tel:999">
                  <Phone className="mr-2 h-5 w-5" />
                  Call 999
                </a>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
