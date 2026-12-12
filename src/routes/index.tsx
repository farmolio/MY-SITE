import { createFileRoute, Link } from "@tanstack/react-router";
import { Header } from "../shared/ui/header";
import { DailyProgressPhotos } from "../shared/ui/DailyProgressPhotos";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Flame,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  API_URL,
  createOrUpdateCalendarEvent,
  deleteCalendarEventById,
  fetchHomeworkCollection,
  getStrapiAuthHeaders,
  getTodayIso,
  isUserAuthenticated,
  toIsoDate,
  toggleCalendarEventCompleted,
} from "../shared/lib/calendarSync";

export const Route = createFileRoute("/")({
  component: IndexPage,
});

interface TaskItem {
  id: string | number;
  documentId?: string;
  calendarId?: string;
  name: string;
  description: string;
  day: number;
  month: number;
  year: number;
  time: string;
  completed: boolean;
}

interface DailyTaskItem {
  id: string | number;
  documentId?: string;
  calendarId?: string;
  title: string;
  day: number;
  month: number;
  year: number;
  completed: boolean;
}

interface HomeworkItem {
  id: string | number;
  documentId?: string;
  calendarId?: string;
  subject: string;
  task: string;
  date: string;
  completed: boolean;
}

const STORAGE_TASKS_KEY = "personal_hub_tasks_v4";
const STORAGE_DAILY_KEY = "personal_hub_daily_tasks_v1";
const STORAGE_HOMEWORK_KEY = "personal_hub_homework_v2";
const STORAGE_STREAK_KEY = "personal_hub_clean_food_start_v1";
const STORAGE_RELAPSES_KEY = "personal_hub_relapses_v1";
const STORAGE_CLOSED_DAYS_KEY = "personal_hub_closed_days_v1";

function parseIsoParts(
  iso: string,
  fallback: { year: number; month: number; day: number },
) {
  const parts = iso.split("-").map(Number);
  if (parts.length === 3 && !parts.some(Number.isNaN)) {
    return { year: parts[0], month: parts[1], day: parts[2] };
  }
  return fallback;
}

function formatTaskDate(day: number, month: number, year: number): string {
  if (!day || !month || !year) return "";
  return `${String(day).padStart(2, "0")}.${String(month).padStart(2, "0")}.${year}`;
}

