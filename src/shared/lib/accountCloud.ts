import { API_URL, getStrapiAuthHeaders, isUserAuthenticated } from "./calendarSync";

export interface StrapiAccount {
  id: string;
  username?: string;
  email?: string;
}

const ACCOUNT_CACHE_PREFIX = "personal_hub_acc_v1";

export async function resolveStrapiAccount(): Promise<StrapiAccount | null> {
  if (!isUserAuthenticated()) return null;

  let cached: StrapiAccount | null = null;
  try {
    const raw = localStorage.getItem("personal_hub_strapi_user");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.id) {
        cached = {
          id: String(parsed.id),
          username: parsed.username,
          email: parsed.email,
        };
      }
    }
  } catch {}

  try {
    const res = await fetch(`${API_URL}/api/users/me`, {
      headers: getStrapiAuthHeaders(false),
      cache: "no-store",
    });
    if (res.ok) {
      const me = await res.json();
      if (me?.id) {
        const fresh: StrapiAccount = {
          id: String(me.id),
          username: me.username,
          email: me.email,
        };
        try {
          localStorage.setItem("personal_hub_strapi_user", JSON.stringify(me));
        } catch {}
        return fresh;
      }
    }
  } catch {}

  return cached;
}

export function getUserStorageKey(baseKey: string, userId?: string): string {
  return userId ? `${ACCOUNT_CACHE_PREFIX}:${userId}:${baseKey}` : `${ACCOUNT_CACHE_PREFIX}:guest:${baseKey}`;
}

export function readUserData<T>(baseKey: string, userId: string | undefined, fallback: T): T {
  try {
    const scoped = localStorage.getItem(getUserStorageKey(baseKey, userId));
    if (scoped !== null) return JSON.parse(scoped) as T;

    const legacy = localStorage.getItem(baseKey);
    if (legacy !== null) return JSON.parse(legacy) as T;
  } catch {}
  return fallback;
}

export function writeUserData<T>(baseKey: string, userId: string | undefined, value: T): void {
  try {
    const serialized = JSON.stringify(value);
    localStorage.setItem(getUserStorageKey(baseKey, userId), serialized);
    localStorage.setItem(baseKey, serialized);
  } catch {}
}

export function extractOwnerTag(rawText: unknown): {
  ownerId: string | null;
  cleanText: string;
} {
  const str = String(rawText ?? "");
  const match = str.match(/^\[uid:([^\]]+)\]\s*/);
  if (!match) {
    return { ownerId: null, cleanText: str };
  }
  return {
    ownerId: match[1],
    cleanText: str.slice(match[0].length),
  };
}

export function attachOwnerTag(text: string, userId?: string): string {
  const clean = extractOwnerTag(text).cleanText;
  if (!userId) return clean;
  return `[uid:${userId}] ${clean}`;
}

export function belongsToCurrentUser(
  attrs: any,
  userId: string | undefined,
  textFieldsToCheck: string[] = [],
): boolean {
  if (!userId) return true;

  if (attrs?.ownerId !== undefined && attrs?.ownerId !== null && attrs?.ownerId !== "") {
    return String(attrs.ownerId) === String(userId);
  }

  const relUser = attrs?.user?.data ?? attrs?.user;
  if (relUser?.id !== undefined && relUser?.id !== null) {
    return String(relUser.id) === String(userId);
  }

  for (const field of textFieldsToCheck) {
    const val = attrs?.[field];
    if (typeof val === "string") {
      const parsed = extractOwnerTag(val);
      if (parsed.ownerId) {
        return parsed.ownerId === String(userId);
      }
    }
  }

  // Если запись в старом формате без метки владельца — не скрываем её для основного пользователя
  return true;
}