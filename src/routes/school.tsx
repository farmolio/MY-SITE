import { createFileRoute, Link } from "@tanstack/react-router";
import { Header } from "../shared/ui/header";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  CalendarClock,
  Check,
  Clock,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Trash2,
} from "lucide-react";
import {
  API_URL,
  createOrUpdateCalendarEvent,
  deleteCalendarEventById,
  fetchHomeworkCollection,
  getStrapiAuthHeaders,
  toIsoDate,
  toggleCalendarEventCompleted,
  isUserAuthenticated,
} from "../shared/lib/calendarSync";
import {
  getAutoDayForPrefs,
  getWeekdayKeyFromDate,
  loadHubPreferences,
  saveHubPreferences,
  WEEKDAY_ORDER_ALL,
  type HubPreferences,
  type WeekdayKey,
} from "../shared/lib/trackConfig";
import {
  attachOwnerTag,
  belongsToCurrentUser,
  extractOwnerTag,
  readUserData,
  resolveStrapiAccount,
  writeUserData,
  type StrapiAccount,
} from "../shared/lib/accountCloud";

export const Route = createFileRoute("/school")({
  component: SchoolPage,
});

export function WorkPage() {
  return <SchoolPage forcedMode="work" />;
}

export function StudyPage() {
  return <SchoolPage forcedMode="study" />;
}

export type TrackMode = "work" | "study";

export interface ScheduleSlot {
  title: string;
  startTime?: string;
  endTime?: string;
}

export interface LocalDaySchedule {
  key: WeekdayKey;
  label: string;
  shortLabel: string;
  items: ScheduleSlot[];
}

interface TrackItem {
  id: string | number;
  documentId?: string;
  calendarId?: string;
  mode: TrackMode;
  subject: string;
  task: string;
  day: number;
  month: number;
  year: number;
  completed: boolean;
}

const STORAGE_ITEMS_KEY = "personal_hub_track_items_v5";
const STORAGE_MODE_KEY = "personal_hub_selected_mode_v2";
const STORAGE_MODE_SCHEDULES_KEY = "personal_hub_mode_schedules_v5";
const STORAGE_CUSTOM_TITLES_KEY = "personal_hub_custom_titles_v2";

const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: 8 }, (_, idx) => CURRENT_YEAR + idx);
const MONTH_OPTIONS = Array.from({ length: 12 }, (_, idx) => idx + 1);

const DEFAULT_STUDY_SCHEDULE: Record<WeekdayKey, LocalDaySchedule> = {
  mon: {
    key: "mon",
    label: "Понедельник (8Б)",
    shortLabel: "Пн",
    items: [
      { title: "Ағылшын тілі" },
      { title: "ДШ (спортзал)" },
      { title: "Қазақ тілі" },
      { title: "Алгебра" },
      { title: "Физика" },
      { title: "Көркем еңбек" },
      { title: "Сынып сағаты" },
      { title: "The world of Abai" },
    ],
  },
  tue: {
    key: "tue",
    label: "Вторник (8Б)",
    shortLabel: "Вт",
    items: [
      { title: "Геометрия" },
      { title: "Орыс тілі" },
      { title: "Биология" },
      { title: "Тарих" },
      { title: "Ағылшын тілі" },
      { title: "Информатика" },
      { title: "География" },
    ],
  },
  wed: {
    key: "wed",
    label: "Среда (8Б)",
    shortLabel: "Ср",
    items: [
      { title: "Алгебра" },
      { title: "Химия" },
      { title: "Қазақ әдебиеті" },
      { title: "ДШ (спортзал)" },
      { title: "Физика" },
      { title: "Құқық негіздері" },
      { title: "Ағылшын тілі" },
    ],
  },
  thu: {
    key: "thu",
    label: "Четверг (8Б)",
    shortLabel: "Чт",
    items: [
      { title: "Геометрия" },
      { title: "Орыс әдебиеті" },
      { title: "Физика" },
      { title: "Биология" },
      { title: "Қазақ тілі" },
      { title: "География" },
      { title: "Информатика" },
    ],
  },
  fri: {
    key: "fri",
    label: "Пятница (8Б)",
    shortLabel: "Пт",
    items: [
      { title: "Алгебра" },
      { title: "Химия" },
      { title: "Тарих" },
      { title: "Ағылшын тілі" },
      { title: "ДШ (спортзал)" },
      { title: "Көркем еңбек" },
    ],
  },
  sat: {
    key: "sat",
    label: "Суббота",
    shortLabel: "Сб",
    items: [],
  },
  sun: {
    key: "sun",
    label: "Воскресенье",
    shortLabel: "Вс",
    items: [],
  },
};

