import { ChangeEvent, useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  FolderOpen,
  ImageIcon,
  ImagePlus,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  formatProofFileSize,
  inspectAndPreparePaymentProofFile,
  isPreviewableImageFile,
  SUPPORTED_SCREENSHOT_FORMATS_LABEL,
} from '../types/registration';
import {
  clearUploadDiagnostics,
  ENABLE_UPLOAD_DIAGNOSTICS_UI,
  getUploadDiagnostics,
  isUploadDiagnosticsAutoEnabled,
  logUploadDiagnostic,
  subscribeUploadDiagnostics,
  UploadDiagnosticEntry,
} from '../utils/uploadDiagnostics';

export interface PaymentScreenshotUploaderProps {
  file: File | null;
  error: string | null;
  disabled?: boolean;
  isUploading?: boolean;
  uploadProgress?: number;
  uploadLabel?: string;
  accent?: 'crimson' | 'cyan';
  helperText?: string;
  onSelectFile: (file: File) => void;
  onValidationError: (message: string) => void;
  onRemoveFile: () => void;
}

type PickerSource = 'gallery' | 'files' | 'drop';

export function PaymentScreenshotUploader({
  file,
  error,
  disabled = false,
  isUploading = false,
  uploadProgress = 0,
  uploadLabel = 'Uploading payment screenshot...',
  accent = 'crimson',
  helperText,
  onSelectFile,
  onValidationError,
  onRemoveFile,
}: PaymentScreenshotUploaderProps) {
  const galleryInputId = useId();
  const filesInputId = useId();
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const selectionTokenRef = useRef(0);
  const pickerSessionRef = useRef<{
    active: boolean;
    source: PickerSource;
    receivedChange: boolean;
  } | null>(null);
  const returnCheckTimerRef = useRef<number | null>(null);
  const currentFileRef = useRef<File | null>(file);
  currentFileRef.current = file;

  const [isDragging, setIsDragging] = useState(false);
  const [isInspecting, setIsInspecting] = useState(false);
  const [pickerNotice, setPickerNotice] = useState<string | null>(null);
  const [showReplaceOptions, setShowReplaceOptions] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState<boolean>(isUploadDiagnosticsAutoEnabled);
  const [diagnosticEntries, setDiagnosticEntries] = useState<UploadDiagnosticEntry[]>(
    getUploadDiagnostics
  );

  useEffect(() => {
    if (!ENABLE_UPLOAD_DIAGNOSTICS_UI) return;
    return subscribeUploadDiagnostics(() => {
      setDiagnosticEntries(getUploadDiagnostics());
    });
  }, []);

  useEffect(() => {
    setPreviewFailed(false);
    if (!file || !isPreviewableImageFile(file)) {
      setPreviewUrl(null);
      return;
    }

    let objectUrl: string;
    try {
      objectUrl = URL.createObjectURL(file);
    } catch {
      setPreviewFailed(true);
      logUploadDiagnostic('preview_result', {
        fileName: file.name,
        fileType: file.type,
        fileSize: file.size,
        previewStatus: 'error',
        reason: 'OBJECT_URL_CREATE_FAILED',
      });
      return;
    }

    setPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  // Detect return from Android/iOS native file picker when the user cancels without firing `change`
  useEffect(() => {
    const checkPickerReturn = () => {
      const session = pickerSessionRef.current;
      if (!session || !session.active) return;

      if (returnCheckTimerRef.current !== null) {
        window.clearTimeout(returnCheckTimerRef.current);
      }

      // Give Android Chrome up to 650ms after window focus returns to dispatch `onChange`
      returnCheckTimerRef.current = window.setTimeout(() => {
        const latest = pickerSessionRef.current;
        if (!latest || !latest.active) return;

        if (!latest.receivedChange) {
          latest.active = false;
          logUploadDiagnostic('picker_returned_without_change', {
            source: latest.source,
            reason: 'USER_CANCELLED_OR_NO_FILE_RETURNED',
          });
          if (!currentFileRef.current) {
            setPickerNotice(
              'No screenshot was selected (picker closed or returned no file). Tap Choose Image / Gallery or Choose from Files to try again.'
            );
          }
        }
      }, 650);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkPickerReturn();
      }
    };

    window.addEventListener('focus', checkPickerReturn);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', checkPickerReturn);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (returnCheckTimerRef.current !== null) {
        window.clearTimeout(returnCheckTimerRef.current);
      }
    };
  }, []);

  const resetInputs = () => {
    if (galleryInputRef.current) galleryInputRef.current.value = '';
    if (filesInputRef.current) filesInputRef.current.value = '';
  };

  const handlePickerTap = (source: PickerSource) => {
    if (disabled) return;
    setPickerNotice(null);
    pickerSessionRef.current = {
      active: true,
      source,
      receivedChange: false,
    };
    logUploadDiagnostic('picker_opened', { source });
  };

  const processCandidateFile = async (candidate: File | null, source: PickerSource) => {
    if (!candidate) {
      logUploadDiagnostic('input_change_empty', {
        source,
        reason: 'EMPTY_FILE_LIST',
      });
      setPickerNotice(null);
      onValidationError(
        'No screenshot file was returned by the picker. Please tap Choose Image / Gallery or Choose from Files again.'
      );
      return;
    }

    const token = ++selectionTokenRef.current;
    setPickerNotice(null);
    setIsInspecting(true);

    logUploadDiagnostic('file_metadata', {
      source,
      fileName: candidate.name || '(unnamed)',
      fileType: candidate.type || '(empty)',
      fileSize: candidate.size,
    });

    const result = await inspectAndPreparePaymentProofFile(candidate);
    if (token !== selectionTokenRef.current) {
      return;
    }

    setIsInspecting(false);

    if (result.ok === false) {
      logUploadDiagnostic('validation_result', {
        source,
        fileName: candidate.name || '(unnamed)',
        fileType: candidate.type || '(empty)',
        fileSize: candidate.size,
        valid: false,
        reason: result.reason,
        message: result.error,
      });
      onValidationError(result.error);
      return;
    }

    logUploadDiagnostic('validation_result', {
      source,
      fileName: result.file.name,
      fileType: result.file.type,
      fileSize: result.file.size,
      detectedMime: result.detectedMime,
      valid: true,
    });

    setShowReplaceOptions(false);
    onSelectFile(result.file);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>, source: PickerSource) => {
    if (pickerSessionRef.current) {
      pickerSessionRef.current.receivedChange = true;
      pickerSessionRef.current.active = false;
    }
    if (returnCheckTimerRef.current !== null) {
      window.clearTimeout(returnCheckTimerRef.current);
      returnCheckTimerRef.current = null;
    }

    const files = event.target.files;
    const selected = files && files.length > 0 ? files[0] : null;

    logUploadDiagnostic('input_change', {
      source,
      fileName: selected?.name || '(none)',
      fileType: selected?.type || '(empty)',
      fileSize: selected?.size ?? 0,
    });

    // Always clear the native input immediately so removing and selecting the exact same
    // screenshot again triggers `onChange` reliably on Android Chrome and iOS Safari.
    event.target.value = '';

    void processCandidateFile(selected, source);
  };

  const handleRemoveClick = () => {
    selectionTokenRef.current += 1;
    resetInputs();
    setIsInspecting(false);
    setPickerNotice(null);
    setShowReplaceOptions(false);
    logUploadDiagnostic('file_removed', { previewStatus: 'cleared' });
    onRemoveFile();
  };

  const isCyan = accent === 'cyan';
  const borderIdleClass = isCyan
    ? 'border-[#00E5FF]/45 hover:border-[#00E5FF]'
    : 'border-[#EAE7E0]/25 hover:border-[#FF1744]/80';
  const dragActiveClass = isCyan
    ? 'border-[#00E5FF] bg-[#051820]'
    : 'border-[#FF1744] bg-[#16060B]';
  const cardSelectedBorderClass = isCyan ? 'border-[#00E5FF]/45' : 'border-[#FF1744]/40';
  const progressBarClass = isCyan
    ? 'bg-gradient-to-r from-[#00E5FF] to-[#C8F36B]'
    : 'bg-gradient-to-r from-[#FF1744] via-[#FF6D00] to-[#C8F36B]';

  const nativeGalleryInputClass = isCyan
    ? 'block w-full min-h-[48px] cursor-pointer border border-[#00E5FF]/60 bg-[#05161D] p-1.5 font-mono-num text-xs text-[#EAE7E0]/85 file:mr-3 file:min-h-[38px] file:cursor-pointer file:border-0 file:bg-[#00E5FF] file:px-4 file:py-2 file:font-display file:text-sm file:font-extrabold file:tracking-wider file:text-[#050505] file:uppercase hover:border-[#00E5FF] disabled:cursor-not-allowed disabled:opacity-50'
    : 'block w-full min-h-[48px] cursor-pointer border border-[#FF1744]/65 bg-[#12060A] p-1.5 font-mono-num text-xs text-[#EAE7E0]/85 file:mr-3 file:min-h-[38px] file:cursor-pointer file:border-0 file:bg-[#FF1744] file:px-4 file:py-2 file:font-display file:text-sm file:font-extrabold file:tracking-wider file:text-[#EAE7E0] file:uppercase hover:border-[#FF1744] disabled:cursor-not-allowed disabled:opacity-50';

  const nativeFilesInputClass = isCyan
    ? 'block w-full min-h-[48px] cursor-pointer border border-[#EAE7E0]/25 bg-[#080A0D] p-1.5 font-mono-num text-xs text-[#EAE7E0]/85 file:mr-3 file:min-h-[38px] file:cursor-pointer file:border file:border-[#00E5FF]/60 file:bg-[#051820] file:px-4 file:py-2 file:font-display file:text-sm file:font-extrabold file:tracking-wider file:text-[#00E5FF] file:uppercase hover:border-[#00E5FF]/70 disabled:cursor-not-allowed disabled:opacity-50'
    : 'block w-full min-h-[48px] cursor-pointer border border-[#EAE7E0]/25 bg-[#09090C] p-1.5 font-mono-num text-xs text-[#EAE7E0]/85 file:mr-3 file:min-h-[38px] file:cursor-pointer file:border file:border-[#EAE7E0]/35 file:bg-[#141418] file:px-4 file:py-2 file:font-display file:text-sm file:font-extrabold file:tracking-wider file:text-[#EAE7E0] file:uppercase hover:border-[#C8F36B] disabled:cursor-not-allowed disabled:opacity-50';

  const renderDualNativePickers = (mode: 'initial' | 'replace') => (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {/* Option 1: Direct Native Gallery / Image Picker (accept="image/*", no capture) */}
      <div className="border border-[#EAE7E0]/15 bg-[#07070A] p-3 text-left">
        <label
          htmlFor={galleryInputId}
          className="flex items-center gap-2 font-display text-base font-extrabold tracking-wider text-[#EAE7E0] uppercase"
        >
          <ImagePlus
            className={`h-4 w-4 shrink-0 ${isCyan ? 'text-[#00E5FF]' : 'text-[#FF1744]'}`}
            aria-hidden="true"
          />
          <span>{mode === 'initial' ? 'Choose Image / Gallery' : 'New Image / Gallery'}</span>
        </label>
        <p className="mt-0.5 mb-2.5 text-[11px] text-[#EAE7E0]/60">
          Opens your Phone Photos / Gallery picker
        </p>
        <input
          ref={galleryInputRef}
          id={galleryInputId}
          type="file"
          accept="image/*"
          disabled={disabled || isInspecting}
          onClick={() => handlePickerTap('gallery')}
          onChange={(e) => handleFileChange(e, 'gallery')}
          aria-label="Choose payment screenshot from image gallery"
          className={nativeGalleryInputClass}
        />
      </div>

      {/* Option 2: Direct Native Files / DocumentsUI Picker (explicit extensions bypass buggy OEM gallery providers) */}
      <div className="border border-[#EAE7E0]/15 bg-[#07070A] p-3 text-left">
        <label
          htmlFor={filesInputId}
          className="flex items-center gap-2 font-display text-base font-extrabold tracking-wider text-[#EAE7E0] uppercase"
        >
          <FolderOpen
            className={`h-4 w-4 shrink-0 ${isCyan ? 'text-[#00E5FF]' : 'text-[#C8F36B]'}`}
            aria-hidden="true"
          />
          <span>{mode === 'initial' ? 'Choose from Files' : 'Replace from Files'}</span>
        </label>
        <p className="mt-0.5 mb-2.5 text-[11px] text-[#EAE7E0]/60">
          Recommended on Android if Gallery is slow or blank
        </p>
        <input
          ref={filesInputRef}
          id={filesInputId}
          type="file"
          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/jpg,image/png,image/webp"
          disabled={disabled || isInspecting}
          onClick={() => handlePickerTap('files')}
          onChange={(e) => handleFileChange(e, 'files')}
          aria-label="Choose payment screenshot from device files"
          className={nativeFilesInputClass}
        />
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="block text-sm font-semibold text-[#EAE7E0]">
          Payment Screenshot <span className="text-[#FF1744]">*</span>
        </span>
        <span className="font-mono-num text-[11px] text-[#EAE7E0]/60 uppercase">
          {SUPPORTED_SCREENSHOT_FORMATS_LABEL} · Max 10 MB
        </span>
      </div>

      {helperText && <p className="text-xs text-[#EAE7E0]/65">{helperText}</p>}

      {!file ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (disabled || isInspecting) return;
            const dropped = e.dataTransfer.files?.[0] ?? null;
            void processCandidateFile(dropped, 'drop');
          }}
          className={`border border-dashed p-4 transition-colors sm:p-5 ${
            isDragging
              ? dragActiveClass
              : error
                ? 'border-[#FF1744] bg-[#12060A]'
                : `bg-[#050505] ${borderIdleClass}`
          }`}
        >
          <div className="mb-4 flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center border border-[#EAE7E0]/15 bg-[#0B0B0E]">
              {isInspecting ? (
                <Loader2
                  className={`h-5 w-5 animate-spin ${isCyan ? 'text-[#00E5FF]' : 'text-[#FF1744]'}`}
                  aria-hidden="true"
                />
              ) : (
                <Upload
                  className={`h-5 w-5 ${isCyan ? 'text-[#00E5FF]' : 'text-[#FF1744]'}`}
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#EAE7E0]">
                {isInspecting
                  ? 'Verifying selected screenshot...'
                  : 'CHOOSE PAYMENT SCREENSHOT'}
              </p>
              <p className="font-mono-num text-[11px] tracking-wider text-[#EAE7E0]/60 uppercase">
                Supported formats: {SUPPORTED_SCREENSHOT_FORMATS_LABEL} · Up to 10 MB
              </p>
            </div>
          </div>

          {renderDualNativePickers('initial')}
        </div>
      ) : (
        <div className={`border bg-[#050505] p-3.5 sm:p-4 ${cardSelectedBorderClass}`}>
          <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3.5">
              {previewUrl && !previewFailed ? (
                <a
                  href={previewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Preview selected payment screenshot"
                  className="block h-20 w-20 shrink-0 overflow-hidden border border-[#EAE7E0]/25 bg-[#0A0A0E] sm:h-24 sm:w-24"
                >
                  <img
                    src={previewUrl}
                    alt={`Payment screenshot preview: ${file.name}`}
                    onLoad={() =>
                      logUploadDiagnostic('preview_result', {
                        fileName: file.name,
                        fileType: file.type,
                        fileSize: file.size,
                        previewStatus: 'loaded',
                      })
                    }
                    onError={() => {
                      setPreviewFailed(true);
                      logUploadDiagnostic('preview_result', {
                        fileName: file.name,
                        fileType: file.type,
                        fileSize: file.size,
                        previewStatus: 'error',
                        reason: 'IMG_ONERROR',
                      });
                    }}
                    className="h-full w-full object-cover"
                  />
                </a>
              ) : (
                <div className="flex h-20 w-20 shrink-0 flex-col items-center justify-center border border-[#EAE7E0]/20 bg-[#0A0A0E] text-[#EAE7E0]/75 sm:h-24 sm:w-24">
                  <ImageIcon className="h-6 w-6 text-[#C8F36B]" aria-hidden="true" />
                  <span className="mt-1 font-mono-num text-[10px] font-bold uppercase">
                    IMAGE
                  </span>
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-1">
                <div className="inline-flex items-center gap-1.5 font-mono-num text-[10px] font-bold tracking-widest text-[#C8F36B] uppercase">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Screenshot Ready</span>
                </div>
                <p
                  title={file.name}
                  className="truncate text-sm font-semibold text-[#EAE7E0]"
                >
                  {file.name || 'payment-screenshot.jpg'}
                </p>
                <p className="font-mono-num text-xs text-[#EAE7E0]/70">
                  {formatProofFileSize(file.size)} · {file.type || 'image'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:flex sm:shrink-0 sm:items-center">
              <button
                type="button"
                disabled={disabled || isInspecting}
                onClick={() => setShowReplaceOptions((prev) => !prev)}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 border border-[#EAE7E0]/30 bg-[#0B0B0F] px-3.5 py-2 font-mono-num text-[11px] font-semibold tracking-wider text-[#EAE7E0] uppercase transition-colors hover:border-[#C8F36B] hover:text-[#C8F36B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8F36B] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">
                  {showReplaceOptions ? 'Hide Picker' : 'Change Screenshot'}
                </span>
              </button>

              <button
                type="button"
                disabled={disabled || isInspecting}
                onClick={handleRemoveClick}
                aria-label="Remove selected payment screenshot"
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 border border-[#FF1744]/50 bg-[#14060A] px-3.5 py-2 font-mono-num text-[11px] font-semibold tracking-wider text-[#FF6B81] uppercase transition-colors hover:bg-[#FF1744] hover:text-[#EAE7E0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF1744] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Remove</span>
              </button>
            </div>
          </div>

          {showReplaceOptions && !disabled && (
            <div className="mt-3.5 border-t border-[#EAE7E0]/12 pt-3.5">
              {renderDualNativePickers('replace')}
            </div>
          )}

          {isUploading && (
            <div className="mt-3.5 border-t border-[#EAE7E0]/12 pt-3">
              <div className="flex items-center justify-between font-mono-num text-[11px] text-[#EAE7E0]/85">
                <span>{uploadLabel}</span>
                <span className="text-[#C8F36B]">{uploadProgress}%</span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden bg-[#EAE7E0]/12">
                <div
                  className={`h-full transition-all duration-200 ${progressBarClass}`}
                  style={{ width: `${Math.max(uploadProgress, 8)}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {pickerNotice && !error && (
        <div
          role="status"
          className="flex items-start gap-2 border border-[#00E5FF]/40 bg-[#051015] px-3 py-2.5 text-xs text-[#9BEFFF]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#00E5FF]" aria-hidden="true" />
          <span>{pickerNotice}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 border border-[#FF1744]/60 bg-[#18070B] px-3 py-2.5 text-xs font-medium text-[#FF8A9E]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF1744]" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {ENABLE_UPLOAD_DIAGNOSTICS_UI && (
        <div className="pt-0.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowDiagnostics((prev) => !prev)}
              className="inline-flex cursor-pointer items-center gap-1.5 font-mono-num text-[10px] tracking-wider text-[#EAE7E0]/50 uppercase hover:text-[#EAE7E0]/85"
            >
              <Bug className="h-3 w-3" aria-hidden="true" />
              <span>{showDiagnostics ? 'Hide Upload Diagnostics' : 'Upload Diagnostics'}</span>
            </button>

            {showDiagnostics && diagnosticEntries.length > 0 && (
              <button
                type="button"
                onClick={clearUploadDiagnostics}
                className="cursor-pointer font-mono-num text-[10px] tracking-wider text-[#EAE7E0]/45 uppercase hover:text-[#FF8A9E]"
              >
                Clear Logs
              </button>
            )}
          </div>

          {showDiagnostics && (
            <div className="mt-2 max-h-44 overflow-y-auto border border-[#EAE7E0]/15 bg-[#040406] p-2.5 font-mono-num text-[10px] leading-relaxed text-[#EAE7E0]/75">
              {diagnosticEntries.length === 0 ? (
                <p className="text-[#EAE7E0]/45">
                  No upload events recorded yet. Tap Choose Image / Gallery or Choose from Files to trace mobile picker events.
                </p>
              ) : (
                <ul className="space-y-1">
                  {diagnosticEntries.map((entry) => (
                    <li key={entry.id} className="break-all">
                      <span className="text-[#C8F36B]">[{entry.timestamp.slice(11, 19)}]</span>{' '}
                      <span className="text-[#00E5FF]">{entry.stage}</span>
                      {entry.source ? ` src=${entry.source}` : ''}
                      {entry.fileName ? ` file="${entry.fileName}"` : ''}
                      {entry.fileType ? ` type=${entry.fileType}` : ''}
                      {typeof entry.fileSize === 'number' ? ` size=${entry.fileSize}B` : ''}
                      {entry.detectedMime ? ` detected=${entry.detectedMime}` : ''}
                      {typeof entry.valid === 'boolean' ? ` valid=${entry.valid}` : ''}
                      {entry.reason ? ` reason=${entry.reason}` : ''}
                      {entry.previewStatus ? ` preview=${entry.previewStatus}` : ''}
                      {typeof entry.httpStatus === 'number' ? ` http=${entry.httpStatus}` : ''}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
