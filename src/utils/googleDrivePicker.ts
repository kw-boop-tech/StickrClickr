/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface GooglePickerConfig {
  enabled: boolean;
  projectId: string;
  appId: string;
  oAuthClientId: string;
  apiKey: string;
  scopes: string[];
}

export interface PickedDriveFile {
  file: File;
  driveFileId: string;
  mimeType: string;
}

const DEFAULT_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
];

const SUPPORTED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
];

const MAX_DRIVE_IMAGE_BYTES = 25 * 1024 * 1024; // 25 MB safety limit

// Minimal runtime typings for dynamically loaded GIS + Google Picker scripts.
interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
  error_description?: string;
}

interface TokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

interface PickerDocument {
  id?: string;
  name?: string;
  mimeType?: string;
  sizeBytes?: number;
}

interface PickerCallbackData {
  action?: string;
  docs?: PickerDocument[];
}

interface GoogleGlobals {
  accounts?: {
    oauth2?: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        callback: (resp: TokenResponse) => void;
        error_callback?: (err: { type?: string; message?: string }) => void;
      }) => TokenClient;
      revoke: (token: string, done?: () => void) => void;
    };
  };
  picker?: {
    Action: { PICKED: string; CANCEL: string };
    ViewId: { DOCS_IMAGES: string; DOCS: string };
    Feature: { NAV_HIDDEN: string; MULTISELECT_ENABLED: string };
    DocsView: new (viewId?: string) => {
      setIncludeFolders: (val: boolean) => unknown;
      setMimeTypes: (mimeTypes: string) => unknown;
      setSelectFolderEnabled: (val: boolean) => unknown;
      setLabel: (label: string) => unknown;
    };
    PickerBuilder: new () => {
      setTitle: (title: string) => ReturnType<InstanceType<typeof Object>['valueOf']>;
      setAppId: (appId: string) => unknown;
      setDeveloperKey: (key: string) => unknown;
      setOAuthToken: (token: string) => unknown;
      setOrigin: (origin: string) => unknown;
      addView: (view: unknown) => unknown;
      setCallback: (cb: (data: PickerCallbackData) => void) => unknown;
      build: () => { setVisible: (visible: boolean) => void };
    };
  };
}

interface GapiGlobal {
  load: (api: string, options: { callback: () => void; onerror?: () => void }) => void;
}

function getGoogle(): GoogleGlobals | undefined {
  return (window as unknown as { google?: GoogleGlobals }).google;
}

function getGapi(): GapiGlobal | undefined {
  return (window as unknown as { gapi?: GapiGlobal }).gapi;
}

let cachedConfigPromise: Promise<GooglePickerConfig> | null = null;
let gisLoadPromise: Promise<void> | null = null;
let gapiPickerLoadPromise: Promise<void> | null = null;
let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;

function loadExternalScript(src: string, id: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.getElementById(id) as HTMLScriptElement | null;
    if (existing) {
      if (existing.dataset.loaded === 'true') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error(`Could not load Google script: ${id}`)),
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.id = id;
    script.src = src;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      script.dataset.loaded = 'true';
      resolve();
    };
    script.onerror = () => {
      script.remove();
      reject(new Error('Could not connect to Google services. Check your network or content blocker.'));
    };
    document.head.appendChild(script);
  });
}

export async function fetchGooglePickerConfig(): Promise<GooglePickerConfig> {
  if (!cachedConfigPromise) {
    cachedConfigPromise = fetch('/api/google-picker/config')
      .then(async (res) => {
        if (!res.ok) {
          throw new Error('Could not fetch Google Drive configuration.');
        }
        return (await res.json()) as GooglePickerConfig;
      })
      .catch((err) => {
        cachedConfigPromise = null;
        throw err;
      });
  }
  return cachedConfigPromise;
}

