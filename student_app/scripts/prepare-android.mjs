// Derives Capacitor + Android settings from src/config.js (the single config file).
// Safe to run repeatedly. Run before `cap add android` and before every `cap sync`.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = (await import(pathToFileURL(path.join(root, 'src/config.js')).href)).default;

// 1. capacitor.config.json
const cap = {
  appId: cfg.appId,
  appName: cfg.appName,
  webDir: 'dist',
  server: { androidScheme: cfg.androidScheme, cleartext: cfg.allowCleartext },
  android: { allowMixedContent: cfg.allowCleartext },
};
fs.writeFileSync(path.join(root, 'capacitor.config.json'), JSON.stringify(cap, null, 2) + '\n');

const android = path.join(root, 'android');
if (!fs.existsSync(android)) {
  console.log('capacitor.config.json written (android/ not created yet).');
  process.exit(0);
}

const edit = (file, fn) => {
  const p = path.join(android, file);
  if (!fs.existsSync(p)) return console.warn('skip (missing):', file);
  const before = fs.readFileSync(p, 'utf8');
  const after = fn(before);
  if (after !== before) fs.writeFileSync(p, after);
};

// 2. App label shown under the launcher icon
edit('app/src/main/res/values/strings.xml', (s) =>
  s
    .replace(/(<string name="app_name">)[^<]*(<\/string>)/, `$1${cfg.appName}$2`)
    .replace(/(<string name="title_activity_main">)[^<]*(<\/string>)/, `$1${cfg.appName}$2`)
);

// 3. Manifest: permissions and cleartext policy
edit('app/src/main/AndroidManifest.xml', (m) => {
  const add = (line) => (m.includes(line) ? m : m.replace('</manifest>', `    ${line}\n</manifest>`));
  m = add('<uses-permission android:name="android.permission.INTERNET" />');
  if (cfg.usesCamera) {
    m = add('<uses-permission android:name="android.permission.CAMERA" />');
    m = add('<uses-feature android:name="android.hardware.camera" android:required="false" />');
  }
  m = m.replace(/\s+android:usesCleartextTraffic="[^"]*"/, '');
  if (cfg.allowCleartext) m = m.replace('<application', '<application\n        android:usesCleartextTraffic="true"');
  return m;
});

// 4. Release signing from environment variables (only used by assembleRelease)
edit('app/build.gradle', (g) => {
  if (g.includes('KEYSTORE_PATH')) return g;
  const signing = `    signingConfigs {
        release {
            if (System.getenv("KEYSTORE_PATH")) {
                storeFile file(System.getenv("KEYSTORE_PATH"))
                storePassword System.getenv("KEYSTORE_PASSWORD")
                keyAlias System.getenv("KEY_ALIAS")
                keyPassword System.getenv("KEY_PASSWORD")
            }
        }
    }
`;
  g = g.replace(/(\n\s*)buildTypes \{/, `\n${signing}$1buildTypes {`);
  g = g.replace(/(buildTypes \{\s*release \{)/, `$1\n            if (System.getenv("KEYSTORE_PATH")) { signingConfig signingConfigs.release }`);
  return g;
});

console.log(`Android prepared: ${cfg.appId} / "${cfg.appName}" / API ${cfg.apiBaseUrl}`);
