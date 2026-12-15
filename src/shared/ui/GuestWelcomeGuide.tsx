import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  BookOpen,
  Calendar,
  Check,
  Copy,
  Dumbbell,
  Flame,
  HeartHandshake,
  LogIn,
  Phone,
  Smartphone,
  Sparkles,
  UserPlus,
} from "lucide-react";

const AUTHOR_PHONE = "+7 (700) 000-00-00"; // Замени на свой номер
const AUTHOR_PHONE_RAW = "+77000000000";
const KASPI_NOTE = "Kaspi Gold / перевод по номеру выше";

export function GuestWelcomeGuide() {
  const [copied, setCopied] = useState(false);

  const handleCopyPhone = async () => {
    try {
      await navigator.clipboard.writeText(AUTHOR_PHONE_RAW);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <main className="max-w-3xl mx-auto px-3.5 sm:px-6 pt-6 sm:pt-10 pb-28 space-y-5">
      {/* Hero-блок */}
      <section className="surface-card-red rounded-2xl p-5 sm:p-7 space-y-4">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-500/15 border border-red-500/30 text-[11px] font-mono uppercase tracking-wider text-red-300">
          <Sparkles className="w-3.5 h-3.5" />
          <span>Личный трекер и командный центр</span>
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
            Дисциплина, расписание, спорт и задачи — в одном месте
          </h1>
          <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
            Зарегистрируйся за 10 секунд, чтобы все твои задачи, огонёк серии,
            тренировки и расписание сохранялись в облаке и открывались с любого
            устройства.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <Link
            to="/login"
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 px-5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-lg shadow-red-950/60 transition"
          >
            <UserPlus className="w-4 h-4" />
            <span>Создать аккаунт</span>
          </Link>

          <Link
            to="/login"
            className="inline-flex items-center gap-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 px-4 py-2.5 text-xs sm:text-sm font-bold text-zinc-200 transition"
          >
            <LogIn className="w-4 h-4 text-violet-400" />
            <span>Войти</span>
          </Link>
        </div>
      </section>

      {/* Пошаговая инструкция */}
      <section className="surface-card rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-violet-500" />
          <h2 className="text-sm sm:text-base font-bold text-white">
            Как тут всё работает — краткая инструкция
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl bg-black/60 border border-white/10 p-3.5 space-y-1.5">
            <div className="flex items-center gap-2 text-red-400 font-bold text-xs sm:text-sm">
              <Flame className="w-4 h-4 shrink-0" />
              <span>1. Как зажечь огонёк серии</span>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              На главной странице выполни все <b>Ежедневные задачи</b>, сделай
              фото-отчёт дня и нажми <b>«Закрыть день»</b> — после этого
              огонёк загорится, а счётчик дней вырастет.
            </p>
          </div>

          <div className="rounded-xl bg-black/60 border border-white/10 p-3.5 space-y-1.5">
            <div className="flex items-center gap-2 text-violet-400 font-bold text-xs sm:text-sm">
              <Calendar className="w-4 h-4 shrink-0" />
              <span>2. Авто-заметки и Календарь</span>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Любая задача, домашка или тренировка автоматически дублируется в
              раздел <b>«Календарь»</b> на нужную дату и время. Отметил
              выполнение в одном месте — обновится везде.
            </p>
          </div>

          <div className="rounded-xl bg-black/60 border border-white/10 p-3.5 space-y-1.5">
            <div className="flex items-center gap-2 text-red-400 font-bold text-xs sm:text-sm">
              <BookOpen className="w-4 h-4 shrink-0" />
              <span>3. Учёба / Работа и расписание</span>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              В разделе <b>«Учёба»</b> можно переключаться между режимами
              «Учёба» и «Работа», настраивать свои предметы/блоки по дням недели
              и привязывать к ним задания.
            </p>
          </div>

          <div className="rounded-xl bg-black/60 border border-white/10 p-3.5 space-y-1.5">
            <div className="flex items-center gap-2 text-violet-400 font-bold text-xs sm:text-sm">
              <Dumbbell className="w-4 h-4 shrink-0" />
              <span>4. Спорт и журнал тренировок</span>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              В разделе <b>«Спорт»</b> задаётся план тренировок на неделю, а
              после занятия можно записать самочувствие до/после и оценку
              тренировки.
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-violet-950/25 border border-violet-500/20 p-3 flex items-start gap-2.5 text-xs text-zinc-300">
          <Smartphone className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
          <p>
            <b>Совет для телефона:</b> открой сайт в Safari или Chrome и нажми{" "}
            <b>«На экран Домой»</b> — приложение будет работать как полноценная
            иконка на рабочем столе.
          </p>
        </div>
      </section>

      {/* Связь с автором и донаты */}
      <section className="surface-card-violet rounded-2xl p-4 sm:p-6 space-y-3.5">
        <div className="flex items-center gap-2">
          <HeartHandshake className="w-4 h-4 text-violet-300" />
          <h2 className="text-sm sm:text-base font-bold text-white">
            Связаться со мной и поддержать проект
          </h2>
        </div>

        <p className="text-xs text-zinc-300 leading-relaxed">
          Если нашёл баг, хочешь предложить идею или просто поддержать развитие
          проекта донатом — пиши или переводи по номеру ниже:
        </p>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-black/65 border border-white/10 p-3.5">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-sm font-mono font-bold text-white tabular">
              <Phone className="w-4 h-4 text-red-400 shrink-0" />
              <a href={`tel:${AUTHOR_PHONE_RAW}`} className="hover:underline">
                {AUTHOR_PHONE}
              </a>
            </div>
            <p className="text-[11px] text-zinc-400">{KASPI_NOTE}</p>
          </div>

          <button
            type="button"
            onClick={handleCopyPhone}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 px-3.5 py-2 text-xs font-bold text-white transition shrink-0"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Скопировано</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Скопировать номер</span>
              </>
            )}
          </button>
        </div>
      </section>
    </main>
  );
}