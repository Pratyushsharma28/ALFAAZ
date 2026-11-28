import { ChangeEvent, useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ImageIcon,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  formatProofFileSize,
  isPreviewableImageFile,
  SUPPORTED_SCREENSHOT_FORMATS_LABEL,
  validatePaymentProofFile,
} from '../types/registration';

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
  const inputId = useId();
  const emptyInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);

  useEffect(() => {
    setPreviewFailed(false);
    if (!file || !isPreviewableImageFile(file)) {
      setPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  const resetInputs = () => {
    if (emptyInputRef.current) emptyInputRef.current.value = '';
    if (replaceInputRef.current) replaceInputRef.current.value = '';
  };

  const processCandidateFile = (candidate: File | null) => {
    if (!candidate) return;
    const validationError = validatePaymentProofFile(candidate);
    if (validationError) {
      onValidationError(validationError);
      return;
    }
    onSelectFile(candidate);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null;
    // Always reset the input value immediately so selecting the same file again
    // after removing or replacing fires reliably on Android Chrome and iOS Safari.
    event.target.value = '';
    if (!selected) return;
    processCandidateFile(selected);
  };

  const handleRemoveClick = () => {
    resetInputs();
    onRemoveFile();
  };

  const isCyan = accent === 'cyan';
  const borderIdleClass = isCyan
    ? 'border-[#00E5FF]/45 hover:border-[#00E5FF]'
    : 'border-[#EAE7E0]/25 hover:border-[#FF1744]/80';
  const dragActiveClass = isCyan
    ? 'border-[#00E5FF] bg-[#051820]'
    : 'border-[#FF1744] bg-[#16060B]';
  const primaryButtonClass = isCyan
    ? 'border-[#00E5FF] bg-[#00E5FF] text-[#050505] hover:bg-[#33ebff]'
    : 'border-[#FF1744] bg-[#FF1744] text-[#EAE7E0] hover:bg-[#ff2b54] shadow-[0_0_24px_rgba(255,23,68,0.28)]';
  const cardSelectedBorderClass = isCyan ? 'border-[#00E5FF]/45' : 'border-[#FF1744]/40';
  const progressBarClass = isCyan
    ? 'bg-gradient-to-r from-[#00E5FF] to-[#C8F36B]'
    : 'bg-gradient-to-r from-[#FF1744] via-[#FF6D00] to-[#C8F36B]';

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <label htmlFor={inputId} className="block text-sm font-semibold text-[#EAE7E0]">
          Payment Screenshot <span className="text-[#FF1744]">*</span>
        </label>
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
            if (disabled) return;
            const dropped = e.dataTransfer.files?.[0] ?? null;
            processCandidateFile(dropped);
          }}
          className={`relative flex flex-col items-center justify-center gap-3.5 border border-dashed px-4 py-6 text-center transition-colors ${
            isDragging
              ? dragActiveClass
              : error
                ? 'border-[#FF1744] bg-[#12060A]'
                : `bg-[#050505] ${borderIdleClass}`
          }`}
        >
          <div className="flex h-11 w-11 items-center justify-center border border-[#EAE7E0]/15 bg-[#0B0B0E]">
            <Upload
              className={`h-5 w-5 ${isCyan ? 'text-[#00E5FF]' : 'text-[#FF1744]'}`}
              aria-hidden="true"
            />
          </div>

          <div className="space-y-1">
            <p className="text-xs font-medium text-[#EAE7E0]/85 sm:text-sm">
              Select your UPI payment confirmation screenshot from Gallery / Photos or Files
            </p>
            <p className="font-mono-num text-[11px] tracking-wider text-[#EAE7E0]/55 uppercase">
              Supported formats: {SUPPORTED_SCREENSHOT_FORMATS_LABEL} · Up to 10 MB
            </p>
          </div>

          {/* Native full-surface file input inside visible button ensures instant tap on iOS Safari & Android Chrome */}
          <div
            className={`relative inline-flex min-h-[48px] w-full max-w-xs items-center justify-center gap-2 overflow-hidden border px-5 py-3 font-display text-base font-extrabold tracking-wider uppercase transition-colors focus-within:ring-2 focus-within:ring-[#C8F36B] sm:w-auto ${
              disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
            } ${primaryButtonClass}`}
          >
            <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>CHOOSE PAYMENT SCREENSHOT</span>
            <input
              ref={emptyInputRef}
              id={inputId}
              type="file"
              accept="image/*"
              disabled={disabled}
              onChange={handleFileChange}
              aria-label="Choose payment screenshot"
              className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
            />
          </div>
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
                    onError={() => setPreviewFailed(true)}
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
                  {formatProofFileSize(file.size)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:flex sm:shrink-0 sm:items-center">
              <div
                className={`relative inline-flex min-h-[44px] items-center justify-center gap-1.5 overflow-hidden border border-[#EAE7E0]/30 bg-[#0B0B0F] px-3.5 py-2 font-mono-num text-[11px] font-semibold tracking-wider text-[#EAE7E0] uppercase transition-colors focus-within:ring-2 focus-within:ring-[#C8F36B] hover:border-[#C8F36B] hover:text-[#C8F36B] ${
                  disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
                }`}
              >
                <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">Change Screenshot</span>
                <input
                  ref={replaceInputRef}
                  id={inputId}
                  type="file"
                  accept="image/*"
                  disabled={disabled}
                  onChange={handleFileChange}
                  aria-label="Change payment screenshot"
                  className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                />
              </div>

              <button
                type="button"
                disabled={disabled}
                onClick={handleRemoveClick}
                aria-label="Remove selected payment screenshot"
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 border border-[#FF1744]/50 bg-[#14060A] px-3.5 py-2 font-mono-num text-[11px] font-semibold tracking-wider text-[#FF6B81] uppercase transition-colors hover:bg-[#FF1744] hover:text-[#EAE7E0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF1744] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Remove</span>
              </button>
            </div>
          </div>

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

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 border border-[#FF1744]/60 bg-[#18070B] px-3 py-2.5 text-xs font-medium text-[#FF8A9E]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF1744]" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
