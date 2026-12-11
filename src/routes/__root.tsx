// src/routes/_root.tsx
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
    <React.Fragment>
      <div className={`min-h-screen transition-colors duration-300`}>
        <Outlet />
      </div>
    </React.Fragment>
  );
}
