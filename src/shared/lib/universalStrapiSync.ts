import {
  API_URL,
  getStrapiAuthHeaders,
  isUserAuthenticated,
} from "./calendarSync";

export interface StrapiAccountUser {
  id: string;
  username?: string;
  email?: string;
}

export interface UniversalCloudRecord<T = Record<string, any>> {
  id: string; // локальный / клиентский ID
  cloudId?: string | number;
  cloudDocumentId?: string;
  scope: string; // например: "growth_plans", "growth_sessions", "tasks", "notes", "calendar"
  ownerId: string;
  payload: T;
  updatedat: string;
}

/** Идентификаторы записи в Strapi (documentId нужен для PUT/DELETE в Strapi 5). */
export interface CloudMeta {
  cloudId?: string | number;
  cloudDocumentId?: string;
}

export interface PulledRecord<T> extends CloudMeta {
  id: string;
  data: T;
}

const UNIVERSAL_ENDPOINTS = [
  "user-records",
  "user-record",
  "hub-items",
  "hub-item",
] as const;

// Профиль (profile.tsx) кладёт сюда пользователя при входе
const STRAPI_USER_STORAGE_KEY = "personal_hub_strapi_user";
// Strapi по умолчанию отдаёт не больше 100 записей за запрос
const PAGE_SIZE = 100;

let cachedUniversalEndpoint: string | null = null;
let cachedAccount: StrapiAccountUser | null = null;
let lastSyncError: string | null = null;

/**
 * Текст последней ошибки облака (статус + сообщение Strapi).
 * Обновляется только при сбое, поэтому читать его нужно сразу после
 * операции, которая вернула null / false.
 */
export function getLastSyncError(): string | null {
  return lastSyncError;
}

async function describeFailure(action: string, res: Response): Promise<string> {
  const body = await res.json().catch(() => null);
  const reason = body?.error?.message || res.statusText || "неизвестная ошибка";
  const hint =
    res.status === 403
      ? " (у роли Authenticated нет прав на коллекцию User Record)"
      : "";
  console.error(
    `[cloud] ${action}: ${res.status} ${reason}`,
    body?.error?.details ?? "",
  );
  return `${action}: ${res.status} ${reason}${hint}`;
}

/** Мгновенно (без сети) берёт пользователя, которого сохранил экран входа. */
export function getCachedStrapiAccount(): StrapiAccountUser | null {
  if (!isUserAuthenticated()) return null;
  try {
    const raw = localStorage.getItem(STRAPI_USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.id === undefined || parsed?.id === null) return null;
    return {
      id: String(parsed.id),
      username: parsed.username,
      email: parsed.email,
    };
  } catch {
    return null;
  }
}

export async function getActiveStrapiAccount(
  forceRefresh = false,
): Promise<StrapiAccountUser | null> {
  if (!isUserAuthenticated()) {
    cachedAccount = null;
    return null;
  }
  if (!forceRefresh && cachedAccount) {
    return cachedAccount;
  }

  try {
    const res = await fetch(`${API_URL}/api/users/me`, {
      headers: getStrapiAuthHeaders(false),
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.id) {
        cachedAccount = {
          id: String(data.id),
          username: data.username,
          email: data.email,
        };
        return cachedAccount;
      }
    } else if (res.status === 401 || res.status === 403) {
      // Токен недействителен — кэш профиля подставлять нельзя
      lastSyncError = "Сессия Strapi истекла — войди заново в профиле";
      return null;
    }
  } catch {
    // Сервер недоступен или просыпается — ниже возьмём кэш профиля
  }

  cachedAccount = getCachedStrapiAccount();
  if (!cachedAccount) {
    lastSyncError = "Нет связи со Strapi — аккаунт не удалось определить";
  }
  return cachedAccount;
}

export function getScopedStorageKey(scope: string, ownerId?: string): string {
  return `strapi_cloud_${scope}__user_${ownerId || "guest"}`;
}

