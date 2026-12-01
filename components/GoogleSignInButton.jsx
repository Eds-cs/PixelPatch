// components/GoogleSignInButton.jsx
// "Continue with Google", shared by sign-in and sign-up. Signs in, or creates
// a client account the first time (server: authController.googleLogin). A new
// Google account then gets the "Finish setting up" screen from the root layout
// (birthday, mobile number, barangay).
//
// Renders nothing when this platform has no Google client ID (lib/google.js).
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { useAuth } from "../lib/auth";
import { idTokenFrom, isGoogleConfigured, useGoogleAuth } from "../lib/google";

export function GoogleDivider() {
  return (
    <View className="my-5 flex-row items-center">
      <View className="h-px flex-1 bg-gray-200" />
      <Text className="mx-3 text-xs text-gray-500">or</Text>
      <View className="h-px flex-1 bg-gray-200" />
    </View>
  );
}

/**
 * `remember`: keep the session after the browser closes (web).
 * `onError(message)`: called when sign-in fails; cleared with "" on a new try.
 */
export default function GoogleSignInButton({ remember = true, onError, label = "Continue with Google" }) {
  const { loginWithGoogle } = useAuth();
  const enabled = isGoogleConfigured();
  const [request, response, prompt] = useGoogleAuth();
  // Busy from the press until Google answers: `pressedAt` is the response
  // that was current when the button was pressed (each sign-in brings a new one).
  const [pressedAt, setPressedAt] = useState(undefined);
  // The successful response whose token has been sent to PixelPatch.
  const [exchanged, setExchanged] = useState(null);

  // The auth session resolves after the Google window closes, so the token is
  // exchanged here rather than in the press handler.
  useEffect(() => {
    if (!response) return undefined;
    if (response.type !== "success") {
      // Closed or cancelled: nothing to report, just let them try again.
      if (response.type === "error") onError?.("Google sign-in didn't work. Please try again.");
      return undefined;
    }
    const idToken = idTokenFrom(response);
    if (!idToken) {
      onError?.("Google sign-in didn't work. Please try again.");
      return undefined;
    }
    let active = true;
    loginWithGoogle(idToken, remember)
      .catch((e) => active && onError?.(e.message || "Google sign-in didn't work. Please try again."))
      .finally(() => active && setExchanged(response));
    return () => {
      active = false;
    };
    // `remember` and `onError` are read when the response arrives; the
    // exchange must not run again when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [response, loginWithGoogle]);

  const waitingForGoogle = pressedAt !== undefined && response === pressedAt;
  const exchanging = Boolean(idTokenFrom(response)) && exchanged !== response;

  if (!enabled) return null;

  const busy = waitingForGoogle || exchanging;
  return (
    <Pressable
      onPress={() => {
        onError?.("");
        setPressedAt(response);
        prompt().catch(() => {
          setPressedAt(undefined);
          onError?.("Couldn't open Google sign-in. Please try again.");
        });
      }}
      disabled={!request || busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !request || busy, busy }}
      className={`h-12 flex-row items-center justify-center rounded-lg border border-gray-300 bg-white px-4 active:bg-gray-50 ${
        !request || busy ? "opacity-60" : ""
      }`}
    >
      <Ionicons name="logo-google" size={18} color="#4285F4" />
      <Text className="ml-2.5 text-base font-semibold text-gray-700">{busy ? "Signing in…" : label}</Text>
    </Pressable>
  );
}

export { isGoogleConfigured };