function normalizeStartIso(raw: string | null): string {
  if (!raw) return getTodayIso();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return getTodayIso();
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, "0");
  const d = String(parsed.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function pluralDayWord(days: number): string {
  const mod100 = days % 100;
  if (mod100 >= 11 && mod100 <= 14) return "дней";
  const mod10 = days % 10;
  if (mod10 === 1) return "день";
  if (mod10 >= 2 && mod10 <= 4) return "дня";
  return "дней";
}

function IndexPage() {
  const authed = isUserAuthenticated();
  const [todayIso, setTodayIso] = useState(() => getTodayIso());

  const today = useMemo(() => {
    const [y, m, d] = todayIso.split("-").map(Number);
    return { year: y, month: m, day: d };
  }, [todayIso]);

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [taskName, setTaskName] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskDateIso, setTaskDateIso] = useState(() => getTodayIso());
  const [taskTime, setTaskTime] = useState("12:00");
  const [isAddingTask, setIsAddingTask] = useState(false);

  const [dailyTasks, setDailyTasks] = useState<DailyTaskItem[]>([]);
  const [dailyTitle, setDailyTitle] = useState("");
  const [isAddingDaily, setIsAddingDaily] = useState(false);

  const [homeworks, setHomeworks] = useState<HomeworkItem[]>([]);
  const [hwEndpoint, setHwEndpoint] = useState<
    "school-homeworks" | "school-grades"
  >("school-grades");

  const [searchQuery] = useState("");
  const [statusNote, setStatusNote] = useState(
    "Проверка подключения к Strapi...",
  );

  const [streakStartIso, setStreakStartIso] = useState(() =>
    normalizeStartIso(localStorage.getItem(STORAGE_STREAK_KEY)),
  );
  const [hasTodayPhoto, setHasTodayPhoto] = useState(false);
  const [closedDays, setClosedDays] = useState<string[]>(() => {
    try {
      const parsed = JSON.parse(
        localStorage.getItem(STORAGE_CLOSED_DAYS_KEY) || "[]",
      );
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [relapseReason, setRelapseReason] = useState("");
  const [relapses, setRelapses] = useState<
    Array<{ date: string; reason: string }>
  >(() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_RELAPSES_KEY) || "[]");
    } catch {
      return [];
    }
  });

  const isTodayClosed = closedDays.includes(todayIso);

  const { displayDays, isPendingStreak } = useMemo(() => {
    const [sy, sm, sd] = streakStartIso.split("-").map(Number);
    const [ty, tm, td] = todayIso.split("-").map(Number);
    const startUtc = Date.UTC(sy, sm - 1, sd);
    const todayUtc = Date.UTC(ty, tm - 1, td);
    const diff = Math.floor((todayUtc - startUtc) / 86400000);
    const calendarDay = Math.max(1, diff + 1);

    if (isTodayClosed) {
      return { displayDays: calendarDay, isPendingStreak: false };
    }
    return {
      displayDays: Math.max(0, calendarDay - 1),
      isPendingStreak: true,
    };
  }, [streakStartIso, todayIso, isTodayClosed]);

  const saveLocalTasks = (items: TaskItem[]) =>
    localStorage.setItem(STORAGE_TASKS_KEY, JSON.stringify(items));
  const saveLocalDaily = (items: DailyTaskItem[]) =>
    localStorage.setItem(STORAGE_DAILY_KEY, JSON.stringify(items));
  const saveLocalHw = (items: HomeworkItem[]) =>
    localStorage.setItem(STORAGE_HOMEWORK_KEY, JSON.stringify(items));

  const rolloverDaily = useCallback(
    (items: DailyTaskItem[], activeIso = todayIso): DailyTaskItem[] => {
      const [ay, am, ad] = activeIso.split("-").map(Number);
      const result = [...items];
      const templates = new Map<string, DailyTaskItem>();
      for (const item of result) {
        const iso = toIsoDate(item.day, item.month, item.year);
        if (iso < activeIso && !templates.has(item.title)) {
          templates.set(item.title, item);
        }
      }
      for (const tpl of templates.values()) {
        const hasToday = result.some(
          (i) =>
            i.title === tpl.title &&
            i.day === ad &&
            i.month === am &&
            i.year === ay,
        );
        if (!hasToday) {
          result.unshift({
            id: `daily-local-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            title: tpl.title,
            day: ad,
            month: am,
            year: ay,
            completed: false,
          });
        }
      }
      return result;
    },
    [todayIso],
  );

  const loadAllData = useCallback(async () => {
    const freshIso = getTodayIso();
    setTodayIso((prev) => (prev === freshIso ? prev : freshIso));
    const [fy, fm, fd] = freshIso.split("-").map(Number);

    let localTasks: TaskItem[] = [];
    let localDaily: DailyTaskItem[] = [];
    let localHw: HomeworkItem[] = [];

    try {
      localTasks = JSON.parse(localStorage.getItem(STORAGE_TASKS_KEY) || "[]");
    } catch {}
    try {
      localDaily = JSON.parse(localStorage.getItem(STORAGE_DAILY_KEY) || "[]");
    } catch {}
    try {
      localHw = JSON.parse(localStorage.getItem(STORAGE_HOMEWORK_KEY) || "[]");
    } catch {}

    if (localTasks.length) setTasks(localTasks);
    if (localHw.length) setHomeworks(localHw);

    const rolled = rolloverDaily(localDaily, freshIso);
    if (rolled.length) {
      setDailyTasks(rolled);
      saveLocalDaily(rolled);
    }

    try {
      const headers = getStrapiAuthHeaders(true);
      const [hwResult, tasksRes, dailyRes, closuresRes] = await Promise.all([
        fetchHomeworkCollection("pagination[pageSize]=100"),
        fetch(`${API_URL}/api/tasks?pagination[pageSize]=100`, {
          headers,
          cache: "no-store",
        }),
        fetch(`${API_URL}/api/daily-tasks?pagination[pageSize]=100`, {
          headers,
          cache: "no-store",
        }),
        fetch(
          `${API_URL}/api/day-closures?sort[0]=createdAt:desc&pagination[limit]=10`,
          {
            headers,
            cache: "no-store",
          },
        ).catch(() => null),
      ]);

      setHwEndpoint(hwResult.endpoint);
      let ok = false;

      if (closuresRes?.ok) {
        const cJson = await closuresRes.json().catch(() => null);
        if (Array.isArray(cJson?.data) && cJson.data.length > 0) {
          const latestAttrs = cJson.data[0]?.attributes ?? cJson.data[0] ?? {};
          const remoteStart = normalizeStartIso(
            latestAttrs.startDate || latestAttrs.streakStartIso || null,
          );
          if (remoteStart) {
            setStreakStartIso(remoteStart);
            localStorage.setItem(STORAGE_STREAK_KEY, remoteStart);
          }

          const remoteClosed = cJson.data
            .map((item: any) => {
              const a = item?.attributes ?? item ?? {};
              if (a.resetToday) return null;
              return String(a.dateKey || "").slice(0, 10);
            })
            .filter(Boolean);

          if (remoteClosed.includes(freshIso)) {
            setClosedDays((prev) => {
              const next = Array.from(new Set([freshIso, ...prev]));
              localStorage.setItem(
                STORAGE_CLOSED_DAYS_KEY,
                JSON.stringify(next),
              );
              return next;
            });
          } else if (
            latestAttrs.resetToday &&
            String(latestAttrs.dateKey || "").slice(0, 10) === freshIso
          ) {
            setClosedDays((prev) => {
              const next = prev.filter((d) => d !== freshIso);
              localStorage.setItem(
                STORAGE_CLOSED_DAYS_KEY,
                JSON.stringify(next),
              );
              return next;
            });
          }
        }
      }

      if (hwResult.res?.ok) {
        const json = await hwResult.res.json();
        if (Array.isArray(json?.data)) {
          const mapped = json.data.map((item: any) => {
            const a = item.attributes ?? item;
            const match = localHw.find(
              (h) =>
                (item.documentId && h.documentId === item.documentId) ||
                h.id === item.id,
            );
            return {
              id: item.id,
              documentId: item.documentId,
              calendarId: match?.calendarId,
              subject: a.subject ?? "Предмет",
              task: a.Task ?? a.task ?? "Задание",
              date: a.date ?? "",
              completed: Boolean(a.completed ?? match?.completed),
            };
          });
          setHomeworks(mapped);
          saveLocalHw(mapped);
          ok = true;
        }
      }

      if (tasksRes.ok) {
        const json = await tasksRes.json();
        if (Array.isArray(json?.data)) {
          const mapped = json.data.map((item: any) => {
            const a = item.attributes ?? item;
            const match = localTasks.find(
              (t) =>
                (item.documentId && t.documentId === item.documentId) ||
                t.id === item.id,
            );
            const rawTitle = a.Title ?? a.title ?? "";
            const rawCategory = a.category ?? "";
            return {
              id: item.id,
              documentId: item.documentId,
              calendarId: match?.calendarId,
              name: rawCategory || rawTitle || "Без названия",
              description: rawCategory ? rawTitle : "",
              day: Number(a.day ?? match?.day ?? fd),
              month: Number(a.month ?? match?.month ?? fm),
              year: Number(a.year ?? match?.year ?? fy),
              time: a.time || match?.time || "12:00",
              completed: Boolean(a.completed),
            };
          });
          if (mapped.length || !localTasks.length) {
            setTasks(mapped);
            saveLocalTasks(mapped);
          }
          ok = true;
        }
      }

      if (dailyRes.ok) {
        const json = await dailyRes.json();
        if (Array.isArray(json?.data)) {
          const mapped: DailyTaskItem[] = json.data.map((item: any) => {
            const a = item.attributes ?? item;
            const docId = item.documentId ?? a.documentId;
            const title = a.title ?? a.Title ?? "Без названия";
            const day = Number(a.day ?? fd);
            const month = Number(a.month ?? fm);
            const year = Number(a.year ?? fy);
            const match = rolled.find(
              (d) =>
                (docId && d.documentId === docId) ||
                String(d.id) === String(item.id) ||
                (d.title === title &&
                  d.day === day &&
                  d.month === month &&
                  d.year === year),
            );
            return {
              id: item.id,
              documentId: docId,
              calendarId: match?.calendarId,
              title,
              day,
              month,
              year,
              completed: Boolean(a.completed),
            };
          });

          const deduped = mapped.filter(
            (item: DailyTaskItem, idx: number, arr: DailyTaskItem[]) => {
              const key = item.documentId || String(item.id);
              return (
                arr.findIndex(
                  (o: DailyTaskItem) => (o.documentId || String(o.id)) === key,
                ) === idx
              );
            },
          );

          let final = rolloverDaily(
            deduped.length ? deduped : rolled,
            freshIso,
          );

          const unsynced = final.filter(
            (item) =>
              item.day === fd &&
              item.month === fm &&
              item.year === fy &&
              !item.documentId &&
              String(item.id).startsWith("daily-local-"),
          );

          for (const item of unsynced) {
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
                final = final.map((t) =>
                  t.id === item.id
                    ? {
                        ...t,
                        id: created.id ?? t.id,
                        documentId: created.documentId ?? attrs.documentId,
                      }
                    : t,
                );
              }
            } catch {}
          }

          setDailyTasks(final);
          saveLocalDaily(final);
          ok = true;
        }
      }

      setStatusNote(ok ? "Strapi подключён" : "Сохранение в браузере");
    } catch {
      setStatusNote("Strapi недоступен — сохранение в браузере");
    }
  }, [rolloverDaily]);

  useEffect(() => {
    if (!authed) return;
    loadAllData();

    const handleRefresh = () => {
      if (document.visibilityState === "visible") {
        loadAllData();
      }
    };

    window.addEventListener("focus", handleRefresh);
    document.addEventListener("visibilitychange", handleRefresh);
    return () => {
      window.removeEventListener("focus", handleRefresh);
      document.removeEventListener("visibilitychange", handleRefresh);
    };
  }, [authed, loadAllData]);

  const q = searchQuery.trim().toLowerCase();

  const filteredHw = useMemo(() => {
    const unique = homeworks.filter(
      (item, idx, arr) =>
        arr.findIndex((o) => String(o.id) === String(item.id)) === idx,
    );
    if (!q) return unique;
    return unique.filter(
      (hw) =>
        hw.subject.toLowerCase().includes(q) ||
        hw.task.toLowerCase().includes(q) ||
        hw.date.toLowerCase().includes(q),
    );
  }, [homeworks, q]);

  const filteredTasks = useMemo(() => {
    const unique = tasks.filter(
      (item, idx, arr) =>
        arr.findIndex((o) => String(o.id) === String(item.id)) === idx,
    );
    if (!q) return unique;
    return unique.filter(
      (t) =>
        (t.name || "").toLowerCase().includes(q) ||
        (t.description || "").toLowerCase().includes(q) ||
        formatTaskDate(t.day, t.month, t.year).includes(q) ||
        (t.time || "").toLowerCase().includes(q),
    );
  }, [tasks, q]);

  const todayDaily = useMemo(
    () =>
      dailyTasks.filter(
        (i) =>
          i.day === today.day &&
          i.month === today.month &&
          i.year === today.year,
      ),
    [dailyTasks, today],
  );

  const completedDailyCount = useMemo(
    () => todayDaily.filter((i) => i.completed).length,
    [todayDaily],
  );

  const isDayReadyToClose =
    hasTodayPhoto &&
    (todayDaily.length === 0 || completedDailyCount === todayDaily.length);

  if (!authed) {
    return (
      <div className="min-h-screen bg-black text-white pb-24 relative font-sans">
        <Header />
        <div className="max-w-md mx-auto px-4 pt-20 text-center space-y-4">
          <h1 className="text-xl font-black text-red-500">Доступ закрыт</h1>
          <p className="text-xs text-zinc-400">
            Войди в свой аккаунт, чтобы видеть расписание, задачи и домашку.
          </p>
          <Link
            to="/profile"
            className="inline-block rounded-xl bg-red-600 hover:bg-red-500 px-5 py-2.5 text-xs font-bold text-white transition"
          >
            Перейти в профиль
          </Link>
        </div>
      </div>
    );
  }

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = taskName.trim();
    const cleanDescription = taskDescription.trim();
    if ((!cleanName && !cleanDescription) || isAddingTask) return;
    setIsAddingTask(true);

    const finalName = cleanName || "Задача";
    const parsed = parseIsoParts(taskDateIso, today);
    const eventIso = toIsoDate(parsed.day, parsed.month, parsed.year);
    const chosenTime = taskTime || "12:00";

    const calendarTitle = cleanDescription
      ? `${finalName}: ${cleanDescription}`
      : finalName;

    const calendarId = await createOrUpdateCalendarEvent({
      title: calendarTitle,
      date: eventIso,
      time: chosenTime,
      category: finalName,
      completed: false,
    });

    const temp: TaskItem = {
      id: `task-local-${Date.now()}`,
      calendarId,
      name: finalName,
      description: cleanDescription,
      day: parsed.day,
      month: parsed.month,
      year: parsed.year,
      time: chosenTime,
      completed: false,
    };
    const next = [temp, ...tasks];
    setTasks(next);
    saveLocalTasks(next);
    setTaskName("");
    setTaskDescription("");

    try {
      const res = await fetch(`${API_URL}/api/tasks`, {
        method: "POST",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify({
          data: {
            category: temp.name,
            Title: temp.description,
            day: temp.day,
            month: temp.month,
            year: temp.year,
            time: temp.time,
            completed: false,
            repeatDaily: false,
          },
        }),
      });
      if (res.ok) {
        const created = await res.json();
        if (created?.data) {
          const updated = next.map((i) =>
            i.id === temp.id
              ? {
                  ...i,
                  id: created.data.id,
                  documentId: created.data.documentId,
                }
              : i,
          );
          setTasks(updated);
          saveLocalTasks(updated);
        }
      } else {
        const errJson = await res.json().catch(() => null);
        console.error("Ошибка сохранения Task в Strapi:", res.status, errJson);
      }
    } catch (err) {
      console.error("Сетевая ошибка сохранения Task:", err);
    } finally {
      setIsAddingTask(false);
    }
  };

  const handleToggleTask = async (task: TaskItem) => {
    const nextCompleted = !task.completed;
    const next = tasks.map((i) =>
      i.id === task.id ? { ...i, completed: nextCompleted } : i,
    );
    setTasks(next);
    saveLocalTasks(next);
    await toggleCalendarEventCompleted(task.calendarId, nextCompleted);

    const id = task.documentId ?? task.id;
    if (String(id).startsWith("task-local-") || String(id).startsWith("local-"))
      return;
    try {
      await fetch(`${API_URL}/api/tasks/${id}`, {
        method: "PUT",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify({ data: { completed: nextCompleted } }),
      });
    } catch {}
  };

  const handleDeleteTask = async (task: TaskItem) => {
    const next = tasks.filter((i) => i.id !== task.id);
    setTasks(next);
    saveLocalTasks(next);
    await deleteCalendarEventById(task.calendarId);

    const id = task.documentId ?? task.id;
    if (String(id).startsWith("task-local-") || String(id).startsWith("local-"))
      return;
    try {
      await fetch(`${API_URL}/api/tasks/${id}`, {
        method: "DELETE",
        headers: getStrapiAuthHeaders(true),
      });
    } catch {}
  };

  const handleAddDaily = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = dailyTitle.trim();
    if (!trimmed || isAddingDaily) return;
    setIsAddingDaily(true);

    const calendarId = await createOrUpdateCalendarEvent({
      title: trimmed,
      date: todayIso,
      time: "12:00",
      category: "Ежедневно",
      completed: false,
    });

    const temp: DailyTaskItem = {
      id: `daily-local-${Date.now()}`,
      calendarId,
      title: trimmed,
      day: today.day,
      month: today.month,
      year: today.year,
      completed: false,
    };
    const next = [temp, ...dailyTasks];
    setDailyTasks(next);
    saveLocalDaily(next);
    setDailyTitle("");

    try {
      const res = await fetch(`${API_URL}/api/daily-tasks`, {
        method: "POST",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify({
          data: {
            title: temp.title,
            day: temp.day,
            month: temp.month,
            year: temp.year,
            completed: false,
          },
        }),
      });
      if (res.ok) {
        const created = await res.json();
        if (created?.data) {
          const updated = next.map((i) =>
            i.id === temp.id
              ? {
                  ...i,
                  id: created.data.id,
                  documentId: created.data.documentId,
                }
              : i,
          );
          setDailyTasks(updated);
          saveLocalDaily(updated);
        }
      }
    } catch {
    } finally {
      setIsAddingDaily(false);
    }
  };

  const handleToggleDaily = async (item: DailyTaskItem) => {
    const nextCompleted = !item.completed;
    const next = dailyTasks.map((i) =>
      i.id === item.id ? { ...i, completed: nextCompleted } : i,
    );
    setDailyTasks(next);
    saveLocalDaily(next);
    await toggleCalendarEventCompleted(item.calendarId, nextCompleted);

    const id = item.documentId ?? item.id;
    if (
      String(id).startsWith("daily-local-") ||
      String(id).startsWith("local-")
    )
      return;
    try {
      await fetch(`${API_URL}/api/daily-tasks/${id}`, {
        method: "PUT",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify({ data: { completed: nextCompleted } }),
      });
    } catch {}
  };

  const handleDeleteDaily = async (item: DailyTaskItem) => {
    const next = dailyTasks.filter((i) => i.id !== item.id);
    setDailyTasks(next);
    saveLocalDaily(next);
    await deleteCalendarEventById(item.calendarId);

    const id = item.documentId ?? item.id;
    if (
      String(id).startsWith("daily-local-") ||
      String(id).startsWith("local-")
    )
      return;
    try {
      await fetch(`${API_URL}/api/daily-tasks/${id}`, {
        method: "DELETE",
        headers: getStrapiAuthHeaders(true),
      });
    } catch {}
  };

  const handleToggleHw = async (hw: HomeworkItem) => {
    const nextCompleted = !hw.completed;
    const next = homeworks.map((i) =>
      i.id === hw.id ? { ...i, completed: nextCompleted } : i,
    );
    setHomeworks(next);
    saveLocalHw(next);
    await toggleCalendarEventCompleted(hw.calendarId, nextCompleted);

    const id = hw.documentId ?? hw.id;
    if (String(id).startsWith("hw-local-") || String(id).startsWith("local-"))
      return;
    try {
      await fetch(`${API_URL}/api/${hwEndpoint}/${id}`, {
        method: "PUT",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify({ data: { completed: nextCompleted } }),
      });
    } catch {}
  };

  const handleDeleteHw = async (hw: HomeworkItem) => {
    const next = homeworks.filter((i) => i.id !== hw.id);
    setHomeworks(next);
    saveLocalHw(next);
    await deleteCalendarEventById(hw.calendarId);

    const id = hw.documentId ?? hw.id;
    if (String(id).startsWith("hw-local-") || String(id).startsWith("local-"))
      return;
    try {
      await fetch(`${API_URL}/api/${hwEndpoint}/${id}`, {
        method: "DELETE",
        headers: getStrapiAuthHeaders(true),
      });
    } catch {}
  };

  const handleRelapseReset = async () => {
    const reason = relapseReason.trim() || "Срыв режима";
    const entry = {
      date: new Date().toLocaleDateString("ru-RU"),
      reason,
    };
    const nextRelapses = [entry, ...relapses].slice(0, 5);
    setRelapses(nextRelapses);
    setStreakStartIso(todayIso);
    setClosedDays([]);
    setRelapseReason("");
    localStorage.setItem(STORAGE_STREAK_KEY, todayIso);
    localStorage.setItem(STORAGE_RELAPSES_KEY, JSON.stringify(nextRelapses));
    localStorage.setItem(STORAGE_CLOSED_DAYS_KEY, JSON.stringify([]));

    try {
      await fetch(`${API_URL}/api/day-closures`, {
        method: "POST",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify({
          data: {
            dateKey: todayIso,
            startDate: todayIso,
            streakStartIso: todayIso,
            closedAt: new Date().toISOString(),
            resetToday: true,
            reason,
            streakDays: 0,
          },
        }),
      });
    } catch {}
  };

  const handleCloseToday = async () => {
    if (!isDayReadyToClose || isTodayClosed) return;
    const nextClosed = [todayIso, ...closedDays];
    setClosedDays(nextClosed);
    localStorage.setItem(STORAGE_CLOSED_DAYS_KEY, JSON.stringify(nextClosed));

    try {
      await fetch(`${API_URL}/api/day-closures`, {
        method: "POST",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify({
          data: {
            dateKey: todayIso,
            startDate: streakStartIso,
            streakStartIso,
            closedAt: new Date().toISOString(),
            resetToday: false,
            habitsCount: completedDailyCount,
            totalHabits: todayDaily.length,
            streakDays: displayDays + 1,
          },
        }),
      });
    } catch {}
  };

  return (
    <>
      <style>{`
        @keyframes popCheck {
          0% { transform: scale(0.4); opacity: 0; }
          70% { transform: scale(1.2); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes streakPop {
          0% { transform: scale(0.85); }
          60% { transform: scale(1.06); }
          100% { transform: scale(1); }
        }
        .animate-check-pop { animation: popCheck 0.25s ease-out forwards; }
        .animate-streak-pop { animation: streakPop 0.35s cubic-bezier(0.2, 1.3, 0.4, 1); }
      `}</style>

      <div className="min-h-screen bg-black text-white pb-24 relative font-sans select-none overflow-x-hidden">
        <div
          className="fixed inset-0 pointer-events-none opacity-20"
          style={{
            backgroundImage: `repeating-linear-gradient(45deg, #dc2626 0, #dc2626 2px, transparent 0, transparent 12px)`,
          }}
        />
        <div className="fixed -top-24 -left-24 w-96 h-96 bg-red-600/30 rounded-full blur-3xl pointer-events-none" />

        <Header />

        <div className="relative z-10 max-w-2xl mx-auto px-2.5 sm:px-4 pt-3 sm:pt-10 space-y-3 sm:space-y-6">
          <div className="text-center space-y-0.5">
            <h1 className="text-lg sm:text-4xl font-black tracking-tight text-red-500">
              Главная страница
            </h1>
            <p className="text-[10px] sm:text-xs text-zinc-400">{statusNote}</p>
          </div>

          <section
            className={`rounded-xl sm:rounded-3xl border p-2.5 sm:p-5 space-y-2 sm:space-y-4 shadow-xl backdrop-blur-md transition ${
              isPendingStreak
                ? "border-zinc-800 bg-zinc-950/90"
                : "border-amber-500/30 bg-zinc-950/90"
            }`}
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-1.5 flex-wrap">
                <p className="text-[9px] sm:text-xs uppercase tracking-wider text-zinc-400 font-semibold">
                  Режим · Старт {streakStartIso}
                </p>
                <span className="text-[9px] sm:text-xs px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 shrink-0">
                  Задачи {completedDailyCount}/{todayDaily.length} · Фото{" "}
                  {hasTodayPhoto ? "✓" : "—"}
                </span>
              </div>

              <div className="flex items-center justify-between gap-1.5 flex-wrap">
                <div
                  key={`${displayDays}-${isPendingStreak}`}
                  className="flex items-center gap-1.5 min-w-0 animate-streak-pop"
                >
                  <span
                    className={`inline-flex items-center justify-center w-6 h-6 sm:w-9 sm:h-9 rounded-full border shrink-0 ${
                      isPendingStreak
                        ? "bg-zinc-900 border-zinc-700 text-zinc-400"
                        : "bg-amber-500/15 border-amber-400/40 text-amber-400"
                    }`}
                  >
                    <Flame className="w-3.5 h-3.5 sm:w-5 sm:h-5 fill-current" />
                  </span>
                  <p
                    className={`text-sm sm:text-2xl font-black leading-tight ${
                      isPendingStreak ? "text-zinc-400" : "text-amber-400"
                    }`}
                  >
                    {displayDays} {pluralDayWord(displayDays)} режима
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={handleCloseToday}
                    disabled={!isDayReadyToClose || isTodayClosed}
                    className={`inline-flex items-center gap-1 rounded-lg sm:rounded-xl px-2 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs font-bold transition shrink-0 ${
                      isTodayClosed
                        ? "border border-emerald-500/40 bg-emerald-950/50 text-emerald-300"
                        : isDayReadyToClose
                          ? "bg-emerald-500 text-black hover:bg-emerald-400 active:scale-95"
                          : "border border-zinc-800 bg-zinc-900 text-zinc-500 cursor-not-allowed"
                    }`}
                  >
                    <CheckCircle2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                    <span>{isTodayClosed ? "Закрыт" : "Закрыть"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleRelapseReset}
                    className="inline-flex items-center gap-1 rounded-lg sm:rounded-xl border border-red-500/40 bg-red-950/40 px-2 sm:px-3 py-1 sm:py-1.5 text-[10px] sm:text-xs font-semibold text-red-300 hover:bg-red-900/50 active:scale-95 transition shrink-0"
                  >
                    <RotateCcw className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                    <span>Сбросить</span>
                  </button>
                </div>
              </div>
            </div>

            <input
              type="text"
              value={relapseReason}
              onChange={(e) => setRelapseReason(e.target.value)}
              placeholder="Причина срыва (если сбрасываешь счётчик)..."
              className="w-full rounded-lg sm:rounded-xl border border-zinc-800 bg-black/80 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[11px] sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
            />

            {relapses.length > 0 && (
              <div className="space-y-0.5 text-[10px] sm:text-xs text-zinc-400">
                {relapses.map((item, idx) => (
                  <div key={`${item.date}-${idx}`} className="truncate">
                    {item.date}: {item.reason}
                  </div>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-zinc-800/90 space-y-2 sm:space-y-3">
              <p className="text-[11px] sm:text-sm font-bold text-emerald-400">
                Ежедневные задачи
              </p>

              <form onSubmit={handleAddDaily} className="flex gap-1.5 sm:gap-2">
                <input
                  type="text"
                  value={dailyTitle}
                  onChange={(e) => setDailyTitle(e.target.value)}
                  placeholder=""
                  className="flex-1 min-w-0 rounded-lg sm:rounded-xl border border-zinc-800 bg-black px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[11px] sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  disabled={isAddingDaily}
                  className="inline-flex items-center justify-center gap-1 rounded-lg sm:rounded-xl bg-emerald-600 px-2.5 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-sm font-bold text-black hover:bg-emerald-500 active:scale-95 transition shrink-0"
                >
                  <Plus className="w-3 h-3 sm:w-4 sm:h-4" />
                  <span>Создать</span>
                </button>
              </form>

              {todayDaily.length === 0 ? (
                <p className="text-[11px] sm:text-sm text-zinc-500 py-1.5 text-center">
                  Ежедневных задач пока нет.
                </p>
              ) : (
                <div className="space-y-1.5 sm:space-y-2">
                  {todayDaily.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-lg sm:rounded-xl border border-zinc-800/80 bg-black/70 px-2.5 sm:px-3.5 py-1.5 sm:py-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleDaily(item)}
                        className="flex items-center gap-2 sm:gap-3 text-left flex-1 min-w-0"
                      >
                        <span
                          className={`w-4 h-4 sm:w-6 sm:h-6 rounded sm:rounded-lg border flex items-center justify-center shrink-0 transition ${
                            item.completed
                              ? "bg-emerald-500 border-emerald-400 text-black"
                              : "border-zinc-600 bg-zinc-900 text-transparent hover:border-emerald-400"
                          }`}
                        >
                          {item.completed && (
                            <Check className="w-2.5 h-2.5 sm:w-4 sm:h-4 stroke-3 animate-check-pop" />
                          )}
                        </span>
                        <span
                          className={`text-[11px] sm:text-sm wrap-break-word ${
                            item.completed
                              ? "line-through text-emerald-400/80"
                              : "text-white"
                          }`}
                        >
                          {item.title}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteDaily(item)}
                        aria-label="Удалить ежедневную задачу"
                        className="text-zinc-500 hover:text-red-400 transition p-1 rounded-lg hover:bg-zinc-900 shrink-0"
                      >
                        <Trash2 className="w-3 h-3 sm:w-4 sm:h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <DailyProgressPhotos
              todayIso={todayIso}
              currentDayNumber={Math.max(1, displayDays)}
              onTodayPhotoChange={setHasTodayPhoto}
            />
          </section>

          <section className="rounded-xl sm:rounded-3xl border border-red-900/30 bg-zinc-950/90 p-2.5 sm:p-5 space-y-2.5 sm:space-y-4 shadow-xl backdrop-blur-md">
            <form onSubmit={handleAddTask} className="space-y-1.5 sm:space-y-2">
              <div className="flex gap-1.5 sm:gap-2">
                <input
                  type="text"
                  value={taskName}
                  onChange={(e) => setTaskName(e.target.value)}
                  placeholder="Добавьте название..."
                  className="flex-1 min-w-0 rounded-lg sm:rounded-xl border border-zinc-800 bg-black px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[11px] sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
                />
                <button
                  type="submit"
                  disabled={isAddingTask}
                  aria-label="Добавить задачу или событие"
                  className="inline-flex items-center justify-center rounded-lg sm:rounded-xl bg-red-600 px-2.5 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-sm font-bold text-white hover:bg-red-500 active:scale-95 transition shrink-0 shadow-md shadow-red-600/30"
                >
                  <Plus className="w-3.5 h-3.5 sm:w-5 sm:h-5" />
                </button>
              </div>

              <input
                type="text"
                value={taskDescription}
                onChange={(e) => setTaskDescription(e.target.value)}
                placeholder="Добавьте описание..."
                className="w-full rounded-lg sm:rounded-xl border border-zinc-800 bg-black px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[11px] sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
              />

              <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
                <input
                  type="date"
                  value={taskDateIso}
                  onChange={(e) => setTaskDateIso(e.target.value)}
                  aria-label="Дата"
                  className="rounded-lg sm:rounded-xl border border-zinc-800 bg-black px-2 sm:px-3 py-1 sm:py-2 text-[10px] sm:text-sm text-white focus:outline-none focus:border-red-500 scheme-dark"
                />

                <input
                  type="time"
                  value={taskTime}
                  onChange={(e) => setTaskTime(e.target.value)}
                  aria-label="Время"
                  className="rounded-lg sm:rounded-xl border border-zinc-800 bg-black px-2 sm:px-3 py-1 sm:py-2 text-[10px] sm:text-sm text-white focus:outline-none focus:border-red-500 scheme-dark"
                />
              </div>
            </form>

            {filteredTasks.length === 0 ? (
              <p className="text-[11px] sm:text-sm text-zinc-500 py-2 text-center">
                Задач пока нет.
              </p>
            ) : (
              <div className="space-y-1.5 sm:space-y-2">
                {filteredTasks.map((task) => {
                  const formattedDate = formatTaskDate(
                    task.day,
                    task.month,
                    task.year,
                  );
                  return (
                    <div
                      key={task.id}
                      className="rounded-lg sm:rounded-xl border border-zinc-800/80 bg-black/70 p-2 sm:px-3.5 sm:py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2"
                    >
                      <div className="flex items-start sm:items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => handleToggleTask(task)}
                          className="flex items-start sm:items-center gap-2 sm:gap-2.5 text-left flex-1 min-w-0"
                        >
                          <span
                            className={`w-4 h-4 sm:w-6 sm:h-6 rounded sm:rounded-lg border flex items-center justify-center shrink-0 mt-0.5 sm:mt-0 transition ${
                              task.completed
                                ? "bg-emerald-500 border-emerald-400 text-black"
                                : "border-zinc-600 bg-zinc-900 text-transparent hover:border-emerald-400"
                            }`}
                          >
                            {task.completed && (
                              <Check className="w-2.5 h-2.5 sm:w-4 sm:h-4 stroke-3 animate-check-pop" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p
                              className={`text-[11px] sm:text-sm font-semibold wrap-break-word ${
                                task.completed
                                  ? "line-through text-emerald-400/80"
                                  : "text-white"
                              }`}
                            >
                              {task.name}
                            </p>
                            {task.description && (
                              <p
                                className={`text-[10px] sm:text-xs wrap-break-word mt-0.5 ${
                                  task.completed
                                    ? "line-through text-emerald-400/60"
                                    : "text-zinc-400"
                                }`}
                              >
                                {task.description}
                              </p>
                            )}
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteTask(task)}
                          aria-label="Удалить"
                          className="sm:hidden text-zinc-500 hover:text-red-400 transition p-0.5 rounded-lg hover:bg-zinc-900 shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-1 pl-6 sm:pl-0 flex-wrap">
                        <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap">
                          {formattedDate && (
                            <span className="inline-flex items-center gap-1 text-[9px] sm:text-[11px] px-1.5 sm:px-2 py-0.5 rounded bg-zinc-900 text-zinc-300 border border-zinc-800 shrink-0">
                              <Calendar className="w-2 h-2 sm:w-3 sm:h-3 text-zinc-400" />
                              {formattedDate}
                            </span>
                          )}
                          {task.time && (
                            <span className="inline-flex items-center gap-1 text-[9px] sm:text-[11px] px-1.5 sm:px-2 py-0.5 rounded bg-zinc-900 text-red-400 border border-zinc-800 shrink-0 font-mono">
                              <Clock className="w-2 h-2 sm:w-3 sm:h-3 text-red-500" />
                              {task.time}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDeleteTask(task)}
                          aria-label="Удалить"
                          className="hidden sm:inline-flex text-zinc-500 hover:text-red-400 transition p-1.5 rounded-lg hover:bg-zinc-900 shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="rounded-xl sm:rounded-3xl border border-red-900/30 bg-zinc-950/90 p-2.5 sm:p-5 space-y-2 sm:space-y-3 shadow-xl backdrop-blur-md">
            <div className="flex items-center gap-1.5 text-[11px] sm:text-sm font-bold text-red-400">
              <BookOpen className="w-3 h-3 sm:w-4 sm:h-4" />
              <span>Домашнее задание</span>
            </div>

            {filteredHw.length === 0 ? (
              <p className="text-[11px] sm:text-sm text-zinc-500 py-1.5 text-center">
                Домашних заданий пока нет.
              </p>
            ) : (
              <div className="space-y-1.5 sm:space-y-2">
                {filteredHw.map((hw) => (
                  <div
                    key={hw.id}
                    className="flex items-start sm:items-center justify-between gap-2 rounded-lg sm:rounded-xl border border-zinc-800/80 bg-black/70 p-2 sm:px-3.5 sm:py-3"
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleHw(hw)}
                      className="flex items-start sm:items-center gap-2 sm:gap-2.5 min-w-0 flex-1 text-left"
                    >
                      <span
                        className={`w-4 h-4 sm:w-6 sm:h-6 rounded sm:rounded-lg border flex items-center justify-center shrink-0 mt-0.5 sm:mt-0 transition ${
                          hw.completed
                            ? "bg-emerald-500 border-emerald-400 text-black"
                            : "border-zinc-600 bg-zinc-900 text-transparent hover:border-emerald-400"
                        }`}
                      >
                        {hw.completed && (
                          <Check className="w-2.5 h-2.5 sm:w-4 sm:h-4 stroke-3 animate-check-pop" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[10px] sm:text-xs font-semibold text-red-400">
                          {hw.subject}
                        </p>
                        <p
                          className={`text-[11px] sm:text-sm wrap-break-word ${
                            hw.completed
                              ? "line-through text-emerald-400/80"
                              : "text-white"
                          }`}
                        >
                          {hw.task}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                      {hw.date && (
                        <span className="text-[9px] sm:text-xs px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded bg-zinc-900 text-zinc-300 border border-zinc-800 shrink-0">
                          {hw.date}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteHw(hw)}
                        aria-label="Удалить домашнее задание"
                        className="text-zinc-500 hover:text-red-400 transition p-0.5 sm:p-1 rounded-lg hover:bg-zinc-900 shrink-0"
                      >
                        <Trash2 className="w-3 h-3 sm:w-4 sm:h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}