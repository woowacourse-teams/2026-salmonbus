import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import * as api from "@/shared/api/auth.api";
import { nextAuthState } from "@/shared/auth/authStatePolicy";
import { AuthContext, type AuthState } from "@/shared/hooks/useAuth";
import * as nativeSignIn from "@/shared/native-auth/nativeSignIn";
import {
  allowDeviceRegistration,
  registerDeviceIfGranted,
  unregisterThisDevice,
} from "@/shared/notification/useNotificationRegistration";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading" });
  const revision = useRef(0);
  const mutations = useRef(0);
  const reload = useCallback(async () => {
    if (mutations.current > 0) return;
    const current = ++revision.current;
    const result = await api.fetchSession();
    if (current !== revision.current) return;
    setState((previous) => nextAuthState(previous, result));
  }, []);

  useEffect(() => {
    const current = ++revision.current;
    void api.fetchSession().then((result) => {
      if (current === revision.current) setState((previous) => nextAuthState(previous, result));
    });
    const onFocus = () => {
      void reload();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      revision.current += 1;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [reload]);

  async function changeNickname(nickname: string) {
    mutations.current += 1;
    const current = ++revision.current;
    const result = await api.updateNickname(nickname);
    mutations.current -= 1;
    if (current === revision.current) {
      if (result.ok) setState({ status: "authenticated", member: result.body });
      else if ("status" in result.failure && result.failure.status === 401) setState({ status: "anonymous" });
    }
    return result;
  }

  async function signOut() {
    mutations.current += 1;
    const current = ++revision.current;
    await unregisterThisDevice();
    const result = await api.logout();
    mutations.current -= 1;
    if (current === revision.current && result.ok) setState({ status: "anonymous" });
    if (current === revision.current && !result.ok) {
      allowDeviceRegistration();
      void registerDeviceIfGranted();
    }
    return result;
  }

  async function withdraw() {
    mutations.current += 1;
    const current = ++revision.current;
    const result = await api.withdraw();
    mutations.current -= 1;
    if (current === revision.current && result.ok && result.body === undefined) setState({ status: "anonymous" });
    if (current === revision.current && !result.ok && "status" in result.failure && result.failure.status === 401)
      setState({ status: "anonymous" });
    return result;
  }

  async function withdrawAppleInApp() {
    mutations.current += 1;
    const current = ++revision.current;
    const outcome = await nativeSignIn.withdrawAppleInApp();
    mutations.current -= 1;
    if (current === revision.current && outcome === "withdrawn") setState({ status: "anonymous" });
    return outcome;
  }

  return (
    <AuthContext value={{ state, reload, changeNickname, signOut, withdraw, withdrawAppleInApp }}>
      {children}
    </AuthContext>
  );
}
