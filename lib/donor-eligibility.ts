// Rest period between whole-blood donations.
//
// 90 days (~12 weeks) is a commonly-cited general guideline (e.g. WHO,
// several national blood services) for whole blood donation, but exact
// rules vary by country, donor sex, and donation type (whole blood vs
// plasma/platelets). This is NOT medical advice — before relying on this in
// anything beyond a pilot, confirm the correct interval with a local blood
// bank / health authority and make it configurable per your region.
export const DEFAULT_REST_PERIOD_DAYS = 90

export function calculateEligibleAgainDate(
  donationDate: Date,
  restPeriodDays: number = DEFAULT_REST_PERIOD_DAYS
): Date {
  const result = new Date(donationDate)
  result.setDate(result.getDate() + restPeriodDays)
  return result
}

export function isCurrentlyEligible(eligibleAgainAt: string | null | undefined): boolean {
  if (!eligibleAgainAt) return true // never donated (on record) = eligible
  return new Date(eligibleAgainAt).getTime() <= Date.now()
}
