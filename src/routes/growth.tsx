import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Header } from "../shared/ui/header";
import {
  CalendarClock,
  Check,
  Clock,
  Dumbbell,
  Plus,
  Settings2,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  createOrUpdateCalendarEvent,
  deleteCalendarEventById,
  getTodayIso,
  isUserAuthenticated,
  toggleCalendarEventCompleted,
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
  getActiveStrapiAccount,
  getCachedStrapiAccount,
  getLastSyncError,
  pullAccountRecords,
  readScopedLocal,
  removeAccountRecord,
  upsertAccountRecord,
  writeScopedLocal,
  type CloudMeta,
  type StrapiAccountUser,
} from "../shared/lib/universalStrapiSync";

export const Route = createFileRoute("/growth")({
  component: GrowthPage,
});

interface DayPlanSlot {
  id: string;
  weekday: WeekdayKey;
  title: string;
  startTime: string;
  endTime: string;
  cloudId?: string | number;
  cloudDocumentId?: string;
}

type DayPlansMap = Record<WeekdayKey, DayPlanSlot[]>;
type SessionOverall = "Топ" | "Норм" | "Тяжело";

interface GrowthSessionItem {
  id: string;
  planTitle: string;
  startTime: string;
  endTime: string;
  workoutType: string;
  feelingBefore: string;
  feelingAfter: string;
  overall: SessionOverall;
  comment: string;
  dateIso: string;
  completed: boolean;
  calendarId?: string;
  cloudId?: string | number;
  cloudDocumentId?: string;
}

const EMPTY_PLANS: DayPlansMap = {
  mon: [],
  tue: [],
  wed: [],
  thu: [],
  fri: [],
  sat: [],
  sun: [],
};

function calcDurationMinutes(start: string, end: string): number {
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  if (
    [sh, sm, eh, em].some((n) => Number.isNaN(n)) ||
    sh < 0 ||
    sh > 23 ||
    eh < 0 ||
    eh > 23
  ) {
    return 0;
  }
  let diff = eh * 60 + em - (sh * 60 + sm);
  if (diff < 0) diff += 24 * 60;
  return diff;
}

const hasCloudId = (item: CloudMeta) =>
  Boolean(item.cloudDocumentId || item.cloudId);

const accountLabel = (user: StrapiAccountUser) =>
  `${user.username || `ID ${user.id}`} · Облако`;

function flattenPlans(plans: DayPlansMap): DayPlanSlot[] {
  return WEEKDAY_ORDER_ALL.flatMap((key) => plans[key] || []);
}

function groupPlansByWeekday(slots: DayPlanSlot[]): DayPlansMap {
  const grouped: DayPlansMap = {
    mon: [],
    tue: [],
    wed: [],
    thu: [],
    fri: [],
    sat: [],
    sun: [],
  };
  for (const slot of slots) {
    const weekday =
      slot.weekday && grouped[slot.weekday] ? slot.weekday : "mon";
    grouped[weekday].push({ ...slot, weekday });
  }
  return grouped;
}

function withPlanCloudMeta(
  plans: DayPlansMap,
  slotId: string,
  meta: CloudMeta,
): DayPlansMap {
  const next: DayPlansMap = { ...plans };
  for (const key of WEEKDAY_ORDER_ALL) {
    next[key] = (plans[key] || []).map((slot) =>
      slot.id === slotId
        ? {
            ...slot,
            cloudId: meta.cloudId,
            cloudDocumentId: meta.cloudDocumentId,
          }
        : slot,
    );
  }
  return next;
}

/**
 * Облако — главный источник данных, но записи, которые ещё не дошли до
 * сервера (у них нет cloudId), выбрасывать нельзя: раньше они пропадали
 * при первой же перезагрузке страницы.
 */
