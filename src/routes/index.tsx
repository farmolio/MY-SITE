import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { DailyProgressPhotos } from "../shared/ui/DailyProgressPhotos";
import { API_URL, getStrapiAuthHeaders } from "../shared/lib/calendarSync";

export const Route = createFileRoute("/")({
  component: HomePage,
});

type Habit = {
  id: string | number;
  documentId?: string;
  title: string;
  completed: boolean;
  day: number;
  month: number;
  year: number;
  order?: number;
};

type DayClosure = {
  dateKey: string;
  closedAt: string;
  habitsCount: number;
  totalHabits: number;
  streakDays: number;
};

type StoredState = {
  habits: Habit[];
  lastActiveDateKey: string;
  closures: DayClosure[];
  streakDays: number;
  startDate: string;
  lastClosureResult?: {
    dateKey: string;
    message: string;
    isSuccess: boolean;
  };
};

type HabitDraft = {
  title: string;
  completed: boolean;
};

const STORAGE_KEY = "clean_regime_hub_v1";
const DEFAULT_START_DATE = "2026-12-12";

const DEFAULT_HABITS: HabitDraft[] = [
  { title: "Подъём до 07:00", completed: false },
  { title: "Тренировка / активность", completed: false },
  { title: "Чтение 30 минут", completed: false },
  { title: "Без вредных привычек", completed: false },
];

function getDateParts(date = new Date()) {
  const day = date.getDate();
  const month = date.getMonth() + 1;
  const year = date.getFullYear();
  const dateKey = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { day, month, year, dateKey };
}

function parseIsoDateLocal(isoDate: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(year, month - 1, day);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return null;
  }
  return dt;
}

function formatDateRu(isoDate: string): string {
  const dt = parseIsoDateLocal(isoDate);
  if (!dt) return isoDate;
  return dt.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function calculateStreakFromStart(startDate: string, now = new Date()): number {
  const start = parseIsoDateLocal(startDate);
  if (!start) return 1;
  const startUtc = Date.UTC(
    start.getFullYear(),
    start.getMonth(),
    start.getDate(),
  );
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.floor((todayUtc - startUtc) / (1000 * 60 * 60 * 24));
  return Math.max(1, diffDays + 1);
}

function getPreviousDateKey(dateKey: string): string {
  const dt = parseIsoDateLocal(dateKey) ?? new Date();
  dt.setDate(dt.getDate() - 1);
  return getDateParts(dt).dateKey;
}

function createInitialState(now = new Date()): StoredState {
  const { day, month, year, dateKey } = getDateParts(now);
  return {
    habits: DEFAULT_HABITS.map((h, idx) => ({
      id: `local-${dateKey}-${idx}`,
      title: h.title,
      completed: h.completed,
      day,
      month,
      year,
      order: idx,
    })),
    lastActiveDateKey: dateKey,
    closures: [],
    streakDays: calculateStreakFromStart(DEFAULT_START_DATE, now),
    startDate: DEFAULT_START_DATE,
  };
}

function loadLocalState(): StoredState {
  const fallback = createInitialState();
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredState>;
    const startDate =
      typeof parsed.startDate === "string" && parseIsoDateLocal(parsed.startDate)
        ? parsed.startDate
        : DEFAULT_START_DATE;
    const habits = Array.isArray(parsed.habits)
      ? parsed.habits
      : fallback.habits;
    const closures = Array.isArray(parsed.closures) ? parsed.closures : [];
    const lastActiveDateKey =
      typeof parsed.lastActiveDateKey === "string"
        ? parsed.lastActiveDateKey
        : fallback.lastActiveDateKey;
    const streakDays =
      typeof parsed.streakDays === "number" && parsed.streakDays >= 1
        ? parsed.streakDays
        : calculateStreakFromStart(startDate);

    return {
      habits,
      lastActiveDateKey,
      closures,
      streakDays,
      startDate,
      lastClosureResult: parsed.lastClosureResult,
    };
  } catch {
    return fallback;
  }
}

