import { Link } from "@tanstack/react-router";
import {
  Home,
  Calendar as CalendarIcon,
  Trophy,
  User,
} from "lucide-react";

export function Header() {
  return (
    <div className="fixed bottom-4 sm:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[92%] max-w-xs sm:max-w-sm pb-[env(safe-area-inset-bottom)]">
      <nav className="bg-zinc-900/80 backdrop-blur-xl border border-zinc-800/80 p-1.5 sm:p-2 rounded-full shadow-2xl flex items-center justify-around">
        <Link
          to="/"
          activeProps={{
            className: "bg-red-600 text-white shadow-lg shadow-red-600/50",
          }}
          inactiveProps={{ className: "text-gray-400 hover:text-white" }}
          className="p-2.5 sm:p-3 rounded-full transition active:scale-95"
        >
          <Home className="w-4 h-4 sm:w-5 sm:h-5" />
        </Link>

        <Link
          to="/calendarIOS"
          activeProps={{
            className: "bg-red-600 text-white shadow-lg shadow-red-600/50",
          }}
          inactiveProps={{ className: "text-gray-400 hover:text-white" }}
          className="p-2.5 sm:p-3 rounded-full transition active:scale-95"
        >
          <CalendarIcon className="w-4 h-4 sm:w-5 sm:h-5" />
        </Link>

        <Link
          to="/school"
          activeProps={{
            className: "bg-red-600 text-white shadow-lg shadow-red-600/50",
          }}
          inactiveProps={{ className: "text-gray-400 hover:text-white" }}
          className="p-2.5 sm:p-3 rounded-full transition active:scale-95"
        >
          <Trophy className="w-4 h-4 sm:w-5 sm:h-5" />
        </Link>

        <Link
          to="/profile"
          activeProps={{
            className: "bg-red-600 text-white shadow-lg shadow-red-600/50",
          }}
          inactiveProps={{ className: "text-gray-400 hover:text-white" }}
          className="p-2.5 sm:p-3 rounded-full transition active:scale-95"
        >
          <User className="w-4 h-4 sm:w-5 sm:h-5" />
        </Link>
      </nav>
    </div>
  );
}