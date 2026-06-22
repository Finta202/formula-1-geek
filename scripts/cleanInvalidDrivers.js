/* Removes malformed driver documents such as "None None" from Firestore. */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');

function loadServiceAccount() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  }

  const file = path.join(__dirname, '..', 'serviceAccountKey.json');
  if (!fs.existsSync(file)) throw new Error('Nedostaje serviceAccountKey.json.');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function isInvalidText(value) {
  const text = String(value ?? '').trim().toLowerCase();
  return !text || ['none', 'null', 'nan', 'undefined', '<na>'].includes(text);
}

async function main() {
  admin.initializeApp({ credential: admin.credential.cert(loadServiceAccount()) });
  const db = admin.firestore();
  const snapshot = await db.collection('drivers').get();
  const invalid = snapshot.docs.filter((document) => {
    const driver = document.data();
    return isInvalidText(driver.fullName) || isInvalidText(driver.teamName);
  });

  if (!invalid.length) {
    console.log('Nema neispravnih vozača za brisanje.');
    return;
  }

  for (let start = 0; start < invalid.length; start += 450) {
    const batch = db.batch();
    invalid.slice(start, start + 450).forEach((document) => batch.delete(document.ref));
    await batch.commit();
  }

  console.log(`Obrisano neispravnih zapisa vozača: ${invalid.length}.`);
}

main().catch((error) => {
  console.error(`Greška: ${error.message}`);
  process.exit(1);
});
