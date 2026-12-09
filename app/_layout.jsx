// app/_layout.jsx — root layout: providers, auth gate.
import "../global.css";

import { useEffect } from "react";
import { Stack, useGlobalSearchParams, usePathname, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, Platform, StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import * as WebBrowser from "expo-web-browser";

import { AuthProvider, useAuth } from "../lib/auth";
import { SocketProvider } from "../lib/socket";
import { NotificationsProvider } from "../lib/notifications";
import { ServiceAreaProvider, useServiceArea } from "../lib/serviceArea";
import { COLORS } from "../constants/theme";
import WebHeader from "../components/WebHeader";
import StaffInviteBanner from "../components/StaffInviteBanner";
import { StaffProvider, useStaff } from "../lib/staff";
import DialogHost from "../components/DialogHost";

// Google sign-in on the web opens a pop-up that comes back to this app. This
// passes the result to the window that opened it and closes the pop-up;
// without it the pop-up just loads PixelPatch and sign-in never finishes.
// Does nothing on phones or on a normal page load.
WebBrowser.maybeCompleteAuthSession();
// The app opens on the home page. Without this, the phone apps open the first
// screen listed below, the sign-in group, because the start address is just "/".
export const unstable_settings = { initialRouteName: "(tabs)" };

// Sign-in, sign-up and password reset.
const AUTH_GROUP = "(auth)";
const ADMIN_GROUP = "admin";
// The staff portal for shop employees with their own account (lib/staff.jsx).
const STAFF_GROUP = "staff";
// Pages anyone can browse without an account. Everything else (requesting a
// repair, chats, the AI assistant, profile...) asks visitors to sign in first.
// "+not-found" (unknown addresses) and "_sitemap" show "Page not found" to
// everyone, signed in or not, instead of redirecting to sign-in.
const NOT_FOUND_SCREENS = ["+not-found", "_sitemap"];
const BROWSABLE_SCREENS = ["shop", "service", "about", "help", "terms", "privacy", ...NOT_FOUND_SCREENS];
const BROWSABLE_TABS = [undefined, "index", "services"]; // home and services

function isBrowsable(segments) {
  if (segments[0] === "(tabs)") return BROWSABLE_TABS.includes(segments[1]);
  return BROWSABLE_SCREENS.includes(segments[0]);
}

// Where to go after signing in: only a path inside this app, never another site.
// Only a path inside the app: "/repairs" yes; "//evil.com", "/\evil.com",
// "javascript:..." or anything with control characters no.
function safeRedirect(value) {
  if (typeof value !== "string" || value.length > 200) return null;
  if (!value.startsWith("/") || value.startsWith("//") || /[\\\s\u0000-\u001f]/.test(value)) return null;
  return value;
}
// Shared informational screens an admin may still open outside the portal.
const ADMIN_SHARED = ["settings", "help", "about", "terms", "privacy", ...NOT_FOUND_SCREENS];
// "Finish setting up" (birthday, phone, address a Google account still needs),
// and the pages a client may open before finishing it.
const COMPLETE_PROFILE = "complete-profile";
// Screens a client without a Zamboanga City address may still open
// ("Finish setting up" asks for one itself).
// Anyone may delete their account without finishing these first.
const NO_ADDRESS_ALLOWED = ["addresses", COMPLETE_PROFILE, "settings", "delete-account", "help", "about", "terms", "privacy", ...NOT_FOUND_SCREENS];
const PROFILE_NOT_NEEDED = [COMPLETE_PROFILE, "settings", "delete-account", "help", "about", "terms", "privacy", ...NOT_FOUND_SCREENS];

function homeFor({ isAdmin, isBusiness }) {
  if (isAdmin) return "/admin/dashboard";
  // Shop owners land in their portal; clients begin with AI troubleshooting.
  return isBusiness ? "/business/dashboard" : "/assistant";
}

function RootNavigator() {
  const { isLoggedIn, loading, isBusiness, isAdmin, needsProfile } = useAuth();
  const { isStaff, loading: staffLoading } = useStaff();
  const { needsAddress } = useServiceArea();
  const segments = useSegments();
  const pathname = usePathname();
  const { redirect } = useGlobalSearchParams();
  const router = useRouter();

  // expo-router's assertIsReady() throws "Attempted to navigate before mounting
  // the Root Layout component" if router.replace runs before the navigator has
  // committed. The <Stack> below is rendered unconditionally so it is always
  // mounted by the time this effect runs — effects fire after commit.
  useEffect(() => {
    if (loading) return;

    const inAuthGroup = segments[0] === AUTH_GROUP;
    const inAdminGroup = segments[0] === ADMIN_GROUP;

    if (!isLoggedIn && !inAuthGroup && !isBrowsable(segments)) {
      // Account-only page: sign in first, then come back here.
      router.replace({ pathname: "/login", params: { redirect: pathname } });
    } else if (isLoggedIn && needsProfile && !PROFILE_NOT_NEEDED.includes(segments[0])) {
      // A new Google account (or an older one) still needs a birthday, phone
      // or address. Keeps where they were going for afterwards.
      const next = safeRedirect(redirect) ?? (inAuthGroup ? null : safeRedirect(pathname));
      router.replace({ pathname: "/complete-profile", params: next ? { redirect: next } : {} });
    } else if (isLoggedIn && !needsProfile && segments[0] === COMPLETE_PROFILE) {
      router.replace(safeRedirect(redirect) ?? homeFor({ isAdmin, isBusiness }));
    } else if (isLoggedIn && inAuthGroup) {
      router.replace(safeRedirect(redirect) ?? homeFor({ isAdmin, isBusiness }));
    } else if (isLoggedIn && inAdminGroup && !isAdmin) {
      // The server refuses admin APIs anyway; keep non-admins out of the UI too.
      router.replace(homeFor({ isAdmin, isBusiness }));
    } else if (isLoggedIn && isAdmin && !inAdminGroup && !ADMIN_SHARED.includes(segments[0])) {
      // Admin accounts are not client or business accounts.
      router.replace("/admin/dashboard");
    } else if (isLoggedIn && segments[0] === "business" && !isBusiness) {
      // The business portal opens once an admin approves the registration;
      // until then /become-partner shows the application's status.
      router.replace("/become-partner");
    } else if (isLoggedIn && segments[0] === STAFF_GROUP && !staffLoading && !isStaff) {
      // Only shop members (joined, at a shop that's available) have a staff portal.
      router.replace("/");
    } else if (isLoggedIn && needsAddress && !needsProfile && !NO_ADDRESS_ALLOWED.includes(segments[0])) {
      // PixelPatch only serves Zamboanga City: clients add an address there first.
      router.replace("/addresses");
    }
  }, [isLoggedIn, loading, isBusiness, isAdmin, needsProfile, isStaff, staffLoading, needsAddress, segments, pathname, redirect, router]);

  const inAuthGroup = segments[0] === AUTH_GROUP;
  // Native business, staff and admin routes use their drawer header; every
  // other screen shares the responsive navigation, including native client screens.
  const nativeBusinessDrawer =
    Platform.OS !== "web" && (segments[0] === "business" || segments[0] === ADMIN_GROUP || segments[0] === STAFF_GROUP);
  // Visitors get the header too, with sign-in buttons, while browsing.
  const showWebHeader =
    !inAuthGroup && segments[0] !== COMPLETE_PROFILE && !nativeBusinessDrawer && (isLoggedIn || isBrowsable(segments));

  return (
    <View style={{ flex: 1 }}>
      {showWebHeader ? <WebHeader /> : null}
      {/* An open shop invite: accept or decline (components/StaffInviteBanner.jsx). */}
      {isLoggedIn && !inAuthGroup ? <StaffInviteBanner /> : null}
      {/* Rendered unconditionally — the root layout must present a navigator on
          its first render, so the loading state is an overlay, never a swap. */}
      {/* No stack title bars: screens put components/BackButton.jsx at the top. */}
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="business" />
        <Stack.Screen name="admin" />
        <Stack.Screen name="staff" />
      </Stack>

      {loading ? (
        <View
          style={[StyleSheet.absoluteFill, { pointerEvents: "auto" }]}
          className="items-center justify-center bg-white"
        >
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : null}

      {/* Confirmations and notices from lib/confirm.js. */}
      <DialogHost />
    </View>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AuthProvider>
          <StaffProvider>
          <ServiceAreaProvider>
            <SocketProvider>
              <NotificationsProvider>
                <StatusBar style="dark" />
                <RootNavigator />
              </NotificationsProvider>
            </SocketProvider>
          </ServiceAreaProvider>
          </StaffProvider>
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
