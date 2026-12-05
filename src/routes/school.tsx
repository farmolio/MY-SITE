import { createFileRoute } from "@tanstack/react-router";
import { Header } from "../shared/ui/header";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  BookOpen,
  CalendarClock,
  Check,
  Plus,
  Search,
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
} from "../shared/lib/calendarSync";
import { isUserAuthenticated } from "../shared/lib/calendarSync";

export const Route = createFileRoute("/school")({
  component: SchoolPage,
});

interface HomeworkItem {
  id: string | number;
  documentId?: string;
  calendarId?: string;
  subject: string;
  task: string;
  day: number;
  month: number;
  year: number;
  completed: boolean;
}

type SchoolWeekdayKey = "mon" | "tue" | "wed" | "thu" | "fri";

interface DaySchedule {
  key: SchoolWeekdayKey;
  shortLabel: string;
  label: string;
  lessons: string[];
}

const STORAGE_HOMEWORK_KEY = "personal_hub_homework_v4";

const WEEKDAY_LIST: SchoolWeekdayKey[] = ["mon", "tue", "wed", "thu", "fri"];

const SCHEDULE_8B: Record<SchoolWeekdayKey, DaySchedule> = {
  mon: {
    key: "mon",
    shortLabel: "Пн",
    label: "Понедельник (8Б)",
    lessons: [
      "Ағылшын тілі",
      "ДШ (спортзал)",
      "Қазақ тілі",
      "Алгебра",
      "Физика",
      "Көркем еңбек",
      "Сынып сағаты",
      "The world of Abai",
    ],
  },
  tue: {
    key: "tue",
    shortLabel: "Вт",
    label: "Вторник (8Б)",
    lessons: [
      "Орыс тілі",
      "Дүние жүзі тарихы",
      "Қазақ әдебиеті",
      "Химия",
      "Биология",
      "Welcome to GB",
      "Қазақ тілі / әдебиеті",
      "Жол қозғалысы / қауіпсіздік",
    ],
  },
  wed: {
    key: "wed",
    shortLabel: "Ср",
    label: "Среда (8Б)",
    lessons: [
      "Физика",
      "Қазақ тарихы",
      "Алгебра",
      "Ағылшын тілі",
      "География",
      "Информатика",
      "Ағылшын тілі",
      "Қазақ тарихы",
    ],
  },
  thu: {
    key: "thu",
    shortLabel: "Чт",
    label: "Четверг (8Б)",
    lessons: [
      "ДШ (спортзал)",
      "Химия",
      "Орыс тілі",
      "Геометрия",
      "Қазақ тарихы",
      "Қазақ тілі",
      "World influences",
      "Дене шынықтыру / спорт",
    ],
  },
  fri: {
    key: "fri",
    shortLabel: "Пт",
    label: "Пятница (8Б)",
    lessons: [
      "Ағылшын тілі",
      "Қазақ әдебиеті",
      "Орыс тілі",
      "Биология",
      "Алгебра",
      "We speak English",
      "Basic English vocabulary",
    ],
  },
};

function getMondayStart(date: Date): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const jsDay = copy.getDay();
  const diffFromMonday = jsDay === 0 ? -6 : 1 - jsDay;
  copy.setDate(copy.getDate() + diffFromMonday);
  return copy;
}

function getWeekOffset(
  day: number,
  month: number,
  year: number,
  referenceDate: Date,
): number {
  const currentMonday = getMondayStart(referenceDate).getTime();
  const targetMonday = getMondayStart(new Date(year, month - 1, day)).getTime();
  return Math.round((targetMonday - currentMonday) / (7 * 24 * 3600 * 1000));
}

function getWeekdayKeyFromDate(
  day: number,
  month: number,
  year: number,
): SchoolWeekdayKey | null {
  const jsDay = new Date(year, month - 1, day).getDay();
  switch (jsDay) {
    case 1:
      return "mon";
    case 2:
      return "tue";
    case 3:
      return "wed";
    case 4:
      return "thu";
    case 5:
      return "fri";
    default:
      return null;
  }
}

