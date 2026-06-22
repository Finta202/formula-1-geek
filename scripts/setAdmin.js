/*
  Usage:
    node scripts/setAdmin.js email@example.com

  Run this only after the account is registered in Firebase Authentication.
  The script adds a Firebase custom claim and changes users/{uid}.role to admin.
*/

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');

function loadServiceAccount() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  const file = path.join(__dirname, '..', 'serviceAccountKey.json');
  if (!fs.existsSync(file)) throw new Error('Nedostaje serviceAccountKey.json ili FIREBASE_SERVICE_ACCOUNT.');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

async function main() {
  const email = process.argv[2];
  if (!email) throw new Error('Upotreba: node scripts/setAdmin.js email@example.com');

  admin.initializeApp({ credential: admin.credential.cert(loadServiceAccount()) });
  const authUser = await admin.auth().getUserByEmail(email);
  await admin.auth().setCustomUserClaims(authUser.uid, { admin: true });
  await admin.firestore().collection('users').doc(authUser.uid).set(
    { uid: authUser.uid, email: authUser.email || email, role: 'admin', updatedAt: admin.firestore.FieldValue.serverTimestamp() },
    { merge: true }
  );

  console.log(`${email} je sada administrator. Korisnik se mora odjaviti i ponovno prijaviti da dobije novi token.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
