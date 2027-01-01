import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAuth,
  setPersistence,
  indexedDBLocalPersistence,
  browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { firebaseConfig, isFirebaseConfigured } from "./firebase-config.js";

const isConfigured = isFirebaseConfigured(firebaseConfig);

let app = null;
let auth = null;
let db = null;
let persistenceReady = Promise.resolve();

if (isConfigured) {
  app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  auth = getAuth(app);
  // Connects to the `(default)` Firestore database (configured in asia-south1).
  db = getFirestore(app);
  persistenceReady = setPersistence(auth, indexedDBLocalPersistence)
    .catch(() => setPersistence(auth, browserLocalPersistence))
    .catch(() => {});
}

export { app, auth, db, isConfigured, persistenceReady };
