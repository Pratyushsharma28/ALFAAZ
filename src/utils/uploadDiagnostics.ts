export type UploadDiagnosticStage =
  | 'picker_opened'
  | 'picker_returned_without_change'
  | 'input_change_empty'
  | 'input_change'
  | 'file_metadata'
  | 'validation_result'
  | 'preview_result'
  | 'file_removed'
  | 'submit_start'
  | 'submit_result';

export interface UploadDiagnosticEntry {
  id: number;
  timestamp: string;
  stage: UploadDiagnosticStage;
  source?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  detectedMime?: string;
  valid?: boolean;
  reason?: string;
  previewStatus?: 'loaded' | 'error' | 'cleared';
  httpStatus?: number;
  message?: string;
}

/**
 * Set to `false` to hide the expandable in-UI troubleshooting toggle after verification.
 * Privacy-safe console diagnostics remain lightweight and never log image bytes, UTRs,
 * personal details, secrets, or auth tokens.
 */
export const ENABLE_UPLOAD_DIAGNOSTICS_UI = true;

const MAX_DIAGNOSTIC_ENTRIES = 50;
let nextEntryId = 1;
const entries: UploadDiagnosticEntry[] = [];
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  }
}

export function isUploadDiagnosticsAutoEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('debugUpload') === '1') return true;
    return window.localStorage.getItem('alfaaz_upload_debug') === '1';
  } catch {
    return false;
  }
}

export function logUploadDiagnostic(
  stage: UploadDiagnosticStage,
  details: Omit<UploadDiagnosticEntry, 'id' | 'timestamp' | 'stage'> = {}
): UploadDiagnosticEntry {
  const sanitized: UploadDiagnosticEntry = {
    id: nextEntryId++,
    timestamp: new Date().toISOString(),
    stage,
    ...(details.source !== undefined ? { source: details.source } : {}),
    ...(details.fileName !== undefined ? { fileName: details.fileName } : {}),
    ...(details.fileType !== undefined ? { fileType: details.fileType } : {}),
    ...(details.fileSize !== undefined ? { fileSize: details.fileSize } : {}),
    ...(details.detectedMime !== undefined ? { detectedMime: details.detectedMime } : {}),
    ...(details.valid !== undefined ? { valid: details.valid } : {}),
    ...(details.reason !== undefined ? { reason: details.reason } : {}),
    ...(details.previewStatus !== undefined ? { previewStatus: details.previewStatus } : {}),
    ...(details.httpStatus !== undefined ? { httpStatus: details.httpStatus } : {}),
    ...(details.message !== undefined ? { message: details.message } : {}),
  };

  entries.push(sanitized);
  if (entries.length > MAX_DIAGNOSTIC_ENTRIES) {
    entries.splice(0, entries.length - MAX_DIAGNOSTIC_ENTRIES);
  }

  if (typeof console !== 'undefined' && typeof console.info === 'function') {
    console.info('[ALFAAZ Upload]', stage, sanitized);
  }

  notifyListeners();
  return sanitized;
}

export function getUploadDiagnostics(): UploadDiagnosticEntry[] {
  return entries.slice();
}

export function clearUploadDiagnostics(): void {
  entries.length = 0;
  notifyListeners();
}

export function subscribeUploadDiagnostics(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
