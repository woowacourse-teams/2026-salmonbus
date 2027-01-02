import { startTransition, useEffect, useState } from "react";
import { useLocation, useNavigate, type Location } from "react-router";
import type { NavigateKeepingFocus } from "@/shared/routing/focusKeepingNavigation";

// iOS Safari에서는 주소를 바꾼 직후 입력창에 포커스를 옮기면 키보드가 열리지 않을 수 있다.
// 다음 화면을 먼저 렌더링해 포커스를 옮긴 뒤 한 프레임 후에 주소를 변경한다.
export function useFocusKeepingNavigation(): { shownLocation: Location; navigateKeepingFocus: NavigateKeepingFocus } {
  const location = useLocation();
  const navigate = useNavigate();
  const [pending, setPending] = useState<{ pathname: string; state: unknown } | null>(null);

  useEffect(() => {
    if (pending === null) return;
    let timer = 0;
    const frame = window.requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        startTransition(() => {
          void navigate(pending.pathname, { state: pending.state });
          setPending(null);
        });
      }, 0);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [pending, navigate]);

  const shownLocation =
    pending === null
      ? location
      : { ...location, pathname: pending.pathname, search: "", hash: "", state: pending.state };
  return { shownLocation, navigateKeepingFocus: (pathname, state) => setPending({ pathname, state }) };
}