async function ensureGoogleScriptsReady(): Promise<void> {
  if (!gisLoadPromise) {
    gisLoadPromise = loadExternalScript(
      'https://accounts.google.com/gsi/client',
      'google-gis-script',
    ).catch((err) => {
      gisLoadPromise = null;
      throw err;
    });
  }

  if (!gapiPickerLoadPromise) {
    gapiPickerLoadPromise = loadExternalScript(
      'https://apis.google.com/js/api.js',
      'google-gapi-script',
    )
      .then(
        () =>
          new Promise<void>((resolve, reject) => {
            const gapi = getGapi();
            if (!gapi) {
              reject(new Error('Google Picker API client did not initialize.'));
              return;
            }
            gapi.load('picker', {
              callback: () => resolve(),
              onerror: () => reject(new Error('Failed to load Google Picker module.')),
            });
          }),
      )
      .catch((err) => {
        gapiPickerLoadPromise = null;
        throw err;
      });
  }

  await Promise.all([gisLoadPromise, gapiPickerLoadPromise]);
}

function getValidCachedToken(): string | null {
  if (!cachedAccessToken) return null;
  if (Date.now() >= cachedTokenExpiresAt - 60_000) {
    cachedAccessToken = null;
    cachedTokenExpiresAt = 0;
    return null;
  }
  return cachedAccessToken;
}

export function isGoogleDriveConnected(): boolean {
  return Boolean(getValidCachedToken());
}

export function disconnectGoogleDrive(): void {
  const token = cachedAccessToken;
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
  if (token) {
    getGoogle()?.accounts?.oauth2?.revoke(token);
  }
}

function requestOAuthAccessToken(config: GooglePickerConfig): Promise<string> {
  const existing = getValidCachedToken();
  if (existing) {
    return Promise.resolve(existing);
  }

  return new Promise((resolve, reject) => {
    const oauth2 = getGoogle()?.accounts?.oauth2;
    if (!oauth2) {
      reject(new Error('Google Sign-In library is unavailable.'));
      return;
    }

    const scopes =
      Array.isArray(config.scopes) && config.scopes.length > 0
        ? config.scopes
        : DEFAULT_SCOPES;

    const client = oauth2.initTokenClient({
      client_id: config.oAuthClientId,
      scope: scopes.join(' '),
      callback: (resp: TokenResponse) => {
        if (resp.error) {
          if (resp.error === 'access_denied') {
            reject(new Error('Google Drive access was canceled.'));
            return;
          }
          reject(new Error(resp.error_description || resp.error || 'Google authorization failed.'));
          return;
        }
        if (!resp.access_token) {
          reject(new Error('No access token returned by Google.'));
          return;
        }
        const expiresInSec = Number(resp.expires_in) || 3500;
        cachedAccessToken = resp.access_token;
        cachedTokenExpiresAt = Date.now() + expiresInSec * 1000;
        resolve(resp.access_token);
      },
      error_callback: (err) => {
        if (err?.type === 'popup_closed') {
          reject(new Error('Google sign-in window was closed before finishing.'));
          return;
        }
        if (err?.type === 'popup_failed_to_open') {
          reject(new Error('Pop-up blocked. Please allow pop-ups to pick photos from Google Drive.'));
          return;
        }
        reject(new Error(err?.message || 'Google authorization window failed to open.'));
      },
    });

    client.requestAccessToken({ prompt: '' });
  });
}

