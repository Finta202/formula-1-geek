/*
  Finishes the Catalunya test race by revealing its hidden real race results.
  The API then calculates per-driver and total prediction points dynamically.
*/
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');

const SEASON = Number(process.argv[2] || new Date().getUTCFullYear());
const TEST_RACE_ID = `${SEASON}-catalunya-prediction-test`;

function loadServiceAccount() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  }

  const file = path.join(__dirname, '..', 'serviceAccountKey.json');
  if (!fs.existsSync(file)) {
    throw new Error('Nedostaje serviceAccountKey.json.');
  }

  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

async function main() {
  admin.initializeApp({ credential: admin.credential.cert(loadServiceAccount()) });
  const db = admin.firestore();
  const raceRef = db.collection('races').doc(TEST_RACE_ID);
  const raceDocument = await raceRef.get();

  if (!raceDocument.exists) {
    throw new Error('TEST Catalunya GP ne postoji. Najprije pokreni: npm run create-catalunya-test');
  }

  const race = raceDocument.data();
  const results = Array.isArray(race.hiddenRaceResults) ? race.hiddenRaceResults : [];

  if (results.length < 10) {
    throw new Error('Skriveni završni rezultati nisu pronađeni. Ponovno stvori test utrku.');
  }

  const finishedAt = new Date(Date.now() - 60 * 1000);
  const sessions = (race.sessions || []).map((session) => {
    if (session.id !== 'race') return session;
    return {
      id: 'race',
      label: 'Race',
      start: finishedAt.toISOString(),
      status: 'finished',
      results
    };
  });

  await raceRef.set(
    {
      raceStart: finishedAt.toISOString(),
      sessions,
      raceResults: results,
      testStatus: 'finished',
      finishedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  console.log('TEST Catalunya GP je završen.');
  console.log('Osvježi aplikaciju (Ctrl + F5): ispod predikcije će se prikazati bodovi po vozaču i ukupni rezultat.');
}

main().catch((error) => {
  console.error(`Greška: ${error.message}`);
  process.exit(1);
});
