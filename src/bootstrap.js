// Import the functions you need from the SDKs you need
import firebase from "firebase/compat/app";
import * as firebaseui from "firebaseui";
import 'firebaseui/dist/firebaseui.css'
import "firebase/compat/firestore";
import "firebase/compat/auth";
import { firebaseConfig } from "./firebaseConfig";

// Initialize Firebase
firebase.initializeApp(firebaseConfig);
const database = firebase.firestore();
const auth = firebase.auth();
const ui = new firebaseui.auth.AuthUI(auth);
export { auth, database, ui };
