// components/NotificationBell.jsx
// The bell in the header (WebHeader, and the native shop/staff drawer
// header). Opens the notifications panel as a dropdown under the bell (a
// pop-up, not a page): anchored to the bell on tablet and desktop, the full
// width under the header on phones. Hidden for admins and signed-out visitors.
import { useRef, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { COLORS } from "../constants/theme";
import { useNotifications } from "../lib/notifications";
import { BREAKPOINTS } from "../lib/useResponsive";
import NotificationsPanel from "./NotificationsPanel";

const PANEL_WIDTH = 400;
const EDGE = 8;

export default function NotificationBell() {
  const { enabled, unread } = useNotifications();
  const { width, height } = useWindowDimensions();
  const bell = useRef(null);
  const [anchor, setAnchor] = useState(null); // { top, right } when open

  if (!enabled) return null;

  const open = () => {
    const node = bell.current;
    if (!node?.measureInWindow) return setAnchor({ top: 64, right: EDGE });
    node.measureInWindow((x, y, w, h) => {
      setAnchor({ top: y + h + 4, right: Math.max(EDGE, width - (x + w)) });
    });
  };
  const close = () => setAnchor(null);

  const phone = width < BREAKPOINTS.tablet;
  const panelWidth = phone ? width - EDGE * 2 : Math.min(PANEL_WIDTH, width - EDGE * 2);
  const top = anchor?.top ?? 64;
  const label = unread ? `Notifications, ${unread} unread` : "Notifications";

  return (
    <>
      <Pressable
        ref={bell}
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: Boolean(anchor) }}
        className={`h-12 w-12 items-center justify-center rounded-full ${anchor ? "bg-gray-100" : "active:bg-gray-100"}`}
      >
        <Ionicons name={anchor ? "notifications" : "notifications-outline"} size={22} color={COLORS.text} />
        {unread ? (
          <View
            pointerEvents="none"
            style={{ position: "absolute", top: 6, right: 4, minWidth: 18, height: 18, borderWidth: 2, borderColor: "#fff" }}
            className="items-center justify-center rounded-full bg-red-600 px-1"
          >
            <Text style={{ fontSize: 10, lineHeight: 12 }} className="font-bold text-white">{unread > 99 ? "99+" : unread}</Text>
          </View>
        ) : null}
      </Pressable>

      <Modal visible={Boolean(anchor)} transparent animationType="fade" onRequestClose={close} supportedOrientations={["portrait", "landscape"]}>
        {/* Tapping outside closes it. */}
        <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close notifications" style={StyleSheet.absoluteFill} />
        <View
          accessibilityViewIsModal
          style={{
            position: "absolute",
            top,
            right: phone ? EDGE : anchor?.right ?? EDGE,
            width: panelWidth,
            maxHeight: Math.max(240, Math.min(560, height - top - EDGE)),
            backgroundColor: COLORS.surface,
            borderRadius: 12,
            shadowColor: "#000",
            shadowOpacity: 0.16,
            shadowRadius: 20,
            shadowOffset: { width: 0, height: 8 },
            elevation: 12,
            overflow: "hidden",
          }}
        >
          {anchor ? <NotificationsPanel onClose={close} /> : null}
        </View>
      </Modal>
    </>
  );
}
