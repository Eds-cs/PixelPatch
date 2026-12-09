// components/NotificationsPanel.jsx
// The bell's dropdown (components/NotificationBell.jsx): newest first, 30 at
// a time (server/routes/notifications.js). Tapping one marks it read, closes
// the panel and opens what it's about. Read ones stay as history until the
// user removes them: the ✕ on a row, or "Clear all" (since 2026-12-09).
// Mounted only while open, so it loads fresh each time.
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import api from "../lib/api";
import { COLORS } from "../constants/theme";
import { confirmAction } from "../lib/confirm";
import { useNotifications } from "../lib/notifications";

// One icon per kind of event (server/utils/notifications.js types).
const ICONS = {
  NEW_REQUEST: "document-text-outline",
  REQUEST_ACCEPTED: "checkmark-circle-outline",
  REQUEST_REJECTED: "close-circle-outline",
  REQUEST_WITHDRAWN: "close-circle-outline",
  CLIENT_CANCELLED: "close-circle-outline",
  QUOTE_SENT: "receipt-outline",
  QUOTE_APPROVED: "thumbs-up-outline",
  PAYMENT_DUE: "card-outline",
  PAYMENT_RECEIVED: "cash-outline",
  REPAIR_STARTED: "construct-outline",
  REPAIR_COMPLETED: "checkmark-done-outline",
  NEW_MESSAGE: "chatbubble-ellipses-outline",
  NEW_REVIEW: "star-outline",
  WARRANTY_CLAIM: "shield-outline",
  WARRANTY_REPAIR_CREATED: "shield-checkmark-outline",
  WARRANTY_DECLINED: "shield-outline",
  WARRANTY_DECIDED: "shield-checkmark-outline",
  SERVICE_APPROVED: "pricetag-outline",
  SERVICE_REJECTED: "alert-circle-outline",
  SHOP_APPROVED: "storefront-outline",
  SHOP_REJECTED: "storefront-outline",
};
const iconFor = (type) => ICONS[type] ?? (String(type).startsWith("DISPUTE") ? "flag-outline" : "notifications-outline");

