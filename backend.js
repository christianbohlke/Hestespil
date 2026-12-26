// Forbindelsen til Firebase: login, adgang og database.
// Tallet efter ?v= skal ændres, når filen ændres. Ellers kan en telefon blande gamle og nye filer.
import * as fb from './vendor/firebase.js?v=3';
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

// Backup: alle spil i én fil. Hentes fra serveren, så den ikke kan være forældet.
const KINDS = ['players', 'rounds', 'bets'];
const rows = async path => (await fb.getDocsFromServer(fb.collection(store, path))).docs.map(d => ({ ...d.data(), id: d.id }));
export async function exportGames() {
  const games = await rows('games');
  await Promise.all(games.flatMap(g => KINDS.map(async k => { g[k] = await rows(`games/${g.id}/${k}`); })));
  return { app: 'hestespil', saved: new Date().toISOString(), games };
}
// Adgangene er med i backuppen, men kun ejeren kan læse dem. Oversigten bruger exportGames uden dem.
export async function exportAll() {
  const [d, members] = await Promise.all([exportGames(), rows('members')]);
  return { ...d, members: members.map(m => ({ id: m.id, role: m.role })) };
}
// Google Drev. Rettigheden drive.file giver kun appen adgang til filer, den selv har lavet.
let token = null;
export async function driveLogin() {
  if (token && token.until > Date.now() && token.uid === auth.currentUser.uid) return;
  if (local) { token = { value: 'test', uid: auth.currentUser.uid, until: Infinity }; return; }
  const p = new fb.GoogleAuthProvider();
  p.addScope('https://www.googleapis.com/auth/drive.file');
  p.setCustomParameters({ login_hint: auth.currentUser.email });
  const cred = fb.GoogleAuthProvider.credentialFromResult(await fb.reauthenticateWithPopup(auth.currentUser, p));
  token = { value: cred.accessToken, uid: auth.currentUser.uid, until: Date.now() + 50 * 60000 };
}
async function drive(url, options = {}) {
  const r = await fetch('https://www.googleapis.com/' + url, { ...options, headers: { ...options.headers, Authorization: 'Bearer ' + token.value } });
  if (r.ok) return r.json();
  const text = await r.text();
  if (r.status === 401 || r.status === 403) token = null;
  throw { code: /accessNotConfigured|SERVICE_DISABLED/.test(text) ? 'drive-off' : r.status === 401 || /insufficient/i.test(text) ? 'drive-denied' : 'drive-' + r.status };
}
// Mappen genkendes på et skjult mærke, så man frit kan flytte og omdøbe den i Drev.
export async function saveToDrive(name, text) {
  const q = encodeURIComponent("appProperties has { key='hestespil' and value='backup' } and mimeType='application/vnd.google-apps.folder' and trashed=false");
  const json = { 'Content-Type': 'application/json' };
  const folder = (await drive(`drive/v3/files?q=${q}&fields=files(id)`)).files[0]
    || await drive('drive/v3/files?fields=id', { method: 'POST', headers: json, body: JSON.stringify({ name: 'Hestespil backup', mimeType: 'application/vnd.google-apps.folder', appProperties: { hestespil: 'backup' } }) });
  const edge = 'hestespil' + Math.random().toString(36).slice(2);
  const body = `--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folder.id] })}\r\n--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${text}\r\n--${edge}--`;
  await drive('upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + edge }, body });
  return 'https://drive.google.com/drive/folders/' + encodeURIComponent(folder.id);
}
export function validBackup(file) {
  const id = o => o && typeof o.id === 'string' && /^[^/]+$/.test(o.id);
  return Array.isArray(file?.games) && file.games.length > 0
    && file.games.every(g => id(g) && typeof g.name === 'string' && KINDS.every(k => Array.isArray(g[k]) && g[k].every(id)));
}
// Hvert spil i filen bliver præcis som i filen. Spil, der ikke er med i filen, bliver ikke rørt.
export async function importGames(file) {
  const ops = [], extra = [];
  for (const { id, players, rounds, bets, ...game } of file.games) {
    ops.push([['games', id], game]);
    for (const [k, docs] of Object.entries({ players, rounds, bets })) {
      const keep = new Set(docs.map(d => d.id));
      for (const { id: d, ...data } of docs) ops.push([['games', id, k, d], data]);
      for (const old of await rows(`games/${id}/${k}`)) if (!keep.has(old.id)) extra.push([['games', id, k, old.id]]);
    }
  }
  // Det nye skrives, før det overflødige slettes. Går noget galt undervejs, kan man bare gendanne igen.
  const all = [...ops, ...extra];
  for (let n = 0; n < all.length; n += 400) {
    const b = fb.writeBatch(store);
    for (const [path, data] of all.slice(n, n + 400)) data ? b.set(fb.doc(store, ...path), data) : b.delete(fb.doc(store, ...path));
    await b.commit();
  }
}
