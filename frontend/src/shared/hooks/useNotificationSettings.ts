import { fetchNotificationSettings } from "@/shared/api/notifications.api";
import type {
  NotificationSetting,
  NotificationSettingChange,
  NotificationSettings,
} from "@/shared/api/notifications.types";
import { memberQueryKey } from "@/shared/api/memberQueryKey";
import { usePolledBodyUpdate, usePolledResource, type PolledQuery } from "@/shared/api/polledQuery";
import { latestSuccessOf } from "@/shared/api/polledResource";
import { sameFavorite } from "@/shared/utils/favoritePolicy";
import { useAuth } from "./useAuth";

export type NotificationSettingsState =
  | { status: "unsupported" | "loading" | "failed" }
  | {
      status: "ready";
      settings: NotificationSetting[];
      applySettingChange: (change: NotificationSettingChange) => void;
    };

export function notificationSettingsWith(
  settings: NotificationSetting[],
  change: NotificationSettingChange,
): NotificationSetting[] {
  if ("removedId" in change) return settings.filter((candidate) => candidate.id !== change.removedId);
  return [...settings.filter((candidate) => !sameFavorite(candidate, change.saved)), change.saved];
}

function notificationSettingsQuery(memberId: string | null): PolledQuery<NotificationSettings> {
  return {
    queryKey: memberQueryKey(memberId, "notificationSettings"),
    request: (signal) => fetchNotificationSettings(signal),
    nextPoll: () => ({ kind: "stop" }),
  };
}

export function useNotificationSettings(enabled: boolean): NotificationSettingsState {
  const { state: auth } = useAuth();
  const query = notificationSettingsQuery(auth.status === "authenticated" ? auth.member.id : null);
  const resource = usePolledResource(enabled ? query : null);
  const updateBody = usePolledBodyUpdate();
  if (!enabled) return { status: "unsupported" };
  const latest = latestSuccessOf(resource);
  if (latest === null) return { status: resource.status === "loadingError" ? "failed" : "loading" };
  return {
    status: "ready",
    settings: latest.body.settings,
    applySettingChange: (change) =>
      updateBody(query, (current) => ({ settings: notificationSettingsWith(current.settings, change) })),
  };
}