const DEFAULT_WORK_SCHEDULE: Record<WeekdayKey, LocalDaySchedule> = {
  mon: {
    key: "mon",
    label: "Понедельник",
    shortLabel: "Пн",
    items: [
      { title: "Планёрка и задачи дня" },
      { title: "Основной блок работы" },
      { title: "Созвоны / коммуникации" },
      { title: "Код / документы / отчёты" },
      { title: "Проверка прогресса" },
      { title: "Итоги дня" },
    ],
  },
  tue: {
    key: "tue",
    label: "Вторник",
    shortLabel: "Вт",
    items: [
      { title: "Утренний фокус" },
      { title: "Разработка / задачи" },
      { title: "Встречи и правки" },
      { title: "Тестирование / ревью" },
      { title: "Синхронизация" },
      { title: "Подготовка на завтра" },
    ],
  },
  wed: {
    key: "wed",
    label: "Среда",
    shortLabel: "Ср",
    items: [
      { title: "Приоритетные задачи" },
      { title: "Глубокий фокус-блок" },
      { title: "Обсуждение деталей" },
      { title: "Операционка и заявки" },
      { title: "Оптимизация процессов" },
      { title: "Фиксация результатов" },
    ],
  },
  thu: {
    key: "thu",
    label: "Четверг",
    shortLabel: "Чт",
    items: [
      { title: "Фокус на ключевой задаче" },
      { title: "Работа с клиентами / командой" },
      { title: "Документация и данные" },
      { title: "Закрытие хвостов" },
      { title: "Ревью и сверка" },
      { title: "Итоги четверга" },
    ],
  },
  fri: {
    key: "fri",
    label: "Пятница",
    shortLabel: "Пт",
    items: [
      { title: "Закрытие недельных задач" },
      { title: "Отчёт за неделю" },
      { title: "Разбор бэклога" },
      { title: "План на следующую неделю" },
      { title: "Чистка задач" },
    ],
  },
  sat: {
    key: "sat",
    label: "Суббота",
    shortLabel: "Сб",
    items: [{ title: "Дополнительные задачи" }],
  },
  sun: {
    key: "sun",
    label: "Воскресенье",
    shortLabel: "Вс",
    items: [{ title: "Подготовка к неделе" }],
  },
};

function formatSlotInterval(slot: ScheduleSlot): string {
  const start = slot.startTime?.trim() || "";
  const end = slot.endTime?.trim() || "";
  if (start && end) return `${start} - ${end}`;
  if (start) return `с ${start}`;
  if (end) return `до ${end}`;
  return "";
}

function normalizeSlot(raw: unknown): ScheduleSlot {
  if (typeof raw === "string") {
    return { title: raw, startTime: "", endTime: "" };
  }
  if (raw && typeof raw === "object") {
    const obj = raw as {
      title?: unknown;
      startTime?: unknown;
      endTime?: unknown;
      time?: unknown;
    };
    return {
      title: String(obj.title ?? ""),
      startTime:
        typeof obj.startTime === "string"
          ? obj.startTime
          : typeof obj.time === "string"
            ? obj.time
            : "",
      endTime: typeof obj.endTime === "string" ? obj.endTime : "",
    };
  }
  return { title: "", startTime: "", endTime: "" };
}

function cloneScheduleMap(
  source: Partial<Record<WeekdayKey, Partial<LocalDaySchedule>>>,
  fallback: Record<WeekdayKey, LocalDaySchedule>,
): Record<WeekdayKey, LocalDaySchedule> {
  const out = {} as Record<WeekdayKey, LocalDaySchedule>;
  for (const key of WEEKDAY_ORDER_ALL) {
    const base = fallback[key];
    const src = source[key];
    const rawItems = Array.isArray(src?.items) ? src.items : base.items;
    out[key] = {
      key: base.key,
      label:
        typeof src?.label === "string" && src.label.trim()
          ? src.label
          : base.label,
      shortLabel:
        typeof src?.shortLabel === "string" && src.shortLabel.trim()
          ? src.shortLabel
          : base.shortLabel,
      items: rawItems
        .map(normalizeSlot)
        .filter((slot) => slot.title.trim().length > 0),
    };
  }
  return out;
}

function getDaysInMonth(month: number, year: number): number {
  return new Date(year, month, 0).getDate();
}

function formatDateRu(day: number, month: number, year: number): string {
  const dd = String(day).padStart(2, "0");
  const mm = String(month).padStart(2, "0");
  const yy = String(year).slice(-2);
  return `${dd}.${mm}.${yy}`;
}

function getStartOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function detectModeFromSubject(
  subject: string,
  workSchedule: Record<WeekdayKey, LocalDaySchedule>,
  studySchedule: Record<WeekdayKey, LocalDaySchedule>,
): TrackMode {
  const clean = subject.trim().toLowerCase();
  const inWork = WEEKDAY_ORDER_ALL.some((k) =>
    workSchedule[k].items.some(
      (slot) => slot.title.trim().toLowerCase() === clean,
    ),
  );
  if (inWork) return "work";

  const inStudy = WEEKDAY_ORDER_ALL.some((k) =>
    studySchedule[k].items.some(
      (slot) => slot.title.trim().toLowerCase() === clean,
    ),
  );
  if (inStudy) return "study";

  return "study";
}

