/*
  Optional cache script. The API calculates scores dynamically, but this writes a
  scoredDetails / totalPoints snapshot to each prediction document after FastF1 import.

  Usage:
    npm run score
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

function scorePrediction(picks, raceResults) {
  if (!Array.isArray(picks) || picks.length !== 10 || !Array.isArray(raceResults) || !raceResults.length) return null;
  const actual = new Map(raceResults.map((result) => [result.driverId, result]));
  const details = picks.map((driverId, index) => {
    const predictedPosition = index + 1;
    const result = actual.get(driverId);
    const position = Number(result?.position);
    const classified = Number.isFinite(position) && !result?.dnf;
    const points = !classified ? -9 : position === predictedPosition ? 5 : -Math.min(9, Math.abs(predictedPosition - position));
    return { predictedPosition, driverId, actualPosition: classified ? position : null, dnf: !classified, points };
  });
  return { total: details.reduce((total, item) => total + item.points, 0), details };
}

async function main() {
  admin.initializeApp({ credential: admin.credential.cert(loadServiceAccount()) });
  const db = admin.firestore();
  const [racesSnapshot, predictionsSnapshot] = await Promise.all([db.collection('races').get(), db.collection('predictions').get()]);
  const races = new Map(racesSnapshot.docs.map((document) => [document.id, document.data()]));

  let updated = 0;
  let batch = db.batch();
  for (const predictionDocument of predictionsSnapshot.docs) {
    const prediction = predictionDocument.data();
    const race = races.get(prediction.raceId);
    const score = scorePrediction(prediction.picks, race?.raceResults);
    if (!score) continue;

    batch.set(predictionDocument.ref, {
      scored: true,
      totalPoints: score.total,
      scoredDetails: score.details,
      scoredAt: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    updated += 1;

    if (updated % 400 === 0) {
      await batch.commit();
      batch = db.batch();
    }
  }
  if (updated % 400 !== 0) await batch.commit();
  console.log(`Bodovanje završeno: ažurirano predikcija ${updated}.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
