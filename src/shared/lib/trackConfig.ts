// src/shared/lib/trackConfig.ts

export type WeekdayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export interface DaySlotSchedule {
  key: WeekdayKey;
  shortLabel: string;
  label: string;
  items: string[];
}

export interface HubPreferences {
  trackName: string;
  itemLabelSingular: string;
  itemLabelPlural: string;
  slotLabelSingular: string;
  autoRolloverEnabled: boolean;
  rolloverHour: number;
  includeWeekendsInSchedule: boolean;
  schedule: Record<WeekdayKey, DaySlotSchedule>;
}

export const STORAGE_HUB_PREFS_KEY = "personal_hub_track_prefs_v1";

export const WEEKDAY_ORDER_ALL: WeekdayKey[] = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
];

export const DEFAULT_HUB_PREFERENCES: HubPreferences = {
  trackName: "Направление",
  itemLabelSingular: "Задача",
  itemLabelPlural: "Список задач",
  slotLabelSingular: "Пункт расписания",
  autoRolloverEnabled: true,
  rolloverHour: 16,
  includeWeekendsInSchedule: true,
  schedule: {
    mon: {
      key: "mon",
      shortLabel: "Пн",
      label: "Понедельник",
      items: [],
    },
    tue: {
      key: "tue",
      shortLabel: "Вт",
      label: "Вторник",
      items: [],
    },
    wed: {
      key: "wed",
      shortLabel: "Ср",
      label: "Среда",
      items: [],
    },
    thu: {
      key: "thu",
      shortLabel: "Чт",
      label: "Четверг",
      items: [],
    },
    fri: {
      key: "fri",
      shortLabel: "Пт",
      label: "Пятница",
      items: [],
    },
    sat: {
      key: "sat",
      shortLabel: "Сб",
      label: "Суббота",
      items: [],
    },
    sun: {
      key: "sun",
      shortLabel: "ВС",
      label: "Воскресенье",
      items: [],
    },
  },
};

export function loadHubPreferences(): HubPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_HUB_PREFS_KEY);
    if (!raw) return DEFAULT_HUB_PREFERENCES;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_HUB_PREFERENCES,
      ...parsed,
      trackName:
        typeof parsed?.trackName === "string"
          ? parsed.trackName
          : DEFAULT_HUB_PREFERENCES.trackName,
      rolloverHour:
        typeof parsed?.rolloverHour === "number"
          ? Math.min(23, Math.max(0, parsed.rolloverHour))
          : DEFAULT_HUB_PREFERENCES.rolloverHour,
      schedule: {
        ...DEFAULT_HUB_PREFERENCES.schedule,
        ...(parsed?.schedule || {}),
      },
    };
  } catch {
    return DEFAULT_HUB_PREFERENCES;
  }
}

export function saveHubPreferences(prefs: HubPreferences): void {
  localStorage.setItem(STORAGE_HUB_PREFS_KEY, JSON.stringify(prefs));
}

export function getWeekdayKeyFromJsDay(jsDay: number): WeekdayKey {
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
    case 6:
      return "sat";
    default:
      return "sun";
  }
}

export function getWeekdayKeyFromDate(
  day: number,
  month: number,
  year: number,
): WeekdayKey {
  const jsDay = new Date(year, month - 1, day).getDay();
  return getWeekdayKeyFromJsDay(jsDay);
}

export function getAutoDayForPrefs(
  now: Date,
  prefs: HubPreferences,
): {
  dayKey: WeekdayKey;
  isNextDayTriggered: boolean;
} {
  const afterThreshold =
    prefs.autoRolloverEnabled && now.getHours() >= prefs.rolloverHour;
  const baseDay = now.getDay();
  const effectiveJsDay = afterThreshold ? (baseDay + 1) % 7 : baseDay;
  let key = getWeekdayKeyFromJsDay(effectiveJsDay);

  if (!prefs.includeWeekendsInSchedule && (key === "sat" || key === "sun")) {
    key = "mon";
  }

  return {
    dayKey: key,
    isNextDayTriggered: afterThreshold,
  };
}