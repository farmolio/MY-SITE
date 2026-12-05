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
import { createFileRoute } from "@tanstack/react-router";
import { Header } from "../shared/ui/header";
import { Link } from "@tanstack/react-router";
import {
  API_URL,
  deleteCalendarEventById,
  getStrapiAuthHeaders,
  getTodayIso,
  loadAllCalendarItems,
  toggleCalendarEventCompleted,
  writeLocalCalendarEvents,
} from "../shared/lib/calendarSync";
import type {
  CalendarCategory,
  CalendarEventRecord,
} from "../shared/lib/calendarSync";
import { isUserAuthenticated } from "../shared/lib/calendarSync";

export const Route = createFileRoute("/calendarIOS")({
  component: CalendarIOSPage,
});

function CalendarIOSPage() {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayIso());
  const [events, setEvents] = useState<CalendarEventRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [syncHint, setSyncHint] = useState("Синхронизация задач, ДЗ и событий");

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
        strapiReachable
          ? "Strapi подключён · Задачи, ДЗ и календарь"
          : "Локальный режим · Проверь запуск Strapi",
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

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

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
          title: cleanTitle,
          date: selectedDate,
          time: newTime,
          location: cleanLocation,
          category: cleanCategory,
          completed: false,
          sourceType: "calendar",
          sourceEndpoint: "calendar-events",
        };
        const next = [fallbackItem, ...events];
        setEvents(next);
        writeLocalCalendarEvents(next);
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
      } catch {
        // Игнорируем ошибку сети
      }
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
      } catch {
        // Игнорируем ошибку сети
      }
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

      <div className="relative z-10 px-3 sm:px-5 pt-4 flex items-center justify-between gap-2 max-w-md mx-auto">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-2xl font-black tracking-wider uppercase text-red-500">
            Календарь
          </h1>
          <p className="text-[10px] sm:text-xs text-gray-400 font-mono truncate">
            {syncHint}
          </p>
        </div>

        <button
          onClick={() => setIsAddModalOpen(true)}
          aria-label="Новое событие"
          className="w-8 h-8 sm:w-10 sm:h-10 bg-red-600 hover:bg-red-500 active:scale-95 transition text-white rounded-full flex items-center justify-center shadow-lg shadow-red-600/40 shrink-0"
        >
          <Plus className="w-4 h-4 sm:w-6 sm:h-6" />
        </button>
      </div>

      <main className="relative z-10 px-2.5 sm:px-4 pt-3 sm:pt-4 max-w-md mx-auto">
        <div className="flex items-center justify-between bg-zinc-900/80 border border-red-900/40 p-2 sm:p-3 rounded-xl sm:rounded-2xl mb-3 sm:mb-4 backdrop-blur-sm">
          <button
            onClick={() => setCurrentDate(new Date(year, month - 1, 1))}
            aria-label="Предыдущий месяц"
            className="p-1.5 sm:p-2 hover:bg-red-950/50 rounded-lg sm:rounded-xl transition"
          >
            <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5 text-red-500" />
          </button>
          <span className="font-bold text-sm sm:text-lg text-gray-100">
            {monthNames[month]} {year}
          </span>
          <button
            onClick={() => setCurrentDate(new Date(year, month + 1, 1))}
            aria-label="Следующий месяц"
            className="p-1.5 sm:p-2 hover:bg-red-950/50 rounded-lg sm:rounded-xl transition"
          >
            <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5 text-red-500" />
          </button>
        </div>

        <div className="bg-zinc-900/90 border border-red-900/30 rounded-2xl sm:rounded-3xl p-2.5 sm:p-4 shadow-xl backdrop-blur-md">
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] sm:text-xs font-semibold text-red-500/80 mb-1.5 sm:mb-2">
            <span>ПН</span>
            <span>ВТ</span>
            <span>СР</span>
            <span>ЧТ</span>
            <span>ПТ</span>
            <span>СБ</span>
            <span>ВС</span>
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {Array.from({ length: startingDay }).map((_, i) => (
              <div key={`empty-${i}`} className="h-8 sm:h-10" />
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
                  onClick={() => setSelectedDate(dateStr)}
                  className={`h-8 sm:h-10 rounded-lg sm:rounded-xl flex flex-col items-center justify-center transition-all relative font-medium text-xs sm:text-sm ${
                    isSelected
                      ? "bg-red-600 text-white font-bold shadow-md shadow-red-600/50 scale-105"
                      : "bg-zinc-800/50 hover:bg-zinc-800 text-gray-200 border border-zinc-800"
                  }`}
                >
                  <span>{dayNum}</span>
                  {hasEvents && (
                    <span
                      className={`w-1 h-1 sm:w-1.5 sm:h-1.5 rounded-full absolute bottom-1 sm:bottom-1.5 ${isSelected ? "bg-white" : "bg-red-500"}`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-4 sm:mt-6">
          <h2 className="text-[11px] sm:text-sm font-bold text-gray-400 uppercase tracking-wider mb-2 sm:mb-3">
            События на {selectedDate}
          </h2>

          {loading ? (
            <div className="flex justify-center p-6 sm:p-8 text-red-500">
              <Loader2 className="w-5 h-5 sm:w-6 sm:h-6 animate-spin" />
            </div>
          ) : selectedDateEvents.length === 0 ? (
            <div className="p-4 sm:p-6 bg-zinc-900/40 border border-zinc-800 rounded-xl sm:rounded-2xl text-center text-gray-500 text-xs sm:text-sm">
              На этот день ничего не запланировано
            </div>
          ) : (
            <div className="space-y-2 sm:space-y-3">
              {selectedDateEvents.map((item) => (
                <div
                  key={item.id}
                  className={`bg-zinc-900/90 border-l-4 border border-zinc-800 p-2.5 sm:p-4 rounded-xl sm:rounded-2xl flex items-start sm:items-center justify-between gap-2 shadow-md transition ${
                    item.completed
                      ? "border-l-zinc-600 opacity-60"
                      : "border-l-red-600"
                  }`}
                >
                  <div className="flex items-start sm:items-center gap-2 sm:gap-3 min-w-0 flex-1">
                    <button
                      onClick={() => toggleComplete(item)}
                      className="shrink-0 mt-0.5 sm:mt-0"
                    >
                      {item.completed ? (
                        <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5 text-red-500" />
                      ) : (
                        <Circle className="w-4 h-4 sm:w-5 sm:h-5 text-gray-500 hover:text-red-400" />
                      )}
                    </button>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3
                          className={`text-xs sm:text-base font-bold wrap-break-word ${item.completed ? "line-through text-gray-400" : "text-gray-100"}`}
                        >
                          {item.title}
                        </h3>
                        <span className="text-[9px] sm:text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-red-400 shrink-0">
                          {item.category}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 sm:gap-3 text-[10px] sm:text-xs text-gray-400 mt-1 flex-wrap">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-red-500" />
                          {item.time}
                        </span>
                        {item.location && (
                          <span className="flex items-center gap-1">
                            <MapPin className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-red-500" />
                            {item.location}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={() => handleDeleteEvent(item)}
                    aria-label="Удалить событие"
                    className="p-1.5 sm:p-2 text-gray-400 hover:text-red-500 hover:bg-zinc-800 rounded-lg transition shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4">
          <div className="bg-zinc-900 border border-red-900/50 w-full max-w-md rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-2xl">
            <h3 className="text-base sm:text-xl font-black text-white mb-3 sm:mb-4">
              Новое событие
            </h3>
            <form onSubmit={handleAddEvent} className="space-y-3 sm:space-y-4">
              <div>
                <label className="text-[10px] sm:text-xs text-gray-400 block mb-1">
                  Название
                </label>
                <input
                  type="text"
                  required
                  placeholder="Например: Тренировка / Турнир"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full bg-black/60 border border-zinc-800 rounded-lg sm:rounded-xl px-3 sm:px-4 py-2 sm:py-3 text-xs sm:text-base text-white focus:outline-none focus:border-red-600"
                />
              </div>

              <div>
                <label className="text-[10px] sm:text-xs text-gray-400 block mb-1">
                  Локация
                </label>
                <input
                  type="text"
                  placeholder="Зал..."
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  className="w-full bg-black/60 border border-zinc-800 rounded-lg sm:rounded-xl px-3 sm:px-4 py-2 sm:py-3 text-xs sm:text-base text-white focus:outline-none focus:border-red-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 sm:gap-3">
                <div>
                  <label className="text-[10px] sm:text-xs text-gray-400 block mb-1">
                    Время
                  </label>
                  <input
                    type="time"
                    value={newTime}
                    onChange={(e) => setNewTime(e.target.value)}
                    className="w-full bg-black/60 border border-zinc-800 rounded-lg sm:rounded-xl px-2.5 sm:px-4 py-2 sm:py-3 text-xs sm:text-base text-white focus:outline-none focus:border-red-600"
                  />
                </div>

                <div>
                  <label className="text-[10px] sm:text-xs text-gray-400 block mb-1">
                    Категория
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full bg-black/60 border border-zinc-800 rounded-lg sm:rounded-xl px-2.5 sm:px-3 py-2 sm:py-3 text-xs sm:text-base text-white focus:outline-none focus:border-red-600"
                  >
                    <option value="Фехтование">Фехтование</option>
                    <option value="Школа">Школа</option>
                    <option value="Личное">Личное</option>
                  </select>
                </div>
              </div>

              <div className="flex gap-2 sm:gap-3 pt-1 sm:pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="flex-1 bg-zinc-800 text-gray-300 text-xs sm:text-base font-bold py-2.5 sm:py-3 rounded-lg sm:rounded-xl hover:bg-zinc-700 transition"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-red-600 hover:bg-red-500 text-white text-xs sm:text-base font-bold py-2.5 sm:py-3 rounded-lg sm:rounded-xl transition shadow-lg shadow-red-600/40"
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
