// THE ONLY CONFIG FILE for the student app. Edit values here, then rebuild (npm run apk).
// scripts/prepare-android.mjs reads this file to set the Android app id, label and network policy,
// so appId/appName below ARE the Android package id and the name under the launcher icon.
// Changing appId after android/ exists: delete the android/ folder and rebuild.
export default {
  appId: 'com.franklin.student',
  appName: 'My Reviews',
  apkName: 'student_app', // file name in dist/

  // Backend URL, no trailing slash. Use https:// in production.
  apiBaseUrl: 'https://tutor-application-jjcy.onrender.com',
  // Only for testing against http://192.168.x.x on a phone: set 'http' and true. Never ship that.
  androidScheme: 'https',
  allowCleartext: false,
  usesCamera: false,

  colors: {
    primary: '#c13584', // buttons, avatar ring
    primaryText: '#ffffff',
    accent: '#f58529', // gradient partner of primary
    danger: '#b3261e',
    background: '#fafafa',
    card: '#ffffff',
    text: '#1c1c1c',
    muted: '#6b6b6b',
    border: '#dbdbdb',
  },

  baseFontPx: 18, // base text size in pixels
  timeoutMs: 20000,
  pageSize: 8, // reviews loaded per scroll
  pullToRefreshPx: 70, // how far to pull down to refresh
};
