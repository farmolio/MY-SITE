import {
  attachOwnerTag,
  belongsToCurrentUser,
  extractOwnerTag,
  readUserData,
  resolveStrapiAccount,
  writeUserData,
} from "./accountCloud";

export const API_URL =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "") ||
  "https://my-site-backend-feq9.onrender.com";

const STORAGE_CALENDAR_KEY = "personal_hub_calendar_events_v1";
const STORAGE_TASKS_KEY = "personal_hub_tasks_v4";
const STORAGE_DAILY_TASKS_KEY = "personal_hub_daily_tasks_v1";
const STORAGE_HOMEWORK_V2_KEY = "personal_hub_homework_v2";
const STORAGE_HOMEWORK_V4_KEY = "personal_hub_homework_v4";
const TOKEN_STORAGE_KEY = "personal_hub_strapi_jwt";
const USER_STORAGE_KEY = "personal_hub_strapi_user";

export type CalendarCategory = string;

export interface CalendarEventRecord {
  id: string;
  documentId?: string;
  ownerId?: string;
  title: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  category: CalendarCategory;
  location?: string;
  completed: boolean;
  sourceType?: "calendar" | "homework" | "task" | "daily-task";
  sourceId?: string | number;
  sourceDocumentId?: string;
  sourceEndpoint?:
    | "calendar-events"
    | "school-homeworks"
    | "school-grades"
    | "tasks"
    | "daily-tasks";
}

export interface SyncCalendarInput {
  calendarId?: string;
  title: string;
  date: string;
  time?: string;
  category: CalendarCategory;
  location?: string;
  completed?: boolean;
}

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getCurrentUserIdSync(): string | undefined {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    if (parsed?.id === undefined || parsed?.id === null || String(parsed.id) === "") {
      return undefined;
    }
    return String(parsed.id);
  } catch {
    return undefined;
  }
}

export function isUserAuthenticated(): boolean {
  return Boolean(getAuthToken());
}