function mergeWithCloud<T extends CloudMeta & { id: string }>(
  local: T[],
  remote: T[],
  inFlight: Set<string>,
): { merged: T[]; unsynced: T[] } {
  const remoteIds = new Set(remote.map((item) => item.id));
  const kept = local.filter(
    (item) => !hasCloudId(item) && !remoteIds.has(item.id),
  );
  return {
    merged: [...remote, ...kept],
    unsynced: kept.filter((item) => !inFlight.has(item.id)),
  };
}

async function pushRecord<T extends CloudMeta & { id: string }>(
  scope: string,
  ownerId: string,
  item: T,
  inFlight: Set<string>,
): Promise<CloudMeta | null> {
  inFlight.add(item.id);
  try {
    return await upsertAccountRecord(scope, ownerId, item, {
      cloudId: item.cloudId,
      cloudDocumentId: item.cloudDocumentId,
    });
  } finally {
    inFlight.delete(item.id);
  }
}

function GrowthPage() {
  const todayIso = useMemo(() => getTodayIso(), []);
  const [prefs] = useState<HubPreferences>(() => loadHubPreferences());
  const [nowClock, setNowClock] = useState<Date>(() => new Date());

  // Аккаунт берём из кэша профиля сразу, не дожидаясь сети: бэкенд на Render
  // может просыпаться до минуты, и всё, что успели добавить за это время,
  // раньше оставалось только в браузере, а потом затиралось ответом сервера.
  const cachedUser = useMemo(() => getCachedStrapiAccount(), []);
  const [account, setAccount] = useState<StrapiAccountUser | null>(cachedUser);
  const [syncLabel, setSyncLabel] = useState<string>(
    cachedUser ? accountLabel(cachedUser) : "Облако Strapi",
  );
  const [syncError, setSyncError] = useState<string | null>(null);

  const [dayPlans, setDayPlans] = useState<DayPlansMap>(() =>
    readScopedLocal<DayPlansMap>("growth_plans", cachedUser?.id, EMPTY_PLANS),
  );
  const [isPlanEditorOpen, setIsPlanEditorOpen] = useState(true);
  // Новый план по умолчанию попадает в день, который сейчас открыт на экране
  // (раньше всегда был «Пн», и план «пропадал» в другом дне)
  const [editDayKey, setEditDayKey] = useState<WeekdayKey>(
    () => getAutoDayForPrefs(new Date(), prefs).dayKey,
  );
  const [newPlanTitle, setNewPlanTitle] = useState("");
  const [newPlanStart, setNewPlanStart] = useState("17:20");
  const [newPlanEnd, setNewPlanEnd] = useState("19:00");

  const autoInfo = useMemo(
    () => getAutoDayForPrefs(nowClock, prefs),
    [nowClock, prefs],
  );
  const [selectedDayKey, setSelectedDayKey] = useState<WeekdayKey | "auto">(
    "auto",
  );
  const activeDayKey: WeekdayKey =
    selectedDayKey === "auto" ? autoInfo.dayKey : selectedDayKey;
  const activeScheduleMeta = prefs.schedule[activeDayKey] || prefs.schedule.mon;
  const currentDayPlans = dayPlans[activeDayKey] || [];

  const [sessions, setSessions] = useState<GrowthSessionItem[]>(() =>
    readScopedLocal<GrowthSessionItem[]>(
      "growth_sessions",
      cachedUser?.id,
      [],
    ),
  );

  // Свежие копии состояния для асинхронной синхронизации
  const dayPlansRef = useRef(dayPlans);
  dayPlansRef.current = dayPlans;
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  // id записей, которые прямо сейчас уходят на сервер, — чтобы не отправить дважды
  const pushingIdsRef = useRef<Set<string>>(new Set());

  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [planTitle, setPlanTitle] = useState("");
  const [startTime, setStartTime] = useState("17:20");
  const [endTime, setEndTime] = useState("19:00");
  const [workoutType, setWorkoutType] = useState("");
  const [feelingBefore, setFeelingBefore] = useState("");
  const [feelingAfter, setFeelingAfter] = useState("");
  const [overall, setOverall] = useState<SessionOverall>("Норм");
  const [comment, setComment] = useState("");
  const [filterOverall, setFilterOverall] = useState<"Все" | SessionOverall>(
    "Все",
  );

  useEffect(() => {
    saveHubPreferences(prefs);
  }, [prefs]);

  useEffect(() => {
    writeScopedLocal("growth_plans", account?.id, dayPlans);
  }, [dayPlans, account?.id]);

  useEffect(() => {
    writeScopedLocal("growth_sessions", account?.id, sessions);
  }, [sessions, account?.id]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowClock(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const reportSyncOk = useCallback((user: StrapiAccountUser) => {
    setSyncError(null);
    setSyncLabel(accountLabel(user));
  }, []);

  const reportSyncFailure = useCallback(() => {
    setSyncError(getLastSyncError() ?? "нет связи с сервером");
    setSyncLabel("Облако: ошибка");
  }, []);

  // Подтягиваем облако и догоняем то, что не успело уйти на сервер
  const syncWithCloud = useCallback(async () => {
    if (!isUserAuthenticated()) return;
    setSyncLabel("Синхронизация…");

    const user = await getActiveStrapiAccount(true);
    if (!user) {
      reportSyncFailure();
      return;
    }
    setAccount((prev) => (prev?.id === user.id ? prev : user));

    const [remotePlanRows, remoteSessionRows] = await Promise.all([
      pullAccountRecords<DayPlanSlot>("growth_plans", user.id),
      pullAccountRecords<GrowthSessionItem>("growth_sessions", user.id),
    ]);

    let failed = !remotePlanRows || !remoteSessionRows;

    if (remotePlanRows) {
      const remotePlans: DayPlanSlot[] = remotePlanRows.map((row) => ({
        ...row.data,
        id: row.id,
        cloudId: row.cloudId,
        cloudDocumentId: row.cloudDocumentId,
      }));
      const { merged, unsynced } = mergeWithCloud(
        flattenPlans(dayPlansRef.current),
        remotePlans,
        pushingIdsRef.current,
      );
      const grouped = groupPlansByWeekday(merged);
      setDayPlans(grouped);
      writeScopedLocal("growth_plans", user.id, grouped);

      for (const slot of unsynced) {
        const meta = await pushRecord(
          "growth_plans",
          user.id,
          slot,
          pushingIdsRef.current,
        );
        if (meta) {
          setDayPlans((prev) => withPlanCloudMeta(prev, slot.id, meta));
        } else {
          failed = true;
        }
      }
    }

    if (remoteSessionRows) {
      const remoteSessions: GrowthSessionItem[] = remoteSessionRows.map(
        (row) => ({
          ...row.data,
          id: row.id,
          cloudId: row.cloudId,
          cloudDocumentId: row.cloudDocumentId,
        }),
      );
      const { merged, unsynced } = mergeWithCloud(
        sessionsRef.current,
        remoteSessions,
        pushingIdsRef.current,
      );
      setSessions(merged);
      writeScopedLocal("growth_sessions", user.id, merged);

      for (const item of unsynced) {
        const meta = await pushRecord(
          "growth_sessions",
          user.id,
          item,
          pushingIdsRef.current,
        );
        if (meta) {
          setSessions((prev) =>
            prev.map((s) =>
              s.id === item.id
                ? {
                    ...s,
                    cloudId: meta.cloudId,
                    cloudDocumentId: meta.cloudDocumentId,
                  }
                : s,
            ),
          );
        } else {
          failed = true;
        }
      }
    }

    if (failed) {
      reportSyncFailure();
    } else {
      reportSyncOk(user);
    }
  }, [reportSyncFailure, reportSyncOk]);

  useEffect(() => {
    void syncWithCloud();
    // Вернулась сеть — догоняем несохранённое
    const onOnline = () => void syncWithCloud();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [syncWithCloud]);

  useEffect(() => {
    if (currentDayPlans.length > 0) {
      const first = currentDayPlans[0];
      setSelectedPlanId(first.id);
      setPlanTitle((prev) => prev || first.title);
      setStartTime(first.startTime || "17:20");
      setEndTime(first.endTime || "19:00");
    } else {
      setSelectedPlanId("__custom__");
    }
  }, [activeDayKey]);

  const syncPlan = async (slot: DayPlanSlot) => {
    pushingIdsRef.current.add(slot.id);
    try {
      const owner = account ?? (await getActiveStrapiAccount());
      if (!owner) {
        reportSyncFailure();
        return;
      }
      const meta = await pushRecord(
        "growth_plans",
        owner.id,
        slot,
        pushingIdsRef.current,
      );
      if (!meta) {
        reportSyncFailure();
        return;
      }
      setDayPlans((prev) => withPlanCloudMeta(prev, slot.id, meta));
      reportSyncOk(owner);
    } finally {
      pushingIdsRef.current.delete(slot.id);
    }
  };

  const syncSession = async (item: GrowthSessionItem) => {
    pushingIdsRef.current.add(item.id);
    try {
      const owner = account ?? (await getActiveStrapiAccount());
      if (!owner) {
        reportSyncFailure();
        return;
      }
      const meta = await pushRecord(
        "growth_sessions",
        owner.id,
        item,
        pushingIdsRef.current,
      );
      if (!meta) {
        reportSyncFailure();
        return;
      }
      setSessions((prev) =>
        prev.map((s) =>
          s.id === item.id
            ? {
                ...s,
                cloudId: meta.cloudId,
                cloudDocumentId: meta.cloudDocumentId,
              }
            : s,
        ),
      );
      reportSyncOk(owner);
    } finally {
      pushingIdsRef.current.delete(item.id);
    }
  };

  const handleAddDayPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = newPlanTitle.trim();
    if (!cleanTitle) return;

    const slot: DayPlanSlot = {
      id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      weekday: editDayKey,
      title: cleanTitle,
      startTime: newPlanStart || "17:20",
      endTime: newPlanEnd || "19:00",
    };

    setDayPlans((prev) => ({
      ...prev,
      [editDayKey]: [...(prev[editDayKey] || []), slot],
    }));

    if (editDayKey === activeDayKey) {
      setSelectedPlanId(slot.id);
      setPlanTitle(slot.title);
      setStartTime(slot.startTime);
      setEndTime(slot.endTime);
    } else {
      // План ушёл в другой день — открываем его, иначе он выглядит «пропавшим»
      setSelectedDayKey(editDayKey);
    }

    setNewPlanTitle("");
    await syncPlan(slot);
  };

  const handleDeleteDayPlan = async (dayKey: WeekdayKey, slotId: string) => {
    const target = (dayPlans[dayKey] || []).find((s) => s.id === slotId);
    setDayPlans((prev) => ({
      ...prev,
      [dayKey]: (prev[dayKey] || []).filter((s) => s.id !== slotId),
    }));
    if (selectedPlanId === slotId) {
      setSelectedPlanId("__custom__");
    }
    if (target) {
      const removed = await removeAccountRecord({
        cloudId: target.cloudId,
        cloudDocumentId: target.cloudDocumentId,
      });
      if (!removed) reportSyncFailure();
    }
  };

  const handleChoosePlanFromDropdown = (value: string) => {
    setSelectedPlanId(value);
    if (value === "__custom__") return;
    const found = currentDayPlans.find((p) => p.id === value);
    if (found) {
      setPlanTitle(found.title);
      setStartTime(found.startTime);
      setEndTime(found.endTime);
    }
  };

  const todaySessions = useMemo(
    () => sessions.filter((s) => s.dateIso === todayIso),
    [sessions, todayIso],
  );

  const completedTodayMinutes = useMemo(
    () =>
      todaySessions
        .filter((s) => s.completed)
        .reduce(
          (acc, cur) => acc + calcDurationMinutes(cur.startTime, cur.endTime),
          0,
        ),
    [todaySessions],
  );

  const visibleSessions = useMemo(() => {
    if (filterOverall === "Все") return sessions;
    return sessions.filter((s) => s.overall === filterOverall);
  }, [sessions, filterOverall]);

  if (!isUserAuthenticated()) {
    return (
      <div className="min-h-screen pb-28 px-4 pt-20">
        <Header />
        <div className="surface-card max-w-md mx-auto rounded-2xl p-6 text-center space-y-4">
          <span className="text-[11px] font-mono uppercase tracking-widest text-violet-400">
            AUTH REQUIRED
          </span>
          <h1 className="text-xl font-extrabold text-red-400">Доступ закрыт</h1>
          <p className="text-xs text-zinc-400">
            Войди в свой аккаунт Strapi, чтобы синхронизировать данные в облаке.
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

  const handleAddSession = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosenPlan =
      selectedPlanId && selectedPlanId !== "__custom__"
        ? currentDayPlans.find((p) => p.id === selectedPlanId)
        : undefined;

    const finalTitle = planTitle.trim() || chosenPlan?.title || "Тренировка";
    const finalStart = startTime || chosenPlan?.startTime || "17:20";
    const finalEnd = endTime || chosenPlan?.endTime || "19:00";
    const cleanType = workoutType.trim() || "Тренировка";

    const calendarId = await createOrUpdateCalendarEvent({
      title: `${finalTitle} (${finalStart}–${finalEnd}) · ${cleanType} · ${overall}`,
      date: todayIso,
      time: finalStart,
      category: "Спорт",
      completed: false,
    });

    const newItem: GrowthSessionItem = {
      id: `growth-${Date.now()}`,
      planTitle: finalTitle,
      startTime: finalStart,
      endTime: finalEnd,
      workoutType: cleanType,
      feelingBefore: feelingBefore.trim(),
      feelingAfter: feelingAfter.trim(),
      overall,
      comment: comment.trim(),
      dateIso: todayIso,
      completed: false,
      calendarId,
    };

    setSessions((prev) => [newItem, ...prev]);
    setFeelingBefore("");
    setFeelingAfter("");
    setComment("");

    await syncSession(newItem);
  };

  const handleToggleSession = async (item: GrowthSessionItem) => {
    const nextCompleted = !item.completed;
    const updatedItem = { ...item, completed: nextCompleted };
    setSessions((prev) =>
      prev.map((s) => (s.id === item.id ? updatedItem : s)),
    );
    await toggleCalendarEventCompleted(item.calendarId, nextCompleted);
    await syncSession(updatedItem);
  };

  const handleDeleteSession = async (item: GrowthSessionItem) => {
    setSessions((prev) => prev.filter((s) => s.id !== item.id));
    await deleteCalendarEventById(item.calendarId);
    const removed = await removeAccountRecord({
      cloudId: item.cloudId,
      cloudDocumentId: item.cloudDocumentId,
    });
    if (!removed) reportSyncFailure();
  };

  return (
    <div className="min-h-screen pb-28 select-none">
      <Header />

      <main className="max-w-3xl mx-auto px-3 sm:px-6 pt-4 sm:pt-9 space-y-3.5 sm:space-y-6">
        <header className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest text-violet-400">
              <Dumbbell className="w-3 h-3 shrink-0" />
              <span>Раздел Спорт</span>
              <span className="text-zinc-700">/</span>
              <button
                type="button"
                onClick={() => void syncWithCloud()}
                title={syncError ?? "Синхронизировать с облаком"}
                className={`truncate ${
                  syncError
                    ? "text-red-400"
                    : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {syncLabel}
              </button>
            </div>
            <h1 className="text-lg sm:text-2xl font-extrabold tracking-tight text-white mt-0.5 truncate">
              План и журнал тренировок
            </h1>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="px-2.5 py-1 rounded-full bg-violet-500/15 border border-violet-500/25 text-[11px] font-mono text-violet-300 tabular">
              {completedTodayMinutes}м
            </span>
            <button
              type="button"
              onClick={() => setIsPlanEditorOpen((o) => !o)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-zinc-900/90 hover:bg-zinc-800 border border-white/10 text-xs font-semibold text-zinc-200 transition"
            >
              <Settings2 className="w-3.5 h-3.5 text-violet-400" />
              <span className="hidden xs:inline">План</span>
            </button>
          </div>
        </header>

        {syncError && (
          <div className="rounded-xl border border-red-500/30 bg-red-950/40 px-3 py-2 text-[11px] text-red-300 flex items-start justify-between gap-2">
            <span className="min-w-0 break-words">
              Не удалось синхронизировать с облаком: {syncError}. Изменения
              пока сохранены только на этом устройстве.
            </span>
            <button
              type="button"
              onClick={() => void syncWithCloud()}
              className="shrink-0 font-semibold text-red-200 underline underline-offset-2"
            >
              Повторить
            </button>
          </div>
        )}

        {/* План дня */}
        <section className="surface-card rounded-2xl p-3.5 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-white min-w-0">
              <span className="w-2 h-2 rounded-full bg-violet-500 shrink-0" />
              <CalendarClock className="w-4 h-4 text-violet-400 shrink-0" />
              <span className="truncate">
                План дня · {activeScheduleMeta.label}
              </span>
            </div>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-300 border border-violet-500/20 tabular shrink-0">
              {selectedDayKey === "auto"
                ? prefs.autoRolloverEnabled && autoInfo.isNextDayTriggered
                  ? `>${prefs.rolloverHour}:00 · Завтра`
                  : "Сегодня"
                : activeScheduleMeta.shortLabel}
            </span>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => {
                setSelectedDayKey("auto");
                setEditDayKey(autoInfo.dayKey);
              }}
              className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold transition shrink-0 ${
                selectedDayKey === "auto"
                  ? "bg-gradient-to-r from-red-600 to-rose-600 text-white"
                  : "bg-black/60 text-zinc-300 border border-white/10"
              }`}
            >
              Авто
            </button>
            {WEEKDAY_ORDER_ALL.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setSelectedDayKey(key);
                  setEditDayKey(key);
                }}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold transition shrink-0 ${
                  activeDayKey === key && selectedDayKey !== "auto"
                    ? "bg-gradient-to-r from-red-600 to-rose-600 text-white"
                    : "bg-black/60 text-zinc-300 border border-white/10"
                }`}
              >
                {prefs.schedule[key].shortLabel}
              </button>
            ))}
          </div>

          {isPlanEditorOpen && (
            <form
              onSubmit={handleAddDayPlan}
              className="pt-2 border-t border-white/10 space-y-2"
            >
              <div className="flex items-center gap-1 flex-wrap">
                {WEEKDAY_ORDER_ALL.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setEditDayKey(key)}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono transition ${
                      editDayKey === key
                        ? "bg-violet-600 text-white"
                        : "bg-black/60 text-zinc-400 border border-white/10"
                    }`}
                  >
                    {prefs.schedule[key].shortLabel}
                  </button>
                ))}
                <span className="text-[11px] text-zinc-400 ml-1">
                  {prefs.schedule[editDayKey].label}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  value={newPlanTitle}
                  onChange={(e) => setNewPlanTitle(e.target.value)}
                  placeholder="Фехтование, Английский..."
                  className="col-span-2 sm:col-span-6 rounded-xl border border-white/10 bg-black/70 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                />
                <input
                  type="time"
                  value={newPlanStart}
                  onChange={(e) => setNewPlanStart(e.target.value)}
                  aria-label="Время начала"
                  className="sm:col-span-2 rounded-xl border border-white/10 bg-black/70 px-2 py-2 text-xs font-mono text-white tabular focus:outline-none focus:border-violet-500"
                />
                <input
                  type="time"
                  value={newPlanEnd}
                  onChange={(e) => setNewPlanEnd(e.target.value)}
                  aria-label="Время окончания"
                  className="sm:col-span-2 rounded-xl border border-white/10 bg-black/70 px-2 py-2 text-xs font-mono text-white tabular focus:outline-none focus:border-violet-500"
                />
                <button
                  type="submit"
                  className="col-span-2 sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold py-2 px-3 transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>План</span>
                </button>
              </div>
            </form>
          )}

          {currentDayPlans.length === 0 ? (
            <p className="text-xs text-zinc-500 py-1.5 text-center">
              На этот день планов пока нет.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {currentDayPlans.map((slot, idx) => {
                const dur = calcDurationMinutes(slot.startTime, slot.endTime);
                const isPicked = selectedPlanId === slot.id;
                return (
                  <div
                    key={slot.id}
                    className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 transition ${
                      isPicked
                        ? "border-violet-500/60 bg-violet-950/25"
                        : "border-white/10 bg-black/55"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleChoosePlanFromDropdown(slot.id)}
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs font-bold text-violet-400">
                          {idx + 1}.
                        </span>
                        <span className="text-xs sm:text-sm font-semibold text-white truncate">
                          {slot.title}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-mono text-zinc-300 tabular">
                        <Clock className="w-3 h-3 text-red-300 shrink-0" />
                        <span>
                          {slot.startTime}–{slot.endTime}
                        </span>
                        {dur > 0 && (
                          <span className="text-zinc-500">({dur}м)</span>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteDayPlan(activeDayKey, slot.id)}
                      aria-label="Удалить план"
                      className="text-zinc-500 hover:text-red-400 p-1 rounded-lg transition shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Компактная запись тренировки */}
        <form
          onSubmit={handleAddSession}
          className="surface-card-red rounded-2xl p-3.5 sm:p-5 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Dumbbell className="w-4 h-4 text-red-400" />
              <h2 className="text-xs sm:text-sm font-bold text-white">
                Запись тренировки
              </h2>
            </div>

            <div className="flex items-center gap-1">
              {(["Топ", "Норм", "Тяжело"] as const).map((mood) => (
                <button
                  key={mood}
                  type="button"
                  onClick={() => setOverall(mood)}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold transition ${
                    overall === mood
                      ? "bg-red-600 text-white"
                      : "bg-black/60 text-zinc-400 border border-white/10"
                  }`}
                >
                  {mood}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              value={selectedPlanId}
              onChange={(e) => handleChoosePlanFromDropdown(e.target.value)}
              aria-label="План дня"
              className="w-full rounded-xl bg-black/70 border border-white/10 px-3 py-2 text-xs text-white focus:outline-none focus:border-red-500"
            >
              {currentDayPlans.map((p) => (
                <option key={p.id} value={p.id}>
                  План: {p.title} ({p.startTime}–{p.endTime})
                </option>
              ))}
              <option value="__custom__">Свой блок</option>
            </select>

            <input
              type="text"
              value={planTitle}
              onChange={(e) => setPlanTitle(e.target.value)}
              placeholder="Название (если своё)"
              className="w-full rounded-xl bg-black/70 border border-white/10 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <input
              type="text"
              value={workoutType}
              onChange={(e) => setWorkoutType(e.target.value)}
              placeholder="Тип (свободно)"
              aria-label="Тип тренировки"
              className="col-span-2 sm:col-span-1 rounded-xl bg-black/70 border border-white/10 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
            />
            <input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              aria-label="Начало"
              className="rounded-xl bg-black/70 border border-white/10 px-2.5 py-2 text-xs font-mono text-white tabular focus:outline-none focus:border-red-500"
            />
            <input
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              aria-label="Конец"
              className="rounded-xl bg-black/70 border border-white/10 px-2.5 py-2 text-xs font-mono text-white tabular focus:outline-none focus:border-red-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={feelingBefore}
              onChange={(e) => setFeelingBefore(e.target.value)}
              placeholder="Состояние до..."
              className="rounded-xl bg-black/70 border border-white/10 px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
            />
            <input
              type="text"
              value={feelingAfter}
              onChange={(e) => setFeelingAfter(e.target.value)}
              placeholder="Состояние после..."
              className="rounded-xl bg-black/70 border border-white/10 px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
            />
          </div>

          <input
            type="text"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Комментарий себе..."
            className="w-full rounded-xl bg-black/70 border border-white/10 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
          />

          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-lg shadow-red-950/60 transition"
          >
            <Plus className="w-4 h-4" />
            <span>Сохранить</span>
          </button>
        </form>

        {/* Журнал тренировок */}
        <section className="surface-card rounded-2xl p-3.5 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-white">
              <Sparkles className="w-4 h-4 text-violet-400" />
              <span>Журнал тренировок</span>
            </div>

            <div className="flex items-center gap-1">
              {(["Все", "Топ", "Норм", "Тяжело"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilterOverall(tab)}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold transition ${
                    filterOverall === tab
                      ? "bg-violet-600 text-white"
                      : "bg-black/60 text-zinc-400 border border-white/10"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          {visibleSessions.length === 0 ? (
            <p className="text-xs text-zinc-500 py-2 text-center">
              Записей пока нет.
            </p>
          ) : (
            <div className="space-y-2">
              {visibleSessions.map((item) => {
                const [y, m, d] = item.dateIso.split("-").map(Number);
                const wd =
                  y && m && d
                    ? prefs.schedule[getWeekdayKeyFromDate(d, m, y)]?.shortLabel
                    : undefined;
                const dur = calcDurationMinutes(item.startTime, item.endTime);

                return (
                  <div
                    key={item.id}
                    className="rounded-xl bg-black/60 border border-white/10 hover:border-violet-500/35 p-3 flex items-start justify-between gap-2 transition"
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleSession(item)}
                      className="flex items-start gap-2 min-w-0 flex-1 text-left"
                    >
                      <span
                        className={`w-5 h-5 rounded-md flex items-center justify-center mt-0.5 shrink-0 transition ${
                          item.completed
                            ? "bg-violet-600 text-white"
                            : "border border-zinc-600 bg-zinc-900 text-transparent"
                        }`}
                      >
                        {item.completed && (
                          <Check className="w-3.5 h-3.5 stroke-3 animate-check-pop" />
                        )}
                      </span>

                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/20">
                            {item.workoutType}
                          </span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/20">
                            {item.overall}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-900 text-zinc-200 border border-white/10 tabular">
                            <Clock className="w-2.5 h-2.5 text-violet-400" />
                            {item.startTime}–{item.endTime}
                            {dur > 0 ? ` (${dur}м)` : ""}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-500 tabular">
                            {wd ? `${wd} · ` : ""}
                            {item.dateIso}
                          </span>
                        </div>

                        <p
                          className={`text-xs sm:text-sm font-bold ${
                            item.completed
                              ? "line-through text-zinc-400"
                              : "text-white"
                          }`}
                        >
                          {item.planTitle}
                        </p>

                        {(item.feelingBefore || item.feelingAfter) && (
                          <p className="text-[11px] text-zinc-300">
                            {item.feelingBefore && `До: ${item.feelingBefore}`}
                            {item.feelingBefore && item.feelingAfter && " · "}
                            {item.feelingAfter && `После: ${item.feelingAfter}`}
                          </p>
                        )}

                        {item.comment && (
                          <p className="text-[11px] text-zinc-400">
                            {item.comment}
                          </p>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteSession(item)}
                      aria-label="Удалить запись"
                      className="text-zinc-500 hover:text-red-400 p-1 rounded-lg transition shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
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