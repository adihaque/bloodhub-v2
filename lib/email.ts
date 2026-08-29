import { Resend } from "resend"

// Server-only. Requires RESEND_API_KEY (free tier: 3,000 emails/month, no
// card required as of writing — verify current limits at resend.com/pricing
// before relying on this at real scale). Get a key at resend.com, and verify
// a sending domain there (or use their shared test domain while developing).

function getResendClient() {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) {
    throw new Error("Missing RESEND_API_KEY. Set it in your environment. See .env.example.")
  }
  return new Resend(apiKey)
}

const FROM = process.env.RESEND_FROM_EMAIL || "BloodHub <onboarding@resend.dev>"

interface SendResult {
  success: boolean
  error?: string
}

async function send(to: string, subject: string, html: string): Promise<SendResult> {
  try {
    const resend = getResendClient()
    const result = await resend.emails.send({ from: FROM, to, subject, html })
    if (result.error) {
      console.error("Resend error:", result.error)
      return { success: false, error: result.error.message }
    }
    return { success: true }
  } catch (error: any) {
    console.error("Failed to send email:", error)
    return { success: false, error: error.message }
  }
}

const wrap = (title: string, body: string) => `
  <div style="font-family: -apple-system, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px;">
    <h2 style="color: #dc2626;">${title}</h2>
    ${body}
    <p style="color: #6b7280; font-size: 12px; margin-top: 32px; border-top: 1px solid #e5e7eb; padding-top: 16px;">
      BloodHub — Emergency Blood Donation Network.
    </p>
  </div>
`

export async function sendOtpEmail(to: string, code: string) {
  return send(
    to,
    `${code} is your BloodHub verification code`,
    wrap(
      "Your verification code",
      `
      <p style="font-size: 32px; font-weight: bold; letter-spacing: 8px; text-align: center; margin: 24px 0; color: #111827;">
        ${code}
      </p>
      <p>Enter this code to finish creating your BloodHub account. It expires in 10 minutes.</p>
      <p style="color: #6b7280; font-size: 13px;">If you didn't request this, you can safely ignore this email.</p>
      `
    )
  )
}

export async function sendNewRequestNotification(
  to: string,
  donorName: string,
  request: { bloodGroup: string; location: string; hospital?: string; urgency: string; contactPhone: string }
) {
  return send(
    to,
    `Urgent: ${request.bloodGroup} blood needed near you`,
    wrap(
      "A blood request matches your type",
      `
      <p>Hi ${donorName},</p>
      <p>Someone nearby needs <strong>${request.bloodGroup}</strong> blood (${request.urgency} urgency).</p>
      <p><strong>Location:</strong> ${request.location}${request.hospital ? ` (${request.hospital})` : ""}</p>
      <p><strong>Contact:</strong> ${request.contactPhone}</p>
      <p>If you're able to help, please reach out directly or open BloodHub to respond.</p>
      `
    )
  )
}

export async function sendVerificationApprovedEmail(to: string, name: string) {
  return send(
    to,
    "Your BloodHub account is verified",
    wrap(
      "You're verified!",
      `<p>Hi ${name},</p><p>An admin has confirmed your WhatsApp contact. You're now a verified donor on BloodHub — thank you.</p>`
    )
  )
}

export async function sendDonationConfirmedEmail(to: string, name: string, eligibleAgainDate: string) {
  return send(
    to,
    "Thanks for donating — your rest period has started",
    wrap(
      "Donation confirmed",
      `
      <p>Hi ${name},</p>
      <p>Your donation has been confirmed. Thank you for giving blood — you may genuinely have saved a life.</p>
      <p>We won't contact you for new requests until <strong>${eligibleAgainDate}</strong>, giving your body time to recover.</p>
      `
    )
  )
}

export async function sendNonDonorNudgeEmail(to: string, name: string) {
  return send(
    to,
    "A gentle reminder from BloodHub",
    wrap(
      "Consider becoming a donor",
      `
      <p>Hi ${name},</p>
      <p>You're part of the BloodHub community. If you're eligible and willing, registering as a donor
      could help save a life in your area during an emergency.</p>
      <p>No pressure — just a periodic reminder. You can opt out anytime from your profile.</p>
      `
    )
  )
}

export async function sendHighUrgencyBroadcast(
  to: string,
  name: string,
  request: { bloodGroup: string; location: string; urgency: string }
) {
  return send(
    to,
    `Critical: ${request.bloodGroup} blood urgently needed`,
    wrap(
      "Critical emergency nearby",
      `
      <p>Hi ${name},</p>
      <p>There's a critical blood request for <strong>${request.bloodGroup}</strong> near ${request.location}.
      Even if you're not currently a registered donor, if you or someone you know is eligible and able to help,
      please open BloodHub.</p>
      `
    )
  )
}
