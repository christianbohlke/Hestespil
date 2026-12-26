// Bygges til vendor/firebase.js med "npm run vendor". Kun de dele af Firebase, appen bruger.
export { initializeApp } from 'firebase/app';
export { getAuth, onAuthStateChanged, signInWithPopup, reauthenticateWithPopup, signInWithCredential, signOut, GoogleAuthProvider, connectAuthEmulator } from 'firebase/auth';
export { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator, collection, doc, setDoc, updateDoc, deleteDoc, onSnapshot, getDocsFromServer, writeBatch } from 'firebase/firestore';
