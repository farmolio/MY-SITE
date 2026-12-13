import React, { useEffect, useState } from "react";
import { Camera, Images, Plus, Trash2 } from "lucide-react";

export interface ProgressPhotoEntry {
  id: string;
  dateIso: string;
  dayNumber: number;
  imageDataUrl: string;
  note?: string;
}

const STORAGE_PHOTOS_KEY = "personal_hub_regime_photos_v1";

interface DailyProgressPhotosProps {
  todayIso: string;
  currentDayNumber: number;
  onTodayPhotoChange?: (hasPhotoToday: boolean) => void;
}

async function compressPhotoToDataUrl(
  file: File,
  maxWidth = 800,
  quality = 0.72,
  mirror = true,
): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxWidth / bitmap.width);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");

  if (mirror) {
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
  }

  ctx.drawImage(bitmap, 0, 0, width, height);
  return canvas.toDataURL("image/jpeg", quality);
}

export const DailyProgressPhotos: React.FC<DailyProgressPhotosProps> = ({
  todayIso,
  currentDayNumber,
  onTodayPhotoChange,
}) => {
  const [photos, setPhotos] = useState<ProgressPhotoEntry[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_PHOTOS_KEY) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  });
  const [note, setNote] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [compareMode, setCompareMode] = useState(false);
  const [leftId, setLeftId] = useState<string>("");
  const [rightId, setRightId] = useState<string>("");

  const hasTodayPhoto = photos.some((p) => p.dateIso === todayIso);

  useEffect(() => {
    onTodayPhotoChange?.(hasTodayPhoto);
  }, [hasTodayPhoto, onTodayPhotoChange]);

  useEffect(() => {
    if (photos.length > 0) {
      if (!leftId) setLeftId(photos[photos.length - 1].id);
      if (!rightId) setRightId(photos[0].id);
    }
  }, [photos, leftId, rightId]);

  const persistPhotos = (next: ProgressPhotoEntry[]) => {
    setPhotos(next);
    try {
      localStorage.setItem(STORAGE_PHOTOS_KEY, JSON.stringify(next));
      setErrorMsg("");
    } catch {
      setErrorMsg("Память браузера для фото заполнена — удали старые снимки.");
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsSaving(true);
    setErrorMsg("");
    try {
      const imageDataUrl = await compressPhotoToDataUrl(file);
      const entry: ProgressPhotoEntry = {
        id: `photo-${Date.now()}`,
        dateIso: todayIso,
        dayNumber: currentDayNumber,
        imageDataUrl,
        note: note.trim() || undefined,
      };

      const filtered = photos.filter((p) => p.dateIso !== todayIso);
      const next = [entry, ...filtered];
      persistPhotos(next);
      setNote("");
      setLeftId(entry.id);
      if (!rightId && next.length > 1) {
        setRightId(next[next.length - 1].id);
      }
    } catch {
      setErrorMsg("Не удалось обработать фото.");
    } finally {
      setIsSaving(false);
      e.target.value = "";
    }
  };

  const handleDeletePhoto = (id: string) => {
    const next = photos.filter((p) => p.id !== id);
    persistPhotos(next);
  };

  const leftPhoto = photos.find((p) => p.id === leftId) || photos[0];
  const rightPhoto =
    photos.find((p) => p.id === rightId) || photos[photos.length - 1];

  return (
    <div className="surface-card-violet rounded-2xl p-4 sm:p-5 flex flex-col justify-between space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-violet-300 flex items-center gap-1.5">
          <Camera className="w-3.5 h-3.5 text-violet-400" />
          Фото дня #{currentDayNumber}
        </span>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono text-zinc-400 tabular">
            {todayIso}
          </span>
          {photos.length >= 2 && (
            <button
              type="button"
              onClick={() => setCompareMode((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-zinc-900/90 px-2 py-1 text-[10px] font-semibold text-zinc-200 hover:border-violet-500/40 transition"
            >
              <Images className="w-3 h-3 text-violet-400" />
              {compareMode ? "Лента" : "Сравнить"}
            </button>
          )}
        </div>
      </div>

      <input
        type="text"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Заметка к кадру (сон, форма, тренировка)..."
        className="w-full rounded-xl bg-black/60 border border-white/10 px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500 transition"
      />

      <label className="min-h-[96px] rounded-xl border border-dashed border-violet-500/35 bg-black/40 hover:bg-violet-950/20 transition flex flex-col items-center justify-center p-3 text-center cursor-pointer group">
        <div className="w-8 h-8 rounded-lg bg-violet-600/20 border border-violet-500/30 flex items-center justify-center text-violet-300 group-hover:scale-105 transition mb-1.5">
          <Plus className="w-4 h-4" />
        </div>
        <p className="text-xs font-semibold text-zinc-200">
          {isSaving
            ? "Сжимаю кадр..."
            : hasTodayPhoto
              ? "Обновить фото отчёта"
              : "Загрузить фото отчёта"}
        </p>
        <p className="text-[10px] text-zinc-500 mt-0.5">
          {hasTodayPhoto ? "Зафиксировано за сегодня" : "Нужно для фиксации серии"}
        </p>
        <input
          type="file"
          accept="image/*"
          capture="user"
          disabled={isSaving}
          onChange={handleFileSelect}
          className="hidden"
        />
      </label>

      {errorMsg && <p className="text-[11px] text-red-400">{errorMsg}</p>}

      {compareMode && photos.length >= 2 ? (
        <div className="space-y-2 rounded-xl border border-white/10 bg-black/70 p-2.5">
          <div className="grid grid-cols-2 gap-2 text-[10px] font-mono">
            <select
              value={leftPhoto?.id || ""}
              onChange={(e) => setLeftId(e.target.value)}
              className="rounded-lg border border-white/10 bg-zinc-950 px-2 py-1 text-white"
            >
              {photos.map((p) => (
                <option key={p.id} value={p.id}>
                  День {p.dayNumber} · {p.dateIso}
                </option>
              ))}
            </select>
            <select
              value={rightPhoto?.id || ""}
              onChange={(e) => setRightId(e.target.value)}
              className="rounded-lg border border-white/10 bg-zinc-950 px-2 py-1 text-white"
            >
              {photos.map((p) => (
                <option key={p.id} value={p.id}>
                  День {p.dayNumber} · {p.dateIso}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {[leftPhoto, rightPhoto].map(
              (item, idx) =>
                item && (
                  <div key={`${item.id}-${idx}`} className="space-y-1">
                    <img
                      src={item.imageDataUrl}
                      alt={`День ${item.dayNumber}`}
                      className="w-full h-36 object-cover rounded-lg border border-white/10"
                    />
                    <p className="text-[10px] font-mono text-zinc-400 text-center tabular">
                      День {item.dayNumber} · {item.dateIso}
                    </p>
                  </div>
                ),
            )}
          </div>
        </div>
      ) : (
        photos.length > 0 && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {photos.slice(0, 7).map((p) => (
              <div
                key={p.id}
                className="relative w-24 shrink-0 rounded-xl border border-white/10 bg-black/70 overflow-hidden group"
              >
                <img
                  src={p.imageDataUrl}
                  alt={`День ${p.dayNumber}`}
                  className="w-full h-24 object-cover"
                />
                <button
                  type="button"
                  onClick={() => handleDeletePhoto(p.id)}
                  aria-label="Удалить фото дня"
                  className="absolute top-1 right-1 rounded-md bg-black/75 p-1 text-zinc-400 hover:text-red-400 transition"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
                <div className="p-1.5">
                  <p className="text-[10px] font-bold text-violet-300 tabular">
                    День {p.dayNumber}
                  </p>
                  <p className="text-[9px] font-mono text-zinc-500 truncate">
                    {p.dateIso}
                  </p>
                  {p.note && (
                    <p className="text-[9px] text-zinc-300 truncate">{p.note}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      )}
    </div>
  );
};