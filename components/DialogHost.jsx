// components/DialogHost.jsx
// Draws the dialogs opened by lib/confirm.js (confirmAction, notify,
// confirmSignOut). Mounted once in app/_layout.jsx, so every screen shares
// one look on Android, iOS and web.
import { useEffect, useState } from "react";
import { Modal as RNModal, Platform, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import Button from "./Button";
import { COLORS } from "../constants/theme";
import { closeDialog, subscribeDialog } from "../lib/confirm";

function iconFor(dialog) {
  if (dialog.kind === "confirm") {
    return dialog.destructive
      ? { name: "warning-outline", color: COLORS.danger, bg: "bg-danger-soft" }
      : { name: "help-circle-outline", color: COLORS.primary, bg: "bg-primary-soft" };
  }
  if (dialog.tone === "error") return { name: "alert-circle-outline", color: COLORS.danger, bg: "bg-danger-soft" };
  if (dialog.tone === "success") return { name: "checkmark-circle-outline", color: COLORS.success, bg: "bg-success-soft" };
  return { name: "information-circle-outline", color: COLORS.primary, bg: "bg-primary-soft" };
}

export default function DialogHost() {
  const [dialog, setDialog] = useState(null);

  useEffect(() => subscribeDialog(setDialog), []);

  // Web: Escape cancels, like a browser dialog (phones use the back key,
  // which calls onRequestClose).
  useEffect(() => {
    if (Platform.OS !== "web" || !dialog) return undefined;
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      closeDialog();
      if (dialog.kind === "confirm") dialog.onCancel?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog]);

  if (!dialog) return null;

  const isConfirm = dialog.kind === "confirm";
  const icon = iconFor(dialog);

  // Closes first, then runs the action, so a screen that opens another
  // dialog from its handler (e.g. "Done") shows that one.
  const cancel = () => {
    closeDialog();
    if (isConfirm) dialog.onCancel?.();
  };
  const confirm = () => {
    closeDialog();
    if (isConfirm) dialog.onConfirm?.();
  };

  return (
    <RNModal
      key={dialog.id}
      visible
      transparent
      animationType="fade"
      onRequestClose={cancel}
      statusBarTranslucent
    >
      <View className="flex-1 items-center justify-center px-6">
        {/* Tapping outside cancels, like the system dialogs did. */}
        <Pressable
          onPress={cancel}
          accessibilityLabel={isConfirm ? dialog.cancelLabel : dialog.confirmLabel}
          className="absolute inset-0 bg-black/50"
        />
        <View
          accessibilityViewIsModal
          accessibilityRole="alert"
          className="w-full max-w-sm rounded-2xl bg-white p-6"
        >
          <View className={`mb-4 h-12 w-12 items-center justify-center rounded-full ${icon.bg}`}>
            <Ionicons name={icon.name} size={26} color={icon.color} />
          </View>
          <Text className="text-lg font-bold text-gray-900">{dialog.title}</Text>
          {dialog.message ? (
            <Text className="mt-2 text-base leading-6 text-gray-600">{dialog.message}</Text>
          ) : null}

          <View className="mt-6 flex-row flex-wrap gap-3">
            {isConfirm ? (
              <Button
                title={dialog.cancelLabel}
                variant="outline"
                onPress={cancel}
                className="min-w-[120px] flex-1"
              />
            ) : null}
            <Button
              title={dialog.confirmLabel}
              variant={isConfirm && dialog.destructive ? "danger" : "primary"}
              onPress={confirm}
              className="min-w-[120px] flex-1"
            />
          </View>
        </View>
      </View>
    </RNModal>
  );
}
