/*
  Stvara demonstracijsku utrku prije početka vikenda.
  Predikcije su otvorene, ali FP1, FP2, FP3, Qualy i utrka još nisu počeli.
*/

require('dotenv').config({
  path: require('path').join(__dirname, '..', '.env')
});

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
  return {
    id: document.id,
    ...document.data()
  };
}

function isCatalunyaRace(race) {
  const text = `
    ${race.eventName || ''}
    ${race.officialEventName || ''}
    ${race.location || ''}
    ${race.country || ''}
  `.toLowerCase();

  return (
    text.includes('catalunya') ||
    text.includes('barcelona') ||
    text.includes('spanish grand prix')
  );
}

async function main() {
  admin.initializeApp({
    credential: admin.credential.cert(loadServiceAccount())
  });

  const db = admin.firestore();

  const racesSnapshot = await db
    .collection('races')
    .where('season', '==', SEASON)
    .get();

  const sourceRace = racesSnapshot.docs
    .map(asPlain)
    .find((race) => !race.isTest && isCatalunyaRace(race));

  if (!sourceRace) {
    throw new Error(
      'Catalunya GP nije pronađen. Prvo pokreni FastF1 sinkronizaciju.'
    );
  }

  if (!Array.isArray(sourceRace.raceResults) || sourceRace.raceResults.length < 10) {
    throw new Error(
      'Catalunya GP nema završne rezultate utrke potrebne za kasnije bodovanje.'
    );
  }

  /*
    Utrka je za 70 sati:
    - predikcija je otvorena jer je unutar 72 sata
    - svi treninzi i kvalifikacije su još u budućnosti
  */
  const raceStart = new Date(Date.now() + 70 * 60 * 60 * 1000);

  const fp1Start = new Date(raceStart.getTime() - 53 * 60 * 60 * 1000);
  const fp2Start = new Date(raceStart.getTime() - 50 * 60 * 60 * 1000);
  const fp3Start = new Date(raceStart.getTime() - 27 * 60 * 60 * 1000);
  const qualifyingStart = new Date(raceStart.getTime() - 24 * 60 * 60 * 1000);

  const sessions = [
    {
      id: 'fp1',
      label: 'Practice 1',
      start: fp1Start.toISOString(),
      status: 'upcoming',
      results: []
    },
    {
      id: 'fp2',
      label: 'Practice 2',
      start: fp2Start.toISOString(),
      status: 'upcoming',
      results: []
    },
    {
      id: 'fp3',
      label: 'Practice 3',
      start: fp3Start.toISOString(),
      status: 'upcoming',
      results: []
    },
    {
      id: 'qualifying',
      label: 'Qualy',
      start: qualifyingStart.toISOString(),
      status: 'upcoming',
      results: []
    },
    {
      id: 'race',
      label: 'Race',
      start: raceStart.toISOString(),
      status: 'upcoming',
      results: []
    }
  ];

  const oldPredictions = await db
    .collection('predictions')
    .where('raceId', '==', TEST_RACE_ID)
    .get();

  const batch = db.batch();

  oldPredictions.docs.forEach((document) => {
    batch.delete(document.ref);
  });

  batch.set(
    db.collection('races').doc(TEST_RACE_ID),
    {
      season: SEASON,
      round: 900,
      isTest: true,
      hiddenFromTracks: true,
      testStatus: 'open',
      sourceRaceId: sourceRace.id,
      displayRound: Number(sourceRace.round || 7),
      displayEventName: sourceRace.eventName || 'Barcelona Grand Prix',
      eventName: 'TEST — Catalunya Grand Prix',
      officialEventName: 'Formula 1 Geek demonstracija prije vikenda',
      country: sourceRace.country || 'Španjolska',
      location: sourceRace.location || 'Barcelona',
      eventFormat: 'Test',

      raceStart: raceStart.toISOString(),
      sessions,

      raceResults: [],
      hiddenRaceResults: sourceRace.raceResults,

      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  await batch.commit();

  console.log('\nDemonstracija 1 je spremna.');
  console.log('Stanje: Grand Prix još nije počeo.');
  console.log('Predikcije su otvorene, a sesije prikazuju samo raspored.');
  console.log('\nOsvježi aplikaciju s Ctrl + F5.');
}

main().catch((error) => {
  console.error(`Greška: ${error.message}`);
  process.exit(1);
});