export function readScopedLocal<T>(
  scope: string,
  ownerId: string | undefined,
  fallback: T,
): T {
  try {
    const raw = localStorage.getItem(getScopedStorageKey(scope, ownerId));
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeScopedLocal<T>(
  scope: string,
  ownerId: string | undefined,
  value: T,
): void {
  try {
    localStorage.setItem(
      getScopedStorageKey(scope, ownerId),
      JSON.stringify(value),
    );
  } catch {}
}

async function resolveUniversalEndpoint(): Promise<string | null> {
  const list = cachedUniversalEndpoint
    ? [
        cachedUniversalEndpoint,
        ...UNIVERSAL_ENDPOINTS.filter((e) => e !== cachedUniversalEndpoint),
      ]
    : [...UNIVERSAL_ENDPOINTS];

  for (const ep of list) {
    try {
      const res = await fetch(`${API_URL}/api/${ep}?pagination[pageSize]=1`, {
        headers: getStrapiAuthHeaders(false),
        cache: "no-store",
      });
      if (res.ok || res.status !== 404) {
        cachedUniversalEndpoint = ep;
        return ep;
      }
    } catch {}
  }
  lastSyncError = "Сервер не отвечает — коллекция user-records недоступна";
  return null;
}

function extractOwnerId(attrs: any): string | undefined {
  if (
    attrs?.ownerId !== undefined &&
    attrs?.ownerId !== null &&
    attrs?.ownerId !== ""
  ) {
    return String(attrs.ownerId);
  }
  const rel = attrs?.user?.data ?? attrs?.user;
  if (rel?.id !== undefined && rel?.id !== null) {
    return String(rel.id);
  }
  return undefined;
}

export async function pullAccountRecords<T>(
  scope: string,
  ownerId: string,
): Promise<Array<PulledRecord<T>> | null> {
  const endpoint = await resolveUniversalEndpoint();
  if (!endpoint) return null;

  try {
    // Забираем все страницы: pageSize=500 Strapi молча обрезает до своего лимита
    const rows: any[] = [];
    for (let page = 1; page <= 50; page++) {
      const res = await fetch(
        `${API_URL}/api/${endpoint}?filters[scope][$eq]=${encodeURIComponent(scope)}&filters[ownerId][$eq]=${encodeURIComponent(String(ownerId))}&pagination[page]=${page}&pagination[pageSize]=${PAGE_SIZE}`,
        {
          headers: getStrapiAuthHeaders(false),
          cache: "no-store",
        },
      );
      if (!res.ok) {
        lastSyncError = await describeFailure("Загрузка из облака", res);
        return null;
      }
      const json = await res.json().catch(() => null);
      if (!Array.isArray(json?.data)) {
        lastSyncError = "Загрузка из облака: неожиданный ответ сервера";
        return null;
      }
      rows.push(...json.data);
      const pageCount = Number(json?.meta?.pagination?.pageCount ?? 1);
      if (page >= pageCount) break;
    }

    // Если по одному recordId в облаке оказалось несколько строк (дубли),
    // оставляем самую свежую.
    const unique = new Map<string, { stamp: string; value: PulledRecord<T> }>();

    for (const row of rows) {
      const attrs = row?.attributes ?? row ?? {};
      const recOwner = extractOwnerId(attrs);
      if (recOwner && recOwner !== String(ownerId)) continue;
      if (attrs.scope && String(attrs.scope) !== scope) continue;

      let parsedPayload: any;
      try {
        parsedPayload =
          typeof attrs.payload === "string"
            ? JSON.parse(attrs.payload)
            : (attrs.payload ?? {});
      } catch {
        continue; // одна битая запись не должна ломать загрузку остальных
      }

      const recordId = String(attrs.recordId || row.documentId || row.id);
      const cloudDocumentId = row.documentId ?? attrs.documentId;
      const value: PulledRecord<T> = {
        id: recordId,
        cloudId: row.id,
        cloudDocumentId,
        data: {
          ...parsedPayload,
          id: parsedPayload?.id ?? recordId,
          cloudId: row.id,
          cloudDocumentId,
          ownerId: String(ownerId),
        },
      };

      const stamp = String(attrs.updatedAt ?? row.updatedAt ?? "");
      const prev = unique.get(recordId);
      if (!prev || stamp > prev.stamp) {
        unique.set(recordId, { stamp, value });
      }
    }

    return Array.from(unique.values(), (entry) => entry.value);
  } catch (err) {
    console.error("[cloud] Нет связи при загрузке", err);
    lastSyncError = "Нет связи с сервером";
    return null;
  }
}

export async function upsertAccountRecord<T extends { id: string }>(
  scope: string,
  ownerId: string,
  record: T,
  meta?: CloudMeta,
): Promise<CloudMeta | null> {
  const endpoint = await resolveUniversalEndpoint();
  if (!endpoint) return null;

  const target = meta?.cloudDocumentId ?? meta?.cloudId;

  // Отправляем только собственные поля коллекции. Связь users_permissions_user
  // отсюда не шлём: Strapi 5 отвечает 400 «Invalid key users_permissions_user»,
  // если у роли нет права find на User. Владелец записи — это ownerId.
  const bodyData: Record<string, any> = {
    scope,
    recordId: record.id,
    ownerId: String(ownerId),
    payload: record,
    updatedat: new Date().toISOString(),
  };

  try {
    if (target) {
      const putRes = await fetch(`${API_URL}/api/${endpoint}/${target}`, {
        method: "PUT",
        headers: getStrapiAuthHeaders(true),
        body: JSON.stringify({ data: bodyData }),
      });
      if (putRes.ok) {
        const updated = await putRes.json().catch(() => null);
        return {
          cloudId: updated?.data?.id ?? meta?.cloudId,
          cloudDocumentId:
            updated?.data?.documentId ??
            updated?.data?.attributes?.documentId ??
            meta?.cloudDocumentId,
        };
      }
      // 404 — запись удалили на сервере, создадим заново.
      // Любая другая ошибка — выходим, чтобы не плодить дубликаты.
      if (putRes.status !== 404) {
        lastSyncError = await describeFailure("Сохранение в облако", putRes);
        return null;
      }
    }

    const postRes = await fetch(`${API_URL}/api/${endpoint}`, {
      method: "POST",
      headers: getStrapiAuthHeaders(true),
      body: JSON.stringify({ data: bodyData }),
    });
    if (!postRes.ok) {
      lastSyncError = await describeFailure("Сохранение в облако", postRes);
      return null;
    }
    const created = await postRes.json().catch(() => null);
    return {
      cloudId: created?.data?.id,
      cloudDocumentId:
        created?.data?.documentId ?? created?.data?.attributes?.documentId,
    };
  } catch (err) {
    console.error("[cloud] Нет связи при сохранении", err);
    lastSyncError = "Нет связи с сервером";
    return null;
  }
}

/** true — запись удалена (или её в облаке и не было), false — не получилось. */
export async function removeAccountRecord(meta?: CloudMeta): Promise<boolean> {
  const target = meta?.cloudDocumentId ?? meta?.cloudId;
  if (!target) return true;

  const endpoint = await resolveUniversalEndpoint();
  if (!endpoint) return false;

  try {
    const res = await fetch(`${API_URL}/api/${endpoint}/${target}`, {
      method: "DELETE",
      headers: getStrapiAuthHeaders(false),
    });
    if (res.ok || res.status === 404) return true;
    lastSyncError = await describeFailure("Удаление из облака", res);
    return false;
  } catch (err) {
    console.error("[cloud] Нет связи при удалении", err);
    lastSyncError = "Нет связи с сервером";
    return false;
  }
}