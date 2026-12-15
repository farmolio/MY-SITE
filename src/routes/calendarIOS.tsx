import React, { useState, useEffect } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Clock,
  MapPin,
  CheckCircle2,
  Circle,
  Trash2,
  Loader2,
} from "lucide-react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Header } from "../shared/ui/header";
import {
  API_URL,
  deleteCalendarEventById,
  getCurrentUserIdSync,
  getStrapiAuthHeaders,
  getTodayIso,
  loadAllCalendarItems,
  readLocalCalendarEvents,
  toggleCalendarEventCompleted,
  writeLocalCalendarEvents,
  isUserAuthenticated,
} from "../shared/lib/calendarSync";
import { resolveStrapiAccount } from "../shared/lib/accountCloud";
import type {
  CalendarCategory,
  CalendarEventRecord,
} from "../shared/lib/calendarSync";

export const Route = createFileRoute("/calendarIOS")({
  component: CalendarIOSPage,
});

function CalendarIOSPage() {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayIso());
  const [events, setEvents] = useState<CalendarEventRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [syncHint, setSyncHint] = useState("Синхронизация...");

  const [newTitle, setNewTitle] = useState("");
  const [newTime, setNewTime] = useState("12:00");
  const [newLocation, setNewLocation] = useState("");
  const [newCategory, setNewCategory] =
    useState<CalendarCategory>("Фехтование");

  const fetchEvents = async () => {
    setLoading(true);
    try {
      const { items, strapiReachable } =
        await loadAllCalendarItems(selectedDate);
      setEvents(items);
      setSyncHint(
        strapiReachable ? "Strapi Live" : "Локальный режим",
      );
    } catch (err) {
      console.error("Ошибка загрузки событий:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEvents();
  }, []);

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
            Войди в свой аккаунт, чтобы видеть расписание, задачи и домашку.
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

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    const acc = await resolveStrapiAccount();
    const userId = acc?.id ?? getCurrentUserIdSync();
    if (!userId) return;

    const cleanTitle = newTitle.trim();
    const cleanLocation = newLocation.trim() || undefined;
    const cleanCategory = newCategory.trim() || "Личное";

    const payload = {
      data: {
        title: cleanTitle,
        date: selectedDate,
        time: newTime,
        location: cleanLocation,
        category: cleanCategory,
        completed: false,
        ownerId: String(userId),
      },
    };

    try {
      const res = await fetch(`${API_URL}/api/calendar-events`, {
        method: "POST",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        await fetchEvents();
      } else {
        const fallbackItem: CalendarEventRecord = {
          id: `cal-local-${Date.now()}`,
          ownerId: userId,
          title: cleanTitle,
          date: selectedDate,
          time: newTime,
          location: cleanLocation,
          category: cleanCategory,
          completed: false,
          sourceType: "calendar",
          sourceEndpoint: "calendar-events",
        };
        const next = [fallbackItem, ...readLocalCalendarEvents(userId)];
        setEvents(next);
        writeLocalCalendarEvents(next, userId);
      }

      setNewTitle("");
      setNewLocation("");
      setIsAddModalOpen(false);
    } catch (err) {
      console.error("Ошибка сохранения:", err);
    }
  };

  const toggleComplete = async (event: CalendarEventRecord) => {
    const nextCompleted = !event.completed;
    const nextEvents = events.map((item) =>
      item.id === event.id ? { ...item, completed: nextCompleted } : item,
    );
    setEvents(nextEvents);

    if (event.sourceType === "calendar" || !event.sourceType) {
      await toggleCalendarEventCompleted(
        event.documentId || event.id,
        nextCompleted,
      );
      return;
    }

    const targetId = event.sourceDocumentId || event.sourceId;
    if (
      targetId &&
      event.sourceEndpoint &&
      !String(targetId).startsWith("hw-local-") &&
      !String(targetId).startsWith("task-local-")
    ) {
      try {
        await fetch(`${API_URL}/api/${event.sourceEndpoint}/${targetId}`, {
          method: "PUT",
          headers: getStrapiAuthHeaders(true),
          body: JSON.stringify({ data: { completed: nextCompleted } }),
        });
      } catch {}
    }
  };

  const handleDeleteEvent = async (event: CalendarEventRecord) => {
    const nextEvents = events.filter((item) => item.id !== event.id);
    setEvents(nextEvents);

    if (event.sourceType === "calendar" || !event.sourceType) {
      await deleteCalendarEventById(event.documentId || event.id);
      return;
    }

    const targetId = event.sourceDocumentId || event.sourceId;
    if (
      targetId &&
      event.sourceEndpoint &&
      !String(targetId).startsWith("hw-local-") &&
      !String(targetId).startsWith("task-local-")
    ) {
      try {
        await fetch(`${API_URL}/api/${event.sourceEndpoint}/${targetId}`, {
          method: "DELETE",
          headers: getStrapiAuthHeaders(false),
        });
      } catch {}
    }
  };

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const firstDayOfMonth = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startingDay = firstDayOfMonth === 0 ? 6 : firstDayOfMonth - 1;

  const monthNames = [
    "Январь",
    "Февраль",
    "Март",
    "Апрель",
    "Май",
    "Июнь",
    "Июль",
    "Август",
    "Сентябрь",
    "Октябрь",
    "Ноябрь",
    "Декабрь",
  ];

  const selectedDateEvents = events.filter((e) => e.date === selectedDate);

  return (
    <div className="min-h-screen pb-28 select-none">
      <Header />

      <main className="max-w-3xl mx-auto px-3.5 sm:px-6 pt-5 sm:pt-9 space-y-4 sm:space-y-6">
        <header className="flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono uppercase tracking-widest text-violet-400 tabular">
                {selectedDate}
              </span>
              <span className="text-zinc-700">/</span>
              <span className="text-[11px] font-mono uppercase tracking-widest text-zinc-500">
                {syncHint}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white mt-0.5">
              Календарь событий
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            aria-label="Новое событие"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 active:scale-95 transition text-white text-xs font-bold shadow-lg shadow-red-950/60 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Событие</span>
          </button>
        </header>

        <section className="surface-card rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between bg-black/50 border border-white/10 p-2.5 rounded-xl">
            <button
              type="button"
              onClick={() => setCurrentDate(new Date(year, month - 1, 1))}
              aria-label="Предыдущий месяц"
              className="p-1.5 hover:bg-violet-500/15 rounded-lg transition text-violet-300"
            >
              <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
            <span className="font-bold text-sm sm:text-base text-white">
              {monthNames[month]} {year}
            </span>
            <button
              type="button"
              onClick={() => setCurrentDate(new Date(year, month + 1, 1))}
              aria-label="Следующий месяц"
              className="p-1.5 hover:bg-violet-500/15 rounded-lg transition text-violet-300"
            >
              <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-mono text-violet-400/90">
            <span>ПН</span>
            <span>ВТ</span>
            <span>СР</span>
            <span>ЧТ</span>
            <span>ПТ</span>
            <span>СБ</span>
            <span>ВС</span>
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {Array.from({ length: startingDay }).map((_, i) => (
              <div key={`empty-${i}`} className="h-9 sm:h-11" />
            ))}

            {Array.from({ length: daysInMonth }).map((_, i) => {
              const dayNum = i + 1;
              const formattedDay = dayNum < 10 ? `0${dayNum}` : `${dayNum}`;
              const formattedMonth =
                month + 1 < 10 ? `0${month + 1}` : `${month + 1}`;
              const dateStr = `${year}-${formattedMonth}-${formattedDay}`;

              const isSelected = selectedDate === dateStr;
              const hasEvents = events.some((e) => e.date === dateStr);

              return (
                <button
                  key={dayNum}
                  type="button"
                  onClick={() => setSelectedDate(dateStr)}
                  className={`h-9 sm:h-11 rounded-xl flex flex-col items-center justify-center transition-all relative font-semibold text-xs sm:text-sm tabular ${
                    isSelected
                      ? "bg-gradient-to-r from-red-600 to-rose-600 text-white font-bold shadow-lg shadow-red-950/80 scale-[1.03]"
                      : "bg-black/50 hover:bg-white/5 text-zinc-200 border border-white/10"
                  }`}
                >
                  <span>{dayNum}</span>
                  {hasEvents && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full absolute bottom-1.5 ${
                        isSelected ? "bg-white" : "bg-violet-400"
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </section>

        <section className="surface-card rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-red-500" />
              События на{" "}
              <span className="font-mono text-violet-300 tabular">
                {selectedDate}
              </span>
            </h2>
            <span className="text-[11px] font-mono text-zinc-400 tabular">
              {selectedDateEvents.length}
            </span>
          </div>

          {loading ? (
            <div className="flex justify-center p-6 text-violet-400">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : selectedDateEvents.length === 0 ? (
            <div className="p-5 bg-black/50 border border-white/10 rounded-xl text-center text-zinc-500 text-xs sm:text-sm">
              На этот день ничего не запланировано
            </div>
          ) : (
            <div className="space-y-2">
              {selectedDateEvents.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-xl p-3.5 flex items-start sm:items-center justify-between gap-2.5 transition ${
                    item.completed
                      ? "bg-black/40 border border-white/5 opacity-65"
                      : "surface-card-red"
                  }`}
                >
                  <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => toggleComplete(item)}
                      className="shrink-0 mt-0.5 sm:mt-0"
                    >
                      {item.completed ? (
                        <CheckCircle2 className="w-5 h-5 text-violet-400" />
                      ) : (
                        <Circle className="w-5 h-5 text-zinc-500 hover:text-red-400" />
                      )}
                    </button>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3
                          className={`text-xs sm:text-sm font-bold ${
                            item.completed
                              ? "line-through text-zinc-400"
                              : "text-white"
                          }`}
                        >
                          {item.title}
                        </h3>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-300 border border-violet-500/20">
                          {item.category}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-[11px] font-mono text-zinc-400 mt-1 flex-wrap tabular">
                        <span className="flex items-center gap-1 text-red-400">
                          <Clock className="w-3.5 h-3.5" />
                          {item.time}
                        </span>
                        {item.location && (
                          <span className="flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-violet-400" />
                            {item.location}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDeleteEvent(item)}
                    aria-label="Удалить событие"
                    className="p-1.5 text-zinc-400 hover:text-red-400 hover:bg-white/5 rounded-lg transition shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-3 sm:p-4">
          <div className="surface-card w-full max-w-md rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base sm:text-lg font-extrabold text-white">
                Новое событие
              </h3>
              <span className="text-[11px] font-mono text-violet-400 tabular">
                {selectedDate}
              </span>
            </div>

            <form onSubmit={handleAddEvent} className="space-y-3.5">
              <div>
                <label className="text-xs text-zinc-400 block mb-1">
                  Название
                </label>
                <input
                  type="text"
                  required
                  placeholder="Например: Тренировка / Турнир"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full bg-black/70 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-red-500"
                />
              </div>

              <div>
                <label className="text-xs text-zinc-400 block mb-1">
                  Локация
                </label>
                <input
                  type="text"
                  placeholder="Зал или кабинет..."
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  className="w-full bg-black/70 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-red-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs text-zinc-400 block mb-1">
                    Время
                  </label>
                  <input
                    type="time"
                    value={newTime}
                    onChange={(e) => setNewTime(e.target.value)}
                    className="w-full bg-black/70 border border-white/10 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-mono text-white focus:outline-none focus:border-red-500"
                  />
                </div>

                <div>
                  <label className="text-xs text-zinc-400 block mb-1">
                    Категория
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full bg-black/70 border border-white/10 rounded-xl px-3 py-2.5 text-xs sm:text-sm text-white focus:outline-none focus:border-red-500"
                  >
                    <option value="Фехтование">Фехтование</option>
                    <option value="Школа">Школа</option>
                    <option value="Личное">Личное</option>
                  </select>
                </div>
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="flex-1 bg-zinc-900 border border-white/10 text-zinc-300 text-xs sm:text-sm font-bold py-2.5 rounded-xl hover:bg-zinc-800 transition"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white text-xs sm:text-sm font-bold py-2.5 rounded-xl transition shadow-lg shadow-red-950/60"
                >
                  Сохранить
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}