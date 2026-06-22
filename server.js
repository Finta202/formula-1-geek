/*
  Formula 1 Geek - Express API
  -------------------------------------------------
  The client uses Firebase Authentication only. Every Firestore read/write goes through
  this server so the project satisfies the custom-backend-API requirement.
*/

require('dotenv').config();

const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const admin = require('firebase-admin');

const app = express();
const PORT = Number(process.env.PORT || 3000);

function loadServiceAccount() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    try {
      return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    } catch (error) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT is not valid JSON.');
    }
  }

  const localPath = path.join(__dirname, 'serviceAccountKey.json');
  if (!fs.existsSync(localPath)) {
    throw new Error(
      'Firebase Admin credentials are missing. Add serviceAccountKey.json locally or set FIREBASE_SERVICE_ACCOUNT.'
    );
  }

  return JSON.parse(fs.readFileSync(localPath, 'utf8'));
}

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(loadServiceAccount())
  });
}

const db = admin.firestore();
const FieldValue = admin.firestore.FieldValue;

app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const DEFAULT_SEASON = new Date().getUTCFullYear();
const PREDICTION_OPEN_MS = 3 * 24 * 60 * 60 * 1000;

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function asPlainDocument(document) {
  return { id: document.id, ...document.data() };
}

function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value.toDate === 'function') return value.toDate();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function sortRaces(races) {
  return [...races].sort((a, b) => {
    const aRound = Number(a.round || 0);
    const bRound = Number(b.round || 0);
    if (aRound !== bRound) return aRound - bRound;
    return (toDate(a.raceStart)?.getTime() || 0) - (toDate(b.raceStart)?.getTime() || 0);
  });
}

function isFinishedRace(race, now = new Date()) {
  return Boolean(race.raceResults?.length) && (toDate(race.raceStart)?.getTime() || Infinity) <= now.getTime();
}

function raceResultsByDriver(race) {
  const positions = new Map();
  for (const result of race.raceResults || []) {
    positions.set(result.driverId, result);
  }
  return positions;
}

/**
 * Point model specified by the assignment owner:
 * - exact position: +5
 * - wrong classified position: negative absolute distance, capped at -9
 * - DNF / not classified: -9
 */
function scorePrediction(picks, race) {
  if (!Array.isArray(picks) || picks.length !== 10 || !race?.raceResults?.length) {
    return { isScored: false, total: 0, details: [] };
  }

  const results = raceResultsByDriver(race);
  const details = picks.map((driverId, index) => {
    const predictedPosition = index + 1;
    const actual = results.get(driverId);
    const actualPosition = Number(actual?.position);
    const classified = Number.isFinite(actualPosition) && !actual?.dnf;

    let points;
    if (!classified) {
      points = -9;
    } else if (actualPosition === predictedPosition) {
      points = 5;
    } else {
      points = -Math.min(9, Math.abs(predictedPosition - actualPosition));
    }

    return {
      predictedPosition,
      driverId,
      driverName: actual?.fullName || driverId,
      teamName: actual?.teamName || '',
      actualPosition: classified ? actualPosition : null,
      dnf: !classified,
      points
    };
  });

  return {
    isScored: true,
    total: details.reduce((sum, item) => sum + item.points, 0),
    details
  };
}

function normaliseSession(session) {
  if (!session) return null;
  return {
    id: session.id,
    label: session.label,
    start: session.start,
    status: session.status || (session.results?.length ? 'finished' : 'upcoming'),
    results: Array.isArray(session.results) ? session.results.slice(0, 10) : []
  };
}