function saveLocalState(state: StoredState) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

function normalizeStrapiHabit(item: any, fallbackDate = getDateParts()): Habit {
  const attrs = item?.attributes ?? item ?? {};
  const day = Number(attrs.day) || fallbackDate.day;
  const month = Number(attrs.month) || fallbackDate.month;
  const year = Number(attrs.year) || fallbackDate.year;

  return {
    id: item?.id ?? attrs.id ?? `${day}-${month}-${year}-${Math.random()}`,
    documentId: item?.documentId ?? attrs.documentId,
    title: String(attrs.title ?? attrs.Title ?? attrs.name ?? "Задача"),
    completed: Boolean(attrs.completed),
    day,
    month,
    year,
    order: typeof attrs.order === "number" ? attrs.order : 0,
  };
}

function rolloverHabitsForToday(
  currentHabits: Habit[],
  now = new Date(),
): Habit[] {
  const today = getDateParts(now);
  const todayHabits = currentHabits.filter(
    (h) => h.day === today.day && h.month === today.month && h.year === today.year,
  );
  if (todayHabits.length > 0) {
    return currentHabits;
  }

  const latestDate = currentHabits.reduce<{
    day: number;
    month: number;
    year: number;
    ts: number;
  } | null>((acc, h) => {
    const dt = new Date(h.year, h.month - 1, h.day);
    const ts = dt.getTime();
    if (Number.isNaN(ts)) return acc;
    if (!acc || ts > acc.ts) {
      return { day: h.day, month: h.month, year: h.year, ts };
    }
    return acc;
  }, null);

  const sourceHabits = latestDate
    ? currentHabits.filter(
        (h) =>
          h.day === latestDate.day &&
          h.month === latestDate.month &&
          h.year === latestDate.year,
      )
    : [];

  const templates: HabitDraft[] =
    sourceHabits.length > 0
      ? sourceHabits.map((h) => ({ title: h.title, completed: false }))
      : DEFAULT_HABITS;

  const freshTodayHabits: Habit[] = templates.map((tpl, idx) => ({
    id: `local-${today.dateKey}-${idx}-${Date.now()}`,
    title: tpl.title,
    completed: false,
    day: today.day,
    month: today.month,
    year: today.year,
    order: idx,
  }));

  return [...currentHabits, ...freshTodayHabits];
}

function formatErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  if (typeof err === "string" && err.trim()) {
    return err.trim();
  }
  return fallback;
}

async function readErrorDetail(res: Response): Promise<string> {
  const statusPrefix = `HTTP ${res.status}`;
  try {
    const text = await res.text();
    if (!text) return statusPrefix;
    try {
      const json = JSON.parse(text);
      const msg =
        json?.error?.message ||
        json?.message ||
        (typeof json?.error === "string" ? json.error : "");
      return msg ? `${statusPrefix}: ${msg}` : statusPrefix;
    } catch {
      return `${statusPrefix}: ${text.slice(0, 140)}`;
    }
  } catch {
    return statusPrefix;
  }
}

