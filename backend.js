// Forbindelsen til Firebase: login, adgang og database.
import * as fb from './vendor/firebase.js';
import config from './firebase-config.js';

const local = location.hostname === 'localhost' && new URLSearchParams(location.search).has('emulator');
const cfg = local ? { apiKey: 'demo', authDomain: 'localhost', projectId: 'demo-hestespil', appId: 'demo' } : config;
export const configured = !!(cfg.apiKey && cfg.projectId);

let auth, store;
if (configured) {
  const app = fb.initializeApp(cfg);
  auth = fb.getAuth(app);
  // Gemmer også på telefonen, så spillet kan fortsætte, hvis nettet falder ud.
  store = fb.initializeFirestore(app, { localCache: fb.persistentLocalCache({ tabManager: fb.persistentMultipleTabManager() }) });
  if (local) {
    fb.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    fb.connectFirestoreEmulator(store, '127.0.0.1', 8080);
    window.testLogin = email => fb.signInWithCredential(auth, fb.GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true })));
  }
}

let onLateError = () => {};
export const lateError = f => { onLateError = f; };

// Uden net svarer Firestore først, når nettet er tilbage. Ændringen ligger allerede i køen,
// så appen venter højst 4 sekunder og melder en senere fejl for sig.
function settle(p) {
  let waiting = true;
  return Promise.race([
    p.catch(e => { if (waiting) throw e; onLateError(e); }),
    new Promise(r => setTimeout(r, 4000))
  ]).finally(() => { waiting = false; });
}

const wrap = ref => ({
  id: ref.id,
  set: d => settle(fb.setDoc(ref, d)),
  update: d => settle(fb.updateDoc(ref, d)),
  delete: () => settle(fb.deleteDoc(ref))
});
export const db = {
  doc: path => wrap(fb.doc(store, path)),
  collection: path => {
    const c = fb.collection(store, path);
    return {
      doc: id => wrap(id ? fb.doc(c, id) : fb.doc(c)),
      onSnapshot: (next, error) => fb.onSnapshot(c, { includeMetadataChanges: true }, next, error)
    };
  }
};

// Kalder tilbage med null (ikke logget ind) eller { email, role }. role er 'owner', 'edit', 'view' eller null.
export function watchUser(f) {
  fb.onAuthStateChanged(auth, async user => {
    if (!user) return f(null);
    const email = (user.email || '').toLowerCase(), key = 'rolle:' + user.uid;
    let role = null;
    try {
      const m = await fb.getDocFromServer(fb.doc(store, 'members', email));
      role = m.exists() ? (['owner', 'edit'].includes(m.data().role) ? m.data().role : 'view') : null;
      try { role ? localStorage.setItem(key, role) : localStorage.removeItem(key); } catch {}
    } catch (e) {
      // Uden net bruges den senest kendte rolle. Databasens regler afgør stadig, hvad der kan gemmes.
      if (e.code !== 'permission-denied') try { role = localStorage.getItem(key); } catch {}
    }
    f({ email, role });
  });
}
export const login = () => {
  const p = new fb.GoogleAuthProvider();
  p.setCustomParameters({ prompt: 'select_account' });
  return fb.signInWithPopup(auth, p);
};
export const logout = () => fb.signOut(auth);

// Adgangslisten. Reglerne tillader kun ejeren at læse og ændre den.
const rank = { owner: 0, edit: 1, view: 2 };
export const watchMembers = (next, error) => fb.onSnapshot(fb.collection(store, 'members'),
  s => next(s.docs.map(d => ({ id: d.id, role: d.data().role })).sort((a, b) => (rank[a.role] ?? 3) - (rank[b.role] ?? 3) || a.id.localeCompare(b.id))), error);
export function setMembers(emails, role) {
  const b = fb.writeBatch(store);
  for (const e of emails) b.set(fb.doc(store, 'members', e), { role });
  return settle(b.commit());
}
export const removeMember = email => settle(fb.deleteDoc(fb.doc(store, 'members', email)));

// Flytter spil fra en fil (se README). Id'erne bevares, så det er ufarligt at gentage.
export async function importGames(file) {
  if (!Array.isArray(file?.games) || !file.games.length) throw new Error('format');
  const b = fb.writeBatch(store);
  for (const { id, players, rounds, bets, ...game } of file.games) {
    b.set(fb.doc(store, 'games', id), game);
    for (const [name, docs] of Object.entries({ players, rounds, bets }))
      for (const { id: d, ...data } of docs) b.set(fb.doc(store, 'games', id, name, d), data);
  }
  await b.commit();
}
