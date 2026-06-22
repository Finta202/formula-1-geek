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

  const raceRef = db.collection('races').doc(TEST_RACE_ID);
  const raceDoc = await raceRef.get();

  if (!raceDoc.exists) {
    throw new Error('TEST utrka ne postoji. Prvo pokreni npm run create-test.');
  }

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

  const actualOrderIndexes = [3, 0, 8, 1, 5, 9, 2, 7, 6, 4];
  const championshipPoints = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

  const raceResults = actualOrderIndexes.map((driverIndex, index) => {
    const driver = drivers[driverIndex];

    return {
      driverId: driver.id,
      abbreviation: driver.abbreviation || driver.id.toUpperCase(),
      fullName: driver.fullName,
      teamName: driver.teamName,
      position: index + 1,
      status: 'Finished',
      time: 'TEST',
      championshipPoints: championshipPoints[index],
      points: championshipPoints[index],
      dnf: false
    };
  });

  const dnfDriver = drivers[10];

  raceResults.push({
    driverId: dnfDriver.id,
    abbreviation: dnfDriver.abbreviation || dnfDriver.id.toUpperCase(),
    fullName: dnfDriver.fullName,
    teamName: dnfDriver.teamName,
    position: null,
    status: 'Retired',
    time: 'DNF',
    championshipPoints: 0,
    points: 0,
    dnf: true
  });

  const finishedAt = new Date(Date.now() - 60 * 1000);

  await raceRef.set(
    {
      raceStart: admin.firestore.Timestamp.fromDate(finishedAt),
      raceResults,
      sessions: [
        {
          id: 'practice-1',
          label: 'Practice 1',
          start: new Date(finishedAt.getTime() - 5 * 60 * 60 * 1000).toISOString(),
          status: 'finished',
          results: raceResults
        },
        {
          id: 'qualifying',
          label: 'Qualifying',
          start: new Date(finishedAt.getTime() - 2 * 60 * 60 * 1000).toISOString(),
          status: 'finished',
          results: raceResults
        },
        {
          id: 'race',
          label: 'Race',
          start: finishedAt.toISOString(),
          status: 'finished',
          results: raceResults
        }
      ],
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  console.log('TEST utrka je završena i rezultati su spremljeni.');
  console.log('Osvježi aplikaciju s Ctrl + F5 i vidjet ćeš bodove.');
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
