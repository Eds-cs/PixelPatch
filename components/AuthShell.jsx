// components/AuthShell.jsx
// The frame for sign-in, sign-up and "Finish setting up": the whole screen on
// phones, a centered card on tablets and desktops (lib/useResponsive.js).
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

import { useResponsive } from "../lib/useResponsive";
import { COLORS } from "../constants/theme";

export function Brand() {
  return (
    <Text className="text-2xl font-extrabold text-gray-900">
      Pixel<Text className="text-primary">Patch</Text>
    </Text>
  );
}

/** A thin bar showing how far through the steps the person is. */
export function StepProgress({ step, total }) {
  const percent = Math.max(0, Math.min(100, (step / total) * 100));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${step} of ${total}`}
      accessibilityValue={{ min: 0, max: total, now: step }}
      className="h-1 w-full overflow-hidden rounded-full bg-gray-100"
    >
      <View className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
    </View>
  );
}

/** The "Available in Zamboanga City only" pill. */
export function AreaBadge() {
  return (
    <View className="flex-row items-center gap-2 self-start rounded-full bg-teal-50 px-3 py-1.5">
      <Ionicons name="location-outline" size={14} color={COLORS.primary} />
      <Text className="text-xs text-primary-soft-foreground">Available in Zamboanga City only</Text>
    </View>
  );
}

/**
 * `onBack`: shows a back arrow at the top left.
 * `progress`: { step, total } for a progress bar under it.
 */
export default function AuthShell({ children, onBack, backLabel = "Back", progress }) {
  const { isMobile } = useResponsive();
  return (
    <SafeAreaView className={`flex-1 ${isMobile ? "bg-white" : "bg-gray-50"}`}>
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: isMobile ? "flex-start" : "center",
            padding: isMobile ? 20 : 32,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <View
            className={`w-full max-w-md self-center ${
              isMobile ? "" : "rounded-2xl border border-gray-200 bg-white p-8"
            }`}
          >
            <View className="mb-6 min-h-10 flex-row items-center">
              {onBack ? (
                <Pressable
                  onPress={onBack}
                  accessibilityRole="button"
                  accessibilityLabel={backLabel}
                  hitSlop={8}
                  className="-ml-2 mr-2 h-10 w-10 items-center justify-center rounded-full active:bg-gray-100"
                >
                  <Ionicons name="arrow-back" size={22} color={COLORS.text} />
                </Pressable>
              ) : null}
              <Brand />
            </View>
            {progress ? (
              <View className="mb-6">
                <StepProgress step={progress.step} total={progress.total} />
              </View>
            ) : null}
            {children}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
