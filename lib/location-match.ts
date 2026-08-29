// Locations are stored as "SubDistrict, District, Division" strings (see
// handleLocationChange in the signup/quick-register forms). Since not every
// profile has GPS coordinates, "closest" is computed using this
// administrative hierarchy instead of literal distance: same sub-district
// beats same district beats same division beats no match. This is the
// "high-tech" matching requested — precise enough to be genuinely useful
// (a same-sub-district donor is realistically closer) without depending on
// GPS data we don't reliably have for every user.

export interface ParsedLocation {
  subDistrict: string
  district: string
  division: string
}

export function parseLocation(location: string | undefined | null): ParsedLocation | null {
  if (!location) return null
  const parts = location.split(",").map((p) => p.trim()).filter(Boolean)
  if (parts.length === 0) return null
  return {
    subDistrict: parts[0] || "",
    district: parts[1] || "",
    division: parts[2] || "",
  }
}

export type ProximityTier = "same_subdistrict" | "same_district" | "same_division" | "other"

const TIER_LABELS: Record<ProximityTier, string> = {
  same_subdistrict: "Same area",
  same_district: "Same district",
  same_division: "Same division",
  other: "Other area",
}

const TIER_RANK: Record<ProximityTier, number> = {
  same_subdistrict: 0,
  same_district: 1,
  same_division: 2,
  other: 3,
}

export function computeProximityTier(
  requestLocation: string | undefined | null,
  donorLocation: string | undefined | null
): ProximityTier {
  const req = parseLocation(requestLocation)
  const donor = parseLocation(donorLocation)
  if (!req || !donor) return "other"

  if (req.subDistrict && req.subDistrict === donor.subDistrict) return "same_subdistrict"
  if (req.district && req.district === donor.district) return "same_district"
  if (req.division && req.division === donor.division) return "same_division"
  return "other"
}

export function proximityLabel(tier: ProximityTier): string {
  return TIER_LABELS[tier]
}

/** Sorts a list of items by proximity tier (closest first), stable within each tier. */
export function sortByProximity<T>(
  items: T[],
  requestLocation: string | undefined | null,
  getLocation: (item: T) => string | undefined | null
): (T & { proximityTier: ProximityTier })[] {
  return items
    .map((item) => ({ ...item, proximityTier: computeProximityTier(requestLocation, getLocation(item)) }))
    .sort((a, b) => TIER_RANK[a.proximityTier] - TIER_RANK[b.proximityTier])
}
