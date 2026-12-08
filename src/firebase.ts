import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from "firebase/firestore";

// Ces valeurs ne sont pas secrètes : elles indiquent seulement où se trouve le projet.
// La protection des données vient des règles Firestore (firestore.rules).
const firebaseConfig = {
  apiKey: "AIzaSyA72rgTT9axB0d_9t-vi38JFTaFuCP5vT0",
  authDomain: "neurospace-3b50e.firebaseapp.com",
  projectId: "neurospace-3b50e",
  storageBucket: "neurospace-3b50e.firebasestorage.app",
  messagingSenderId: "814128557356",
  appId: "1:814128557356:web:04441b3ad2b5c5fe711089",
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
auth.languageCode = "fr";
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

// Cache local : l'appli lit et écrit même sans réseau, puis synchronise.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager(), cacheSizeBytes: 300 * 1024 * 1024 }) // les images vues restent dispo hors ligne,
});