function getAutoSchoolDay(now: Date): {
  dayKey: SchoolWeekdayKey;
  isNextDayAfterFour: boolean;
} {
  const afterFour = now.getHours() >= 16;
  const baseDay = now.getDay();
  const effectiveDay = afterFour ? (baseDay + 1) % 7 : baseDay;

  const mapToSchoolDay = (d: number): SchoolWeekdayKey => {
    switch (d) {
      case 1:
        return "mon";
      case 2:
        return "tue";
      case 3:
        return "wed";
      case 4:
        return "thu";
      case 5:
        return "fri";
      default:
        return "mon";
    }
  };

  return {
    dayKey: mapToSchoolDay(effectiveDay),
    isNextDayAfterFour: afterFour,
  };
}

const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: 8 }, (_, idx) => CURRENT_YEAR + idx);
const MONTH_OPTIONS = Array.from({ length: 12 }, (_, idx) => idx + 1);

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

function SchoolPage() {
  const today = useMemo(() => new Date(), []);
  const defaultYear = Math.max(CURRENT_YEAR, today.getFullYear());
  const defaultMonth = today.getMonth() + 1;
  const maxDefaultDay = getDaysInMonth(defaultMonth, defaultYear);
  const defaultDay = Math.min(today.getDate(), maxDefaultDay);

  const [nowClock, setNowClock] = useState<Date>(() => new Date());
  const autoInfo = useMemo(() => getAutoSchoolDay(nowClock), [nowClock]);

  const [selectedDayKey, setSelectedDayKey] = useState<
    SchoolWeekdayKey | "auto"
  >("auto");
  const activeDayKey: SchoolWeekdayKey =
    selectedDayKey === "auto" ? autoInfo.dayKey : selectedDayKey;
  const activeSchedule = SCHEDULE_8B[activeDayKey];

  const uniqueDayLessons = useMemo(() => {
    return Array.from(new Set(activeSchedule.lessons));
  }, [activeSchedule]);

  const [homeworks, setHomeworks] = useState<HomeworkItem[]>([]);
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
  const [statusNote, setStatusNote] = useState(
    "Проверка подключения к Strapi...",
  );
  const [highlightedHwId, setHighlightedHwId] = useState<
    string | number | null
  >(null);

  const homeworkCardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowClock(new Date());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  if (!isUserAuthenticated()) {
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

  useEffect(() => {
    if (!uniqueDayLessons.includes(hwSubject)) {
      setHwSubject(uniqueDayLessons[0] ?? "");
    }
  }, [uniqueDayLessons, hwSubject]);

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

  const saveLocalHomeworks = (items: HomeworkItem[]) => {
    localStorage.setItem(STORAGE_HOMEWORK_KEY, JSON.stringify(items));
  };

  useEffect(() => {
    const loadHomeworks = async () => {
      let localHw: HomeworkItem[] = [];
      try {
        localHw = JSON.parse(
          localStorage.getItem(STORAGE_HOMEWORK_KEY) || "[]",
        );
      } catch {
        localHw = [];
      }
      if (localHw.length > 0) {
        setHomeworks(localHw);
      }

      try {
        const { res, endpoint } = await fetchHomeworkCollection("sort=id:desc");
        setHwEndpoint(endpoint);
        if (res?.ok) {
          const json = await res.json();
          if (Array.isArray(json?.data)) {
            const now = new Date();
            const mapped: HomeworkItem[] = json.data
              .map((item: any) => {
                const attrs = item.attributes ?? item;
                const localMatch = localHw.find(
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

                return {
                  id: item.id,
                  documentId: item.documentId,
                  calendarId: localMatch?.calendarId,
                  subject: attrs.subject ?? "Предмет",
                  task: attrs.Task ?? attrs.task ?? "Задание",
                  day,
                  month,
                  year,
                  completed: Boolean(
                    attrs.completed ?? localMatch?.completed ?? false,
                  ),
                };
              })
              .filter(
                (h: HomeworkItem) =>
                  Number.isFinite(h.day) &&
                  Number.isFinite(h.month) &&
                  Number.isFinite(h.year) &&
                  h.month >= 1 &&
                  h.month <= 12,
              );

            setHomeworks(mapped);
            saveLocalHomeworks(mapped);
            setStatusNote(`Strapi подключён (ДЗ: ${mapped.length})`);
            return;
          }
        }
        setStatusNote(
          `Strapi ответил ${res?.status ?? "ошибкой"} — используется кэш браузера`,
        );
      } catch (err) {
        console.error("Error loading school homeworks:", err);
        setStatusNote("Strapi недоступен — сохранение в браузере");
      }
    };

    loadHomeworks();
  }, []);

  const handleJumpToHomework = (hw: HomeworkItem) => {
    const key = String(hw.id);
    const el = homeworkCardRefs.current[key];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setHighlightedHwId(hw.id);
      window.setTimeout(() => {
        setHighlightedHwId((current) => (current === hw.id ? null : current));
      }, 1600);
    }
  };

  const handleAddHomework = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    const cleanTask = hwTask.trim();
    const cleanSubject = hwSubject.trim() || uniqueDayLessons[0] || "Предмет";

    if (!cleanTask) {
      setFormError("Напиши, что задали.");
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

    const dateWeekday = getWeekdayKeyFromDate(
      selectedDay,
      selectedMonth,
      selectedYear,
    );
    if (dateWeekday) {
      const dayLessons = SCHEDULE_8B[dateWeekday].lessons;
      const matched = dayLessons.some(
        (lesson) =>
          lesson.toLowerCase() === cleanSubject.toLowerCase() ||
          lesson.toLowerCase().includes(cleanSubject.toLowerCase()) ||
          cleanSubject.toLowerCase().includes(lesson.toLowerCase()),
      );
      if (!matched) {
        setFormError(
          `Внимание: ${formatDateRu(selectedDay, selectedMonth, selectedYear)} — это ${SCHEDULE_8B[dateWeekday].shortLabel}, а в расписании этого дня предмета «${cleanSubject}» нет.`,
        );
      }
    }

    if (isAdding) return;
    setIsAdding(true);

    const calendarId = await createOrUpdateCalendarEvent({
      title: `ДЗ (${cleanSubject}): ${cleanTask}`,
      date: toIsoDate(
        Number(selectedDay),
        Number(selectedMonth),
        Number(selectedYear),
      ),
      time: "12:00",
      category: "Школа",
      completed: false,
    });

    const tempItem: HomeworkItem = {
      id: `hw-local-${Date.now()}`,
      calendarId,
      subject: cleanSubject,
      task: cleanTask,
      day: Number(selectedDay),
      month: Number(selectedMonth),
      year: Number(selectedYear),
      completed: false,
    };

    const nextList = [tempItem, ...homeworks];
    setHomeworks(nextList);
    saveLocalHomeworks(nextList);
    setHwTask("");

    try {
      const res = await fetch(`${API_URL}/api/${hwEndpoint}`, {
        method: "POST",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify({
          data: {
            subject: tempItem.subject,
            Task: tempItem.task,
            day: tempItem.day,
            month: tempItem.month,
            year: tempItem.year,
            completed: false,
          },
        }),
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
        setHomeworks(updated);
        saveLocalHomeworks(updated);
        setStatusNote("Сохранено в Strapi и синхронизировано с календарём");
      } else {
        const reason =
          responseBody?.error?.message || `ошибка Strapi (${res.status})`;
        setFormError(`В Strapi не сохранилось: ${reason}`);
        setStatusNote(
          `Ошибка Strapi (${res.status}) — сохранено в календарь и браузер`,
        );
      }
    } catch {
      setFormError("Нет связи со Strapi — сохранено в календарь и браузер.");
      setStatusNote("Strapi недоступен — сохранено в календарь и браузер");
    } finally {
      setIsAdding(false);
    }
  };

  const handleToggleHomework = async (hw: HomeworkItem) => {
    const nextCompleted = !hw.completed;
    const nextList = homeworks.map((item) =>
      item.id === hw.id ? { ...item, completed: nextCompleted } : item,
    );
    setHomeworks(nextList);
    saveLocalHomeworks(nextList);

    await toggleCalendarEventCompleted(hw.calendarId, nextCompleted);

    const targetId = hw.documentId ?? hw.id;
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
    } catch {
      // Локальное состояние уже обновлено
    }
  };

  const handleDeleteHomework = async (hw: HomeworkItem) => {
    const nextList = homeworks.filter((item) => item.id !== hw.id);
    setHomeworks(nextList);
    saveLocalHomeworks(nextList);

    await deleteCalendarEventById(hw.calendarId);

    const targetId = hw.documentId ?? hw.id;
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
    } catch {
      // Игнорируем ошибку сети
    }
  };

  const activeLessonHomeworks = useMemo(() => {
    const map = new Map<string, HomeworkItem[]>();
    const todayTs = getStartOfToday().getTime();

    for (const hw of homeworks) {
      const hwTs = new Date(hw.year, hw.month - 1, hw.day).getTime();
      if (hwTs < todayTs) continue;

      const hwWeekday = getWeekdayKeyFromDate(hw.day, hw.month, hw.year);
      if (hwWeekday !== activeDayKey) continue;

      const subj = hw.subject.trim().toLowerCase();
      for (const lesson of activeSchedule.lessons) {
        const l = lesson.trim().toLowerCase();
        if (l === subj || l.includes(subj) || subj.includes(l)) {
          const list = map.get(lesson) ?? [];
          list.push(hw);
          map.set(lesson, list);
        }
      }
    }

    return map;
  }, [homeworks, activeDayKey, activeSchedule]);

  const orderedHomeworks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayTs = getStartOfToday().getTime();

    const unique = homeworks.filter(
      (item, idx, arr) =>
        arr.findIndex((other) => String(other.id) === String(item.id)) === idx,
    );

    const filtered = q
      ? unique.filter((hw) => {
          const formatted = formatDateRu(
            hw.day,
            hw.month,
            hw.year,
          ).toLowerCase();
          return (
            hw.subject.toLowerCase().includes(q) ||
            hw.task.toLowerCase().includes(q) ||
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

      const rankA = activeSchedule.lessons.findIndex(
        (l) => l.toLowerCase() === a.subject.trim().toLowerCase(),
      );
      const rankB = activeSchedule.lessons.findIndex(
        (l) => l.toLowerCase() === b.subject.trim().toLowerCase(),
      );
      return (rankA === -1 ? 999 : rankA) - (rankB === -1 ? 999 : rankB);
    });
  }, [homeworks, searchQuery, activeSchedule]);

  const getWeekTag = (hw: HomeworkItem): string | null => {
    const offset = getWeekOffset(hw.day, hw.month, hw.year, nowClock);
    if (offset === 1) return "След. неделя";
    if (offset > 1) return `Через ${offset} нед.`;
    return null;
  };

  return (
    <>
      <style>{`
        @keyframes popCheck {
          0% { transform: scale(0.4); opacity: 0; }
          70% { transform: scale(1.2); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        .animate-check-pop {
          animation: popCheck 0.25s ease-out forwards;
        }
      `}</style>

      <div className="min-h-screen bg-black text-white pb-24 relative font-sans select-none overflow-x-hidden">
        <div
          className="fixed inset-0 pointer-events-none opacity-20"
          style={{
            backgroundImage: `repeating-linear-gradient(
            45deg,
            #dc2626 0,
            #dc2626 2px,
            transparent 0,
            transparent 12px
          )`,
          }}
        />
        <div className="fixed -top-24 -left-24 w-96 h-96 bg-red-600/30 rounded-full blur-3xl pointer-events-none" />

        <Header />

        <div className="text-center pt-5 sm:pt-12 mb-1.5 sm:mb-2 px-3">
          <h1 className="text-xl sm:text-4xl font-bold text-red-600">
            Домашнее задание
          </h1>
        </div>
        <p className="text-center text-[10px] sm:text-xs text-zinc-400 mb-4 sm:mb-6 px-3">
          {statusNote}
        </p>

        <div className="relative z-10 max-w-2xl mx-auto px-2.5 sm:px-4 space-y-3 sm:space-y-6">
          <section className="rounded-xl sm:rounded-2xl border border-zinc-800 bg-zinc-950/90 p-3 sm:p-5 space-y-2.5 sm:space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
              <div className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-red-400">
                <CalendarClock className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span>Расписание: {activeSchedule.label}</span>
              </div>
              <span className="text-[9px] sm:text-[11px] px-2 py-0.5 sm:py-1 rounded-md sm:rounded-lg bg-zinc-900 text-zinc-300 border border-zinc-800">
                {selectedDayKey === "auto"
                  ? autoInfo.isNextDayAfterFour
                    ? "После 16:00 — на завтра"
                    : "До 16:00 — на сегодня"
                  : `Выбран: ${activeSchedule.label}`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedDayKey("auto")}
                className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg sm:rounded-xl text-[10px] sm:text-xs font-semibold transition ${
                  selectedDayKey === "auto"
                    ? "bg-red-600 text-white"
                    : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                Авто
              </button>
              {WEEKDAY_LIST.map((key) => {
                const item = SCHEDULE_8B[key];
                const isSelected =
                  activeDayKey === key && selectedDayKey !== "auto";
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedDayKey(key)}
                    className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg sm:rounded-xl text-[10px] sm:text-xs font-semibold transition ${
                      isSelected
                        ? "bg-red-600 text-white"
                        : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
                    }`}
                  >
                    {item.shortLabel}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-2.5 text-xs sm:text-sm">
              {activeSchedule.lessons.map((lesson, idx) => {
                const lessonHwList = activeLessonHomeworks.get(lesson) ?? [];
                const hasHw = lessonHwList.length > 0;
                return (
                  <div
                    key={`${activeSchedule.key}-${idx}-${lesson}`}
                    className={`rounded-lg sm:rounded-xl border px-2.5 sm:px-3 py-2 sm:py-2.5 space-y-1 ${
                      hasHw
                        ? "border-red-500/60 bg-red-950/25"
                        : "border-zinc-800/80 bg-black/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                        <span className="text-[10px] sm:text-xs font-bold text-red-400 w-4 sm:w-5 shrink-0">
                          {idx + 1}.
                        </span>
                        <span className="text-[11px] sm:text-sm font-semibold text-zinc-100 truncate">
                          {lesson}
                        </span>
                      </div>
                      {hasHw && (
                        <span className="text-[9px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded bg-red-600 text-white shrink-0">
                          ДЗ
                        </span>
                      )}
                    </div>

                    {lessonHwList.map((hw) => (
                      <button
                        key={hw.id}
                        type="button"
                        onClick={() => handleJumpToHomework(hw)}
                        title="Нажми, чтобы перейти к этому ДЗ"
                        className="w-full text-left pl-5 sm:pl-7 pr-1 py-0.5 rounded hover:bg-red-500/10 transition group"
                      >
                        <p
                          className={`text-[10px] sm:text-xs truncate group-hover:text-red-300 ${
                            hw.completed
                              ? "line-through text-emerald-400/80"
                              : "text-zinc-300"
                          }`}
                        >
                          {hw.task}
                        </p>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          </section>

          <form
            onSubmit={handleAddHomework}
            className="rounded-xl sm:rounded-2xl border border-zinc-800 bg-zinc-950/90 p-3 sm:p-4 space-y-2.5 sm:space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3">
              <div>
                <label className="block text-[10px] sm:text-xs font-medium text-zinc-300 mb-1">
                  Предмет
                </label>
                <select
                  value={hwSubject}
                  onChange={(e) => setHwSubject(e.target.value)}
                  className="w-full rounded-lg sm:rounded-xl border border-zinc-800 bg-black px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-sm text-white focus:outline-none focus:border-red-500"
                >
                  {uniqueDayLessons.map((lesson) => (
                    <option key={lesson} value={lesson}>
                      {lesson}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] sm:text-xs font-medium text-zinc-300 mb-1">
                  Что задали
                </label>
                <input
                  type="text"
                  value={hwTask}
                  onChange={(e) => setHwTask(e.target.value)}
                  placeholder="Например: № 142, параграф 5"
                  className="w-full rounded-lg sm:rounded-xl border border-zinc-800 bg-black px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] sm:text-xs font-medium text-zinc-300 mb-1">
                Дата
              </label>
              <div className="grid grid-cols-3 sm:flex items-center gap-1.5 sm:gap-2">
                <select
                  aria-label="День"
                  value={selectedDay}
                  onChange={(e) => setSelectedDay(Number(e.target.value))}
                  className="w-full sm:w-24 rounded-lg sm:rounded-xl border border-zinc-800 bg-black px-2 sm:px-2.5 py-1.5 sm:py-2 text-[11px] sm:text-sm text-white focus:outline-none focus:border-red-500"
                >
                  {availableDays.map((d) => (
                    <option key={d} value={d}>
                      {String(d).padStart(2, "0")}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Месяц"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="w-full sm:w-24 rounded-lg sm:rounded-xl border border-zinc-800 bg-black px-2 sm:px-2.5 py-1.5 sm:py-2 text-[11px] sm:text-sm text-white focus:outline-none focus:border-red-500"
                >
                  {MONTH_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      {String(m).padStart(2, "0")}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Год"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="w-full sm:w-28 rounded-lg sm:rounded-xl border border-zinc-800 bg-black px-2 sm:px-2.5 py-1.5 sm:py-2 text-[11px] sm:text-sm text-white focus:outline-none focus:border-red-500"
                >
                  {YEAR_OPTIONS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>

                <button
                  type="submit"
                  disabled={isAdding}
                  className="col-span-3 sm:col-span-1 sm:ml-auto inline-flex items-center justify-center gap-1 rounded-lg sm:rounded-xl bg-red-600 px-3 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-sm font-semibold text-white hover:bg-red-500 transition shrink-0"
                >
                  <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  Добавить
                </button>
              </div>
            </div>

            {formError && (
              <p className="text-[10px] sm:text-xs text-red-400">{formError}</p>
            )}
          </form>

          <section className="rounded-xl sm:rounded-2xl border border-zinc-800 bg-zinc-950/90 p-3 sm:p-5 space-y-2.5 sm:space-y-3">
            <div className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-red-400">
              <BookOpen className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>Список домашек</span>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск по предмету, заданию или дате..."
                className="w-full rounded-lg sm:rounded-xl border border-zinc-800 bg-black pl-8 sm:pl-10 pr-3 sm:pr-4 py-1.5 sm:py-2 text-[11px] sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
              />
            </div>

            {orderedHomeworks.length === 0 ? (
              <p className="text-[11px] sm:text-sm text-zinc-500 py-2 text-center">
                Ничего не найдено.
              </p>
            ) : (
              <div className="space-y-1.5 sm:space-y-2.5">
                {orderedHomeworks.map((hw) => {
                  const weekTag = getWeekTag(hw);
                  const weekdayKey = getWeekdayKeyFromDate(
                    hw.day,
                    hw.month,
                    hw.year,
                  );
                  const weekdayShort = weekdayKey
                    ? SCHEDULE_8B[weekdayKey].shortLabel
                    : null;
                  const isHighlighted = highlightedHwId === hw.id;

                  return (
                    <div
                      key={hw.id}
                      ref={(el) => {
                        homeworkCardRefs.current[String(hw.id)] = el;
                      }}
                      className={`flex items-start sm:items-center justify-between gap-2 rounded-lg sm:rounded-xl border bg-black/60 p-2 sm:px-3.5 sm:py-3 transition-colors duration-300 ${
                        isHighlighted
                          ? "border-red-400 ring-2 ring-red-500/50 bg-red-950/20"
                          : "border-zinc-800/80"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleHomework(hw)}
                        className="flex items-start sm:items-center gap-2 sm:gap-3 min-w-0 flex-1 text-left"
                      >
                        <span
                          className={`w-4 h-4 sm:w-6 sm:h-6 rounded sm:rounded-lg border flex items-center justify-center shrink-0 mt-0.5 sm:mt-0 transition-colors duration-200 ${
                            hw.completed
                              ? "bg-emerald-500 border-emerald-400 text-black"
                              : "border-zinc-600 bg-zinc-900 text-transparent hover:border-emerald-400"
                          }`}
                        >
                          {hw.completed && (
                            <Check className="w-2.5 h-2.5 sm:w-4 sm:h-4 animate-check-pop" />
                          )}
                        </span>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-[10px] sm:text-xs font-semibold text-red-400">
                              {hw.subject}
                            </p>
                            {weekdayShort && (
                              <span className="text-[9px] sm:text-[10px] px-1.5 py-0.5 rounded bg-zinc-900 text-zinc-400 border border-zinc-800">
                                {weekdayShort}
                              </span>
                            )}
                            {weekTag && (
                              <span className="text-[9px] sm:text-[10px] px-1.5 py-0.5 rounded bg-zinc-900 text-amber-300/80 border border-zinc-800">
                                {weekTag}
                              </span>
                            )}
                          </div>
                          <p
                            className={`text-[11px] sm:text-sm wrap-break-word transition-all duration-200 ${
                              hw.completed
                                ? "line-through text-emerald-400/80"
                                : "text-white"
                            }`}
                          >
                            {hw.task}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-[9px] sm:text-xs px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded bg-zinc-900 text-zinc-300 border border-zinc-800 shrink-0">
                          {formatDateRu(hw.day, hw.month, hw.year)}
                        </span>

                        <button
                          type="button"
                          onClick={() => handleDeleteHomework(hw)}
                          aria-label="Удалить домашку"
                          className="text-zinc-500 hover:text-red-400 transition p-0.5 sm:p-1"
                        >
                          <Trash2 className="w-3 h-3 sm:w-4 sm:h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
