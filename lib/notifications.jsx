// lib/notifications.jsx
// The bell's unread count for the signed-in client or shop owner (admins
// have none). Loaded once per sign-in and kept current by the server's
// `notifications_updated` socket event (server/utils/notifications.js).
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { AppState } from "react-native";

import api from "./api";
import { useAuth } from "./auth";
import { useSocket } from "./socket";

const ADMIN_ROLE = 2;

const NotificationsContext = createContext({ enabled: false, unread: 0, refreshUnread: () => {}, setUnread: () => {} });

export const useNotifications = () => useContext(NotificationsContext);

export function NotificationsProvider({ children }) {
  const { token, user } = useAuth();
  const socket = useSocket();
  const enabled = Boolean(token) && Number(user?.role_id) !== ADMIN_ROLE;
  const [unread, setUnread] = useState(0);

  const refreshUnread = useCallback(async () => {
    if (!enabled) return;
    try {
      const { data } = await api.get("/notifications/unread");
      setUnread(Number(data?.unread) || 0);
    } catch {
      // Keep the last count; the bell is never worth an error message.
    }
  }, [enabled]);

  // Signed in (or another account): load the count. Signed out: the cleanup
  // clears it.
  useEffect(() => {
    if (!enabled) return undefined;
    refreshUnread();
    return () => setUnread(0);
  }, [enabled, token, refreshUnread]);

  // Live updates while the app is open.
  useEffect(() => {
    if (!socket || !enabled) return undefined;
    const onUpdate = (payload) => setUnread(Number(payload?.unread) || 0);
    socket.on("notifications_updated", onUpdate);
    // A reconnect may have missed events.
    socket.on("connect", refreshUnread);
    return () => {
      socket.off("notifications_updated", onUpdate);
      socket.off("connect", refreshUnread);
    };
  }, [socket, enabled, refreshUnread]);

  // Back from the background: the socket may have slept.
  useEffect(() => {
    if (!enabled) return undefined;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshUnread();
    });
    return () => sub.remove();
  }, [enabled, refreshUnread]);

  return (
    <NotificationsContext.Provider value={{ enabled, unread, refreshUnread, setUnread }}>
      {children}
    </NotificationsContext.Provider>
  );
}
