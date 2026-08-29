/**
 * One-time bootstrap script: grants the `admin: true` custom claim to a
 * Firebase Auth user, so they can sign into /admin.
 *
 * This never runs in the deployed app — you run it once, locally, from your
 * own machine, using a private service account key. That's what keeps admin
 * access from being grantable by anyone using the live site.
 *
 * SETUP (one time):
 * 1. Firebase Console -> Project Settings -> Service Accounts ->
 *    "Generate new private key". Save the downloaded file as
 *    `serviceAccountKey.json` in this `scripts/` folder.
 * 2. Add `scripts/serviceAccountKey.json` to .gitignore (already done below) —
 *    NEVER commit this file, it grants full admin access to your entire
 *    Firebase project.
 * 3. From the project root: node scripts/set-admin-claim.js you@example.com
 *
 * That user must already exist in Firebase Auth (i.e. they've signed up
 * through the normal /auth/signup flow, or you created them in the
 * Firebase Console) before you run this.
 */

const admin = require("firebase-admin")
const path = require("path")

const email = process.argv[2]

if (!email) {
  console.error("Usage: node scripts/set-admin-claim.js <email>")
  process.exit(1)
}

const serviceAccountPath = path.join(__dirname, "serviceAccountKey.json")

let serviceAccount
try {
  serviceAccount = require(serviceAccountPath)
} catch (err) {
  console.error(
    `Could not find scripts/serviceAccountKey.json.\n` +
    `Download it from Firebase Console -> Project Settings -> Service Accounts ` +
    `-> Generate new private key, and save it at that exact path.`
  )
  process.exit(1)
}

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
})

async function main() {
  const user = await admin.auth().getUserByEmail(email)
  await admin.auth().setCustomUserClaims(user.uid, { admin: true })
  console.log(`✅ ${email} (uid: ${user.uid}) is now an admin.`)
  console.log(`They must sign out and back in for the change to take effect.`)
  process.exit(0)
}

main().catch((err) => {
  console.error("Failed to set admin claim:", err.message)
  process.exit(1)
})