function sanitizeFileName(rawName: string | undefined, mimeType: string): string {
  const fallbackExt =
    mimeType === 'image/png'
      ? '.png'
      : mimeType === 'image/webp'
        ? '.webp'
        : mimeType === 'image/gif'
          ? '.gif'
          : '.jpg';
  const cleaned = (rawName || `drive-photo${fallbackExt}`).replace(/[<>:"/\\|?*]+/g, '_').trim();
  return cleaned || `drive-photo${fallbackExt}`;
}

async function downloadDriveImageFile(
  doc: PickerDocument,
  accessToken: string,
): Promise<PickedDriveFile> {
  const fileId = doc.id?.trim();
  if (!fileId) {
    throw new Error('Selected Google Drive file is missing an ID.');
  }

  const response = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );

  if (response.status === 401) {
    // Clear expired token so next attempt re-authorizes cleanly.
    cachedAccessToken = null;
    cachedTokenExpiresAt = 0;
    throw new Error('Google Drive session expired. Please try again.');
  }

  if (!response.ok) {
    throw new Error(`Could not download image from Google Drive (HTTP ${response.status}).`);
  }

  const blob = await response.blob();
  if (blob.size === 0) {
    throw new Error('The selected Google Drive file is empty.');
  }
  if (blob.size > MAX_DRIVE_IMAGE_BYTES) {
    throw new Error('Selected photo is larger than 25 MB. Please choose a smaller image.');
  }

  const rawMime = (blob.type || doc.mimeType || 'image/jpeg').toLowerCase().split(';')[0].trim();
  const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  if (!SUPPORTED_IMAGE_MIME_TYPES.includes(normalizedMime)) {
    throw new Error('Please choose a JPEG, PNG, WebP, or GIF image from Google Drive.');
  }

  const safeName = sanitizeFileName(doc.name, normalizedMime);
  const file = new File([blob], safeName, {
    type: normalizedMime,
    lastModified: Date.now(),
  });

  return {
    file,
    driveFileId: fileId,
    mimeType: normalizedMime,
  };
}

/**
 * Opens the Google Picker dialog filtered to image files (JPEG, PNG, WebP, GIF)
 * and returns the chosen file as a standard browser `File` object ready for the
 * Photo-to-Cricut Maker 4/5 studio or direct sticker printing.
 * Returns `null` if the user cancels the picker.
 */
export async function pickImageFromGoogleDrive(options?: {
  title?: string;
  preferJpeg?: boolean;
}): Promise<PickedDriveFile | null> {
  const config = await fetchGooglePickerConfig();
  if (!config.enabled || !config.oAuthClientId || !config.appId) {
    throw new Error('Google Drive Picker is not configured for this app.');
  }

  await ensureGoogleScriptsReady();
  const accessToken = await requestOAuthAccessToken(config);

  const google = getGoogle();
  const pickerApi = google?.picker;
  if (!pickerApi) {
    throw new Error('Google Picker failed to initialize.');
  }

  const mimeFilter = options?.preferJpeg
    ? 'image/jpeg,image/jpg,image/png,image/webp'
    : SUPPORTED_IMAGE_MIME_TYPES.join(',');

  const pickedDoc = await new Promise<PickerDocument | null>((resolve, reject) => {
    try {
      // View 1: All Google Drive images
      const imagesView = new pickerApi.DocsView(pickerApi.ViewId.DOCS_IMAGES);
      imagesView.setMimeTypes(mimeFilter);
      imagesView.setIncludeFolders(true);
      imagesView.setSelectFolderEnabled(false);
      imagesView.setLabel('Photos & Images');

      // View 2: Browse folders in Drive filtered to image MIME types
      const foldersView = new pickerApi.DocsView(pickerApi.ViewId.DOCS);
      foldersView.setMimeTypes(mimeFilter);
      foldersView.setIncludeFolders(true);
      foldersView.setSelectFolderEnabled(false);
      foldersView.setLabel('Browse Drive');

      const builder = new pickerApi.PickerBuilder();
      builder.setTitle(options?.title || 'Select a Photo from Google Drive');
      builder.setAppId(config.appId);
      builder.setOAuthToken(accessToken);
      if (config.apiKey) {
        builder.setDeveloperKey(config.apiKey);
      }
      builder.setOrigin(window.location.origin);
      builder.addView(imagesView);
      builder.addView(foldersView);
      builder.setCallback((data: PickerCallbackData) => {
        if (data.action === pickerApi.Action.PICKED) {
          const doc = data.docs?.[0] ?? null;
          resolve(doc);
        } else if (data.action === pickerApi.Action.CANCEL) {
          resolve(null);
        }
      });

      const picker = builder.build();
      picker.setVisible(true);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Could not open Google Picker.'));
    }
  });

  if (!pickedDoc) {
    return null;
  }

  return downloadDriveImageFile(pickedDoc, accessToken);
}
