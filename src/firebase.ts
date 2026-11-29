import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getFunctions } from 'firebase/functions';
import { deleteObject, getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage';
import firebaseConfig from '../firebase-applet-config.json';

// Firebase Auth authorizes `localhost` by default, not `0.0.0.0`.
// Redirect `0.0.0.0` to `localhost` before initializing Auth so OAuth popups work locally.
if (typeof window !== 'undefined' && window.location.hostname === '0.0.0.0') {
  const url = new URL(window.location.href);
  url.hostname = 'localhost';
  window.location.replace(url.toString());
}

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const functions = getFunctions(app, 'asia-south1');
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

/**
 * Compresses an image file via offscreen Canvas into a clean JPEG blob & data URL.
 */
async function compressImageFile(
  file: File,
  maxDimension: number,
  quality: number
): Promise<{ blob: Blob; dataUrl: string }> {
  const imageBitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read image file.'));
      el.src = imageBitmapUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image processing unavailable in this browser.');
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode compressed JPEG.'))),
        'image/jpeg',
        quality
      );
    });
    return { blob, dataUrl };
  } finally {
    URL.revokeObjectURL(imageBitmapUrl);
  }
}

/**
 * Uploads user profile or transformation images to Firebase Storage first.
 * If the Storage bucket has not been enabled/authorized yet on the project,
 * falls back cleanly to a compact JPEG thumbnail (<= 220 KB) validated by Firestore rules.
 */
export async function uploadUserImage(
  file: File,
  storagePath: string,
  kind: 'avatar' | 'transformation'
): Promise<{ photoUrl: string; storagePath?: string; mode: 'storage' | 'compact' }> {
  const targetMaxDim = kind === 'avatar' ? 480 : 1200;
  const { blob } = await compressImageFile(file, targetMaxDim, 0.84);

  try {
    const storageRef = ref(storage, storagePath);
    const uploadPromise = uploadBytes(storageRef, blob, { contentType: 'image/jpeg' }).then(
      () => getDownloadURL(storageRef)
    );
    const timeoutPromise = new Promise<never>((_, reject) =>
      window.setTimeout(() => reject(new Error('Storage upload timed out')), 7000)
    );
    const downloadUrl = await Promise.race([uploadPromise, timeoutPromise]);
    return { photoUrl: downloadUrl, storagePath, mode: 'storage' };
  } catch {
    // Graceful compact thumbnail fallback so photos work immediately even before Storage bucket rules are enabled
    let dim = kind === 'avatar' ? 320 : 680;
    let quality = 0.72;
    let compressed = await compressImageFile(file, dim, quality);
    while (compressed.dataUrl.length > 310000 && quality > 0.35) {
      dim = Math.round(dim * 0.8);
      quality = Math.max(0.35, quality - 0.12);
      compressed = await compressImageFile(file, dim, quality);
    }
    if (compressed.dataUrl.length > 340000) {
      throw new Error('Image is too large even after compression. Please pick a smaller photo.');
    }
    return { photoUrl: compressed.dataUrl, mode: 'compact' };
  }
}

export async function deleteStoredImageIfAny(storagePath?: string): Promise<void> {
  if (!storagePath) return;
  try {
    await deleteObject(ref(storage, storagePath));
  } catch {
    // Ignore missing object or unconfigured storage bucket
  }
}
