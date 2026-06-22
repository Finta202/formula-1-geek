require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');

const TEST_RACE_ID = `${new Date().getUTCFullYear()}-test-prediction`;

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
  admin.initializeApp({
    credential: admin.credential.cert(loadServiceAccount())
  });

  const db = admin.firestore();

  const driversSnapshot = await db
    .collection('drivers')
    .where('active', '==', true)
    .get();

  const drivers = driversSnapshot.docs
    .map((doc) => ({ id: doc.id, ...doc.data() }))
    .sort((a, b) =>
      (a.lastName || a.fullName || '').localeCompare(
        b.lastName || b.fullName || ''
      )
    );

  if (drivers.length < 11) {
    throw new Error('Za test je potrebno najmanje 11 aktivnih vozača.');
  }

  const oldPredictions = await db
    .collection('predictions')
    .where('raceId', '==', TEST_RACE_ID)
    .get();

  const batch = db.batch();

  oldPredictions.docs.forEach((doc) => batch.delete(doc.ref));

  const start = new Date(Date.now() + 2 * 60 * 60 * 1000);

  batch.set(
    db.collection('races').doc(TEST_RACE_ID),
    {
      season: new Date().getUTCFullYear(),
      round: 999,
      isTest: true,
      eventName: 'TEST Grand Prix — razvoj',
      officialEventName: 'Formula 1 Geek Test Grand Prix',
      country: 'Lokalno',
      location: 'VS Code Circuit',
      eventFormat: 'Test',
      raceStart: admin.firestore.Timestamp.fromDate(start),
      sessions: [
        {
          id: 'practice-1',
          label: 'Practice 1',
          start: new Date(start.getTime() - 3 * 60 * 60 * 1000).toISOString(),
          status: 'upcoming',
          results: []
        },
        {
          id: 'qualifying',
          label: 'Qualifying',
          start: new Date(start.getTime() - 60 * 60 * 1000).toISOString(),
          status: 'upcoming',
          results: []
        },
        {
          id: 'race',
          label: 'Race',
          start: start.toISOString(),
          status: 'upcoming',
          results: []
        }
      ],
      raceResults: [],
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  await batch.commit();

  console.log('\nTEST utrka je stvorena.');
  console.log(`Početak: ${start.toLocaleString('hr-HR')}`);
  console.log('\nOvo će biti stvarni rezultat kada pokreneš finish-test:\n');

  const actualOrderIndexes = [3, 0, 8, 1, 5, 9, 2, 7, 6, 4];

  actualOrderIndexes.forEach((driverIndex, index) => {
    console.log(`${index + 1}. ${drivers[driverIndex].fullName} — ${drivers[driverIndex].teamName}`);
  });

  console.log(`DNF: ${drivers[10].fullName} — ${drivers[10].teamName}`);
  console.log('\nSada osvježi aplikaciju, otvori Predikcije i spremi svoju prognozu.');
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});