function splitRaceWindow(races, now = new Date()) {
  const chronological = [...races].sort(
    (a, b) =>
      (toDate(a.raceStart)?.getTime() || 0) -
      (toDate(b.raceStart)?.getTime() || 0)
  );

  const testRaces = chronological.filter((race) => race.isTest === true);
  const openTestRace = testRaces.find(
    (race) =>
      race.testStatus === 'open' &&
      (toDate(race.raceStart)?.getTime() || 0) > now.getTime()
  );

  const finishedTestRace = [...testRaces]
    .filter((race) => race.testStatus === 'finished' && isFinishedRace(race, now))
    .at(-1) || null;

  if (openTestRace) {
    return {
      completed: chronological.filter((race) => !race.isTest && isFinishedRace(race, now)),
      nextRace: openTestRace,
      predictionRace: openTestRace,
      reviewRace: finishedTestRace
    };
  }

  const officialRaces = chronological.filter((race) => !race.isTest);
  const completed = officialRaces.filter((race) => isFinishedRace(race, now));
  const nextRace = officialRaces.find(
    (race) => (toDate(race.raceStart)?.getTime() || 0) > now.getTime()
  ) || null;

  const isPredictionOpen = Boolean(
    nextRace &&
    now.getTime() >= (toDate(nextRace.raceStart)?.getTime() || 0) - PREDICTION_OPEN_MS &&
    now.getTime() < (toDate(nextRace.raceStart)?.getTime() || 0)
  );

  return {
    completed,
    nextRace,
    predictionRace: isPredictionOpen ? nextRace : null,
    reviewRace: finishedTestRace || completed.at(-1) || null
  };
}

function createChampionship(races) {
  const driverTotals = new Map();
  const constructorTotals = new Map();

  function addResult(result, countWin = false) {
    const points = Number(result.championshipPoints ?? result.points ?? 0);
    if (!result.driverId || !Number.isFinite(points)) return;

    const driver = driverTotals.get(result.driverId) || {
      driverId: result.driverId,
      fullName: result.fullName || result.driverId,
      teamName: result.teamName || 'Nepoznati tim',
      points: 0,
      wins: 0
    };

    driver.points += points;
    if (countWin && Number(result.position) === 1) driver.wins += 1;
    driverTotals.set(result.driverId, driver);

    const teamName = result.teamName || 'Nepoznati tim';
    const constructor = constructorTotals.get(teamName) || {
      teamName,
      points: 0,
      wins: 0
    };

    constructor.points += points;
    if (countWin && Number(result.position) === 1) constructor.wins += 1;
    constructorTotals.set(teamName, constructor);
  }

  for (const race of races) {
    if (race.isTest || !isFinishedRace(race)) continue;

    for (const result of race.raceResults || []) addResult(result, true);

    const sprint = (race.sessions || []).find((session) => session.id === 'sprint');
    for (const result of sprint?.results || []) addResult(result, false);
  }

  const sortDrivers = (a, b) =>
    b.points - a.points || b.wins - a.wins || a.fullName.localeCompare(b.fullName);

  const sortTeams = (a, b) =>
    b.points - a.points || b.wins - a.wins || a.teamName.localeCompare(b.teamName);

  return {
    drivers: [...driverTotals.values()]
      .sort(sortDrivers)
      .map((driver, index) => ({ ...driver, position: index + 1 })),
    constructors: [...constructorTotals.values()]
      .sort(sortTeams)
      .map((team, index) => ({ ...team, position: index + 1 }))
  };
}

async function getSeasonRaces(season = DEFAULT_SEASON) {
  const snapshot = await db.collection('races').where('season', '==', Number(season)).get();
  return sortRaces(snapshot.docs.map(asPlainDocument));
}

function isInvalidDriverText(value) {
  const text = String(value ?? '').trim().toLowerCase();
  return !text || ['none', 'null', 'nan', 'undefined', '<na>'].includes(text);
}

function isUsableDriver(driver) {
  return Boolean(
    driver?.id &&
    driver.active === true &&
    !isInvalidDriverText(driver.fullName) &&
    !isInvalidDriverText(driver.teamName)
  );
}

async function getDrivers() {
  const snapshot = await db.collection('drivers').where('active', '==', true).get();
  return snapshot.docs
    .map(asPlainDocument)
    .filter(isUsableDriver)
    .sort((a, b) => (a.lastName || a.fullName || '').localeCompare(b.lastName || b.fullName || ''));
}

async function getUserPrediction(uid, raceId) {
  if (!raceId) return null;
  const document = await db.collection('predictions').doc(`${uid}_${raceId}`).get();
  return document.exists ? asPlainDocument(document) : null;
}

