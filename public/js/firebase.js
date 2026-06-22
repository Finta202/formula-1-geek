import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js';

const config = window.FIREBASE_CONFIG || {};

if (!config.apiKey || config.apiKey.startsWith('PASTE_')) {
  console.warn('Firebase nije konfiguriran. Uredi public/config.js prije pokretanja aplikacije.');
}

const firebaseApp = initializeApp(config);
const auth = getAuth(firebaseApp);

export {
  auth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile
};