export function getStrapiAuthHeaders(hasJsonBody = false): HeadersInit {
  const headers: Record<string, string> = {};
  if (hasJsonBody) {
    headers["Content-Type"] = "application/json";
  }
  const token = getAuthToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function toIsoDate(day: number, month: number, year: number): string {
  const fullYear = year < 100 ? 2000 + year : year;
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${fullYear}-${mm}-${dd}`;
}

export function parseLooseDateToIso(rawDate?: string): string {
  const todayIso = getTodayIso();
  if (!rawDate) return todayIso;

  const trimmed = rawDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

  const dotMatch = trimmed.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/);
  if (dotMatch) {
    const day = Number(dotMatch[1]);
    const month = Number(dotMatch[2]);
    const rawYear = Number(dotMatch[3]);
    const year = rawYear < 100 ? 2000 + rawYear : rawYear;
    return toIsoDate(day, month, year);
  }

  return todayIso;
}

export function readLocalCalendarEvents(userId?: string): CalendarEventRecord[] {
  const uid = userId ?? getCurrentUserIdSync();
  if (!uid) return [];
  const list = readUserData<CalendarEventRecord[]>(STORAGE_CALENDAR_KEY, uid, []);
  return Array.isArray(list)
    ? list.filter((ev) => !ev.ownerId || String(ev.ownerId) === String(uid))
    : [];
}

export function writeLocalCalendarEvents(events: CalendarEventRecord[], userId?: string): void {
  const uid = userId ?? getCurrentUserIdSync();
  if (!uid) return;
  writeUserData(STORAGE_CALENDAR_KEY, uid, events);
}

function withOwnerQuery(baseQuery: string, userId?: string): string {
  if (!userId) return baseQuery;
  const ownerParam = `filters[ownerId][$eq]=${encodeURIComponent(String(userId))}`;
  return baseQuery ? `${ownerParam}&${baseQuery}` : ownerParam;
}

export async function fetchHomeworkCollection(
  query = "",
  userId?: string,
): Promise<{
  res: Response | null;
  endpoint: "school-homeworks" | "school-grades";
}> {
  const resolvedUserId = userId ?? (await resolveStrapiAccount())?.id ?? getCurrentUserIdSync();
  const fullQuery = withOwnerQuery(query, resolvedUserId);
  const suffix = fullQuery ? `?${fullQuery}` : "";
  const headers = getStrapiAuthHeaders(false);

  try {
    const gradesRes = await fetch(`${API_URL}/api/school-grades${suffix}`, {
      headers,
      cache: "no-store",
    });
    if (gradesRes.ok || gradesRes.status !== 404) {
      return { res: gradesRes, endpoint: "school-grades" };
    }
  } catch {}

  try {
    const fallbackRes = await fetch(`${API_URL}/api/school-homeworks${suffix}`, {
      headers,
      cache: "no-store",
    });
    return { res: fallbackRes, endpoint: "school-homeworks" };
  } catch {
    return { res: null, endpoint: "school-grades" };
  }
}

export async function createOrUpdateCalendarEvent(
  input: SyncCalendarInput,
): Promise<string | undefined> {
  if (!isUserAuthenticated()) return undefined;

  const account = await resolveStrapiAccount();
  const userId = account?.id ?? getCurrentUserIdSync();
  if (!userId) return undefined;

  const time = input.time || "12:00";
  const completed = Boolean(input.completed);
  const localId = input.calendarId || `cal-local-${Date.now()}`;

  const currentLocal = readLocalCalendarEvents(userId);
  const nextLocal: CalendarEventRecord[] = [
    {
      id: localId,
      documentId: !String(localId).startsWith("cal-local-") ? localId : undefined,
      ownerId: userId,
      title: input.title,
      date: input.date,
      time,
      category: String(input.category || "Личное"),
      location: input.location,
      completed,
      sourceType: "calendar",
      sourceEndpoint: "calendar-events",
    },
    ...currentLocal.filter(
      (item) =>
        String(item.id) !== String(localId) &&
        String(item.documentId) !== String(localId),
    ),
  ];
  writeLocalCalendarEvents(nextLocal, userId);

  const payload = {
    data: {
      title: input.title,
      date: input.date,
      time,
      category: String(input.category || "Личное"),
      location: input.location || undefined,
      completed,
      ownerId: String(userId),
    },
  };

  try {
    if (input.calendarId && !String(input.calendarId).startsWith("cal-local-")) {
      const res = await fetch(`${API_URL}/api/calendar-events/${input.calendarId}`, {
        method: "PUT",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify(payload),
      });
      if (res.ok) return input.calendarId;
    }

    const res = await fetch(`${API_URL}/api/calendar-events`, {
      method: "POST",
      headers: getStrapiAuthHeaders(true),
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      const json = await res.json().catch(() => null);
      const created = json?.data;
      const savedId =
        created?.documentId || (created?.id ? String(created.id) : localId);

      const updatedLocal = readLocalCalendarEvents(userId).map((item) =>
        String(item.id) === String(localId)
          ? { ...item, id: savedId, documentId: created?.documentId, ownerId: userId }
          : item,
      );
      writeLocalCalendarEvents(updatedLocal, userId);
      return savedId;
    }
  } catch {}

  return localId;
}

export async function toggleCalendarEventCompleted(
  calendarId: string | undefined,
  completed: boolean,
): Promise<void> {
  if (!calendarId || !isUserAuthenticated()) return;
  const userId = (await resolveStrapiAccount())?.id ?? getCurrentUserIdSync();
  if (!userId) return;

  const updatedLocal = readLocalCalendarEvents(userId).map((item) =>
    String(item.id) === String(calendarId) ||
    String(item.documentId) === String(calendarId)
      ? { ...item, completed }
      : item,
  );
  writeLocalCalendarEvents(updatedLocal, userId);

  if (String(calendarId).startsWith("cal-local-")) {
    return;
  }

  try {
    await fetch(`${API_URL}/api/calendar-events/${calendarId}`, {
      method: "PUT",
      headers: getStrapiAuthHeaders(true),
      body: JSON.stringify({ data: { completed, ownerId: String(userId) } }),
    });
  } catch {}
}

export async function deleteCalendarEventById(
  calendarId: string | undefined,
): Promise<void> {
  if (!calendarId || !isUserAuthenticated()) return;
  const userId = (await resolveStrapiAccount())?.id ?? getCurrentUserIdSync();
  if (!userId) return;

  const filteredLocal = readLocalCalendarEvents(userId).filter(
    (item) =>
      String(item.id) !== String(calendarId) &&
      String(item.documentId) !== String(calendarId),
  );
  writeLocalCalendarEvents(filteredLocal, userId);

  if (String(calendarId).startsWith("cal-local-")) {
    return;
  }

  try {
    await fetch(`${API_URL}/api/calendar-events/${calendarId}`, {
      method: "DELETE",
      headers: getStrapiAuthHeaders(false),
    });
  } catch {}
}

export async function loadAllCalendarItems(fallbackDate: string): Promise<{
  items: CalendarEventRecord[];
  strapiReachable: boolean;
}> {
  if (!isUserAuthenticated()) {
    return { items: [], strapiReachable: false };
  }

  const account = await resolveStrapiAccount();
  const userId = account?.id;
  if (!userId) {
    return { items: [], strapiReachable: false };
  }

  const localCal = readLocalCalendarEvents(userId);
  const localTasks = readUserData<any[]>(STORAGE_TASKS_KEY, userId, []);
  const localDailyTasks = readUserData<any[]>(STORAGE_DAILY_TASKS_KEY, userId, []);
  const localHwV4 = readUserData<any[]>(STORAGE_HOMEWORK_V4_KEY, userId, []);
  const localHwV2 = readUserData<any[]>(STORAGE_HOMEWORK_V2_KEY, userId, []);

  let strapiCal: CalendarEventRecord[] = [];
  let strapiTasks: any[] = [];
  let strapiDailyTasks: any[] = [];
  let strapiHw: any[] = [];
  let hwEndpoint: "school-homeworks" | "school-grades" = "school-grades";
  let strapiReachable = false;

  const ownerFilter = `filters[ownerId][$eq]=${encodeURIComponent(userId)}&pagination[pageSize]=100`;

  try {
    const headers = getStrapiAuthHeaders(false);
    const [calRes, tasksRes, dailyRes, hwResult] = await Promise.all([
      fetch(`${API_URL}/api/calendar-events?${ownerFilter}`, { headers, cache: "no-store" }),
      fetch(`${API_URL}/api/tasks?${ownerFilter}`, { headers, cache: "no-store" }),
      fetch(`${API_URL}/api/daily-tasks?${ownerFilter}`, { headers, cache: "no-store" }),
      fetchHomeworkCollection("pagination[pageSize]=100", userId),
    ]);

    hwEndpoint = hwResult.endpoint;

    if (calRes.ok || tasksRes.ok || dailyRes.ok || Boolean(hwResult.res?.ok)) {
      strapiReachable = true;
    }

    if (calRes.ok) {
      const json = await calRes.json().catch(() => null);
      if (Array.isArray(json?.data)) {
        strapiCal = json.data
          .filter((item: any) =>
            belongsToCurrentUser(item?.attributes ?? item, userId, ["title"]),
          )
          .map((item: any) => {
            const attrs = item.attributes ?? item;
            return {
              id: String(attrs.documentId || item.documentId || item.id),
              documentId: attrs.documentId || item.documentId,
              ownerId: userId,
              title: extractOwnerTag(attrs.title || "Событие").cleanText,
              date: attrs.date || fallbackDate,
              time: attrs.time || "12:00",
              location: attrs.location,
              category: String(attrs.category || "Личное"),
              completed: Boolean(attrs.completed),
              sourceType: "calendar",
              sourceId: item.id,
              sourceDocumentId: attrs.documentId || item.documentId,
              sourceEndpoint: "calendar-events",
            };
          });
      }
    }

    if (tasksRes.ok) {
      const json = await tasksRes.json().catch(() => null);
      if (Array.isArray(json?.data)) {
        strapiTasks = json.data.filter((item: any) =>
          belongsToCurrentUser(item?.attributes ?? item, userId, ["Title", "title", "category"]),
        );
      }
    }

    if (dailyRes.ok) {
      const json = await dailyRes.json().catch(() => null);
      if (Array.isArray(json?.data)) {
        strapiDailyTasks = json.data.filter((item: any) =>
          belongsToCurrentUser(item?.attributes ?? item, userId, ["title", "Title"]),
        );
      }
    }

    if (hwResult.res?.ok) {
      const json = await hwResult.res.json().catch(() => null);
      if (Array.isArray(json?.data)) {
        strapiHw = json.data.filter((item: any) =>
          belongsToCurrentUser(item?.attributes ?? item, userId, ["Task", "task", "subject"]),
        );
      }
    }
  } catch {}

  const combined: CalendarEventRecord[] = [...strapiCal];

  for (const loc of localCal) {
    const exists = combined.some(
      (ev) =>
        String(ev.id) === String(loc.id) ||
        (ev.documentId && loc.documentId && ev.documentId === loc.documentId) ||
        (ev.title === loc.title && ev.date === loc.date),
    );
    if (!exists) {
      combined.push({
        ...loc,
        ownerId: userId,
        category: String(loc.category || "Личное"),
        sourceType: "calendar",
        sourceEndpoint: "calendar-events",
      });
    }
  }

  const rawHwList = [...strapiHw, ...localHwV4, ...localHwV2];
  for (const rawHw of rawHwList) {
    const attrs = rawHw.attributes ?? rawHw;
    const subject = extractOwnerTag(attrs.subject || "Предмет").cleanText;
    const taskText = extractOwnerTag(attrs.Task || attrs.task || "Задание").cleanText;
    const title = `ДЗ (${subject}): ${taskText}`;

    const date =
      attrs.day && attrs.month && attrs.year
        ? toIsoDate(Number(attrs.day), Number(attrs.month), Number(attrs.year))
        : parseLooseDateToIso(attrs.date);

    const exists = combined.some(
      (ev) => ev.title === title && ev.date === date,
    );
    if (!exists) {
      combined.push({
        id: `hw-bridge-${rawHw.documentId || rawHw.id || title}-${date}`,
        ownerId: userId,
        title,
        date,
        time: "12:00",
        category: "Школа",
        completed: Boolean(attrs.completed),
        sourceType: "homework",
        sourceId: rawHw.id,
        sourceDocumentId: rawHw.documentId,
        sourceEndpoint: hwEndpoint,
      });
    }
  }

  const rawDailyList = [...strapiDailyTasks, ...localDailyTasks];
  for (const rawDaily of rawDailyList) {
    const attrs = rawDaily.attributes ?? rawDaily;
    const rawTitle = attrs.title || attrs.Title || attrs.name;
    if (!rawTitle) continue;
    const title = extractOwnerTag(rawTitle).cleanText;

    const now = new Date();
    const d = Number(attrs.day ?? now.getDate());
    const m = Number(attrs.month ?? now.getMonth() + 1);
    const y = Number(attrs.year ?? now.getFullYear());
    const date =
      Number.isFinite(d) && Number.isFinite(m) && Number.isFinite(y)
        ? toIsoDate(d, m, y)
        : getTodayIso();

    const exists = combined.some(
      (ev) => ev.title === title && ev.date === date,
    );
    if (!exists) {
      combined.push({
        id: `daily-bridge-${rawDaily.documentId || rawDaily.id || title}-${date}`,
        ownerId: userId,
        title,
        date,
        time: "12:00",
        category: "Ежедневно",
        completed: Boolean(attrs.completed),
        sourceType: "daily-task",
        sourceId: rawDaily.id,
        sourceDocumentId: rawDaily.documentId,
        sourceEndpoint: "daily-tasks",
      });
    }
  }

  const rawTasksList = [...strapiTasks, ...localTasks];
  for (const rawTask of rawTasksList) {
    const attrs = rawTask.attributes ?? rawTask;
    const rawName = extractOwnerTag(attrs.category ?? rawTask.name ?? "").cleanText;
    const rawDesc = extractOwnerTag(attrs.Title ?? attrs.title ?? rawTask.description ?? "").cleanText;
    const title =
      rawName && rawDesc
        ? `${rawName}: ${rawDesc}`
        : rawName || rawDesc || extractOwnerTag(attrs.name || "").cleanText;
    if (!title) continue;

    const rawDateValue = attrs.date || attrs.dueDate;
    const date =
      attrs.day && attrs.month && attrs.year
        ? toIsoDate(Number(attrs.day), Number(attrs.month), Number(attrs.year))
        : rawDateValue
          ? parseLooseDateToIso(rawDateValue)
          : getTodayIso();

    const time =
      typeof attrs.time === "string" && attrs.time.trim()
        ? attrs.time.trim()
        : "12:00";

    const exists = combined.some(
      (ev) => ev.title === title && ev.date === date,
    );
    if (!exists) {
      combined.push({
        id: `task-bridge-${rawTask.documentId || rawTask.id || title}-${date}`,
        ownerId: userId,
        title,
        date,
        time,
        category: String(rawName || "Задача"),
        completed: Boolean(attrs.completed),
        sourceType: "task",
        sourceId: rawTask.id,
        sourceDocumentId: rawTask.documentId,
        sourceEndpoint: "tasks",
      });
    }
  }

  return { items: combined, strapiReachable };
}