/** "Just now", "5 min ago", "3 hours ago", "Yesterday", "4 days ago", then a date. */
function when(value) {
  const date = new Date(value);
  const ms = Date.now() - date.getTime();
  if (Number.isNaN(ms)) return "";
  const min = Math.floor(ms / 60000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

export default function NotificationsPanel({ onClose }) {
  const router = useRouter();
  const { unread, setUnread } = useNotifications();
  const [items, setItems] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [marking, setMarking] = useState(false);

  const load = useCallback(async (before) => {
    const { data } = await api.get("/notifications", { params: before ? { before } : {} });
    setUnread(Number(data?.unread) || 0);
    setHasMore(Boolean(data?.has_more));
    return data?.notifications ?? [];
  }, [setUnread]);

  const reload = useCallback(async () => {
    setError(null);
    try {
      setItems(await load());
    } catch (e) {
      setError(e.message || "Couldn't load notifications.");
    } finally {
      setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    reload();
  }, [reload]);

  // Something new arrived while the panel is open (the count went up).
  const seenUnread = useRef(unread);
  useEffect(() => {
    if (unread > seenUnread.current) reload();
    seenUnread.current = unread;
  }, [unread, reload]);

  const loadMore = async () => {
    if (!items.length) return;
    setLoadingMore(true);
    try {
      const more = await load(items[items.length - 1].id);
      setItems((current) => [...current, ...more]);
    } catch (e) {
      setError(e.message || "Couldn't load older notifications.");
    } finally {
      setLoadingMore(false);
    }
  };

  const open = (item) => {
    if (!item.is_read) {
      setItems((current) => current.map((n) => (n.id === item.id ? { ...n, is_read: true } : n)));
      api.post(`/notifications/${item.id}/read`).then(({ data }) => setUnread(Number(data?.unread) || 0)).catch(() => {});
    }
    if (item.link) {
      onClose?.();
      router.push(item.link);
    }
  };

  const markAll = async () => {
    setMarking(true);
    try {
      await api.post("/notifications/read-all");
      setItems((current) => current.map((n) => ({ ...n, is_read: true })));
      setUnread(0);
    } catch (e) {
      setError(e.message || "Couldn't mark notifications as read.");
    } finally {
      setMarking(false);
    }
  };

  // ✕ on one row: it disappears at once and comes back if the server refuses.
  const remove = (item) => {
    const index = items.findIndex((n) => n.id === item.id);
    setItems((current) => current.filter((n) => n.id !== item.id));
    api
      .delete(`/notifications/${item.id}`)
      .then(({ data }) => setUnread(Number(data?.unread) || 0))
      .catch((e) => {
        setItems((current) => {
          if (current.some((n) => n.id === item.id)) return current;
          const next = [...current];
          next.splice(Math.min(Math.max(index, 0), next.length), 0, item);
          return next;
        });
        setError(e.message || "Couldn't remove the notification. Try again.");
      });
  };

  const [clearing, setClearing] = useState(false);
  const clearAll = () => {
    confirmAction(
      "Clear all notifications?",
      "This removes every notification, read or unread. You can't get them back.",
      async () => {
        setClearing(true);
        setError(null);
        try {
          await api.delete("/notifications");
          setItems([]);
          setHasMore(false);
          setUnread(0);
        } catch (e) {
          setError(e.message || "Couldn't clear your notifications. Try again.");
        } finally {
          setClearing(false);
        }
      },
      { confirmLabel: "Clear all", cancelLabel: "Keep them", destructive: true }
    );
  };

  const anyUnread = items.some((n) => !n.is_read);

  return (
    <View style={{ flexShrink: 1 }}>
      <View className="min-h-14 flex-row items-center justify-between border-b border-gray-200 pl-4 pr-1">
        <Text accessibilityRole="header" className="text-base font-bold text-gray-900">Notifications</Text>
        <View className="flex-row items-center">
          {anyUnread ? (
            <Pressable onPress={markAll} disabled={marking} accessibilityRole="button" className="min-h-11 justify-center rounded-md px-3 active:bg-gray-100">
              <Text className={`text-sm font-semibold ${marking ? "text-gray-400" : "text-primary"}`}>Mark all as read</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close notifications" className="h-11 w-11 items-center justify-center rounded-full active:bg-gray-100">
            <Ionicons name="close" size={20} color={COLORS.textMuted} />
          </Pressable>
        </View>
      </View>

      <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingVertical: 4 }}>
        {error ? (
          <View accessibilityRole="alert" className="m-3 flex-row items-center gap-2 rounded-lg bg-red-50 p-3">
            <Text className="min-w-0 flex-1 text-sm text-red-800">{error}</Text>
            <Pressable onPress={reload} accessibilityRole="button" className="min-h-11 justify-center px-2">
              <Text className="text-sm font-semibold text-red-800">Try again</Text>
            </Pressable>
          </View>
        ) : null}

        {loading ? (
          <View className="items-center py-10"><ActivityIndicator color={COLORS.primary} /></View>
        ) : !items.length && !error ? (
          <View className="items-center px-6 py-10">
            <Ionicons name="notifications-off-outline" size={28} color={COLORS.textMuted} />
            <Text className="mt-2 text-sm font-semibold text-gray-900">No notifications</Text>
            <Text className="mt-1 text-center text-sm leading-5 text-gray-500">
              {"Repair updates, payments and messages will show up here."}
            </Text>
          </View>
        ) : (
          items.map((item) => (
            <View key={item.id} className="flex-row items-start">
              <Pressable
                onPress={() => open(item)}
                accessibilityRole={item.link ? "link" : "button"}
                accessibilityLabel={`${item.is_read ? "" : "Unread. "}${item.title}. ${item.body || ""} ${when(item.created_at)}`}
                className="min-w-0 flex-1 flex-row items-start py-3 active:bg-gray-100"
                style={{ minHeight: 64 }}
              >
                {/* Unread: a dot in the left gutter. */}
                <View className="w-5 items-center pt-4">
                  {!item.is_read ? <View className="h-2 w-2 rounded-full bg-primary" /> : null}
                </View>
                <View className={`h-10 w-10 items-center justify-center rounded-full ${item.is_read ? "bg-gray-100" : "bg-teal-50"}`}>
                  <Ionicons name={iconFor(item.type)} size={19} color={item.is_read ? COLORS.textMuted : COLORS.primary} />
                </View>
                <View className="ml-3 min-w-0 flex-1">
                  <Text className={`text-sm leading-5 ${item.is_read ? "text-gray-700" : "font-semibold text-gray-900"}`}>{item.title}</Text>
                  {item.body ? <Text numberOfLines={2} className="mt-0.5 text-sm leading-5 text-gray-600">{item.body}</Text> : null}
                  <Text className="mt-1 text-xs text-gray-500">{when(item.created_at)}</Text>
                </View>
              </Pressable>
              {/* Removes just this one (a sibling of the row, not inside it). */}
              <Pressable
                onPress={() => remove(item)}
                accessibilityRole="button"
                accessibilityLabel={`Remove notification: ${item.title}`}
                hitSlop={4}
                className="mr-1 mt-2 h-11 w-11 items-center justify-center rounded-full active:bg-gray-100"
              >
                <Ionicons name="close" size={18} color={COLORS.textMuted} />
              </Pressable>
            </View>
          ))
        )}

        {hasMore && items.length ? (
          <Pressable onPress={loadMore} disabled={loadingMore} accessibilityRole="button" className="min-h-11 items-center justify-center border-t border-gray-100 active:bg-gray-100">
            {loadingMore ? <ActivityIndicator color={COLORS.primary} /> : <Text className="text-sm font-semibold text-primary">Show older notifications</Text>}
          </Pressable>
        ) : null}
      </ScrollView>

      {/* At the bottom, not in the header: three header buttons don't fit on a phone. */}
      {items.length > 0 && !loading ? (
        <Pressable
          onPress={clearAll}
          disabled={clearing}
          accessibilityRole="button"
          accessibilityLabel="Clear all notifications"
          className="min-h-11 items-center justify-center border-t border-gray-200 active:bg-red-50"
        >
          {clearing ? (
            <ActivityIndicator color={COLORS.danger} />
          ) : (
            <Text className="text-sm font-semibold text-red-700">Clear all</Text>
          )}
        </Pressable>
      ) : null}
    </View>
  );
}
