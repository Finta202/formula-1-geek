/*
  Creates an OPEN test race based on the already imported Catalunya GP.
  It copies FP1, FP2, FP3 and Qualifying results, but keeps the actual race
  result hidden until finishCatalunyaTest.js is run.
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

function asPlain(document) {
  return { id: document.id, ...document.data() };
}

function isCatalunyaRace(race) {
  const haystack = `${race.eventName || ''} ${race.officialEventName || ''} ${race.location || ''} ${race.country || ''}`
    .toLocaleLowerCase('hr');
  return haystack.includes('catalunya') || haystack.includes('barcelona');
}

function cloneFinishedSession(session) {
  return {
    id: session.id,
    label: session.label,
    start: session.start,
    status: 'finished',
    results: Array.isArray(session.results) ? session.results : []
  };
}

async function main() {
  admin.initializeApp({ credential: admin.credential.cert(loadServiceAccount()) });
  const db = admin.firestore();

  const racesSnapshot = await db.collection('races').where('season', '==', SEASON).get();
  const sourceRace = racesSnapshot.docs
    .map(asPlain)
    .filter((race) => !race.isTest)
    .find(isCatalunyaRace);

  if (!sourceRace) {
    throw new Error(`Ne nalazim Catalunya/Barcelona GP za sezonu ${SEASON}. Najprije pokreni FastF1 sinkronizaciju.`);
  }

  const sourceSessions = Array.isArray(sourceRace.sessions) ? sourceRace.sessions : [];
  const requiredSessionIds = ['fp1', 'fp2', 'fp3', 'qualifying'];
  const copiedSessions = requiredSessionIds.map((id) => sourceSessions.find((session) => session.id === id));
  const missing = copiedSessions
    .filter((session) => !session || !Array.isArray(session.results) || !session.results.length)
    .map((session, index) => session?.label || requiredSessionIds[index]);

  if (missing.length) {
    throw new Error(`Catalunya GP nema spremljene rezultate za: ${missing.join(', ')}. Ponovno pokreni: python scripts/sync_fastf1.py --season ${SEASON}`);
  }

  if (!Array.isArray(sourceRace.raceResults) || sourceRace.raceResults.length < 10) {
    throw new Error('Catalunya GP nema spremljen završni rezultat utrke, zato se bodovanje ne može testirati. Ponovno pokreni FastF1 sinkronizaciju.');
  }

  const oldPredictions = await db.collection('predictions').where('raceId', '==', TEST_RACE_ID).get();
  const testStart = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const raceSession = {
    id: 'race',
    label: 'Race',
    start: testStart.toISOString(),
    status: 'upcoming',
    results: []
  };

  const testRace = {
    season: SEASON,
    round: 900,
    isTest: true,
    hiddenFromTracks: true,
    testStatus: 'open',
    sourceRaceId: sourceRace.id,
    displayRound: Number(sourceRace.round || 7),
    displayEventName: sourceRace.eventName || 'Barcelona Grand Prix',
    eventName: 'TEST — Catalunya Grand Prix',
    officialEventName: `Formula 1 Geek test temeljen na: ${sourceRace.eventName || 'Catalunya GP'}`,
    country: sourceRace.country || 'Španjolska',
    location: sourceRace.location || 'Barcelona',
    eventFormat: 'Test',
    raceStart: testStart.toISOString(),
    sessions: [...copiedSessions.map(cloneFinishedSession), raceSession],
    raceResults: [],
    hiddenRaceResults: sourceRace.raceResults,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    createdAt: admin.firestore.FieldValue.serverTimestamp()
  };

  const batch = db.batch();
  oldPredictions.docs.forEach((document) => batch.delete(document.ref));
  batch.set(db.collection('races').doc(TEST_RACE_ID), testRace, { merge: true });
  await batch.commit();

  console.log('\nTEST Catalunya GP je otvoren za predikcije.');
  console.log(`Početak testne utrke: ${testStart.toLocaleString('hr-HR')}`);
  console.log('FP1, FP2, FP3 i Qualifying su kopirani iz već spremljenog Catalunya GP-a.');
  console.log('Otvori Predikcije, napravi prognozu i zatim pokreni: npm run finish-catalunya-test');
}

main().catch((error) => {
  console.error(`Greška: ${error.message}`);
  process.exit(1);
});
