// One command: web build -> (first time) add android -> prepare -> sync -> gradle -> copy APK to ../dist
//   npm run apk            debug APK (sideloadable)
//   npm run apk:release    signed release APK (needs KEYSTORE_PATH, KEYSTORE_PASSWORD, KEY_ALIAS, KEY_PASSWORD)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = (await import(pathToFileURL(path.join(root, 'src/config.js')).href)).default;
const release = process.argv.includes('--release');
const win = process.platform === 'win32';

const run = (cmd, args, cwd = root) => {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: win });
  if (r.status !== 0) {
    console.error(`\nFAILED: ${cmd} ${args.join(' ')}\nSee the troubleshooting table in SETUP_ENVIRONMENT.md.`);
    process.exit(r.status || 1);
  }
};

if (cfg.apiBaseUrl.includes('YOUR-BACKEND')) {
  console.error('Edit src/config.js first: apiBaseUrl is still the placeholder.');
  process.exit(1);
}
if (!process.env.ANDROID_HOME && !process.env.ANDROID_SDK_ROOT) {
  console.error('ANDROID_HOME is not set. Follow SETUP_ENVIRONMENT.md step 2.');
  process.exit(1);
}
if (release && !process.env.KEYSTORE_PATH) {
  console.error('Release build needs KEYSTORE_PATH, KEYSTORE_PASSWORD, KEY_ALIAS, KEY_PASSWORD (SETUP_ENVIRONMENT.md step 6).');
  process.exit(1);
}

run('npx', ['vite', 'build']);
run('node', ['scripts/prepare-android.mjs']);
if (!fs.existsSync(path.join(root, 'android'))) {
  run('npx', ['cap', 'add', 'android']);
  run('node', ['scripts/prepare-android.mjs']);
}
run('npx', ['cap', 'sync', 'android']);
run(win ? 'gradlew.bat' : './gradlew', [release ? 'assembleRelease' : 'assembleDebug'], path.join(root, 'android'));

const kind = release ? 'release' : 'debug';
const dir = path.join(root, 'android/app/build/outputs/apk', kind);
const apk = fs.readdirSync(dir).find((f) => f.endsWith('.apk') && !f.includes('unsigned'));
if (!apk) {
  console.error(`No signed APK found in ${dir}`);
  process.exit(1);
}
const out = path.resolve(root, '..', 'dist');
fs.mkdirSync(out, { recursive: true });
const target = path.join(out, `${cfg.apkName}${release ? '_release' : ''}.apk`);
fs.copyFileSync(path.join(dir, apk), target);
console.log(`\nDONE: ${target}`);
