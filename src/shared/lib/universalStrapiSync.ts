import { API_URL, getStrapiAuthHeaders, isUserAuthenticated } from "./calendarSync";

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

const UNIVERSAL_ENDPOINTS = [
  "user-records",
  "user-record",
  "hub-items",
  "hub-item",
] as const;

let cachedUniversalEndpoint: string | null = null;
let cachedAccount: StrapiAccountUser | null = null;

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
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.id) return null;
    cachedAccount = {
      id: String(data.id),
      username: data.username,
      email: data.email,
    };
    return cachedAccount;
  } catch {
    return null;
  }
}

export function getScopedStorageKey(
  scope: string,
  ownerId?: string,
): string {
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
    localStorage.setItem(getScopedStorageKey(scope, ownerId), JSON.stringify(value));
  } catch {}
}

async function resolveUniversalEndpoint(): Promise<string | null> {
  const list = cachedUniversalEndpoint
    ? [cachedUniversalEndpoint, ...UNIVERSAL_ENDPOINTS.filter((e) => e !== cachedUniversalEndpoint)]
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
  return null;
}

function extractOwnerId(attrs: any): string | undefined {
  if (attrs?.ownerId !== undefined && attrs?.ownerId !== null && attrs?.ownerId !== "") {
    return String(attrs.ownerId);
  }
  const upRel =
    attrs?.users_permissions_user?.data ?? attrs?.users_permissions_user;
  if (upRel?.id !== undefined && upRel?.id !== null) {
    return String(upRel.id);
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
): Promise<Array<{ id: string; cloudId?: string | number; cloudDocumentId?: string; data: T }> | null> {
  const endpoint = await resolveUniversalEndpoint();
  if (!endpoint) return null;

  try {
    const res = await fetch(
      `${API_URL}/api/${endpoint}?filters[scope][$eq]=${encodeURIComponent(scope)}&filters[ownerId][$eq]=${encodeURIComponent(String(ownerId))}&pagination[pageSize]=500`,
      {
        headers: getStrapiAuthHeaders(false),
        cache: "no-store",
      },
    );
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    if (!Array.isArray(json?.data)) return null;

    const result: Array<{
      id: string;
      cloudId?: string | number;
      cloudDocumentId?: string;
      data: T;
    }> = [];

    for (const row of json.data) {
      const attrs = row?.attributes ?? row ?? {};
      const recOwner = extractOwnerId(attrs);
      if (recOwner && recOwner !== String(ownerId)) continue;
      if (attrs.scope && String(attrs.scope) !== scope) continue;

      const parsedPayload =
        typeof attrs.payload === "string"
          ? JSON.parse(attrs.payload)
          : attrs.payload ?? {};

      const recordId = String(attrs.recordId || row.documentId || row.id);
      result.push({
        id: recordId,
        cloudId: row.id,
        cloudDocumentId: row.documentId ?? attrs.documentId,
        data: {
          ...parsedPayload,
          id: parsedPayload?.id ?? recordId,
          cloudId: row.id,
          cloudDocumentId: row.documentId ?? attrs.documentId,
          ownerId: String(ownerId),
        },
      });
    }

    return result;
  } catch {
    return null;
  }
}

export async function upsertAccountRecord<T extends { id: string }>(
  scope: string,
  ownerId: string,
  record: T,
  meta?: { cloudId?: string | number; cloudDocumentId?: string },
): Promise<{ cloudId?: string | number; cloudDocumentId?: string } | null> {
  const endpoint = await resolveUniversalEndpoint();
  if (!endpoint) return null;

  const target = meta?.cloudDocumentId ?? meta?.cloudId;
  const numericOwnerId = Number(ownerId);

  const bodyData: Record<string, any> = {
    scope,
    recordId: record.id,
    ownerId: String(ownerId),
    payload: record,
    updatedat: new Date().toISOString(),
  };

  // Передаём связь только если в схеме есть поле users_permissions_user;
  // если в Strapi такого поля нет — удалите эти 3 строки, чтобы не получить 400.
  if (Number.isInteger(numericOwnerId) && numericOwnerId > 0) {
    bodyData.users_permissions_user = numericOwnerId;
  }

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
    }

    const postRes = await fetch(`${API_URL}/api/${endpoint}`, {
      method: "POST",
      headers: getStrapiAuthHeaders(true),
      body: JSON.stringify({ data: bodyData }),
    });
    if (!postRes.ok) return null;
    const created = await postRes.json().catch(() => null);
    return {
      cloudId: created?.data?.id,
      cloudDocumentId:
        created?.data?.documentId ?? created?.data?.attributes?.documentId,
    };
  } catch {
    return null;
  }
}

export async function removeAccountRecord(meta?: {
  cloudId?: string | number;
  cloudDocumentId?: string;
}): Promise<void> {
  const target = meta?.cloudDocumentId ?? meta?.cloudId;
  const endpoint = await resolveUniversalEndpoint();
  if (!target || !endpoint) return;

  try {
    await fetch(`${API_URL}/api/${endpoint}/${target}`, {
      method: "DELETE",
      headers: getStrapiAuthHeaders(false),
    });
  } catch {}
}