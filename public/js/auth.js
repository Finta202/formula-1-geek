import {
  auth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile
} from './firebase.js';

const loginForm = document.querySelector('#login-form');
const registerForm = document.querySelector('#register-form');
const authMessage = document.querySelector('#auth-message');
const authTabs = [...document.querySelectorAll('.auth-tab')];

function setMessage(message = '', type = '') {
  authMessage.textContent = message;
  authMessage.className = `form-message ${type}`;
}

function friendlyError(error) {
  const codes = {
    'auth/invalid-credential': 'Email ili lozinka nisu ispravni.',
    'auth/email-already-in-use': 'Ovaj email već ima račun.',
    'auth/weak-password': 'Lozinka mora imati najmanje 6 znakova.',
    'auth/invalid-email': 'Unesi ispravan email.',
    'auth/too-many-requests': 'Previše pokušaja. Pokušaj ponovno za nekoliko minuta.'
  };
  return codes[error?.code] || error?.message || 'Dogodila se greška pri autentifikaciji.';
}

function setLoading(form, isLoading) {
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = isLoading;
  submit.textContent = isLoading ? 'Pričekaj…' : form.id === 'login-form' ? 'Prijavi se' : 'Izradi račun';
}

export function initialiseAuth({ onSignedIn, onSignedOut }) {
  authTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const mode = tab.dataset.authMode;
      const isLogin = mode === 'login';
      loginForm.classList.toggle('is-hidden', !isLogin);
      registerForm.classList.toggle('is-hidden', isLogin);
      authTabs.forEach((item) => {
        const active = item === tab;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-selected', String(active));
      });
      setMessage();
    });
  });

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = document.querySelector('#login-email').value.trim();
    const password = document.querySelector('#login-password').value;

    if (!email || password.length < 6) {
      setMessage('Unesi email i lozinku od najmanje 6 znakova.', 'error');
      return;
    }

    try {
      setLoading(loginForm, true);
      setMessage();
      await signInWithEmailAndPassword(auth, email, password);
    } catch (error) {
      setMessage(friendlyError(error), 'error');
    } finally {
      setLoading(loginForm, false);
    }
  });

  registerForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const displayName = document.querySelector('#register-name').value.trim();
    const email = document.querySelector('#register-email').value.trim();
    const password = document.querySelector('#register-password').value;
    const passwordConfirm = document.querySelector('#register-password-confirm').value;

    if (displayName.length < 2 || displayName.length > 30) {
      setMessage('Korisničko ime mora imati između 2 i 30 znakova.', 'error');
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setMessage('Unesi ispravan email.', 'error');
      return;
    }
    if (password.length < 6) {
      setMessage('Lozinka mora imati najmanje 6 znakova.', 'error');
      return;
    }
    if (password !== passwordConfirm) {
      setMessage('Lozinke se ne podudaraju.', 'error');
      return;
    }

    try {
      setLoading(registerForm, true);
      setMessage();
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(credential.user, { displayName });
    } catch (error) {
      setMessage(friendlyError(error), 'error');
    } finally {
      setLoading(registerForm, false);
    }
  });

  document.querySelector('#logout-button').addEventListener('click', async () => {
    await signOut(auth);
  });

  onAuthStateChanged(auth, async (user) => {
    if (user) {
      try {
        await onSignedIn(user);
      } catch (error) {
        setMessage(error.message || 'Nije moguće učitati korisnički profil.', 'error');
      }
    } else {
      onSignedOut();
    }
  });
}

export async function getIdToken() {
  const user = auth.currentUser;
  if (!user) throw new Error('Korisnik nije prijavljen.');
  return user.getIdToken();
}