async function getUserProfile(uid) {
  const document = await db.collection('users').doc(uid).get();
  return document.exists ? asPlainDocument(document) : null;
}

async function authRequired(req, res, next) {
  try {
    const token = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice('Bearer '.length)
      : null;

    if (!token) throw httpError(401, 'Nedostaje token za prijavu.');
    req.user = await admin.auth().verifyIdToken(token);
    next();
  } catch (error) {
    next(error.status ? error : httpError(401, 'Sesija je istekla. Prijavi se ponovno.'));
  }
}

async function adminRequired(req, res, next) {
  try {
    const profile = await getUserProfile(req.user.uid);
    const isAdmin = req.user.admin === true || profile?.role === 'admin';
    if (!isAdmin) throw httpError(403, 'Ova funkcionalnost je dostupna samo administratoru.');
    req.profile = profile;
    next();
  } catch (error) {
    next(error);
  }
}

function validatePredictionPicks(picks, drivers) {
  if (!Array.isArray(picks) || picks.length !== 10) {
    throw httpError(400, 'Predikcija mora sadržavati točno deset vozača.');
  }
  if (new Set(picks).size !== 10) {
    throw httpError(400, 'Isti vozač može biti odabran samo jednom.');
  }

  const driverIds = new Set(drivers.map((driver) => driver.id));
  for (const driverId of picks) {
    if (!driverIds.has(driverId)) {
      throw httpError(400, 'Predikcija sadrži vozača koji nije aktivan u trenutnoj sezoni.');
    }
  }
}

function buildLeaderboard(users, predictions, races, highlightUid, allowedUserIds = null) {
  const raceMap = new Map(races.map((race) => [race.id, race]));
  const userScores = new Map();

  for (const user of users) {
    if (allowedUserIds && !allowedUserIds.has(user.id)) continue;
    userScores.set(user.id, {
      uid: user.id,
      displayName: user.displayName || user.email?.split('@')[0] || 'Korisnik',
      totalPoints: 0,
      predictionsMade: 0,
      scoredPredictions: 0,
      isCurrentUser: user.id === highlightUid
    });
  }

  for (const prediction of predictions) {
    if (!userScores.has(prediction.uid)) continue;
    const entry = userScores.get(prediction.uid);
    entry.predictionsMade += 1;
    const race = raceMap.get(prediction.raceId);
    const score = scorePrediction(prediction.picks, race);
    if (score.isScored) {
      entry.totalPoints += score.total;
      entry.scoredPredictions += 1;
    }
  }

  return [...userScores.values()]
    .sort(
      (a, b) =>
        b.totalPoints - a.totalPoints ||
        b.predictionsMade - a.predictionsMade ||
        a.displayName.localeCompare(b.displayName, 'hr')
    )
    .map((entry, index) => ({ ...entry, position: index + 1 }));
}

