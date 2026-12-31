import { Outlet } from "react-router-dom";

import { Logo } from "../ui/logo";
import { AppearanceControls } from "./appearance-controls";
import { PageTransition } from "./page-transition";

export function PublicLayout() {
  return (
    <div className="public-layout flex min-h-dvh flex-col">
      <div className="flex shrink-0 items-center justify-end gap-1 px-4 py-3 sm:px-6">
        <AppearanceControls />
      </div>
      <main className="flex flex-1 items-center justify-center px-4 pt-3 pb-16">
        <div className="w-full max-w-[25rem]">
          <PageTransition>
            <div className="rounded-2xl border border-border bg-card p-6 shadow-elevated sm:p-9">
              <div className="brand-tile mx-auto mb-5 grid size-12 place-items-center rounded-2xl text-white">
                <Logo className="size-7" />
              </div>
              <Outlet />
            </div>
          </PageTransition>
        </div>
      </main>
    </div>
  );
}
