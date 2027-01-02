/**
 * Firebase Web App configuration for the existing `therustiva` project.
 */
export const firebaseConfig = {
  apiKey: "AIzaSyBWYH-acAC4GZriZrzrktJS83Zb3peOD9M",
  authDomain: "therustiva.firebaseapp.com",
  projectId: "therustiva",
  storageBucket: "therustiva.firebasestorage.app",
  messagingSenderId: "180226127061",
  appId: "1:180226127061:web:e8af6d5238f8054ee29e5c",
  measurementId: "G-34B3H5R20T"
};

/**
 * Checks whether the Web App config contains real Firebase credentials.
 *
 * @param {Record<string, unknown>} [config=firebaseConfig]
 * @returns {boolean}
 */
export function isFirebaseConfigured(config = firebaseConfig) {
  const required = ["apiKey", "authDomain", "projectId", "appId"];
  return required.every((key) => {
    const value = config?.[key];
    return (
      typeof value === "string" &&
      value.trim().length > 0 &&
      !value.startsWith("REPLACE_WITH_") &&
      !value.startsWith("YOUR_")
    );
  });
}