// ---------- Authentication profile sync ----------
app.post('/api/auth/sync', authRequired, async (req, res, next) => {
  try {
    const displayName = String(req.body.displayName || req.user.name || req.user.email?.split('@')[0] || '').trim();
    if (displayName.length < 2 || displayName.length > 30) {
      throw httpError(400, 'Korisničko ime mora imati između 2 i 30 znakova.');
    }

    const userRef = db.collection('users').doc(req.user.uid);
    const existing = await userRef.get();
    const existingData = existing.exists ? existing.data() : {};

    await userRef.set(
      {
        uid: req.user.uid,
        email: req.user.email || '',
        displayName,
        role: existingData.role || 'user',
        createdAt: existingData.createdAt || FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        lastLoginAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    );

    const profile = await getUserProfile(req.user.uid);
    res.json({ profile });
  } catch (error) {
    next(error);
  }
});

// ---------- Main dashboard ----------
app.get('/api/home', authRequired, async (req, res, next) => {
  try {
    const season = Number(req.query.season || DEFAULT_SEASON);
    const [races, drivers, profile] = await Promise.all([getSeasonRaces(season), getDrivers(), getUserProfile(req.user.uid)]);
    const { nextRace, predictionRace, reviewRace } = splitRaceWindow(races);
    const [prediction, reviewPrediction] = await Promise.all([
      getUserPrediction(req.user.uid, predictionRace?.id),
      getUserPrediction(req.user.uid, reviewRace?.id)
    ]);

    const reviewScore = reviewPrediction && reviewRace ? scorePrediction(reviewPrediction.picks, reviewRace) : null;

    res.json({
      season,
      profile,
      drivers,
      nextRace,
      predictionRace,
      prediction,
      reviewRace,
      reviewPrediction,
      reviewScore,
      championship: createChampionship(races),
      predictionRule: {
        exact: 5,
        wrongPosition: '−|predictedPosition − actualPosition|, najviše −9',
        dnf: -9,
        opensHoursBeforeRace: 72
      }
    });
  } catch (error) {
    next(error);
  }
});

app.post('/api/predictions', authRequired, async (req, res, next) => {
  try {
    const { raceId, picks } = req.body || {};
    if (!raceId) throw httpError(400, 'Nedostaje utrka za koju se radi predikcija.');

    const raceDocument = await db.collection('races').doc(raceId).get();
    if (!raceDocument.exists) throw httpError(404, 'Odabrana utrka ne postoji.');
    const race = asPlainDocument(raceDocument);
    const now = new Date();
    const raceStart = toDate(race.raceStart);

    if (!raceStart || now.getTime() < raceStart.getTime() - PREDICTION_OPEN_MS || now.getTime() >= raceStart.getTime()) {
      throw httpError(400, 'Predikcije se mogu predati samo unutar 72 sata prije početka utrke.');
    }

    const drivers = await getDrivers();
    validatePredictionPicks(picks, drivers);

    await db.collection('predictions').doc(`${req.user.uid}_${raceId}`).set(
      {
        uid: req.user.uid,
        raceId,
        season: Number(race.season),
        picks,
        updatedAt: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    );

    res.status(201).json({ message: 'Predikcija je spremljena.' });
  } catch (error) {
    next(error);
  }
});

// ---------- Leaderboards and groups ----------
app.get('/api/leaderboards/global', authRequired, async (req, res, next) => {
  try {
    const season = Number(req.query.season || DEFAULT_SEASON);
    const [usersSnapshot, predictionsSnapshot, races] = await Promise.all([
      db.collection('users').get(),
      db.collection('predictions').get(),
      getSeasonRaces(season)
    ]);

    // Filtering by race keeps old prediction documents compatible even if they lack a season field.
    const predictions = predictionsSnapshot.docs
      .map(asPlainDocument)
      .filter((prediction) => races.some((race) => race.id === prediction.raceId));

    const leaderboard = buildLeaderboard(usersSnapshot.docs.map(asPlainDocument), predictions, races, req.user.uid);
    res.json({ season, leaderboard });
  } catch (error) {
    next(error);
  }
});

app.get('/api/groups', authRequired, async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim().toLocaleLowerCase('hr');
    const [groupsSnapshot, membersSnapshot] = await Promise.all([
      db.collection('groups').where('isPublic', '==', true).get(),
      db.collection('groupMembers').where('uid', '==', req.user.uid).get()
    ]);
    const memberIds = new Set(membersSnapshot.docs.map((document) => document.data().groupId));

    const groups = groupsSnapshot.docs
      .map(asPlainDocument)
      .filter((group) => !search || `${group.name} ${group.description || ''}`.toLocaleLowerCase('hr').includes(search))
      .sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0) || a.name.localeCompare(b.name, 'hr'))
      .map((group) => ({ ...group, joined: memberIds.has(group.id) }));

    res.json({ groups });
  } catch (error) {
    next(error);
  }
});

app.post('/api/groups/:groupId/join', authRequired, async (req, res, next) => {
  try {
    const { groupId } = req.params;
    const groupRef = db.collection('groups').doc(groupId);
    const memberRef = db.collection('groupMembers').doc(`${groupId}_${req.user.uid}`);

    await db.runTransaction(async (transaction) => {
      const [groupDoc, memberDoc] = await Promise.all([transaction.get(groupRef), transaction.get(memberRef)]);
      if (!groupDoc.exists || groupDoc.data().isPublic !== true) throw httpError(404, 'Grupa nije dostupna.');
      if (memberDoc.exists) return;

      transaction.set(memberRef, {
        groupId,
        uid: req.user.uid,
        joinedAt: FieldValue.serverTimestamp()
      });
      transaction.update(groupRef, { memberCount: FieldValue.increment(1) });
    });

    res.status(201).json({ message: 'Pridružila si se grupi.' });
  } catch (error) {
    next(error);
  }
});

