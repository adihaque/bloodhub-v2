import Link from "next/link"

export const metadata = { title: "Terms of Service — BloodHub" }

export default function TermsPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-12 prose prose-sm">
      <Link href="/" className="text-sm text-primary">&larr; Back to BloodHub</Link>
      <h1>Terms of Service</h1>
      <p className="text-muted-foreground">
        Last updated: draft — replace this with a reviewed policy before public launch.
        This is a starting template, not legal advice.
      </p>

      <h2>1. What BloodHub is</h2>
      <p>
        BloodHub connects people who need blood with people willing to donate it, and helps hospitals
        coordinate during emergencies. BloodHub does not provide medical care, does not verify medical
        eligibility to donate, and does not guarantee that any request will be fulfilled.
      </p>

      <h2>2. No guarantee of accuracy</h2>
      <p>
        Information submitted by users (blood requests, donor registrations, incident reports) is
        provided by the community and is not independently verified by medical professionals unless
        explicitly stated. Always confirm details directly with the relevant hospital or individual
        before acting on them.
      </p>

      <h2>3. Emergency use</h2>
      <p>
        BloodHub is a coordination tool, not an emergency service. In a life-threatening emergency,
        contact your local emergency services directly first.
      </p>

      <h2>4. Your responsibilities</h2>
      <ul>
        <li>Provide accurate contact information.</li>
        <li>Do not submit false or duplicate requests.</li>
        <li>Treat other users with respect; harassment may result in account removal.</li>
      </ul>

      <h2>5. Account moderation</h2>
      <p>
        Admins may remove accounts, requests, or content that appear fraudulent, abusive, or that
        violate these terms, at their discretion.
      </p>

      <h2>6. Changes</h2>
      <p>These terms may change as the platform develops. Continued use after a change means you accept the updated terms.</p>

      <h2>7. Contact</h2>
      <p>Questions about these terms? Contact the BloodHub team through the platform.</p>
    </div>
  )
}
