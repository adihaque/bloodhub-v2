import Link from "next/link"

export const metadata = { title: "Privacy Policy — BloodHub" }

export default function PrivacyPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-12 prose prose-sm">
      <Link href="/" className="text-sm text-primary">&larr; Back to BloodHub</Link>
      <h1>Privacy Policy</h1>
      <p className="text-muted-foreground">
        Last updated: draft — replace this with a policy reviewed for your country's data protection
        laws before public launch. Blood type and health-adjacent data may be treated as sensitive/
        special-category data in many jurisdictions (e.g. GDPR in the EU/UK), which can carry extra
        legal obligations. This is a starting template, not legal advice.
      </p>

      <h2>1. What we collect</h2>
      <ul>
        <li>Name, email, phone/WhatsApp number, blood group, and approximate location, when you register.</li>
        <li>Blood request details, when you or someone submits one.</li>
        <li>Basic usage data (e.g. last active time) to keep accounts current and remove inactive ones.</li>
      </ul>

      <h2>2. Why we collect it</h2>
      <p>
        Solely to connect blood donors with people who need blood, notify matching donors of nearby
        requests, and let admins moderate the platform and verify contact details.
      </p>

      <h2>3. Who can see it</h2>
      <p>
        Your name and blood group may be visible to other signed-in users so requests can be matched.
        Quick (no-login) donor registrations are intentionally public, as disclosed at signup. Contact
        details are shared with a specific requester/donor only when responding to a request.
      </p>

      <h2>4. Quick registrations</h2>
      <p>
        Entries made through the no-login "quick register" flow are automatically deleted after 15
        days, as stated at the time of registration.
      </p>

      <h2>5. Data storage</h2>
      <p>
        Data is stored with Firebase (Google Cloud). Emails are sent via Resend. Neither service is
        instructed to use your data for anything beyond delivering BloodHub's functionality.
      </p>

      <h2>6. Your choices</h2>
      <p>
        You can opt out of notifications at any time from your profile, request account deletion by
        contacting an admin, and control what location detail you share when registering.
      </p>

      <h2>7. Contact</h2>
      <p>Questions about this policy or your data? Contact the BloodHub team through the platform.</p>
    </div>
  )
}