app.get('/api/groups/mine/leaderboards', authRequired, async (req, res, next) => {
  try {
    const season = Number(req.query.season || DEFAULT_SEASON);
    const [membersSnapshot, usersSnapshot, predictionsSnapshot, races] = await Promise.all([
      db.collection('groupMembers').where('uid', '==', req.user.uid).get(),
      db.collection('users').get(),
      db.collection('predictions').get(),
      getSeasonRaces(season)
    ]);

    const groupIds = membersSnapshot.docs.map((document) => document.data().groupId);
    if (!groupIds.length) return res.json({ groups: [] });

    const groupDocs = await Promise.all(groupIds.map((groupId) => db.collection('groups').doc(groupId).get()));
    const groups = [];
    const allUsers = usersSnapshot.docs.map(asPlainDocument);
    const allPredictions = predictionsSnapshot.docs.map(asPlainDocument);

    for (const groupDocument of groupDocs) {
      if (!groupDocument.exists) continue;
      const group = asPlainDocument(groupDocument);
      const groupMemberSnapshot = await db.collection('groupMembers').where('groupId', '==', group.id).get();
      const userIds = new Set(groupMemberSnapshot.docs.map((document) => document.data().uid));
      const leaderboard = buildLeaderboard(allUsers, allPredictions, races, req.user.uid, userIds);
      groups.push({ group, leaderboard });
    }

    res.json({ groups });
  } catch (error) {
    next(error);
  }
});

// ---------- Tracks ----------
app.get('/api/tracks', authRequired, async (req, res, next) => {
  try {
    const season = Number(req.query.season || DEFAULT_SEASON);
    const races = await getSeasonRaces(season);
    res.json({
      tracks: races.filter(
        (race) =>
          !race.isTest &&
          !race.hiddenFromTracks &&
          Number(race.round) !== 999
      )
    });
  } catch (error) {
    next(error);
  }
});

// ---------- Admin ----------
app.post('/api/admin/groups', authRequired, adminRequired, async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const description = String(req.body.description || '').trim();

    if (name.length < 3 || name.length > 45) {
      throw httpError(400, 'Naziv grupe mora imati između 3 i 45 znakova.');
    }
    if (description.length > 180) {
      throw httpError(400, 'Opis grupe može imati najviše 180 znakova.');
    }

    const groupRef = db.collection('groups').doc();
    const memberRef = db.collection('groupMembers').doc(`${groupRef.id}_${req.user.uid}`);

    await db.runTransaction(async (transaction) => {
      transaction.set(groupRef, {
        name,
        description,
        ownerUid: req.user.uid,
        memberCount: 1,
        isPublic: true,
        createdAt: FieldValue.serverTimestamp()
      });
      transaction.set(memberRef, {
        groupId: groupRef.id,
        uid: req.user.uid,
        joinedAt: FieldValue.serverTimestamp()
      });
    });

    res.status(201).json({ message: 'Grupa je kreirana.', groupId: groupRef.id });
  } catch (error) {
    next(error);
  }
});

app.get('/api/admin/groups', authRequired, adminRequired, async (req, res, next) => {
  try {
    const snapshot = await db.collection('groups').get();

    const groups = snapshot.docs
      .map(asPlainDocument)
      .sort(
        (a, b) =>
          (b.memberCount || 0) - (a.memberCount || 0) ||
          String(a.name || '').localeCompare(String(b.name || ''), 'hr')
      );

    res.json({ groups });
  } catch (error) {
    next(error);
  }
});

