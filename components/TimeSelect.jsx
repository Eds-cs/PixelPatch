// components/TimeSelect.jsx
// A standard time picker: a field showing "9:00 AM" that opens a list of
// times every 30 minutes just under it (above it near the bottom of the
// screen), scrolled to the current choice, like calendar apps. Same on
// Android, iOS and web. `value` / `onChange` use "HH:mm".
import { useRef, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { COLORS } from "../constants/theme";
import { clockLabel } from "../lib/openDays";

const STEP_MINUTES = 30;
const ROW = 44;
const LIST_MAX = ROW * 6;

const pad = (n) => String(n).padStart(2, "0");
const TIMES = Array.from({ length: (24 * 60) / STEP_MINUTES }, (_, i) => {
  const minutes = i * STEP_MINUTES;
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
});

export default function TimeSelect({ label, value, onChange, error, disabled = false }) {
  const field = useRef(null);
  const list = useRef(null);
  const { height } = useWindowDimensions();
  const [menu, setMenu] = useState(null); // { left, width, top } while open
  const current = String(value ?? "").slice(0, 5);
  // An older value off the 30-minute grid is still listed, in order.
  const times = current && !TIMES.includes(current) ? [...TIMES, current].sort() : TIMES;
  const selectedIndex = Math.max(0, times.indexOf(current));

  const open = () => {
    if (disabled) return;
    const node = field.current;
    if (!node?.measureInWindow) return setMenu({ left: 16, width: 240, top: 120 });
    node.measureInWindow((x, y, w, h) => {
      const below = y + h + 4;
      const fits = below + LIST_MAX < height - 8;
      setMenu({ left: x, width: Math.max(w, 160), top: fits ? below : Math.max(8, y - LIST_MAX - 4) });
    });
  };
  const close = () => setMenu(null);
  const pick = (time) => {
    onChange?.(time);
    close();
  };

  return (
    <View className="mb-4">
      {label ? <Text className="mb-1.5 text-sm font-medium text-gray-700">{label}</Text> : null}
      <Pressable
        ref={field}
        onPress={open}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`${label ?? "Time"}: ${current ? clockLabel(current) : "not set"}`}
        accessibilityState={{ expanded: Boolean(menu), disabled }}
        className={`h-12 flex-row items-center justify-between rounded-lg border bg-white px-4 ${
          error ? "border-red-500" : menu ? "border-primary" : "border-gray-300"
        } ${disabled ? "opacity-60" : ""}`}
      >
        <Text className={`text-base ${current ? "text-gray-900" : "text-gray-500"}`}>{current ? clockLabel(current) : "Choose a time"}</Text>
        <Ionicons name={menu ? "chevron-up" : "chevron-down"} size={18} color={COLORS.textMuted} />
      </Pressable>
      {error ? <Text className="mt-1 text-sm text-red-600">{error}</Text> : null}

      <Modal visible={Boolean(menu)} transparent animationType="none" onRequestClose={close} supportedOrientations={["portrait", "landscape"]}>
        <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close time list" style={StyleSheet.absoluteFill} />
        {menu ? (
          <View
            style={{
              position: "absolute",
              left: menu.left,
              top: menu.top,
              width: menu.width,
              maxHeight: LIST_MAX,
              backgroundColor: COLORS.surface,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: "#E5E7EB",
              shadowColor: "#000",
              shadowOpacity: 0.12,
              shadowRadius: 14,
              shadowOffset: { width: 0, height: 6 },
              elevation: 10,
              overflow: "hidden",
            }}
          >
            <ScrollView
              ref={list}
              // Start at the current choice (contentOffset isn't honoured on the web).
              onLayout={() => list.current?.scrollTo?.({ y: Math.max(0, (selectedIndex - 2) * ROW), animated: false })}
              keyboardShouldPersistTaps="handled"
            >
              {times.map((time) => {
                const on = time === current;
                return (
                  <Pressable
                    key={time}
                    onPress={() => pick(time)}
                    accessibilityRole="menuitem"
                    accessibilityState={{ selected: on }}
                    style={{ height: ROW }}
                    className={`flex-row items-center justify-between px-4 ${on ? "bg-teal-50" : "active:bg-gray-100"}`}
                  >
                    <Text className={`text-base ${on ? "font-semibold text-teal-800" : "text-gray-800"}`}>{clockLabel(time)}</Text>
                    {on ? <Ionicons name="checkmark" size={18} color={COLORS.primary} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}
      </Modal>
    </View>
  );
}
