// components/NotFoundScreen.jsx
// "Page not found", for any address that isn't a PixelPatch page
// (app/+not-found.jsx) and for /_sitemap (app/_sitemap.jsx), which Expo
// Router would otherwise show to anyone: the whole route list plus the Expo
// version and build mode. Says nothing about which pages exist.
import { Text, View } from "react-native";
import { Stack, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import BackButton from "./BackButton";
import Button from "./Button";
import { useAuth } from "../lib/auth";
import { useResponsive } from "../lib/useResponsive";
import { COLORS } from "../constants/theme";

export default function NotFoundScreen() {
  const router = useRouter();
  const { isLoggedIn } = useAuth();
  const { isMobile, horizontalPadding } = useResponsive();

  return (
    <View className="flex-1 bg-gray-50" style={{ paddingVertical: 16, paddingHorizontal: horizontalPadding }}>
      <Stack.Screen options={{ title: "Page not found" }} />
      <BackButton fallback="/" />
      <View className="flex-1 items-center justify-center pb-16">
        <View className="w-full max-w-md items-center rounded-2xl border border-gray-200 bg-white p-8">
          <View className="mb-4 h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft">
            <Ionicons name="compass-outline" size={28} color={COLORS.primary} />
          </View>
          <Text accessibilityRole="header" className="text-center text-2xl font-bold text-gray-900">
            Page not found
          </Text>
          <Text className="mt-2 text-center text-base leading-6 text-gray-600">
            This page doesn&apos;t exist or has moved. Check the address, or go back to PixelPatch.
          </Text>
          <View className={`mt-6 w-full gap-3 ${isMobile ? "" : "flex-row"}`}>
            <View className={isMobile ? "" : "flex-1"}>
              <Button title="Go to home" onPress={() => router.replace("/")} />
            </View>
            <View className={isMobile ? "" : "flex-1"}>
              <Button
                title={isLoggedIn ? "My repairs" : "Browse services"}
                variant="outline"
                onPress={() => router.replace(isLoggedIn ? "/repairs" : "/services")}
              />
            </View>
          </View>
        </View>
      </View>
    </View>
  );
}
