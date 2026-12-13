import * as React from "react";
import { Outlet, createRootRoute } from "@tanstack/react-router";

export const Route = createRootRoute({
  component: RootComponent,
});

function RootComponent() {
  React.useEffect(() => {
    if ("serviceWorker" in navigator && import.meta.env.PROD) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  return (
    <div className="min-h-screen bg-[#060608] text-zinc-100 font-sans antialiased selection:bg-red-600 selection:text-white overflow-x-hidden relative">
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[680px] h-[340px] bg-violet-700/15 rounded-full blur-[120px]" />
        <div className="absolute top-24 -left-32 w-[420px] h-[420px] bg-red-600/10 rounded-full blur-[120px]" />
      </div>

      <div className="relative z-10 min-h-screen transition-colors duration-300">
        <Outlet />
      </div>

      <style>{`
        .surface-card {
          background: linear-gradient(180deg, rgba(20, 18, 28, 0.92) 0%, rgba(12, 11, 17, 0.96) 100%);
          border: 1px solid rgba(255, 255, 255, 0.08);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05), 0 20px 40px -20px rgba(0, 0, 0, 0.9);
        }
        .surface-card-red {
          background: linear-gradient(145deg, rgba(36, 12, 18, 0.75) 0%, rgba(13, 12, 18, 0.96) 55%);
          border: 1px solid rgba(239, 68, 68, 0.22);
          box-shadow: inset 0 1px 0 rgba(248, 113, 113, 0.1), 0 20px 40px -20px rgba(0, 0, 0, 0.95);
        }
        .surface-card-violet {
          background: linear-gradient(145deg, rgba(28, 17, 46, 0.75) 0%, rgba(13, 12, 18, 0.96) 55%);
          border: 1px solid rgba(139, 92, 246, 0.22);
          box-shadow: inset 0 1px 0 rgba(167, 139, 250, 0.1), 0 20px 40px -20px rgba(0, 0, 0, 0.95);
        }
        .tabular {
          font-variant-numeric: tabular-nums;
        }
        @keyframes popCheck {
          0% { transform: scale(0.4); opacity: 0; }
          70% { transform: scale(1.2); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes streakPop {
          0% { transform: scale(0.85); }
          60% { transform: scale(1.06); }
          100% { transform: scale(1); }
        }
        .animate-check-pop { animation: popCheck 0.25s ease-out forwards; }
        .animate-streak-pop { animation: streakPop 0.35s cubic-bezier(0.2, 1.3, 0.4, 1); }
      `}</style>
    </div>
  );
}