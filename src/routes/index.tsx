import { createFileRoute, Link } from "@tanstack/react-router";
import { GuestWelcomeGuide } from "../shared/ui/GuestWelcomeGuide";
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
  getCurrentUserIdSync,
  getStrapiAuthHeaders,
  getTodayIso,
  isUserAuthenticated,
  toIsoDate,
  toggleCalendarEventCompleted,
} from "../shared/lib/calendarSync";
import {
  belongsToCurrentUser,
  extractOwnerTag,
  readUserData,
  resolveStrapiAccount,
  writeUserData,
  type StrapiAccount,
} from "../shared/lib/accountCloud";

export const Route = createFileRoute("/")({
  component: IndexPage,
});

interface TaskItem {
  id: string | number;
  documentId?: string;
  calendarId?: string;
  ownerId?: string;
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
  ownerId?: string;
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
  ownerId?: string;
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
  const [account, setAccount] = useState<StrapiAccount | null>(() => {
    const uid = getCurrentUserIdSync();
    return uid ? { id: uid } : null;
  });

  const activeUserId = account?.id ?? getCurrentUserIdSync();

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
  const [statusNote, setStatusNote] = useState("Проверка связи...");
  const [isOnline, setIsOnline] = useState(false);

  const [streakStartIso, setStreakStartIso] = useState(() =>
    normalizeStartIso(readUserData<string | null>(STORAGE_STREAK_KEY, activeUserId, null)),
  );
  const [hasTodayPhoto, setHasTodayPhoto] = useState(false);
  const [closedDays, setClosedDays] = useState<string[]>(() =>
    readUserData<string[]>(STORAGE_CLOSED_DAYS_KEY, activeUserId, []),
  );

  const [relapseReason, setRelapseReason] = useState("");
  const [relapses, setRelapses] = useState<
    Array<{ date: string; reason: string }>
  >(() => readUserData<Array<{ date: string; reason: string }>>(STORAGE_RELAPSES_KEY, activeUserId, []));

  useEffect(() => {
    const uid = account?.id ?? getCurrentUserIdSync();
    setStreakStartIso(
      normalizeStartIso(readUserData<string | null>(STORAGE_STREAK_KEY, uid, null)),
    );
    setClosedDays(readUserData<string[]>(STORAGE_CLOSED_DAYS_KEY, uid, []));
    setRelapses(
      readUserData<Array<{ date: string; reason: string }>>(
        STORAGE_RELAPSES_KEY,
        uid,
        [],
      ),
    );
  }, [account?.id]);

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

  const saveLocalTasks = (items: TaskItem[], uid?: string) =>
    writeUserData(STORAGE_TASKS_KEY, uid ?? activeUserId, items);
  const saveLocalDaily = (items: DailyTaskItem[], uid?: string) =>
    writeUserData(STORAGE_DAILY_KEY, uid ?? activeUserId, items);
  const saveLocalHw = (items: HomeworkItem[], uid?: string) =>
    writeUserData(STORAGE_HOMEWORK_KEY, uid ?? activeUserId, items);

