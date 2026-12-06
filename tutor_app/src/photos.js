import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import config from './config.js';

const isNative = Capacitor.isNativePlatform();

// Shrink to a JPEG so weak connections only carry ~200-400 KB per photo.
async function shrink(blob) {
  const { maxDimension, quality } = config.image;
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const scale = Math.min(1, maxDimension / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', quality));
}

const fromUrl = async (url) => shrink(await (await fetch(url)).blob());

export class PhotoError extends Error {}

function friendly(e) {
  const m = String(e?.message || e);
  if (/cancel/i.test(m)) return null; // user backed out: not an error
  if (/denied|permission/i.test(m)) {
    return new PhotoError(
      'The app is not allowed to use the camera. Open phone Settings > Apps > Tutor Reviews > Permissions and allow Camera.'
    );
  }
  return new PhotoError('The photo could not be opened. Please try again.');
}

// Returns an array of JPEG Blobs (empty if the user cancelled).
export async function takePhoto() {
  try {
    if (!isNative) return pickFromFileInput(false, true);
    const p = await Camera.getPhoto({
      source: CameraSource.Camera,
      resultType: CameraResultType.Uri,
      quality: 90,
      correctOrientation: true,
    });
    return [await fromUrl(p.webPath)];
  } catch (e) {
    const fe = friendly(e);
    if (fe) throw fe;
    return [];
  }
}

export async function pickPhotos() {
  try {
    if (!isNative) return pickFromFileInput(true, false);
    const r = await Camera.pickImages({ quality: 90, limit: config.maxPhotosPerPick });
    return await Promise.all(r.photos.map((p) => fromUrl(p.webPath)));
  } catch (e) {
    const fe = friendly(e);
    if (fe) throw fe;
    return [];
  }
}

// Browser fallback so the app can be tested on a PC before building the APK.
function pickFromFileInput(multiple, capture) {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = multiple;
    if (capture) input.capture = 'environment';
    input.onchange = async () => {
      try {
        resolve(await Promise.all([...input.files].slice(0, config.maxPhotosPerPick).map(shrink)));
      } catch (e) {
        reject(e);
      }
    };
    input.click();
  });
}
