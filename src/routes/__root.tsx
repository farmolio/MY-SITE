// src/routes/_root.tsx
import * as React from "react";
import { Outlet, createRootRoute } from "@tanstack/react-router";

export const Route = createRootRoute({
  component: RootComponent,
});

function RootComponent() {
  return (
    <React.Fragment>
      <div
        className={`min-h-screen transition-colors duration-300`}
      >
        <Outlet />
      </div>
    </React.Fragment>
  );
}