  const rolloverDaily = useCallback(
    (items: DailyTaskItem[], activeIso = todayIso, uid?: string): DailyTaskItem[] => {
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
            ownerId: uid ?? tpl.ownerId,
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

    const acc = await resolveStrapiAccount();
    setAccount(acc);
    const uid = acc?.id;
    if (!uid) {
      setIsOnline(false);
      setStatusNote("Нет аккаунта");
      return;
    }

    const localTasks = readUserData<TaskItem[]>(STORAGE_TASKS_KEY, uid, []);
    const localDaily = readUserData<DailyTaskItem[]>(STORAGE_DAILY_KEY, uid, []);
    const localHw = readUserData<HomeworkItem[]>(STORAGE_HOMEWORK_KEY, uid, []);

    if (localTasks.length) setTasks(localTasks);
    if (localHw.length) setHomeworks(localHw);

    const rolled = rolloverDaily(localDaily, freshIso, uid);
    if (rolled.length) {
      setDailyTasks(rolled);
      saveLocalDaily(rolled, uid);
    }

    const ownerFilter = `filters[ownerId][$eq]=${encodeURIComponent(uid)}`;

    try {
      const headers = getStrapiAuthHeaders(true);
      const [hwResult, tasksRes, dailyRes, closuresRes] = await Promise.all([
        fetchHomeworkCollection("pagination[pageSize]=100", uid),
        fetch(`${API_URL}/api/tasks?${ownerFilter}&pagination[pageSize]=100`, {
          headers,
          cache: "no-store",
        }),
        fetch(`${API_URL}/api/daily-tasks?${ownerFilter}&pagination[pageSize]=100`, {
          headers,
          cache: "no-store",
        }),
        fetch(
          `${API_URL}/api/day-closures?${ownerFilter}&sort[0]=createdAt:desc&pagination[limit]=10`,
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
        const ownedClosures = Array.isArray(cJson?.data)
          ? cJson.data.filter((item: any) =>
              belongsToCurrentUser(item?.attributes ?? item, uid, ["reason"]),
            )
          : [];

        if (ownedClosures.length > 0) {
          const latestAttrs = ownedClosures[0]?.attributes ?? ownedClosures[0] ?? {};
          const remoteStart = normalizeStartIso(
            latestAttrs.startDate || latestAttrs.streakStartIso || null,
          );
          if (remoteStart) {
            setStreakStartIso(remoteStart);
            writeUserData(STORAGE_STREAK_KEY, uid, remoteStart);
          }

          const remoteClosed = ownedClosures
            .map((item: any) => {
              const a = item?.attributes ?? item ?? {};
              if (a.resetToday) return null;
              return String(a.dateKey || "").slice(0, 10);
            })
            .filter(Boolean);

          if (remoteClosed.includes(freshIso)) {
            setClosedDays((prev) => {
              const next = Array.from(new Set([freshIso, ...prev]));
              writeUserData(STORAGE_CLOSED_DAYS_KEY, uid, next);
              return next;
            });
          } else if (
            latestAttrs.resetToday &&
            String(latestAttrs.dateKey || "").slice(0, 10) === freshIso
          ) {
            setClosedDays((prev) => {
              const next = prev.filter((d) => d !== freshIso);
              writeUserData(STORAGE_CLOSED_DAYS_KEY, uid, next);
              return next;
            });
          }
        }
      }

      if (hwResult.res?.ok) {
        const json = await hwResult.res.json();
        if (Array.isArray(json?.data)) {
          const mapped = json.data
            .filter((item: any) =>
              belongsToCurrentUser(item?.attributes ?? item, uid, ["Task", "task", "subject"]),
            )
            .map((item: any) => {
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
                ownerId: uid,
                subject: extractOwnerTag(a.subject ?? "Предмет").cleanText,
                task: extractOwnerTag(a.Task ?? a.task ?? "Задание").cleanText,
                date: a.date ?? "",
                completed: Boolean(a.completed ?? match?.completed),
              };
            });
          setHomeworks(mapped);
          saveLocalHw(mapped, uid);
          ok = true;
        }
      }

      if (tasksRes.ok) {
        const json = await tasksRes.json();
        if (Array.isArray(json?.data)) {
          const mapped = json.data
            .filter((item: any) =>
              belongsToCurrentUser(item?.attributes ?? item, uid, ["Title", "title", "category"]),
            )
            .map((item: any) => {
              const a = item.attributes ?? item;
              const match = localTasks.find(
                (t) =>
                  (item.documentId && t.documentId === item.documentId) ||
                  t.id === item.id,
              );
              const rawTitle = extractOwnerTag(a.Title ?? a.title ?? "").cleanText;
              const rawCategory = extractOwnerTag(a.category ?? "").cleanText;
              return {
                id: item.id,
                documentId: item.documentId,
                calendarId: match?.calendarId,
                ownerId: uid,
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
            saveLocalTasks(mapped, uid);
          }
          ok = true;
        }
      }

      if (dailyRes.ok) {
        const json = await dailyRes.json();
        if (Array.isArray(json?.data)) {
          const mapped: DailyTaskItem[] = json.data
            .filter((item: any) =>
              belongsToCurrentUser(item?.attributes ?? item, uid, ["title", "Title"]),
            )
            .map((item: any) => {
              const a = item.attributes ?? item;
              const docId = item.documentId ?? a.documentId;
              const title = extractOwnerTag(a.title ?? a.Title ?? "Без названия").cleanText;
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
                ownerId: uid,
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
            uid,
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
                    ownerId: String(uid),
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
                        ownerId: uid,
                      }
                    : t,
                );
              }
            } catch {}
          }

          setDailyTasks(final);
          saveLocalDaily(final, uid);
          ok = true;
        }
      }

      setIsOnline(ok);
      setStatusNote(ok ? `Strapi · ID ${uid}` : `Локально · ID ${uid}`);
    } catch {
      setIsOnline(false);
      setStatusNote(`Локально · ID ${uid}`);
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

  const totalConditions = todayDaily.length + 1;
  const metConditions = completedDailyCount + (hasTodayPhoto ? 1 : 0);
  const progressPercent = Math.min(
    100,
    Math.round((metConditions / Math.max(1, totalConditions)) * 100),
  );

  const isDayReadyToClose =
    hasTodayPhoto &&
    (todayDaily.length === 0 || completedDailyCount === todayDaily.length);

  if (!authed) {
    return (
      <div className="min-h-screen select-none">
        <Header />
        <GuestWelcomeGuide />
      </div>
    );
  }

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = taskName.trim();
    const cleanDescription = taskDescription.trim();
    if ((!cleanName && !cleanDescription) || isAddingTask) return;

    const uid = activeUserId ?? (await resolveStrapiAccount())?.id;
    if (!uid) return;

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
      ownerId: uid,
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
    saveLocalTasks(next, uid);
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
            ownerId: String(uid),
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
                  ownerId: uid,
                }
              : i,
          );
          setTasks(updated);
          saveLocalTasks(updated, uid);
        }
      }
    } catch {}
    setIsAddingTask(false);
  };

  const handleToggleTask = async (task: TaskItem) => {
    const nextCompleted = !task.completed;
    const next = tasks.map((i) =>
      i.id === task.id ? { ...i, completed: nextCompleted } : i,
    );
    setTasks(next);
    saveLocalTasks(next, activeUserId);
    await toggleCalendarEventCompleted(task.calendarId, nextCompleted);

    const id = task.documentId ?? task.id;
    if (String(id).startsWith("task-local-") || String(id).startsWith("local-"))
      return;
    try {
      await fetch(`${API_URL}/api/tasks/${id}`, {
        method: "PUT",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify({
          data: {
            completed: nextCompleted,
            ...(activeUserId ? { ownerId: String(activeUserId) } : {}),
          },
        }),
      });
    } catch {}
  };

  const handleDeleteTask = async (task: TaskItem) => {
    const next = tasks.filter((i) => i.id !== task.id);
    setTasks(next);
    saveLocalTasks(next, activeUserId);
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

    const uid = activeUserId ?? (await resolveStrapiAccount())?.id;
    if (!uid) return;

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
      ownerId: uid,
      title: trimmed,
      day: today.day,
      month: today.month,
      year: today.year,
      completed: false,
    };
    const next = [temp, ...dailyTasks];
    setDailyTasks(next);
    saveLocalDaily(next, uid);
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
            ownerId: String(uid),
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
                  ownerId: uid,
                }
              : i,
          );
          setDailyTasks(updated);
          saveLocalDaily(updated, uid);
        }
      }
    } catch {}
    setIsAddingDaily(false);
  };

  const handleToggleDaily = async (item: DailyTaskItem) => {
    const nextCompleted = !item.completed;
    const next = dailyTasks.map((i) =>
      i.id === item.id ? { ...i, completed: nextCompleted } : i,
    );
    setDailyTasks(next);
    saveLocalDaily(next, activeUserId);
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
        body: JSON.stringify({
          data: {
            completed: nextCompleted,
            ...(activeUserId ? { ownerId: String(activeUserId) } : {}),
          },
        }),
      });
    } catch {}
  };

  const handleDeleteDaily = async (item: DailyTaskItem) => {
    const next = dailyTasks.filter((i) => i.id !== item.id);
    setDailyTasks(next);
    saveLocalDaily(next, activeUserId);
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
    saveLocalHw(next, activeUserId);
    await toggleCalendarEventCompleted(hw.calendarId, nextCompleted);

    const id = hw.documentId ?? hw.id;
    if (String(id).startsWith("hw-local-") || String(id).startsWith("local-"))
      return;
    try {
      await fetch(`${API_URL}/api/${hwEndpoint}/${id}`, {
        method: "PUT",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify({
          data: {
            completed: nextCompleted,
            ...(activeUserId ? { ownerId: String(activeUserId) } : {}),
          },
        }),
      });
    } catch {}
  };

  const handleDeleteHw = async (hw: HomeworkItem) => {
    const next = homeworks.filter((i) => i.id !== hw.id);
    setHomeworks(next);
    saveLocalHw(next, activeUserId);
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
    const uid = activeUserId ?? (await resolveStrapiAccount())?.id;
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
    writeUserData(STORAGE_STREAK_KEY, uid, todayIso);
    writeUserData(STORAGE_RELAPSES_KEY, uid, nextRelapses);
    writeUserData(STORAGE_CLOSED_DAYS_KEY, uid, []);

    if (!uid) return;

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
            ownerId: String(uid),
          },
        }),
      });
    } catch {}
  };

  const handleCloseToday = async () => {
    if (!isDayReadyToClose || isTodayClosed) return;
    const uid = activeUserId ?? (await resolveStrapiAccount())?.id;
    const nextClosed = [todayIso, ...closedDays];
    setClosedDays(nextClosed);
    writeUserData(STORAGE_CLOSED_DAYS_KEY, uid, nextClosed);

    if (!uid) return;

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
            ownerId: String(uid),
          },
        }),
      });
    } catch {}
  };

  return (
    <div className="min-h-screen pb-28 select-none">
      <Header />

      <main className="max-w-3xl mx-auto px-3.5 sm:px-6 pt-5 sm:pt-9 space-y-4 sm:space-y-6">
        <header className="flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono uppercase tracking-widest text-violet-400 tabular">
                {todayIso}
              </span>
              <span className="text-zinc-700">/</span>
              <span className="text-[11px] font-mono uppercase tracking-widest text-zinc-500">
                8Б КЛАСС
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white mt-0.5">
              Командный центр
            </h1>
          </div>

          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-zinc-900/90 border border-white/10 shrink-0">
            <span className="relative flex h-2 w-2">
              {isOnline && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-violet-400 opacity-75" />
              )}
              <span
                className={`relative inline-flex rounded-full h-2 w-2 ${
                  isOnline ? "bg-violet-500" : "bg-zinc-500"
                }`}
              />
            </span>
            <span className="text-[11px] font-mono text-zinc-300">
              {statusNote}
            </span>
          </div>
        </header>

        <section className="grid grid-cols-1 sm:grid-cols-12 gap-3 sm:gap-4">
          <div className="sm:col-span-7 surface-card-red rounded-2xl p-4 sm:p-5 flex flex-col justify-between space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-red-400 tabular">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                  Чистый режим · Старт {streakStartIso}
                </span>
                <div
                  key={`${displayDays}-${isPendingStreak}`}
                  className="flex items-baseline gap-2.5 mt-1.5 animate-streak-pop"
                >
                  <Flame
                    className={`w-5 h-5 self-center shrink-0 ${
                      isPendingStreak ? "text-zinc-500" : "text-red-400"
                    }`}
                  />
                  <span
                    className={`text-4xl sm:text-5xl font-black tracking-tight tabular ${
                      isPendingStreak ? "text-zinc-400" : "text-white"
                    }`}
                  >
                    {displayDays}
                  </span>
                  <span className="text-sm sm:text-base font-semibold text-zinc-400">
                    {pluralDayWord(displayDays)} подряд
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleRelapseReset}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-red-950/60 hover:bg-red-900/70 border border-red-500/30 text-[11px] font-semibold text-red-300 transition shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Сброс</span>
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">Условия закрытия дня</span>
                <span className="font-mono text-zinc-200 tabular">
                  {metConditions} / {totalConditions} готово
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-black/70 overflow-hidden p-0.5 border border-white/5">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-600 to-red-500 transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

              <div className="flex items-center justify-between pt-1 gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className="px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-300 border border-violet-500/20 font-mono tabular">
                    Задачи {completedDailyCount}/{todayDaily.length}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-zinc-900 text-zinc-400 border border-white/10 font-mono">
                    Фото {hasTodayPhoto ? "✓" : "—"}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleCloseToday}
                  disabled={!isDayReadyToClose || isTodayClosed}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                    isTodayClosed
                      ? "border border-violet-500/40 bg-violet-950/50 text-violet-200"
                      : isDayReadyToClose
                        ? "bg-red-600 hover:bg-red-500 text-white shadow-lg shadow-red-950/60"
                        : "border border-white/10 bg-zinc-900/80 text-zinc-500 cursor-not-allowed"
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{isTodayClosed ? "День закрыт" : "Закрыть день"}</span>
                </button>
              </div>
            </div>

            <input
              type="text"
              value={relapseReason}
              onChange={(e) => setRelapseReason(e.target.value)}
              placeholder="Причина срыва (если нажмёшь сброс)..."
              className="w-full rounded-xl bg-black/60 border border-white/10 px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-red-500 transition"
            />

            {relapses.length > 0 && (
              <div className="space-y-0.5 text-[11px] font-mono text-zinc-400">
                {relapses.map((item, idx) => (
                  <div key={`${item.date}-${idx}`} className="truncate">
                    {item.date}: {item.reason}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="sm:col-span-5 flex flex-col">
            <DailyProgressPhotos
              todayIso={todayIso}
              currentDayNumber={Math.max(1, displayDays)}
              onTodayPhotoChange={setHasTodayPhoto}
            />
          </div>
        </section>

        <section className="surface-card rounded-2xl p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-violet-500" />
              <h2 className="text-sm sm:text-base font-bold text-white">
                Ежедневные задачи
              </h2>
            </div>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-300 border border-violet-500/20 tabular">
              {completedDailyCount} / {todayDaily.length}
            </span>
          </div>

          <form onSubmit={handleAddDaily} className="flex gap-2">
            <input
              type="text"
              value={dailyTitle}
              onChange={(e) => setDailyTitle(e.target.value)}
              placeholder="Новая ежедневная привычка или задача..."
              className="flex-1 min-w-0 rounded-xl bg-black/70 border border-white/10 px-3.5 py-2 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500 transition"
            />
            <button
              type="submit"
              disabled={isAddingDaily}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs sm:text-sm font-bold shadow-md shadow-violet-950/60 transition shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Добавить</span>
            </button>
          </form>

          {todayDaily.length === 0 ? (
            <p className="text-xs text-zinc-500 py-2 text-center">
              Ежедневных задач пока нет.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {todayDaily.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 border transition ${
                    item.completed
                      ? "bg-black/50 border-violet-500/25"
                      : "bg-black/60 border-white/10 hover:border-violet-500/40"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleDaily(item)}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                  >
                    <span
                      className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition ${
                        item.completed
                          ? "bg-violet-600 text-white"
                          : "border border-zinc-600 bg-zinc-900 text-transparent"
                      }`}
                    >
                      {item.completed && (
                        <Check className="w-3.5 h-3.5 stroke-3 animate-check-pop" />
                      )}
                    </span>
                    <span
                      className={`text-xs sm:text-sm truncate ${
                        item.completed
                          ? "line-through text-zinc-400"
                          : "font-medium text-zinc-100"
                      }`}
                    >
                      {item.title}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteDaily(item)}
                    aria-label="Удалить ежедневную задачу"
                    className="text-zinc-500 hover:text-red-400 transition p-1 rounded-lg shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
          <div className="surface-card rounded-2xl p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-red-500" />
                <h2 className="text-sm sm:text-base font-bold text-white">
                  Задачи и планы
                </h2>
              </div>
              <span className="text-[11px] font-mono text-zinc-400 tabular">
                {filteredTasks.length}
              </span>
            </div>

            <form onSubmit={handleAddTask} className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={taskName}
                  onChange={(e) => setTaskName(e.target.value)}
                  placeholder="Название задачи или события..."
                  className="flex-1 min-w-0 rounded-xl bg-black/70 border border-white/10 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-red-500 transition"
                />
                <button
                  type="submit"
                  disabled={isAddingTask}
                  aria-label="Добавить задачу"
                  className="px-3 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-md shadow-red-950/60 transition shrink-0"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <input
                type="text"
                value={taskDescription}
                onChange={(e) => setTaskDescription(e.target.value)}
                placeholder="Описание или заметка..."
                className="w-full rounded-xl bg-black/70 border border-white/10 px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-red-500 transition"
              />

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={taskDateIso}
                  onChange={(e) => setTaskDateIso(e.target.value)}
                  aria-label="Дата"
                  className="rounded-xl bg-black/70 border border-white/10 px-2.5 py-1.5 text-[11px] font-mono text-zinc-200 focus:outline-none focus:border-red-500"
                />
                <input
                  type="time"
                  value={taskTime}
                  onChange={(e) => setTaskTime(e.target.value)}
                  aria-label="Время"
                  className="rounded-xl bg-black/70 border border-white/10 px-2.5 py-1.5 text-[11px] font-mono text-zinc-200 focus:outline-none focus:border-red-500"
                />
              </div>
            </form>

            {filteredTasks.length === 0 ? (
              <p className="text-xs text-zinc-500 py-2 text-center">
                Задач пока нет.
              </p>
            ) : (
              <div className="space-y-2">
                {filteredTasks.map((task) => {
                  const formattedDate = formatTaskDate(
                    task.day,
                    task.month,
                    task.year,
                  );
                  return (
                    <div
                      key={task.id}
                      className="rounded-xl bg-black/60 border border-white/10 hover:border-red-500/40 p-3 flex items-start justify-between gap-2 transition"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleTask(task)}
                        className="flex items-start gap-2.5 min-w-0 flex-1 text-left"
                      >
                        <span
                          className={`w-5 h-5 rounded-md flex items-center justify-center mt-0.5 shrink-0 transition ${
                            task.completed
                              ? "bg-red-600 text-white"
                              : "border border-zinc-600 bg-zinc-900 text-transparent"
                          }`}
                        >
                          {task.completed && (
                            <Check className="w-3.5 h-3.5 stroke-3 animate-check-pop" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p
                            className={`text-xs sm:text-sm font-semibold ${
                              task.completed
                                ? "line-through text-zinc-400"
                                : "text-white"
                            }`}
                          >
                            {task.name}
                          </p>
                          {task.description && (
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              {task.description}
                            </p>
                          )}
                          <div className="flex items-center gap-2 mt-1.5 flex-wrap text-[10px] font-mono text-zinc-400 tabular">
                            {formattedDate && (
                              <span className="inline-flex items-center gap-1">
                                <Calendar className="w-3 h-3 text-zinc-500" />
                                {formattedDate}
                              </span>
                            )}
                            {task.time && (
                              <span className="inline-flex items-center gap-1 text-red-400">
                                <Clock className="w-3 h-3" />
                                {task.time}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteTask(task)}
                        aria-label="Удалить"
                        className="text-zinc-500 hover:text-red-400 transition p-1 rounded-lg shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="surface-card rounded-2xl p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-violet-500" />
                <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-violet-400" />
                  Домашнее задание
                </h2>
              </div>
              <Link
                to="/school"
                className="text-[11px] font-semibold text-violet-400 hover:text-violet-300 transition"
              >
                Расписание →
              </Link>
            </div>

            {filteredHw.length === 0 ? (
              <p className="text-xs text-zinc-500 py-2 text-center">
                Домашних заданий пока нет.
              </p>
            ) : (
              <div className="space-y-2">
                {filteredHw.map((hw) => (
                  <div
                    key={hw.id}
                    className="rounded-xl bg-black/60 border border-white/10 hover:border-violet-500/40 p-3 flex items-start justify-between gap-2 transition"
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleHw(hw)}
                      className="flex items-start gap-2.5 min-w-0 flex-1 text-left"
                    >
                      <span
                        className={`w-5 h-5 rounded-md flex items-center justify-center mt-0.5 shrink-0 transition ${
                          hw.completed
                            ? "bg-violet-600 text-white"
                            : "border border-zinc-600 bg-zinc-900 text-transparent"
                        }`}
                      >
                        {hw.completed && (
                          <Check className="w-3.5 h-3.5 stroke-3 animate-check-pop" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-violet-400">
                          {hw.subject}
                        </p>
                        <p
                          className={`text-xs sm:text-sm mt-0.5 ${
                            hw.completed
                              ? "line-through text-zinc-400"
                              : "text-zinc-100"
                          }`}
                        >
                          {hw.task}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {hw.date && (
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-zinc-900 text-zinc-300 border border-white/10 tabular">
                          {hw.date}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteHw(hw)}
                        aria-label="Удалить домашнее задание"
                        className="text-zinc-500 hover:text-red-400 transition p-1 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}