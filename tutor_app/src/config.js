// THE ONLY CONFIG FILE for the tutor app. Edit values here, then rebuild (npm run apk).
// scripts/prepare-android.mjs reads this file to set the Android app id, label and network policy,
// so appId/appName below ARE the Android package id and the name under the launcher icon.
// Changing appId after android/ exists: delete the android/ folder and rebuild.
export default {
  appId: 'com.franklin.tutor',
  appName: 'Tutor Reviews',
  apkName: 'tutor_app', // file name in dist/

  // Backend URL, no trailing slash. Use https:// in production.
  apiBaseUrl: 'https://tutor-application-jjcy.onrender.com',
  // Only for testing against http://192.168.x.x on a phone: set 'http' and true. Never ship that.
  androidScheme: 'https',
  allowCleartext: false,
  usesCamera: true,

  colors: {
    primary: '#17693f', // main buttons
    primaryText: '#ffffff',
    accent: '#b45309', // second main button
    danger: '#b3261e',
    background: '#f6f4ee',
    card: '#ffffff',
    text: '#1c1c1c',
    muted: '#5b5b5b',
    border: '#cfcabb',
  },

  // Base text size in pixels (browser default is 16). Everything scales from this.
  baseFontPx: 22,

  timeoutMs: 20000, // normal requests
  uploadTimeoutMs: 120000, // one photo upload
  image: { maxDimension: 1600, quality: 0.72 }, // photos are shrunk before sending
  maxPhotosPerPick: 10,
  weeksToShow: 6,
};
