import { errorTrackingRootOptions } from "@/app/initErrorTracking";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/shared/styles/reset.css";
import { App } from "@/app/App";
import { AppErrorBoundary } from "@/app/AppErrorBoundary";
import { initMemberCache } from "@/app/memberCache";
import { queryClient } from "@/app/queryClient";
import { initAnalytics } from "@/shared/analytics/analytics";
import { authStore, initAuth } from "@/shared/auth/authStore";
import { initInputMethod } from "@/shared/input-method/inputMethod";
import { initOpenedNotifications } from "@/shared/notification/openedNotificationInbox";
import { initPagePreload, prefetchWhenIdle } from "@/shared/routing/pagePreload";
import { STARTUP_MARKS, observeStartupDom, startupMarker } from "@/shared/startup/startupMarks";
import { idlePrefetchPages, lazyPagePreloads, loadInitialPage } from "@/app/lazyPages";

const container = document.getElementById("root");
if (!container) {
  throw new Error("root 요소를 찾을 수 없습니다");
}

startupMarker.mark(STARTUP_MARKS.webEntry);
observeStartupDom(container);
initAnalytics();
initInputMethod();
initOpenedNotifications();
initMemberCache(queryClient, authStore);
initAuth();
initPagePreload(lazyPagePreloads);
prefetchWhenIdle(idlePrefetchPages);

const root = createRoot(container, errorTrackingRootOptions);

void loadInitialPage(window.location.pathname).then(() =>
  root.render(
    <StrictMode>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    </StrictMode>,
  ),
);
