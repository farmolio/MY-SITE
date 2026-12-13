import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { LogIn, LogOut, ShieldCheck, UserCheck } from "lucide-react";
import { Header } from "../shared/ui/header";
import { API_URL } from "../shared/lib/calendarSync";

export const Route = createFileRoute("/profile")({
  component: ProfilePage,
});

interface StrapiUser {
  id: number | string;
  username?: string;
  email?: string;
}

const TOKEN_STORAGE_KEY = "personal_hub_strapi_jwt";
const USER_STORAGE_KEY = "personal_hub_strapi_user";

function ProfilePage() {
  const [user, setUser] = useState<StrapiUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    const checkAuth = async () => {
      const token = localStorage.getItem(TOKEN_STORAGE_KEY);
      let cachedUser: StrapiUser | null = null;
      try {
        cachedUser = JSON.parse(localStorage.getItem(USER_STORAGE_KEY) || "null");
      } catch {
        cachedUser = null;
      }

      if (!token) {
        setUser(null);
        setLoading(false);
        return;
      }

      if (cachedUser) {
        setUser(cachedUser);
      }

      try {
        const res = await fetch(`${API_URL}/api/users/me`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (res.ok) {
          const me = await res.json();
          setUser(me);
          localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(me));
        } else if (res.status === 401) {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          localStorage.removeItem(USER_STORAGE_KEY);
          setUser(null);
        }
      } catch {
        // Оставляем кэшированного пользователя при временной недоступности сервера
      } finally {
        setLoading(false);
      }
    };

    checkAuth();
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setSubmitting(true);

    try {
      const res = await fetch(`${API_URL}/api/auth/local`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
        }),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok || !data?.jwt || !data?.user) {
        setErrorMsg(
          data?.error?.message || "Неверный логин/email или пароль.",
        );
        return;
      }

      localStorage.setItem(TOKEN_STORAGE_KEY, data.jwt);
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(data.user));
      setUser(data.user);
      setPassword("");
    } catch {
      setErrorMsg("Нет связи со Strapi. Проверь, запущен ли сервер.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = () => {
    setErrorMsg("");
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
    setUser(null);
  };

  return (
    <div className="min-h-screen pb-28 select-none">
      <Header />

      <main className="max-w-md mx-auto px-3.5 sm:px-6 pt-6 sm:pt-12 space-y-4">
        <header className="flex items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-mono uppercase tracking-widest text-violet-400">
              STRAPI ACCOUNT
            </span>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white mt-0.5">
              Профиль
            </h1>
          </div>
          <span className="text-[11px] font-mono px-2.5 py-1 rounded-full bg-zinc-900/90 border border-white/10 text-zinc-300">
            {user ? "ONLINE" : "GUEST"}
          </span>
        </header>

        <section className="surface-card rounded-2xl p-4 sm:p-6">
          {loading ? (
            <p className="text-xs sm:text-sm text-zinc-400 text-center py-6">
              Проверка входа...
            </p>
          ) : user ? (
            <div className="space-y-4">
              <div className="surface-card-violet flex items-center gap-3 rounded-xl p-3.5">
                <UserCheck className="w-5 h-5 text-violet-300 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-violet-300 font-semibold">
                    Вход выполнен
                  </p>
                  <p className="text-xs sm:text-sm font-bold text-white truncate">
                    {user.username || user.email}
                  </p>
                  {user.email && user.username && (
                    <p className="text-[11px] text-zinc-400 truncate">
                      {user.email}
                    </p>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-black/60 p-3 text-xs text-zinc-400 space-y-1">
                <div className="flex items-center gap-1.5 text-zinc-200 font-semibold">
                  <ShieldCheck className="w-4 h-4 text-red-400 shrink-0" />
                  <span>Личный аккаунт активен</span>
                </div>
                <p className="truncate font-mono text-[11px] text-zinc-500 tabular">
                  ID: {user.id}
                </p>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-950/60 px-4 py-2.5 text-xs sm:text-sm font-bold text-red-300 hover:bg-red-900/70 transition"
              >
                <LogOut className="w-4 h-4" />
                <span>Выйти из аккаунта</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleLogin} className="space-y-3.5">
              <div>
                <label className="block text-xs text-zinc-300 mb-1">
                  Email или логин
                </label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Логин или email из Strapi"
                  className="w-full rounded-xl border border-white/10 bg-black/70 px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-300 mb-1">
                  Пароль
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-white/10 bg-black/70 px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                />
              </div>

              {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-lg shadow-red-950/60 transition"
              >
                <LogIn className="w-4 h-4" />
                <span>{submitting ? "Входим..." : "Войти"}</span>
              </button>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}