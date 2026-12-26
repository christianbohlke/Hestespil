// Forbindelsen til Firebase: login, adgang og database.
// Tallet efter ?v= skal ændres, når filen ændres. Ellers kan en telefon blande gamle og nye filer.
import * as fb from './vendor/firebase.js?v=2';
import config from './firebase-config.js?v=2';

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

// Kalder tilbage med null (ikke logget ind) eller { email, name, role }. role er 'owner', 'edit', 'view' eller null.
// Afviser databasen opslaget, står fejlkoden i why.
// Rollen følges live, så en godkendt person kommer ind uden at genindlæse siden.
export function watchUser(f) {
  let stop = () => {};
  fb.onAuthStateChanged(auth, user => {
    stop(); stop = () => {};
    if (!user) return f(null);
    const email = (user.email || '').toLowerCase(), name = user.displayName || '';
    let last;
    const tell = (role, why) => { if (role !== last) { last = role; f({ email, name, role, why }); } };
    stop = fb.onSnapshot(fb.doc(store, 'members', email), { includeMetadataChanges: true }, m => {
      if (m.exists()) tell(['owner', 'edit'].includes(m.data().role) ? m.data().role : 'view');
      else if (!m.metadata.fromCache) tell(null);
    }, e => { last = undefined; tell(null, e.code); });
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
// Anmodninger om adgang: ét dokument pr. person, som ejeren godkender eller afviser.
export const askAccess = (email, name) => settle(fb.setDoc(fb.doc(store, 'requests', email), { name: name.slice(0, 80), at: Date.now() }));
export const watchAsked = (email, next) => fb.onSnapshot(fb.doc(store, 'requests', email), s => next(s.exists()), () => {});
export const watchRequests = next => fb.onSnapshot(fb.collection(store, 'requests'),
  s => next(s.docs.map(d => ({ ...d.data(), id: d.id })).sort((a, b) => a.at - b.at)), () => {});
export function approve(emails, role) {
  const b = fb.writeBatch(store);
  for (const e of emails) { b.set(fb.doc(store, 'members', e), { role }); b.delete(fb.doc(store, 'requests', e)); }
  return settle(b.commit());
}
export const reject = email => settle(fb.deleteDoc(fb.doc(store, 'requests', email)));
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