function HomePage() {
  const [state, setState] = useState<StoredState>(() => {
    const loaded = loadLocalState();
    const rolled = rolloverHabitsForToday(loaded.habits);
    const todayParts = getDateParts();
    const computedStreak = Math.max(
      loaded.streakDays,
      calculateStreakFromStart(loaded.startDate),
    );
    return {
      ...loaded,
      habits: rolled,
      lastActiveDateKey: todayParts.dateKey,
      streakDays: computedStreak,
    };
  });

  const [newHabitTitle, setNewHabitTitle] = useState("");
  const [isEditingStartDate, setIsEditingStartDate] = useState(false);
  const [startDateInput, setStartDateInput] = useState(state.startDate);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isClosingDay, setIsClosingDay] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [hasTodayPhoto, setHasTodayPhoto] = useState(false);

  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    saveLocalState(state);
  }, [state]);

  useEffect(() => {
    const syncDayAndRemote = async () => {
      setIsSyncing(true);
      const now = new Date();
      const today = getDateParts(now);

      setState((prev) => {
        const rolled = rolloverHabitsForToday(prev.habits, now);
        const streak = Math.max(
          prev.streakDays,
          calculateStreakFromStart(prev.startDate, now),
        );
        return {
          ...prev,
          habits: rolled,
          lastActiveDateKey: today.dateKey,
          streakDays: streak,
        };
      });

      try {
        const query = `${API_URL}/api/daily-tasks?filters[day][$eq]=${today.day}&filters[month][$eq]=${today.month}&filters[year][$eq]=${today.year}&sort[0]=id:asc&pagination[pageSize]=100`;
        const res = await fetch(query, {
          headers: getStrapiAuthHeaders(false),
        });
        if (!res.ok) {
          const detail = await readErrorDetail(res);
          setStatusNote(
            `Сервер задач вернул ${detail} — используются локальные данные`,
          );
          return;
        }
        const json = await res.json();
        const remoteList: Habit[] = Array.isArray(json?.data)
          ? json.data.map((item: any) => normalizeStrapiHabit(item, today))
          : [];

        const currentLocalToday: Habit[] = stateRef.current.habits.filter(
          (h) =>
            h.day === today.day &&
            h.month === today.month &&
            h.year === today.year,
        );

        let mergedToday: Habit[];
        if (remoteList.length > 0) {
          const localOnly: Habit[] = currentLocalToday.filter(
            (l) =>
              !remoteList.some(
                (r) =>
                  (r.documentId && l.documentId && r.documentId === l.documentId) ||
                  String(r.id) === String(l.id) ||
                  r.title.trim().toLowerCase() === l.title.trim().toLowerCase(),
              ),
          );

          mergedToday = [
            ...remoteList.map((r: Habit, idx: number) => ({
              ...r,
              order: r.order ?? idx,
            })),
            ...localOnly.map((l: Habit, idx: number) => ({
              ...l,
              order: remoteList.length + idx,
            })),
          ];
        } else if (currentLocalToday.length > 0) {
          mergedToday = currentLocalToday;
        } else {
          mergedToday = DEFAULT_HABITS.map((tpl, idx) => ({
            id: `local-${today.dateKey}-${idx}`,
            title: tpl.title,
            completed: tpl.completed,
            day: today.day,
            month: today.month,
            year: today.year,
            order: idx,
          }));
        }

        const otherDays = stateRef.current.habits.filter(
          (h) =>
            !(
              h.day === today.day &&
              h.month === today.month &&
              h.year === today.year
            ),
        );

        const nextHabits = [...otherDays, ...mergedToday];
        setState((prev) => ({
          ...prev,
          habits: nextHabits,
          lastActiveDateKey: today.dateKey,
        }));

        const unsyncedToday = mergedToday.filter(
          (item) => !item.documentId && String(item.id).startsWith("local-"),
        );

        for (const item of unsyncedToday) {
          try {
            const postRes = await fetch(`${API_URL}/api/daily-tasks`, {
              method: "POST",
              headers: getStrapiAuthHeaders(true),
              body: JSON.stringify({
                data: {
                  title: item.title,
                  day: item.day,
                  month: item.month,
                  year: item.year,
                  completed: item.completed,
                },
              }),
            });
            const postBody = await postRes.json().catch(() => null);
            if (postRes.ok && postBody?.data) {
              const created = postBody.data;
              const attrs = created.attributes ?? created;
              setState((prev) => ({
                ...prev,
                habits: prev.habits.map((h) =>
                  h.id === item.id
                    ? {
                        ...h,
                        id: created.id ?? h.id,
                        documentId: created.documentId ?? attrs.documentId,
                      }
                    : h,
                ),
              }));
            }
          } catch {
            // оставляем локально до следующей синхронизации
          }
        }

        setStatusNote(null);
      } catch (err) {
        setStatusNote(
          `Нет связи с сервером задач (${formatErrorMessage(err, "ошибка сети")}) — работаем офлайн`,
        );
      } finally {
        setIsSyncing(false);
      }
    };

    syncDayAndRemote();

    const interval = window.setInterval(() => {
      const now = new Date();
      const { dateKey } = getDateParts(now);
      if (stateRef.current.lastActiveDateKey !== dateKey) {
        setState((prev) => {
          const rolled = rolloverHabitsForToday(prev.habits, now);
          const streak = Math.max(
            prev.streakDays + 1,
            calculateStreakFromStart(prev.startDate, now),
          );
          return {
            ...prev,
            habits: rolled,
            lastActiveDateKey: dateKey,
            streakDays: streak,
          };
        });
      }
    }, 60_000);

    return () => window.clearInterval(interval);
  }, []);

  const todayParts = getDateParts();

  const todayHabits = useMemo(() => {
    return state.habits
      .filter(
        (h) =>
          h.day === todayParts.day &&
          h.month === todayParts.month &&
          h.year === todayParts.year,
      )
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [state.habits, todayParts.day, todayParts.month, todayParts.year]);

  const completedCount = useMemo(
    () => todayHabits.filter((h) => h.completed).length,
    [todayHabits],
  );

  const isTodayClosed = useMemo(
    () => state.closures.some((c) => c.dateKey === todayParts.dateKey),
    [state.closures, todayParts.dateKey],
  );

  const handleToggleHabit = async (habit: Habit) => {
    const nextCompleted = !habit.completed;

    setState((prev) => ({
      ...prev,
      habits: prev.habits.map((h) =>
        h.id === habit.id ? { ...h, completed: nextCompleted } : h,
      ),
    }));

    const targetId = habit.documentId || habit.id;
    if (!targetId || String(targetId).startsWith("local-")) {
      return;
    }

    try {
      const res = await fetch(`${API_URL}/api/daily-tasks/${targetId}`, {
        method: "PUT",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify({
          data: { completed: nextCompleted },
        }),
      });
      if (!res.ok) {
        const detail = await readErrorDetail(res);
        setStatusNote(
          `Отметка сохранена локально, но сервер вернул ${detail}`,
        );
      } else {
        setStatusNote(null);
      }
    } catch (err) {
      setStatusNote(
        `Отметка сохранена локально (${formatErrorMessage(err, "нет сети")})`,
      );
    }
  };

  const handleAddHabit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newHabitTitle.trim();
    if (!trimmed) return;

    const tempId = `local-${todayParts.dateKey}-${Date.now()}`;
    const optimisticHabit: Habit = {
      id: tempId,
      title: trimmed,
      completed: false,
      day: todayParts.day,
      month: todayParts.month,
      year: todayParts.year,
      order: todayHabits.length,
    };

    setNewHabitTitle("");
    setState((prev) => ({
      ...prev,
      habits: [...prev.habits, optimisticHabit],
    }));

    try {
      const res = await fetch(`${API_URL}/api/daily-tasks`, {
        method: "POST",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify({
          data: {
            title: trimmed,
            day: todayParts.day,
            month: todayParts.month,
            year: todayParts.year,
            completed: false,
          },
        }),
      });
      if (!res.ok) {
        const detail = await readErrorDetail(res);
        setStatusNote(
          `Задача добавлена локально, но сервер вернул ${detail}`,
        );
        return;
      }
      const body = await res.json();
      const created = body?.data;
      if (created) {
        const attrs = created.attributes ?? created;
        setState((prev) => ({
          ...prev,
          habits: prev.habits.map((h) =>
            h.id === tempId
              ? {
                  ...h,
                  id: created.id ?? h.id,
                  documentId: created.documentId ?? attrs.documentId,
                }
              : h,
          ),
        }));
      }
      setStatusNote(null);
    } catch (err) {
      setStatusNote(
        `Задача добавлена локально (${formatErrorMessage(err, "нет сети")})`,
      );
    }
  };

  const handleDeleteHabit = async (habit: Habit) => {
    const previousHabits = stateRef.current.habits;

    setState((prev) => ({
      ...prev,
      habits: prev.habits.filter((h) => h.id !== habit.id),
    }));

    const targetId = habit.documentId || habit.id;
    if (!targetId || String(targetId).startsWith("local-")) {
      return;
    }

    try {
      const res = await fetch(`${API_URL}/api/daily-tasks/${targetId}`, {
        method: "DELETE",
        headers: getStrapiAuthHeaders(false),
      });
      if (!res.ok && res.status !== 404) {
        const detail = await readErrorDetail(res);
        setState((prev) => ({
          ...prev,
          habits: previousHabits,
        }));
        setStatusNote(
          `Не удалось удалить задачу на сервере (${detail})`,
        );
      } else {
        setStatusNote(null);
      }
    } catch (err) {
      setState((prev) => ({
        ...prev,
        habits: previousHabits,
      }));
      setStatusNote(
        `Ошибка удаления задачи (${formatErrorMessage(err, "нет сети")})`,
      );
    }
  };

  const handleSaveStartDate = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseIsoDateLocal(startDateInput);
    if (!parsed) {
      setStatusNote("Введите дату в формате ГГГГ-ММ-ДД");
      return;
    }
    const nextStreak = calculateStreakFromStart(startDateInput);
    setState((prev) => ({
      ...prev,
      startDate: startDateInput,
      streakDays: nextStreak,
    }));
    setIsEditingStartDate(false);
    setStatusNote(null);
  };

  const handleCloseDay = async () => {
    if (isClosingDay) return;
    setIsClosingDay(true);

    const now = new Date();
    const { dateKey } = getDateParts(now);
    const doneNow = todayHabits.filter((h) => h.completed).length;
    const totalNow = todayHabits.length;

    const hadYesterdayClosure = state.closures.some(
      (c) => c.dateKey === getPreviousDateKey(dateKey),
    );
    const alreadyClosedToday = state.closures.some(
      (c) => c.dateKey === dateKey,
    );

    let nextStreak = state.streakDays;
    if (!alreadyClosedToday) {
      nextStreak = hadYesterdayClosure
        ? Math.max(state.streakDays + 1, calculateStreakFromStart(state.startDate, now))
        : Math.max(1, calculateStreakFromStart(state.startDate, now));
    }

    const closureEntry: DayClosure = {
      dateKey,
      closedAt: now.toISOString(),
      habitsCount: doneNow,
      totalHabits: totalNow,
      streakDays: nextStreak,
    };

    const nextClosures = [
      ...state.closures.filter((c) => c.dateKey !== dateKey),
      closureEntry,
    ];

    const resultMessage = `День ${dateKey} закрыт: выполнено ${doneNow} из ${totalNow} задач. Серия: ${nextStreak} дн.`;

    setState((prev) => ({
      ...prev,
      closures: nextClosures,
      streakDays: nextStreak,
      lastClosureResult: {
        dateKey,
        message: resultMessage,
        isSuccess: true,
      },
    }));

    try {
      await fetch(`${API_URL}/api/day-closures`, {
        method: "POST",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify({
          data: {
            dateKey,
            closedAt: closureEntry.closedAt,
            habitsCount: doneNow,
            totalHabits: totalNow,
            streakDays: nextStreak,
          },
        }),
      });
    } catch {
      // локальное закрытие дня уже сохранено
    } finally {
      setIsClosingDay(false);
    }
  };

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
        <header className="flex flex-col gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
              Чистый режим · Хаб дня
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Главная страница
            </h1>
            <p className="mt-1 text-sm text-zinc-400">
              {formatDateRu(todayParts.dateKey)} · Выполнено {completedCount} из{" "}
              {todayHabits.length}
              {isSyncing ? " · синхронизация..." : ""}
            </p>
            {statusNote && (
              <p className="mt-2 text-xs text-amber-300/90">{statusNote}</p>
            )}
          </div>

          <div className="flex flex-col items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/30 px-4 py-3 sm:items-end">
            <span className="text-xs uppercase tracking-wider text-emerald-300/80">
              Серия чистого режима
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-extrabold text-emerald-400">
                {state.streakDays}
              </span>
              <span className="text-sm text-emerald-200/80">дн.</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setStartDateInput(state.startDate);
                setIsEditingStartDate((v) => !v);
              }}
              className="text-xs text-zinc-400 underline decoration-zinc-600 underline-offset-4 hover:text-zinc-200"
            >
              Старт: {state.startDate}
            </button>
          </div>
        </header>

        {isEditingStartDate && (
          <form
            onSubmit={handleSaveStartDate}
            className="flex flex-wrap items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900 p-4"
          >
            <label className="text-sm text-zinc-300" htmlFor="start-date-input">
              Дата начала режима:
            </label>
            <input
              id="start-date-input"
              type="date"
              value={startDateInput}
              onChange={(e) => setStartDateInput(e.target.value)}
              className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-emerald-500 px-4 py-1.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              Сохранить дату
            </button>
            <button
              type="button"
              onClick={() => setIsEditingStartDate(false)}
              className="rounded-lg border border-zinc-700 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800"
            >
              Отмена
            </button>
          </form>
        )}

        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-white">
                Ежедневные задачи
              </h2>
              <p className="text-xs text-zinc-400">
                Отмечайте выполненные пункты в течение дня и закрывайте итог
                вечером
              </p>
            </div>

            <button
              type="button"
              onClick={handleCloseDay}
              disabled={isClosingDay}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                isTodayClosed
                  ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                  : "bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
              } disabled:opacity-50`}
            >
              {isClosingDay
                ? "Закрытие..."
                : isTodayClosed
                  ? "День закрыт (обновить итог)"
                  : "Закрыть день"}
            </button>
          </div>

          {state.lastClosureResult && (
            <div
              className={`rounded-xl border px-4 py-3 text-sm ${
                state.lastClosureResult.isSuccess
                  ? "border-emerald-500/30 bg-emerald-950/30 text-emerald-200"
                  : "border-amber-500/30 bg-amber-950/30 text-amber-200"
              }`}
            >
              {state.lastClosureResult.message}
            </div>
          )}

          <form onSubmit={handleAddHabit} className="flex gap-2">
            <input
              type="text"
              value={newHabitTitle}
              onChange={(e) => setNewHabitTitle(e.target.value)}
              placeholder="Новая задача на сегодня..."
              className="flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-400 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-xl bg-zinc-100 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-white"
            >
              Добавить
            </button>
          </form>

          <ul className="space-y-2.5">
            {todayHabits.map((habit) => (
              <li
                key={habit.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/70 px-4 py-3"
              >
                <button
                  type="button"
                  onClick={() => handleToggleHabit(habit)}
                  className="flex flex-1 items-center gap-3 text-left"
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-xs font-bold transition ${
                      habit.completed
                        ? "border-emerald-400 bg-emerald-400 text-zinc-950"
                        : "border-zinc-600 bg-transparent text-transparent"
                    }`}
                  >
                    ✓
                  </span>
                  <span
                    className={`text-sm ${
                      habit.completed
                        ? "text-zinc-400 line-through"
                        : "text-zinc-100"
                    }`}
                  >
                    {habit.title}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleDeleteHabit(habit)}
                  aria-label={`Удалить ${habit.title}`}
                  className="rounded-lg px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
                >
                  Удалить
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold text-white">
                Фото прогресса
              </h2>
              <p className="text-xs text-zinc-400">
                Ежедневная фиксация формы и сравнение «До / После»
                {hasTodayPhoto ? " · фото за сегодня добавлено" : ""}
              </p>
            </div>
          </div>

          <DailyProgressPhotos
            todayIso={todayParts.dateKey}
            currentDayNumber={state.streakDays}
            onTodayPhotoChange={setHasTodayPhoto}
          />
        </section>
      </div>
    </main>
  );
}