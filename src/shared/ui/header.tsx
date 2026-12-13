import { Link } from "@tanstack/react-router";
import {
  Home,
  Calendar as CalendarIcon,
  GraduationCap,
  Dumbbell,
  User,
} from "lucide-react";

const navItems = [
  { to: "/", label: "Обзор", icon: Home },
  { to: "/calendarIOS", label: "Календарь", icon: CalendarIcon },
  { to: "/school", label: "Трек", icon: GraduationCap },
  { to: "/growth", label: "Спорт", icon: Dumbbell },
  { to: "/profile", label: "Профиль", icon: User },
] as const;

export function Header() {
  return (
    <div className="fixed bottom-4 sm:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[96%] max-w-md pb-[env(safe-area-inset-bottom)]">
      <nav className="bg-[#0d0c13]/90 backdrop-blur-2xl border border-white/10 p-1.5 rounded-2xl shadow-2xl shadow-black flex items-center justify-between gap-1">
        {navItems.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            activeProps={{
              className:
                "flex-1 flex items-center justify-center gap-1.5 py-2.5 px-2.5 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 text-white text-[11px] sm:text-xs font-bold shadow-lg shadow-red-950/80 transition",
            }}
            inactiveProps={{
              className:
                "p-2.5 rounded-xl text-zinc-400 hover:text-violet-300 hover:bg-violet-500/10 transition flex items-center justify-center",
            }}
          >
            {({ isActive }) => (
              <>
                <Icon className="w-4 h-4 shrink-0" />
                {isActive && <span className="truncate">{label}</span>}
              </>
            )}
          </Link>
        ))}
      </nav>
    </div>
  );
}
