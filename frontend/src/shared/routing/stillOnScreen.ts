import { useEffect, useRef } from "react";
import { useLocation } from "react-router";

// 화면 전환 중에는 이전 컴포넌트가 남아 있어 브라우저 경로와 화면 경로도 비교한다.
// 같은 경로에 다시 진입하면 이전 컴포넌트의 콜백을 구분하기 위해 마운트 여부를 확인한다.
// useFocusKeepingNavigation이 다음 화면을 미리 렌더링하는 한 프레임 동안은 두 경로가 달라 false를 반환한다.
export function useStillOnScreen(): () => boolean {
  const { pathname } = useLocation();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return () => mounted.current && window.location.pathname === pathname;
}
