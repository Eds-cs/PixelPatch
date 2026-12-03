// app/(auth)/login.jsx — ported from legacy-web/src/components/Login.jsx
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Link, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import AuthShell, { AreaBadge } from "../../components/AuthShell";
import Button from "../../components/Button";
import TextField from "../../components/TextField";
import PasswordField from "../../components/PasswordField";
import { PolicyButton } from "../../components/ConsentCheckbox";
import PolicyModal from "../../components/PolicyModal";
import GoogleSignInButton, { GoogleDivider, isGoogleConfigured } from "../../components/GoogleSignInButton";
import { useAuth } from "../../lib/auth";
import { LIMITS } from "../../lib/inputLimits";
import { PRIVACY, TERMS } from "../../lib/policies/client";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Login() {
  const { login, sessionNotice } = useAuth();
  // Set by the forgot-password screen after a successful reset.
  // `deleted`: set by the delete-account screen.
  // `email`: filled in after a password reset.
  const { reset, redirect, deleted, email: emailParam } = useLocalSearchParams();
  // Keeps "where to go after signing in" when switching to sign-up.
  const signupHref = redirect ? { pathname: "/signup", params: { redirect } } : "/signup";

  // "Keep me signed in" (ticked by default): the session survives closing the
  // app or browser. Unticked, it lasts until then (lib/storage.js).
  const [form, setForm] = useState({
    email: typeof emailParam === "string" ? emailParam.slice(0, LIMITS.email) : "",
    password: "",
    rememberMe: true,
  });
  const [errors, setErrors] = useState({ email: "", password: "", google: "" });
  const [submitting, setSubmitting] = useState(false);
  const [policy, setPolicy] = useState(null);

  const setField = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const validate = () => {
    const next = { email: "", password: "", google: "" };
    if (!EMAIL_RE.test(form.email.trim())) {
      next.email = "Please enter a valid email address.";
    }
    if (form.password.trim().length < 8) {
      next.password = "Password must be at least 8 characters.";
    }
    setErrors(next);
    return !next.email && !next.password;
  };

  const onSubmit = async () => {
    if (!validate()) return;
    setSubmitting(true);
    try {
      await login(form.email.trim(), form.password, form.rememberMe);
      // The root layout's auth gate handles the redirect once token state flips.
    } catch (error) {
      // The server's message says what went wrong (wrong password, too many
      // tries, suspended account). It deliberately doesn't say whether the
      // email exists. No reply at all means the server couldn't be reached.
      const message = error.response
        ? error.message || "Sign-in failed. Please try again."
        : "Couldn't reach PixelPatch. Check your internet connection and try again.";
      setErrors({ email: "", password: message, google: "" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell backFallback="/">
      <Text accessibilityRole="header" className="text-2xl font-bold text-gray-900">
        Sign in
      </Text>
      <Text className="mb-4 mt-2 text-base text-gray-500">Book and track your repairs.</Text>
      <View className="mb-6">
        <AreaBadge />
      </View>

      {sessionNotice ? (
        <Text accessibilityRole="alert" className="mb-6 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          {sessionNotice}
        </Text>
      ) : null}

      {deleted === "1" && !sessionNotice ? (
        <Text accessibilityRole="alert" className="mb-6 rounded-lg bg-gray-100 p-3 text-sm text-gray-800">
          Your account has been deleted. Thanks for using PixelPatch.
        </Text>
      ) : null}

      {reset === "1" && !sessionNotice ? (
        <Text accessibilityRole="alert" className="mb-6 rounded-lg bg-green-50 p-3 text-sm text-green-800">
          Your password has been reset. Sign in with your new password.
        </Text>
      ) : null}

      <TextField
        label="Email"
        maxLength={LIMITS.email}
        value={form.email}
        onChangeText={setField("email")}
        error={errors.email}
        placeholder="you@example.com"
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        inputMode="email"
      />

      <PasswordField
        label="Password"
        maxLength={LIMITS.password}
        value={form.password}
        onChangeText={setField("password")}
        error={errors.password}
        placeholder="Your password"
        autoComplete="current-password"
        onSubmitEditing={onSubmit}
        returnKeyType="go"
      />

      <View className="mb-6 flex-row flex-wrap items-center justify-between gap-3">
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: form.rememberMe }}
          onPress={() => setField("rememberMe")(!form.rememberMe)}
          hitSlop={6}
          className="flex-row items-center"
        >
          <View
            className={`mr-2 h-5 w-5 items-center justify-center rounded border ${
              form.rememberMe ? "border-primary bg-primary" : "border-gray-400 bg-white"
            }`}
          >
            {form.rememberMe ? <Ionicons name="checkmark" size={14} color="#fff" /> : null}
          </View>
          <Text className="text-sm text-gray-700">Keep me signed in</Text>
        </Pressable>

        <Link
          href={{
            pathname: "/forgot-password",
            params: form.email.trim() ? { email: form.email.trim() } : {},
          }}
        >
          <Text className="text-sm font-medium text-primary">Forgot password?</Text>
        </Link>
      </View>

      <Button title="Sign in" onPress={onSubmit} loading={submitting} />

      {/* Google goes below the email form on every sign-in and sign-up screen
          (AGENTS.md section 6). */}
      {isGoogleConfigured() ? (
        <>
          <GoogleDivider />
          <GoogleSignInButton
            remember={form.rememberMe}
            onError={(message) => setErrors({ email: "", password: "", google: message })}
          />
          {errors.google ? (
            <Text accessibilityRole="alert" className="mt-2 text-sm text-red-600">
              {errors.google}
            </Text>
          ) : null}
          {/* Google sign-in creates an account on first use, so it gets the
              same agreement as the sign-up form. */}
          <Text className="mt-2 text-center text-xs leading-5 text-gray-500">
            By continuing with Google you agree to the{" "}
            <PolicyButton onPress={() => setPolicy(TERMS)}>Terms of Service</PolicyButton> and{" "}
            <PolicyButton onPress={() => setPolicy(PRIVACY)}>Privacy Policy</PolicyButton>.
          </Text>
        </>
      ) : null}

      <View className="mt-8 flex-row flex-wrap justify-center">
        <Text className="text-sm text-gray-600">New to PixelPatch? </Text>
        <Link href={signupHref}>
          <Text className="text-sm font-semibold text-primary">Create an account</Text>
        </Link>
      </View>
      <View className="mt-4 flex-row justify-center">
        <Link href="/">
          <Text className="text-sm font-medium text-gray-500">Browse without an account</Text>
        </Link>
      </View>

      <PolicyModal policy={policy} visible={policy !== null} onClose={() => setPolicy(null)} />
    </AuthShell>
  );
}