function SchoolPage({ forcedMode }: { forcedMode?: TrackMode } = {}) {
  const today = useMemo(() => new Date(), []);
  const defaultYear = Math.max(CURRENT_YEAR, today.getFullYear());
  const defaultMonth = today.getMonth() + 1;
  const maxDefaultDay = getDaysInMonth(defaultMonth, defaultYear);
  const defaultDay = Math.min(today.getDate(), maxDefaultDay);

  const [account, setAccount] = useState<StrapiAccount | null>(null);

  const [selectedMode, setSelectedMode] = useState<TrackMode>(() => {
    if (forcedMode) return forcedMode;
    try {
      const saved = localStorage.getItem(STORAGE_MODE_KEY);
      return saved === "work" ? "work" : "study";
    } catch {
      return "study";
    }
  });

  useEffect(() => {
    if (forcedMode) {
      setSelectedMode(forcedMode);
    }
  }, [forcedMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MODE_KEY, selectedMode);
    } catch {}
  }, [selectedMode]);

  const [customTitles, setCustomTitles] = useState<{
    work: string;
    study: string;
  }>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_CUSTOM_TITLES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          work:
            typeof parsed?.work === "string" && parsed.work.trim()
              ? parsed.work.trim()
              : "Работа",
          study:
            typeof parsed?.study === "string" && parsed.study.trim()
              ? parsed.study.trim()
              : "Учёба",
        };
      }
    } catch {}
    return { work: "Работа", study: "Учёба" };
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_CUSTOM_TITLES_KEY,
        JSON.stringify(customTitles),
      );
    } catch {}
  }, [customTitles]);

  const [modeSchedules, setModeSchedules] = useState<{
    work: Record<WeekdayKey, LocalDaySchedule>;
    study: Record<WeekdayKey, LocalDaySchedule>;
  }>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_MODE_SCHEDULES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.work && parsed?.study) {
          return {
            work: cloneScheduleMap(parsed.work, DEFAULT_WORK_SCHEDULE),
            study: cloneScheduleMap(parsed.study, DEFAULT_STUDY_SCHEDULE),
          };
        }
      }
    } catch {}

    const hubPrefs = loadHubPreferences();
    return {
      work: cloneScheduleMap({}, DEFAULT_WORK_SCHEDULE),
      study: cloneScheduleMap(
        (hubPrefs.schedule as Record<string, any>) ?? {},
        DEFAULT_STUDY_SCHEDULE,
      ),
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_MODE_SCHEDULES_KEY,
        JSON.stringify(modeSchedules),
      );
    } catch {}
  }, [modeSchedules]);

  const [prefs, setPrefs] = useState<HubPreferences>(() => {
    const loaded = loadHubPreferences();
    return {
      ...loaded,
      rolloverHour: loaded.rolloverHour ?? 16,
      autoRolloverEnabled: loaded.autoRolloverEnabled ?? true,
      includeWeekendsInSchedule: false,
    };
  });

  useEffect(() => {
    const compatSchedule = {} as HubPreferences["schedule"];
    for (const key of WEEKDAY_ORDER_ALL) {
      compatSchedule[key] = {
        ...modeSchedules.study[key],
        items: modeSchedules.study[key].items.map((s) => s.title),
      };
    }
    saveHubPreferences({
      ...prefs,
      schedule: compatSchedule,
    });
  }, [prefs, modeSchedules.study]);

  const activeTitle =
    selectedMode === "work" ? customTitles.work : customTitles.study;
  const activeRouteLabel = selectedMode === "work" ? "/work" : "/study";
  const activeScheduleMap =
    selectedMode === "work" ? modeSchedules.work : modeSchedules.study;

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [editDayKey, setEditDayKey] = useState<WeekdayKey>("mon");
  const [newSlotText, setNewSlotText] = useState("");
  const [newSlotStart, setNewSlotStart] = useState("");
  const [newSlotEnd, setNewSlotEnd] = useState("");

  const [nowClock, setNowClock] = useState<Date>(() => new Date());
  const autoInfo = useMemo(
    () => getAutoDayForPrefs(nowClock, prefs),
    [nowClock, prefs],
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowClock(new Date());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const visibleWeekdays = useMemo(() => {
    if (prefs.includeWeekendsInSchedule) return WEEKDAY_ORDER_ALL;
    return WEEKDAY_ORDER_ALL.filter((k) => k !== "sat" && k !== "sun");
  }, [prefs.includeWeekendsInSchedule]);

  const [selectedDayKey, setSelectedDayKey] = useState<WeekdayKey | "auto">(
    "auto",
  );

  const activeDayKey: WeekdayKey =
    selectedDayKey === "auto" ? autoInfo.dayKey : selectedDayKey;

  const activeSchedule: LocalDaySchedule =
    activeScheduleMap[activeDayKey] || activeScheduleMap.mon;

  const uniqueDaySlots: string[] = useMemo(() => {
    const base = Array.from(
      new Set(activeSchedule.items.map((slot) => slot.title)),
    );
    return base.length > 0 ? base : [activeTitle];
  }, [activeSchedule, activeTitle]);

  const [items, setItems] = useState<TrackItem[]>([]);
  const [hwEndpoint, setHwEndpoint] = useState<
    "school-homeworks" | "school-grades"
  >("school-grades");
  const [hwSubject, setHwSubject] = useState<string>("");
  const [hwTask, setHwTask] = useState("");
  const [selectedDay, setSelectedDay] = useState<number>(defaultDay);
  const [selectedMonth, setSelectedMonth] = useState<number>(defaultMonth);
  const [selectedYear, setSelectedYear] = useState<number>(defaultYear);

  const [formError, setFormError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [isAdding, setIsAdding] = useState(false);
  const [statusNote, setStatusNote] = useState("Проверка связи...");
  const [highlightedId, setHighlightedId] = useState<string | number | null>(
    null,
  );

  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    if (!uniqueDaySlots.includes(hwSubject)) {
      setHwSubject(uniqueDaySlots[0] ?? activeTitle);
    }
  }, [uniqueDaySlots, hwSubject, activeTitle]);

  const availableDays = useMemo(() => {
    const count = getDaysInMonth(selectedMonth, selectedYear);
    return Array.from({ length: count }, (_, i) => i + 1);
  }, [selectedMonth, selectedYear]);

  useEffect(() => {
    const maxDay = getDaysInMonth(selectedMonth, selectedYear);
    if (selectedDay > maxDay) {
      setSelectedDay(maxDay);
    }
  }, [selectedMonth, selectedYear, selectedDay]);

  const saveLocalItems = (next: TrackItem[], uid?: string) => {
    writeUserData(STORAGE_ITEMS_KEY, uid, next);
  };

  useEffect(() => {
    let alive = true;

    const loadItems = async () => {
      const acc = await resolveStrapiAccount();
      if (!alive) return;
      setAccount(acc);

      const localList = readUserData<TrackItem[]>(
        STORAGE_ITEMS_KEY,
        acc?.id,
        [],
      );
      if (localList.length > 0) {
        setItems(localList);
      }

      try {
        const { res, endpoint } = await fetchHomeworkCollection("sort=id:desc");
        if (!alive) return;
        setHwEndpoint(endpoint);

        if (res?.ok) {
          const json = await res.json();
          if (Array.isArray(json?.data)) {
            const now = new Date();
            const mapped: TrackItem[] = json.data
              .filter((row: any) =>
                belongsToCurrentUser(row?.attributes ?? row, acc?.id, [
                  "Task",
                  "task",
                  "subject",
                ]),
              )
              .map((item: any) => {
                const attrs = item.attributes ?? item;
                const localMatch = localList.find(
                  (h) =>
                    (item.documentId && h.documentId === item.documentId) ||
                    h.id === item.id,
                );
                const day = Number(
                  attrs.day ?? localMatch?.day ?? now.getDate(),
                );
                const month = Number(
                  attrs.month ?? localMatch?.month ?? now.getMonth() + 1,
                );
                const rawYear = Number(
                  attrs.year ?? localMatch?.year ?? now.getFullYear(),
                );
                const year = rawYear < 100 ? 2000 + rawYear : rawYear;

                const subject = String(attrs.subject ?? "Предмет");
                const cleanTask = extractOwnerTag(
                  attrs.Task ?? attrs.task ?? "Задача",
                ).cleanText;

                const resolvedMode: TrackMode =
                  localMatch?.mode ??
                  detectModeFromSubject(
                    subject,
                    modeSchedules.work,
                    modeSchedules.study,
                  );

                return {
                  id: item.id,
                  documentId: item.documentId,
                  calendarId: localMatch?.calendarId,
                  mode: resolvedMode,
                  subject,
                  task: cleanTask,
                  day,
                  month,
                  year,
                  completed: Boolean(
                    attrs.completed ?? localMatch?.completed ?? false,
                  ),
                };
              })
              .filter(
                (h: TrackItem) =>
                  Number.isFinite(h.day) &&
                  Number.isFinite(h.month) &&
                  Number.isFinite(h.year) &&
                  h.month >= 1 &&
                  h.month <= 12,
              );

            setItems(mapped);
            saveLocalItems(mapped, acc?.id);
            setStatusNote(`Strapi подключён (${activeTitle}: ${mapped.length})`);
            return;
          }
        }
        setStatusNote(`Кэш · ${res?.status ?? "offline"}`);
      } catch {
        setStatusNote("Локально");
      }
    };

    loadItems();
    return () => {
      alive = false;
    };
  }, [activeTitle, modeSchedules.work, modeSchedules.study]);

  const modeFilteredItems = useMemo(
    () => items.filter((item) => item.mode === selectedMode),
    [items, selectedMode],
  );

  const activeSlotItems = useMemo(() => {
    const map = new Map<string, TrackItem[]>();
    const todayTs = getStartOfToday().getTime();

    for (const item of modeFilteredItems) {
      const itemTs = new Date(item.year, item.month - 1, item.day).getTime();
      if (itemTs < todayTs) continue;

      const itemWeekday = getWeekdayKeyFromDate(item.day, item.month, item.year);
      if (itemWeekday !== activeDayKey) continue;

      const subj = item.subject.trim().toLowerCase();
      for (const slot of activeSchedule.items) {
        const s = slot.title.trim().toLowerCase();
        if (s === subj || s.includes(subj) || subj.includes(s)) {
          const list = map.get(slot.title) ?? [];
          list.push(item);
          map.set(slot.title, list);
        }
      }
    }

    return map;
  }, [modeFilteredItems, activeDayKey, activeSchedule]);

  const orderedItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayTs = getStartOfToday().getTime();

    const unique = modeFilteredItems.filter(
      (item, idx, arr) =>
        arr.findIndex((other) => String(other.id) === String(item.id)) === idx,
    );

    const filtered = q
      ? unique.filter((item) => {
          const formatted = formatDateRu(
            item.day,
            item.month,
            item.year,
          ).toLowerCase();
          return (
            item.subject.toLowerCase().includes(q) ||
            item.task.toLowerCase().includes(q) ||
            formatted.includes(q)
          );
        })
      : unique;

    return [...filtered].sort((a, b) => {
      const tsA = new Date(a.year, a.month - 1, a.day).getTime();
      const tsB = new Date(b.year, b.month - 1, b.day).getTime();
      const isPastA = tsA < todayTs;
      const isPastB = tsB < todayTs;
      if (isPastA !== isPastB) return isPastA ? 1 : -1;
      if (tsA !== tsB) return tsA - tsB;

      const rankA = activeSchedule.items.findIndex(
        (l) => l.title.toLowerCase() === a.subject.trim().toLowerCase(),
      );
      const rankB = activeSchedule.items.findIndex(
        (l) => l.title.toLowerCase() === b.subject.trim().toLowerCase(),
      );
      return (rankA === -1 ? 999 : rankA) - (rankB === -1 ? 999 : rankB);
    });
  }, [modeFilteredItems, searchQuery, activeSchedule]);

  if (!isUserAuthenticated()) {
    return (
      <div className="min-h-screen pb-28 px-4 pt-20">
        <Header />
        <div className="surface-card max-w-md mx-auto rounded-2xl p-6 text-center space-y-4">
          <span className="text-[11px] font-mono uppercase tracking-widest text-red-400">
            AUTH REQUIRED
          </span>
          <h1 className="text-xl font-extrabold text-red-400">Доступ закрыт</h1>
          <p className="text-xs text-zinc-400">
            Войди в свой аккаунт, чтобы видеть расписание и задачи.
          </p>
          <Link
            to="/profile"
            className="inline-block rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 px-5 py-2.5 text-xs font-bold text-white transition"
          >
            Перейти в профиль
          </Link>
        </div>
      </div>
    );
  }

  const handleAddSlotToDay = () => {
    const clean = newSlotText.trim();
    if (!clean) return;

    setModeSchedules((prev) => ({
      ...prev,
      [selectedMode]: {
        ...prev[selectedMode],
        [editDayKey]: {
          ...prev[selectedMode][editDayKey],
          items: [
            ...prev[selectedMode][editDayKey].items,
            {
              title: clean,
              startTime: newSlotStart,
              endTime: newSlotEnd,
            },
          ],
        },
      },
    }));
    setNewSlotText("");
    setNewSlotStart("");
    setNewSlotEnd("");
  };

  const handleUpdateSlotTime = (
    dayKey: WeekdayKey,
    index: number,
    field: "startTime" | "endTime",
    value: string,
  ) => {
    setModeSchedules((prev) => ({
      ...prev,
      [selectedMode]: {
        ...prev[selectedMode],
        [dayKey]: {
          ...prev[selectedMode][dayKey],
          items: prev[selectedMode][dayKey].items.map((slot, idx) =>
            idx === index ? { ...slot, [field]: value } : slot,
          ),
        },
      },
    }));
  };

  const handleRemoveSlotFromDay = (dayKey: WeekdayKey, index: number) => {
    setModeSchedules((prev) => ({
      ...prev,
      [selectedMode]: {
        ...prev[selectedMode],
        [dayKey]: {
          ...prev[selectedMode][dayKey],
          items: prev[selectedMode][dayKey].items.filter(
            (_, idx) => idx !== index,
          ),
        },
      },
    }));
  };

  const handleResetModeSchedule = () => {
    setModeSchedules((prev) => ({
      ...prev,
      [selectedMode]: cloneScheduleMap(
        {},
        selectedMode === "work"
          ? DEFAULT_WORK_SCHEDULE
          : DEFAULT_STUDY_SCHEDULE,
      ),
    }));
    setCustomTitles((prev) => ({
      ...prev,
      [selectedMode]: selectedMode === "work" ? "Работа" : "Учёба",
    }));
    setSelectedDayKey("auto");
  };

  const handleJumpToItem = (item: TrackItem) => {
    const el = cardRefs.current[String(item.id)];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setHighlightedId(item.id);
      window.setTimeout(() => {
        setHighlightedId((curr) => (curr === item.id ? null : curr));
      }, 1600);
    }
  };

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    const cleanTask = hwTask.trim();
    const cleanSubject = hwSubject.trim() || uniqueDaySlots[0] || activeTitle;

    if (!cleanTask) {
      setFormError("Напиши, что задали или нужно сделать.");
      return;
    }

    const maxDays = getDaysInMonth(selectedMonth, selectedYear);
    if (selectedDay < 1 || selectedDay > maxDays) {
      setFormError(`В выбранном месяце максимум ${maxDays} дн.`);
      return;
    }

    const targetDate = new Date(selectedYear, selectedMonth - 1, selectedDay);
    const startOfToday = getStartOfToday();
    if (targetDate.getTime() < startOfToday.getTime()) {
      setFormError(
        `Эта дата уже прошла (сегодня ${formatDateRu(
          startOfToday.getDate(),
          startOfToday.getMonth() + 1,
          startOfToday.getFullYear(),
        )}). Выбери сегодня или дату в будущем.`,
      );
      return;
    }

    if (isAdding) return;
    setIsAdding(true);

    const matchedSlot = activeSchedule.items.find(
      (s) => s.title.trim().toLowerCase() === cleanSubject.toLowerCase(),
    );
    const slotTime = matchedSlot?.startTime || "09:00";

    const calendarId = await createOrUpdateCalendarEvent({
      title: `${activeTitle} · ${cleanSubject}: ${cleanTask}`,
      date: toIsoDate(
        Number(selectedDay),
        Number(selectedMonth),
        Number(selectedYear),
      ),
      time: slotTime,
      category: activeTitle,
      completed: false,
    });

    const tempItem: TrackItem = {
      id: `hw-local-${Date.now()}`,
      calendarId,
      mode: selectedMode,
      subject: cleanSubject,
      task: cleanTask,
      day: Number(selectedDay),
      month: Number(selectedMonth),
      year: Number(selectedYear),
      completed: false,
    };

    const nextList = [tempItem, ...items];
    setItems(nextList);
    saveLocalItems(nextList, account?.id);
    setHwTask("");

    try {
      const payloadData: Record<string, any> = {
        subject: tempItem.subject,
        Task: attachOwnerTag(tempItem.task, account?.id),
        day: tempItem.day,
        month: tempItem.month,
        year: tempItem.year,
        completed: false,
      };
      if (account?.id) {
        payloadData.ownerId = String(account.id);
      }

      const res = await fetch(`${API_URL}/api/${hwEndpoint}`, {
        method: "POST",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify({ data: payloadData }),
      });

      const responseBody = await res.json().catch(() => null);
      if (res.ok && responseBody?.data) {
        const createdItem = responseBody.data;
        const updated = nextList.map((item) =>
          item.id === tempItem.id
            ? {
                ...item,
                id: createdItem.id,
                documentId: createdItem.documentId,
              }
            : item,
        );
        setItems(updated);
        saveLocalItems(updated, account?.id);
        setStatusNote(
          `Strapi подключён (${activeTitle}: ${updated.filter((x) => x.mode === selectedMode).length})`,
        );
      }
    } catch {
      setFormError("Нет связи со Strapi — сохранено в календарь и кеш аккаунта.");
    } finally {
      setIsAdding(false);
    }
  };

  const handleToggleItem = async (item: TrackItem) => {
    const nextCompleted = !item.completed;
    const nextList = items.map((i) =>
      i.id === item.id ? { ...i, completed: nextCompleted } : i,
    );
    setItems(nextList);
    saveLocalItems(nextList, account?.id);
    await toggleCalendarEventCompleted(item.calendarId, nextCompleted);

    const targetId = item.documentId ?? item.id;
    if (
      String(targetId).startsWith("hw-local-") ||
      String(targetId).startsWith("local-")
    ) {
      return;
    }

    try {
      await fetch(`${API_URL}/api/${hwEndpoint}/${targetId}`, {
        method: "PUT",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify({ data: { completed: nextCompleted } }),
      });
    } catch {}
  };

  const handleDeleteItem = async (item: TrackItem) => {
    const nextList = items.filter((i) => i.id !== item.id);
    setItems(nextList);
    saveLocalItems(nextList, account?.id);
    await deleteCalendarEventById(item.calendarId);

    const targetId = item.documentId ?? item.id;
    if (
      String(targetId).startsWith("hw-local-") ||
      String(targetId).startsWith("local-")
    ) {
      return;
    }

    try {
      await fetch(`${API_URL}/api/${hwEndpoint}/${targetId}`, {
        method: "DELETE",
        headers: getStrapiAuthHeaders(false),
      });
    } catch {}
  };

  return (
    <div className="min-h-screen pb-28 select-none">
      <Header />

      <main className="max-w-3xl mx-auto px-3.5 sm:px-6 pt-5 sm:pt-8 space-y-4 sm:space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-black/70 border border-white/10">
            <button
              type="button"
              onClick={() => setSelectedMode("study")}
              className={`px-3 py-1 rounded-lg font-bold transition ${
                selectedMode === "study"
                  ? "bg-red-600 text-white"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              {customTitles.study}
            </button>
            <button
              type="button"
              onClick={() => setSelectedMode("work")}
              className={`px-3 py-1 rounded-lg font-bold transition ${
                selectedMode === "work"
                  ? "bg-red-600 text-white"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              {customTitles.work}
            </button>
            <Link
              to="/school"
              search={{ mode: selectedMode }}
              className="ml-1 px-2.5 py-1 rounded-lg bg-zinc-900 text-zinc-300 border border-white/10 font-mono text-[11px] hover:text-white transition"
            >
              {activeRouteLabel}
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono text-zinc-400 truncate">
              {statusNote}
            </span>
            <button
              type="button"
              onClick={() => setIsSettingsOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-zinc-900/90 hover:bg-zinc-800 border border-white/10 text-xs font-semibold text-zinc-200 transition"
            >
              <Settings2 className="w-3.5 h-3.5 text-red-400" />
              <span>Настроить</span>
            </button>
          </div>
        </div>

        {isSettingsOpen && (
          <section className="surface-card rounded-2xl p-4 sm:p-5 space-y-4 border border-white/10">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white">
                Настройки расписания · {activeTitle} ({activeRouteLabel})
              </h2>
              <button
                type="button"
                onClick={handleResetModeSchedule}
                className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-400 hover:text-red-300 transition"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Сброс</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Название для «{selectedMode === "work" ? "Работа" : "Учёба"}»
                </label>
                <input
                  type="text"
                  value={activeTitle}
                  onChange={(e) =>
                    setCustomTitles((prev) => ({
                      ...prev,
                      [selectedMode]: e.target.value,
                    }))
                  }
                  className="w-full rounded-xl border border-white/10 bg-black/70 px-3 py-2 text-xs text-white focus:outline-none focus:border-red-500"
                />
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Порог часа (следующий день)
                </label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={prefs.rolloverHour}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      rolloverHour: Math.min(
                        23,
                        Math.max(0, Number(e.target.value) || 0),
                      ),
                    }))
                  }
                  className="w-full rounded-xl border border-white/10 bg-black/70 px-3 py-2 text-xs font-mono text-white tabular focus:outline-none focus:border-red-500"
                />
              </div>

              <div className="flex flex-col justify-end gap-2">
                <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefs.autoRolloverEnabled}
                    onChange={(e) =>
                      setPrefs((p) => ({
                        ...p,
                        autoRolloverEnabled: e.target.checked,
                      }))
                    }
                    className="rounded accent-red-500"
                  />
                  <span>Авто-переключение после {prefs.rolloverHour}:00</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefs.includeWeekendsInSchedule}
                    onChange={(e) =>
                      setPrefs((p) => ({
                        ...p,
                        includeWeekendsInSchedule: e.target.checked,
                      }))
                    }
                    className="rounded accent-red-500"
                  />
                  <span>Показывать Сб и Вс</span>
                </label>
              </div>
            </div>

            <div className="pt-3 border-t border-white/10 space-y-2.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                {WEEKDAY_ORDER_ALL.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setEditDayKey(key)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold transition ${
                      editDayKey === key
                        ? "bg-red-600 text-white"
                        : "bg-black/60 text-zinc-400 border border-white/10"
                    }`}
                  >
                    {activeScheduleMap[key].shortLabel}
                  </button>
                ))}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={newSlotText}
                  onChange={(e) => setNewSlotText(e.target.value)}
                  placeholder={`Добавить пункт в ${activeScheduleMap[editDayKey].label}...`}
                  className="flex-1 rounded-xl border border-white/10 bg-black/70 px-3 py-2 text-xs text-white focus:outline-none focus:border-red-500"
                />
                <div className="flex items-center gap-1.5">
                  <input
                    type="time"
                    aria-label="Время начала"
                    value={newSlotStart}
                    onChange={(e) => setNewSlotStart(e.target.value)}
                    className="rounded-xl border border-white/10 bg-black/70 px-2.5 py-2 text-xs font-mono text-white tabular focus:outline-none focus:border-red-500"
                  />
                  <span className="text-xs text-zinc-500">-</span>
                  <input
                    type="time"
                    aria-label="Время окончания"
                    value={newSlotEnd}
                    onChange={(e) => setNewSlotEnd(e.target.value)}
                    className="rounded-xl border border-white/10 bg-black/70 px-2.5 py-2 text-xs font-mono text-white tabular focus:outline-none focus:border-red-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddSlotToDay}
                  className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition shrink-0"
                >
                  Добавить
                </button>
              </div>

              <div className="space-y-1.5">
                {activeScheduleMap[editDayKey].items.map((slot, idx) => (
                  <div
                    key={`${editDayKey}-${idx}-${slot.title}`}
                    className="flex items-center justify-between gap-2 rounded-xl bg-black/70 border border-white/10 px-3 py-1.5 text-xs text-zinc-200"
                  >
                    <span className="truncate">{slot.title}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="time"
                        aria-label={`Начало для ${slot.title}`}
                        value={slot.startTime || ""}
                        onChange={(e) =>
                          handleUpdateSlotTime(
                            editDayKey,
                            idx,
                            "startTime",
                            e.target.value,
                          )
                        }
                        className="rounded-lg border border-white/10 bg-zinc-900 px-2 py-1 text-[11px] font-mono text-white tabular focus:outline-none focus:border-red-500"
                      />
                      <span className="text-zinc-500">-</span>
                      <input
                        type="time"
                        aria-label={`Конец для ${slot.title}`}
                        value={slot.endTime || ""}
                        onChange={(e) =>
                          handleUpdateSlotTime(
                            editDayKey,
                            idx,
                            "endTime",
                            e.target.value,
                          )
                        }
                        className="rounded-lg border border-white/10 bg-zinc-900 px-2 py-1 text-[11px] font-mono text-white tabular focus:outline-none focus:border-red-500"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveSlotFromDay(editDayKey, idx)}
                        aria-label="Удалить пункт"
                        className="text-zinc-500 hover:text-red-400 px-1"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        <section className="surface-card rounded-2xl p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm sm:text-base font-bold text-white">
              <CalendarClock className="w-4 h-4 text-red-400 shrink-0" />
              <span>
                Расписание: {activeSchedule.label} · {activeTitle}
              </span>
            </div>

            <span className="text-[11px] font-mono px-2.5 py-1 rounded-lg bg-zinc-900/90 text-zinc-300 border border-white/10 tabular">
              {selectedDayKey === "auto"
                ? prefs.autoRolloverEnabled
                  ? autoInfo.isNextDayTriggered
                    ? `После ${prefs.rolloverHour}:00 — на завтра`
                    : `До ${prefs.rolloverHour}:00 — на сегодня`
                  : "Авто выкл."
                : `Ручной — ${activeSchedule.shortLabel}`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedDayKey("auto")}
              className={`px-3 py-1 rounded-xl text-xs font-bold transition ${
                selectedDayKey === "auto"
                  ? "bg-red-600 text-white"
                  : "bg-black/60 text-zinc-300 border border-white/10 hover:bg-white/5"
              }`}
            >
              Авто
            </button>
            {visibleWeekdays.map((key) => {
              const dayObj = activeScheduleMap[key];
              const isSelected =
                activeDayKey === key && selectedDayKey !== "auto";
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedDayKey(key)}
                  className={`px-3 py-1 rounded-xl text-xs font-semibold transition ${
                    isSelected
                      ? "bg-red-600 text-white"
                      : "bg-black/60 text-zinc-300 border border-white/10 hover:bg-white/5"
                  }`}
                >
                  {dayObj.shortLabel}
                </button>
              );
            })}
          </div>

          {activeSchedule.items.length === 0 ? (
            <p className="text-xs text-zinc-500 py-3 text-center">
              На этот день пункты ещё не добавлены.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {activeSchedule.items.map((slot, idx) => {
                const slotList = activeSlotItems.get(slot.title) ?? [];
                const hasItems = slotList.length > 0;
                const intervalLabel = formatSlotInterval(slot);

                return (
                  <div
                    key={`${activeSchedule.key}-${idx}-${slot.title}`}
                    className={`rounded-xl border px-3.5 py-2.5 space-y-1 transition ${
                      hasItems
                        ? "border-red-500/45 bg-red-950/20"
                        : "border-white/10 bg-black/55"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-xs font-mono font-bold text-red-400 w-4 shrink-0 tabular">
                          {idx + 1}.
                        </span>
                        <span className="text-xs sm:text-sm font-semibold text-zinc-100 truncate">
                          {slot.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {intervalLabel && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-900 text-zinc-300 border border-white/10 tabular">
                            <Clock className="w-2.5 h-2.5 text-red-400" />
                            {intervalLabel}
                          </span>
                        )}
                        {hasItems && (
                          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-red-600 text-white tabular">
                            {slotList.length}
                          </span>
                        )}
                      </div>
                    </div>

                    {slotList.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => handleJumpToItem(entry)}
                        className="w-full text-left pl-6 pr-1 py-0.5 rounded hover:bg-white/5 transition group"
                      >
                        <p
                          className={`text-[11px] truncate group-hover:text-red-300 ${
                            entry.completed
                              ? "line-through text-zinc-400"
                              : "text-zinc-300"
                          }`}
                        >
                          {entry.task}
                        </p>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <form
          onSubmit={handleAddItem}
          className="surface-card rounded-2xl p-4 sm:p-5 space-y-3.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-zinc-200 mb-1.5">
                {activeTitle} (пункт расписания)
              </label>
              <select
                value={hwSubject}
                onChange={(e) => setHwSubject(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-black/75 px-3 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-red-500"
              >
                {uniqueDaySlots.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-200 mb-1.5">
                Что задали / задача ({activeTitle})
              </label>
              <input
                type="text"
                value={hwTask}
                onChange={(e) => setHwTask(e.target.value)}
                placeholder="Например: № 142, параграф 5"
                className="w-full rounded-xl border border-white/10 bg-black/75 px-3 py-2.5 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="w-full sm:w-auto">
              <label className="block text-xs font-bold text-zinc-200 mb-1.5">
                Дата
              </label>
              <div className="grid grid-cols-3 gap-2 font-mono tabular">
                <select
                  aria-label="День"
                  value={selectedDay}
                  onChange={(e) => setSelectedDay(Number(e.target.value))}
                  className="rounded-xl border border-white/10 bg-black/75 px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-red-500"
                >
                  {availableDays.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Месяц"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="rounded-xl border border-white/10 bg-black/75 px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-red-500"
                >
                  {MONTH_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Год"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="rounded-xl border border-white/10 bg-black/75 px-3 py-2 text-xs sm:text-sm text-white focus:outline-none focus:border-red-500"
                >
                  {YEAR_OPTIONS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={isAdding}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-500 px-5 py-2.5 text-xs sm:text-sm font-bold text-white transition shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Добавить</span>
            </button>
          </div>

          {formError && <p className="text-xs text-red-400">{formError}</p>}
        </form>

        <section className="surface-card rounded-2xl p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <BookOpen className="w-4 h-4 text-red-400" />
              <span>Список записей · {activeTitle}</span>
            </div>
            <span className="text-xs font-mono text-zinc-400 tabular">
              {orderedItems.length}
            </span>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск по предмету, заданию или дате..."
              className="w-full rounded-xl border border-white/10 bg-black/75 pl-10 pr-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
            />
          </div>

          {orderedItems.length === 0 ? (
            <p className="text-xs text-zinc-500 py-4 text-center">
              Ничего не найдено.
            </p>
          ) : (
            <div className="space-y-2">
              {orderedItems.map((item) => {
                const isHighlighted = highlightedId === item.id;
                return (
                  <div
                    key={item.id}
                    ref={(el) => {
                      cardRefs.current[String(item.id)] = el;
                    }}
                    className={`flex items-start justify-between gap-2.5 rounded-xl border bg-black/60 p-3 transition-colors duration-300 ${
                      isHighlighted
                        ? "border-red-400 ring-2 ring-red-500/40 bg-red-950/20"
                        : "border-white/10 hover:border-red-500/35"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleItem(item)}
                      className="flex items-start gap-2.5 min-w-0 flex-1 text-left"
                    >
                      <span
                        className={`w-5 h-5 rounded-md flex items-center justify-center mt-0.5 shrink-0 transition ${
                          item.completed
                            ? "bg-red-600 text-white"
                            : "border border-zinc-600 bg-zinc-900 text-transparent"
                        }`}
                      >
                        {item.completed && (
                          <Check className="w-3.5 h-3.5 stroke-3 animate-check-pop" />
                        )}
                      </span>

                      <div className="min-w-0">
                        <p className="text-xs font-bold text-red-400">
                          {item.subject}
                        </p>
                        <p
                          className={`text-xs sm:text-sm mt-0.5 ${
                            item.completed
                              ? "line-through text-zinc-400"
                              : "text-zinc-100"
                          }`}
                        >
                          {item.task}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-zinc-900 text-zinc-300 border border-white/10 tabular">
                        {formatDateRu(item.day, item.month, item.year)}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleDeleteItem(item)}
                        aria-label="Удалить запись"
                        className="text-zinc-500 hover:text-red-400 transition p-1 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}