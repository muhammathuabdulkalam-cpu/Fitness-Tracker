import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Calendar, Camera, ImagePlus, SplitSquareHorizontal, Trash2, X } from 'lucide-react';
import type { TransformationPhoto } from '../types/fitness';

interface TransformationGalleryProps {
  selectedDate: string;
  currentWeightKg: number;
  photos: TransformationPhoto[];
  onUploadPhoto: (params: {
    date: string;
    file: File;
    weightKg?: number;
    note?: string;
  }) => Promise<{ photoUrl: string; storagePath?: string; mode: 'storage' | 'compact' } | null>;
  onDeletePhoto: (photo: TransformationPhoto) => Promise<void>;
}

function diffDays(dateA: string, dateB: string): number {
  const a = new Date(`${dateA}T00:00:00`).getTime();
  const b = new Date(`${dateB}T00:00:00`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

export const TransformationGallery: React.FC<TransformationGalleryProps> = ({
  selectedDate,
  currentWeightKg,
  photos,
  onUploadPhoto,
  onDeletePhoto,
}) => {
  const [photoDate, setPhotoDate] = useState(selectedDate);
  const [weightInput, setWeightInput] = useState(String(currentWeightKg));
  const [noteInput, setNoteInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<TransformationPhoto | null>(null);
  const photoPickerRef = useRef<HTMLInputElement | null>(null);

  const sortedPhotos = useMemo(
    () => [...photos].sort((a, b) => a.date.localeCompare(b.date)),
    [photos]
  );

  const [beforeId, setBeforeId] = useState<string>('');
  const [afterId, setAfterId] = useState<string>('');

  const beforePhoto = useMemo(() => {
    if (sortedPhotos.length < 2) return null;
    return sortedPhotos.find((p) => p.id === beforeId) ?? sortedPhotos[0];
  }, [sortedPhotos, beforeId]);

  const afterPhoto = useMemo(() => {
    if (sortedPhotos.length < 2) return null;
    return (
      sortedPhotos.find((p) => p.id === afterId) ?? sortedPhotos[sortedPhotos.length - 1]
    );
  }, [sortedPhotos, afterId]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const isImage =
      file.type.startsWith('image/') ||
      /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(file.name);
    if (file.type && !isImage) {
      setErrorMsg('Please select a valid JPG, PNG, or WebP image.');
      return;
    }
    setErrorMsg(null);
    setSelectedFile(file);
    const reader = new FileReader();
    reader.onload = () => setPreviewUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setErrorMsg('Choose a transformation picture to upload.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(photoDate)) {
      setErrorMsg('Pick a valid date for this photo.');
      return;
    }

    setUploading(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const weightVal = weightInput.trim() ? Number(weightInput) : undefined;
      await onUploadPhoto({
        date: photoDate,
        file: selectedFile,
        weightKg:
          weightVal !== undefined && Number.isFinite(weightVal) && weightVal >= 20 && weightVal <= 350
            ? Math.round(weightVal * 10) / 10
            : undefined,
        note: noteInput.trim() || undefined,
      });
      setSelectedFile(null);
      setPreviewUrl(null);
      setNoteInput('');
      setFeedback(`Saved transformation photo for ${photoDate}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Upload Transformation Picture with Date Picker */}
      <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="pb-3.5 border-b border-white/[0.06]">
          <h2 className="text-lg font-bold text-white">Transformation Progress Photos</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Select any date and upload your physique progress photo to track visual transformation over time
          </p>
        </div>

        <form onSubmit={handleUploadSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Photo Picker */}
            <div>
              <input
                ref={photoPickerRef}
                type="file"
                accept="image/*"
                tabIndex={-1}
                aria-hidden="true"
                onChange={handleFileChange}
                style={{ position: 'fixed', left: '-9999px', top: 0, width: '1px', height: '1px', opacity: 0 }}
              />
              <button
                type="button"
                onClick={() => photoPickerRef.current?.click()}
                className="w-full flex flex-col items-center justify-center gap-2 border border-dashed border-zinc-700 bg-[#18181E] rounded-2xl p-4 cursor-pointer hover:border-red-500 transition-colors min-h-[176px] overflow-hidden"
              >
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Transformation upload preview"
                    className="max-h-44 w-full object-contain rounded-xl"
                  />
                ) : (
                  <>
                    <div className="w-11 h-11 rounded-2xl bg-red-600/15 border border-red-500/30 flex items-center justify-center">
                      <Camera className="w-5 h-5 text-red-500" />
                    </div>
                    <span className="text-sm font-semibold text-white text-center">
                      Tap to Take or Choose Photo
                    </span>
                    <span className="text-[11px] text-zinc-400 text-center">
                      Saved privately to your Firebase account
                    </span>
                  </>
                )}
              </button>
            </div>

            {/* Date, Weight & Note Inputs */}
            <div className="flex flex-col justify-between gap-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="transformation-date"
                    className="block text-xs font-medium text-zinc-300 mb-1"
                  >
                    Photo Date *
                  </label>
                  <div className="relative">
                    <input
                      id="transformation-date"
                      type="date"
                      required
                      value={photoDate}
                      onChange={(e) => setPhotoDate(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 text-xs sm:text-sm font-mono tabular-nums bg-[#18181E] text-white border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
                    />
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="transformation-weight"
                    className="block text-xs font-medium text-zinc-300 mb-1"
                  >
                    Weight (kg)
                  </label>
                  <input
                    id="transformation-weight"
                    type="number"
                    step="0.1"
                    min="20"
                    max="350"
                    placeholder="75.0"
                    value={weightInput}
                    onChange={(e) => setWeightInput(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums bg-[#18181E] text-white border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="transformation-note"
                  className="block text-xs font-medium text-zinc-300 mb-1"
                >
                  Caption / Milestone (optional)
                </label>
                <input
                  id="transformation-note"
                  type="text"
                  maxLength={300}
                  placeholder="e.g., Week 4 cut · Morning fasted"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[#18181E] text-white placeholder:text-zinc-500 border border-white/10 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-600"
                />
              </div>

              <motion.button
                whileTap={{ scale: 0.97 }}
                type="submit"
                disabled={uploading}
                className="w-full min-h-[48px] px-4 py-3 text-sm font-semibold bg-red-600 text-white rounded-2xl hover:bg-red-500 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
              >
                <ImagePlus className="w-4 h-4" />
                {uploading ? 'Uploading Photo...' : 'Save Transformation Photo'}
              </motion.button>
            </div>
          </div>

          {errorMsg && (
            <p className="text-xs text-red-300 bg-red-950/50 border border-red-500/30 rounded-2xl px-3.5 py-2.5">
              {errorMsg}
            </p>
          )}
          {feedback && (
            <p className="text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-500/30 rounded-2xl px-3.5 py-2.5">
              {feedback}
            </p>
          )}
        </form>
      </section>

      {/* Side-by-Side Before & After Comparison */}
      {beforePhoto && afterPhoto && sortedPhotos.length >= 2 && (
        <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.06]">
            <div className="flex items-center gap-2">
              <SplitSquareHorizontal className="w-4 h-4 text-red-500" />
              <h3 className="text-base font-bold text-white">Before vs. After</h3>
            </div>
            <span className="text-xs font-mono tabular-nums text-red-400">
              {Math.abs(diffDays(beforePhoto.date, afterPhoto.date))} days apart
              {beforePhoto.weightKg !== undefined && afterPhoto.weightKg !== undefined
                ? ` · ${(afterPhoto.weightKg - beforePhoto.weightKg) > 0 ? '+' : ''}${(
                    afterPhoto.weightKg - beforePhoto.weightKg
                  ).toFixed(1)} kg`
                : ''}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <select
                aria-label="Select before photo date"
                value={beforePhoto.id}
                onChange={(e) => setBeforeId(e.target.value)}
                className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
              >
                {sortedPhotos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.date} {p.weightKg ? `(${p.weightKg}kg)` : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setLightboxPhoto(beforePhoto)}
                className="block w-full aspect-[3/4] rounded-2xl overflow-hidden bg-[#18181E] border border-white/[0.08]"
              >
                <img
                  src={beforePhoto.photoUrl}
                  alt={`Before progress on ${beforePhoto.date}`}
                  className="w-full h-full object-cover"
                />
              </button>
              <p className="text-[11px] font-mono text-zinc-400 text-center">
                Before · {beforePhoto.date}
                {beforePhoto.weightKg ? ` · ${beforePhoto.weightKg} kg` : ''}
              </p>
            </div>

            <div className="space-y-2">
              <select
                aria-label="Select after photo date"
                value={afterPhoto.id}
                onChange={(e) => setAfterId(e.target.value)}
                className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-mono bg-[#18181E] text-white border border-white/10 rounded-xl"
              >
                {sortedPhotos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.date} {p.weightKg ? `(${p.weightKg}kg)` : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setLightboxPhoto(afterPhoto)}
                className="block w-full aspect-[3/4] rounded-2xl overflow-hidden bg-[#18181E] border border-red-500/40"
              >
                <img
                  src={afterPhoto.photoUrl}
                  alt={`After progress on ${afterPhoto.date}`}
                  className="w-full h-full object-cover"
                />
              </button>
              <p className="text-[11px] font-mono text-red-400 text-center">
                After · {afterPhoto.date}
                {afterPhoto.weightKg ? ` · ${afterPhoto.weightKg} kg` : ''}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Chronological Transformation Timeline */}
      <section className="bg-[#121216] border border-white/[0.08] rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-red-500" />
            <h3 className="text-base font-bold text-white">Timeline Gallery</h3>
          </div>
          <span className="text-xs font-mono tabular-nums text-zinc-400">
            {sortedPhotos.length} {sortedPhotos.length === 1 ? 'photo' : 'photos'}
          </span>
        </div>

        {sortedPhotos.length === 0 ? (
          <div className="py-10 text-center space-y-1.5">
            <p className="text-sm font-medium text-zinc-300">No transformation photos yet</p>
            <p className="text-xs text-zinc-500">
              Select a date above and upload your first Day 1 progress photo.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[...sortedPhotos].reverse().map((photo) => (
              <div
                key={photo.id}
                className="bg-[#18181E] border border-white/[0.08] rounded-2xl overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(photo)}
                  className="relative aspect-[3/4] w-full overflow-hidden bg-zinc-950"
                >
                  <img
                    src={photo.photoUrl}
                    alt={`Transformation on ${photo.date}`}
                    className="w-full h-full object-cover"
                  />
                </button>
                <div className="p-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold font-mono tabular-nums text-white">
                      {photo.date}
                    </p>
                    {photo.weightKg !== undefined && (
                      <p className="text-[11px] font-mono tabular-nums text-red-400">
                        {photo.weightKg.toFixed(1)} kg
                      </p>
                    )}
                    {photo.note && (
                      <p className="text-[11px] text-zinc-400 truncate mt-0.5">{photo.note}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDeletePhoto(photo)}
                    aria-label={`Delete transformation photo from ${photo.date}`}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center text-zinc-500 hover:text-red-400 rounded-xl shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Lightbox Fullscreen Modal */}
      <AnimatePresence>
        {lightboxPhoto && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLightboxPhoto(null)}
            className="fixed inset-0 z-50 bg-black/92 backdrop-blur-md flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Transformation photo from ${lightboxPhoto.date}`}
          >
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-[#121216] border border-white/10 rounded-3xl overflow-hidden"
            >
              <div className="px-4 py-3 flex items-center justify-between border-b border-white/[0.08]">
                <div>
                  <p className="text-sm font-bold font-mono text-white">{lightboxPhoto.date}</p>
                  {lightboxPhoto.weightKg !== undefined && (
                    <p className="text-xs font-mono text-red-400">
                      {lightboxPhoto.weightKg.toFixed(1)} kg
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(null)}
                  aria-label="Close photo viewer"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center text-zinc-400 hover:text-white rounded-xl"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="bg-black flex items-center justify-center max-h-[68vh] overflow-hidden">
                <img
                  src={lightboxPhoto.photoUrl}
                  alt={`Full transformation on ${lightboxPhoto.date}`}
                  className="max-h-[68vh] w-full object-contain"
                />
              </div>
              {lightboxPhoto.note && (
                <p className="px-4 py-3 text-xs text-zinc-300">{lightboxPhoto.note}</p>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