app.put('/api/admin/groups/:groupId', authRequired, adminRequired, async (req, res, next) => {
  try {
    const { groupId } = req.params;
    const name = String(req.body.name || '').trim();
    const description = String(req.body.description || '').trim();

    if (name.length < 3 || name.length > 45) {
      throw httpError(400, 'Naziv grupe mora imati između 3 i 45 znakova.');
    }

    if (description.length > 180) {
      throw httpError(400, 'Opis grupe može imati najviše 180 znakova.');
    }

    const groupRef = db.collection('groups').doc(groupId);
    const groupDoc = await groupRef.get();

    if (!groupDoc.exists) {
      throw httpError(404, 'Grupa ne postoji.');
    }

    await groupRef.update({
      name,
      description,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: req.user.uid
    });

    res.json({ message: 'Grupa je uspješno ažurirana.' });
  } catch (error) {
    next(error);
  }
});

app.delete('/api/admin/groups/:groupId', authRequired, adminRequired, async (req, res, next) => {
  try {
    const { groupId } = req.params;

    const groupRef = db.collection('groups').doc(groupId);
    const groupDoc = await groupRef.get();

    if (!groupDoc.exists) {
      throw httpError(404, 'Grupa ne postoji.');
    }

    const membersSnapshot = await db
      .collection('groupMembers')
      .where('groupId', '==', groupId)
      .get();

    const referencesToDelete = [
      groupRef,
      ...membersSnapshot.docs.map((document) => document.ref)
    ];

    /* Firestore batch ima ograničenje od 500 zapisa. */
    while (referencesToDelete.length) {
      const batch = db.batch();

      referencesToDelete.splice(0, 450).forEach((reference) => {
        batch.delete(reference);
      });

      await batch.commit();
    }

    res.json({
      message: 'Grupa i članstva korisnika su obrisani.'
    });
  } catch (error) {
    next(error);
  }
});

app.get('/api/admin/stats', authRequired, adminRequired, async (req, res, next) => {
  try {
    const season = Number(req.query.season || DEFAULT_SEASON);
    const [usersSnapshot, groupsSnapshot, predictionsSnapshot, races] = await Promise.all([
      db.collection('users').get(),
      db.collection('groups').get(),
      db.collection('predictions').get(),
      getSeasonRaces(season)
    ]);

    const predictions = predictionsSnapshot.docs.map(asPlainDocument).filter((prediction) => races.some((race) => race.id === prediction.raceId));
    const perRace = races.map((race) => ({
      raceId: race.id,
      label: race.eventName || race.name || `Runda ${race.round}`,
      count: predictions.filter((prediction) => prediction.raceId === race.id).length
    }));
    const latestUsers = usersSnapshot.docs
      .map(asPlainDocument)
      .sort((a, b) => (toDate(b.lastLoginAt)?.getTime() || 0) - (toDate(a.lastLoginAt)?.getTime() || 0))
      .slice(0, 5)
      .map((user) => ({ displayName: user.displayName, email: user.email, lastLoginAt: toDate(user.lastLoginAt)?.toISOString() || null }));
    
    const obsoleteTestRaceIds = new Set(
      races
        .filter((race) =>
          race.isTest &&
          (
            Number(race.round) === 999 ||
            String(race.eventName || '').toLowerCase().includes('razvoj') ||
            String(race.location || '').toLowerCase().includes('vs code')
          )
        )
        .map((race) => race.id)
    );

    const visiblePredictions = predictions.filter(
      (prediction) => !obsoleteTestRaceIds.has(prediction.raceId)
    );

    res.json({
      totals: {
        users: usersSnapshot.size,
        groups: groupsSnapshot.size,
        predictions: visiblePredictions.length,
        completedRaces: races.filter(
          (race) =>
            !race.isTest &&
            !race.hiddenFromTracks &&
            Number(race.round) < 900 &&
            isFinishedRace(race)
        ).length
      },
      predictionsByRace: perRace,
      latestUsers
    });
  } catch (error) {
    next(error);
  }
});

app.get('/api/health', (_, res) => res.json({ ok: true, service: 'Formula 1 Geek API' }));

app.get('*', (_, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(error.status || 500).json({ message: error.message || 'Dogodila se neočekivana greška na poslužitelju.' });
});

app.listen(PORT, () => {
  console.log(`Formula 1 Geek pokrenut: http://localhost:${PORT}`);
});
