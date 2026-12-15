import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Eye, EyeOff, LogIn, UserPlus } from "lucide-react";
import { Header } from "../shared/ui/header";
import { API_URL } from "../shared/lib/calendarSync";

export const Route = createFileRoute("/login")({
  component: LoginPage,
});

interface StrapiUser {
  id: number | string;
  username?: string;
  email?: string;
}

const TOKEN_STORAGE_KEY = "personal_hub_strapi_jwt";
const USER_STORAGE_KEY = "personal_hub_strapi_user";

function LoginPage() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [user, setUser] = useState<StrapiUser | null>(null);
  const [loading, setLoading] = useState(true);

  const [identifier, setIdentifier] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    const checkAuth = async () => {
      const token = localStorage.getItem(TOKEN_STORAGE_KEY);
      let cachedUser: StrapiUser | null = null;
      try {
        cachedUser = JSON.parse(
          localStorage.getItem(USER_STORAGE_KEY) || "null",
        );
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

  const backToHome = () => {
    window.location.href = "/";
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setSubmitting(true);

    try {
      const endpoint =
        mode === "login" ? "/api/auth/local" : "/api/auth/local/register";

      const body =
        mode === "login"
          ? {
              identifier: identifier.trim(),
              password,
            }
          : {
              username: username.trim(),
              email: email.trim(),
              password,
            };

      const res = await fetch(`${API_URL}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok || !data?.jwt || !data?.user) {
        setErrorMsg(
          data?.error?.message ||
            (mode === "login"
              ? "Неверный логин/email или пароль."
              : "Не удалось зарегистрироваться. Проверь данные или настройки Strapi."),
        );
        return;
      }

      localStorage.setItem(TOKEN_STORAGE_KEY, data.jwt);
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(data.user));
      setUser(data.user);
      setPassword("");
      setShowPassword(false);
    } catch {
      setErrorMsg("Нет связи со Strapi. Проверь, запущен ли сервер.");
    } finally {
      setSubmitting(false);
    }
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
              {mode === "login" ? "Вход" : "Регистрация"}
            </h1>
          </div>
          <span className="text-[11px] font-mono px-2.5 py-1 rounded-full bg-zinc-900/90 border border-white/10 text-zinc-300">
            {user ? "ONLINE" : "GUEST"}
          </span>
        </header>

        <section className="surface-card rounded-2xl p-4 sm:p-6 space-y-4">
          {loading ? (
            <p className="text-xs sm:text-sm text-zinc-400 text-center py-6">
              Проверка входа...
            </p>
          ) : user ? (
            <div className="flex flex-col items-center gap-3.5 text-center">
              <p className="text-xs sm:text-sm font-bold text-white truncate">
                Вы вошли в аккаунт: {user.username || user.email}
              </p>
              <button
                type="button"
                onClick={backToHome}
                className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs sm:text-sm font-bold shadow-md shadow-violet-950/60 transition shrink-0"
              >
                Вернуться на главную страницу
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-black/70 p-1 border border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setErrorMsg("");
                  }}
                  className={`py-2 rounded-lg text-xs font-bold transition ${
                    mode === "login"
                      ? "bg-violet-600 text-white"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Войти
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("register");
                    setErrorMsg("");
                  }}
                  className={`py-2 rounded-lg text-xs font-bold transition ${
                    mode === "register"
                      ? "bg-violet-600 text-white"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Регистрация
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-3.5">
                {mode === "login" ? (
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
                ) : (
                  <>
                    <div>
                      <label className="block text-xs text-zinc-300 mb-1">
                        Логин (username)
                      </label>
                      <input
                        type="text"
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="Например: user_123"
                        className="w-full rounded-xl border border-white/10 bg-black/70 px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-zinc-300 mb-1">
                        Email
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@example.com"
                        className="w-full rounded-xl border border-white/10 bg-black/70 px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs text-zinc-300 mb-1">
                    Пароль
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Минимум 6 символов"
                      className="w-full rounded-xl border border-white/10 bg-black/70 pl-3.5 pr-10 py-2.5 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword ? "Скрыть пароль" : "Показать пароль"
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-white transition"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-lg shadow-red-950/60 transition"
                >
                  {mode === "login" ? (
                    <>
                      <LogIn className="w-4 h-4" />
                      <span>{submitting ? "Входим..." : "Войти"}</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-4 h-4" />
                      <span>
                        {submitting ? "Создаём..." : "Зарегистрироваться"}
                      </span>
                    </>
                  )}
                </button>
              </form>
            </>
          )}
        </section>
      </main>
    </div>
  );
}