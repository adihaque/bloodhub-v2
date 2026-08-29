import { adminDb } from "@/lib/firebase-admin"
import { sendNewRequestNotification } from "@/lib/email"
import { isCurrentlyEligible } from "@/lib/donor-eligibility"
import { sortByProximity } from "@/lib/location-match"

interface RequestData {
  bloodGroup: string
  location: string
  hospital?: string
  urgency: string
  contactPhone: string
}

const MIN_DONORS_TO_NOTIFY = 5

/**
 * Emails registered (non-quick) donors whose blood group exactly matches
 * the request, who have email notifications on, and who aren't currently
 * in their post-donation rest period.
 *
 * Donors are ranked by proximity (same sub-district, then same district,
 * then same division — see lib/location-match.ts) and notified starting
 * from the closest tier outward. Outreach only expands to a wider tier if
 * the closer ones don't turn up at least MIN_DONORS_TO_NOTIFY people —
 * this is what makes it "find the closest match first, but don't leave a
 * request with zero matches just because nobody's in the exact same
 * sub-district".
 *
 * Deliberately an EXACT blood-group match only, not a compatibility chart
 * (e.g. O- can donate to anyone). A wrong compatibility rule is worse than
 * no feature, and building/verifying a correct one is real, separate work —
 * see README "What's Missing" for this as a follow-up.
 */
export async function notifyMatchingDonors(requestId: string, request: RequestData) {
  const db = adminDb()

  const snapshot = await db
    .collection("users")
    .where("role", "==", "donor")
    .where("bloodGroup", "==", request.bloodGroup)
    .where("notificationsEnabled", "==", true)
    .get()

  const eligibleDonors = snapshot.docs
    .filter((doc) => {
      const data = doc.data()
      return isCurrentlyEligible(data.eligibleAgainAt) && !!data.email
    })
    .map((doc) => ({ id: doc.id, ...doc.data() } as any))

  const ranked = sortByProximity(eligibleDonors, request.location, (d) => d.location)

  // Walk outward tier by tier, stopping once we've got enough people —
  // rather than blasting every matching donor in the country for every request.
  const toNotify: typeof ranked = []
  let lastTier: string | null = null
  for (const donor of ranked) {
    if (toNotify.length >= MIN_DONORS_TO_NOTIFY && donor.proximityTier !== lastTier) break
    toNotify.push(donor)
    lastTier = donor.proximityTier
  }

  const sends = toNotify.map((donor) =>
    sendNewRequestNotification(donor.email, donor.fullName || "Donor", {
      bloodGroup: request.bloodGroup,
      location: request.location,
      hospital: request.hospital,
      urgency: request.urgency,
      contactPhone: request.contactPhone,
    })
  )

  const results = await Promise.allSettled(sends)
  const notifiedCount = results.filter((r) => r.status === "fulfilled").length

  await db.collection("requests").doc(requestId).update({
    donorsNotified: notifiedCount,
    donorsMatched: eligibleDonors.length,
    notifiedAt: new Date().toISOString(),
  })

  // Critical requests also go to opted-in "supporter" (non-donor) users as
  // a broader emergency broadcast.
  if (request.urgency === "Critical") {
    await notifyHighUrgencySupporters(request)
  }

  return notifiedCount
}

async function notifyHighUrgencySupporters(request: RequestData) {
  const db = adminDb()
  const { sendHighUrgencyBroadcast } = await import("@/lib/email")

  const snapshot = await db
    .collection("users")
    .where("role", "==", "supporter")
    .where("notifyPreference", "==", "urgent_only")
    .where("notificationsEnabled", "==", true)
    .get()

  const sends = snapshot.docs
    .filter((doc) => !!doc.data().email)
    .map((doc) => {
      const data = doc.data()
      return sendHighUrgencyBroadcast(data.email, data.fullName || "there", {
        bloodGroup: request.bloodGroup,
        location: request.location,
        urgency: request.urgency,
      })
    })

  await Promise.allSettled(sends)
}
