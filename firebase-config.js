import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, GoogleAuthProvider } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-storage.js";

const firebaseConfig = {
  apiKey: "AIzaSyAZBEjF-uXO-3VnQqRNwVuxbTv4ytpxzZM",
  authDomain: "the-last-words.firebaseapp.com",
  projectId: "the-last-words",
  storageBucket: "the-last-words.firebasestorage.app",
  messagingSenderId: "213607359471",
  appId: "1:213607359471:web:ea99dee642874e06b88c1a",
  measurementId: "G-CZCN4D7N8Y"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);
const googleProvider = new GoogleAuthProvider();

export { app, auth, db, storage, googleProvider };
