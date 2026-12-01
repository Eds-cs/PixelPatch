// app/(auth)/forgot-password.jsx — reset a forgotten password in three steps:
//   1 email     POST /api/auth/forgot-password sends a 6-digit code
//   2 code      POST /api/auth/forgot-password/verify checks it -> reset_token
//   3 password  POST /api/auth/reset-password { email, reset_token, password }
// then back to sign-in with the email filled in.
// The server answers step 1 the same way whether or not the email has an
// account, so this screen never says which emails are registered.
import { useEffect, useRef, useState } from "react";
import { BackHandler, Platform, Text, View } from "react-native";
import { Link, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import AuthShell from "../../components/AuthShell";
import Button from "../../components/Button";
import TextField from "../../components/TextField";
import PasswordField from "../../components/PasswordField";
import CodeInput from "../../components/CodeInput";
import api from "../../lib/api";
import { LIMITS } from "../../lib/inputLimits";
import { useResponsive } from "../../lib/useResponsive";
import { COLORS } from "../../constants/theme";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_SECONDS = 60;
const NO_CONNECTION = "Couldn't reach PixelPatch. Check your internet connection and try again.";
// The clock, read in event handlers and timers (never while rendering).
const clock = () => Date.now();
const messageOf = (error, fallback) => (error.response ? error.message || fallback : NO_CONNECTION);

function Heading({ title, children }) {
  return (
    <View className="mb-6">
      <Text accessibilityRole="header" className="text-2xl font-bold text-gray-900">
        {title}
      </Text>
      {children ? <Text className="mt-2 text-base leading-6 text-gray-600">{children}</Text> : null}
    </View>
  );
}

export default function ForgotPassword() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { isMobile } = useResponsive();

  const [step, setStep] = useState(1);
  const [email, setEmail] = useState(typeof params.email === "string" ? params.email : "");
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(0);

  const cleanEmail = email.trim().toLowerCase();
  const secondsLeft = Math.max(0, RESEND_SECONDS - Math.floor((now - sentAt) / 1000));

  useEffect(() => {
    if (step !== 2 || secondsLeft === 0) return undefined;
    const timer = setInterval(() => setNow(clock()), 1000);
    return () => clearInterval(timer);
  }, [step, secondsLeft]);

  const back = () => {
    setErrors({});
    setNotice("");
    setStep((s) => Math.max(1, s - 1));
  };

  // Android's back button goes to the previous step first.
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  }, [step]);
  useEffect(() => {
    if (Platform.OS !== "android") return undefined;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (stepRef.current === 1) return false;
      back();
      return true;
    });
    return () => sub.remove();
  }, []);

  const sendCode = async ({ again = false } = {}) => {
    if (!EMAIL_RE.test(cleanEmail)) {
      setErrors({ email: "Enter a valid email address." });
      return;
    }
    setBusy(true);
    setErrors({});
    setNotice("");
    try {
      await api.post("/auth/forgot-password", { email: cleanEmail });
      const sent = clock();
      setSentAt(sent);
      setNow(sent);
      setCode("");
      if (again) setNotice("We sent a new code.");
      setStep(2);
    } catch (error) {
      setErrors({ [again ? "code" : "email"]: messageOf(error, "Couldn't send the code. Try again.") });
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async (value = code) => {
    if (value.length !== 6) {
      setErrors({ code: "Enter the 6-digit code from the email." });
      return;
    }
    setBusy(true);
    setErrors({});
    setNotice("");
    try {
      const { data } = await api.post("/auth/forgot-password/verify", { email: cleanEmail, code: value });
      setToken(data.reset_token);
      setStep(3);
    } catch (error) {
      setErrors({ code: messageOf(error, "That code didn't work.") });
    } finally {
      setBusy(false);
    }
  };

  const passwordsMatch = confirm.length > 0 && confirm === password;
  const confirmMismatch =
    confirm.length > 0 && !passwordsMatch && (!password.startsWith(confirm) || confirm.length >= password.length);

  const savePassword = async () => {
    const next = {};
    if (password.length < 8) next.password = "Use at least 8 characters.";
    if (password !== confirm) next.confirm = "Passwords do not match.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      await api.post("/auth/reset-password", { email: cleanEmail, reset_token: token, password });
      router.replace({ pathname: "/login", params: { reset: "1", email: cleanEmail } });
    } catch (error) {
      if (error.response?.data?.code === "RESET_EXPIRED") {
        // The 10 minutes ran out: start again from the email step.
        setToken("");
        setStep(1);
        setErrors({ email: error.message });
      } else {
        setErrors({ form: messageOf(error, "Couldn't change your password. Try again.") });
      }
    } finally {
      setBusy(false);
    }
  };

  const action = (title, onPress) => (
    <View className="mt-2 flex-row justify-end">
      <Button title={title} onPress={onPress} loading={busy} className={isMobile ? "flex-1" : "min-w-36"} />
    </View>
  );

  let content;
  if (step === 1) {
    content = (
      <>
        <Heading title="Forgot your password?">
          Enter the email you use for PixelPatch and we&apos;ll send you a 6-digit code.
        </Heading>
        <TextField
          label="Email"
          maxLength={LIMITS.email}
          value={email}
          onChangeText={(v) => {
            setEmail(v);
            setErrors({});
          }}
          error={errors.email}
          placeholder="you@example.com"
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          inputMode="email"
          autoFocus
          onSubmitEditing={() => sendCode()}
          returnKeyType="send"
        />
        {action("Send code", () => sendCode())}
      </>
    );
  } else if (step === 2) {
    content = (
      <>
        <Heading title="Check your email">
          If <Text className="font-semibold text-gray-800">{cleanEmail}</Text> has a PixelPatch account, we sent it a
          6-digit code. It expires in 10 minutes. Check your spam folder if you can&apos;t find it.
        </Heading>
        {notice ? <Text className="mb-4 rounded-lg bg-teal-50 p-3 text-sm text-primary-soft-foreground">{notice}</Text> : null}
        <CodeInput
          label="Reset code"
          value={code}
          onChange={(v) => {
            setCode(v);
            setErrors({});
          }}
          onComplete={(v) => verifyCode(v)}
          error={errors.code}
        />
        <View className="mb-4 flex-row flex-wrap items-center justify-between gap-2">
          {secondsLeft > 0 ? (
            <Text className="text-sm text-gray-500">Resend code in 0:{String(secondsLeft).padStart(2, "0")}</Text>
          ) : (
            <Text
              onPress={busy ? undefined : () => sendCode({ again: true })}
              accessibilityRole="button"
              className="text-sm font-semibold text-primary"
            >
              Resend code
            </Text>
          )}
          <Text onPress={back} accessibilityRole="button" className="text-sm font-medium text-gray-600">
            Wrong email? Change it
          </Text>
        </View>
        {action("Verify", () => verifyCode())}
      </>
    );
  } else {
    content = (
      <>
        <Heading title="Choose a new password">
          Use at least 8 characters. A mix of letters, numbers and symbols is safest.
        </Heading>
        {errors.form ? (
          <Text accessibilityRole="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {errors.form}
          </Text>
        ) : null}
        {/* Lets password managers save the new password for this email. */}
        <TextField label="Email" value={cleanEmail} editable={false} autoComplete="username" maxLength={LIMITS.email} className="opacity-70" />
        <PasswordField
          label="New password"
          value={password}
          onChangeText={(v) => {
            setPassword(v);
            setErrors({});
          }}
          error={errors.password}
          placeholder="At least 8 characters"
          autoComplete="new-password"
          textContentType="newPassword"
          autoFocus
        />
        <PasswordField
          label="Confirm new password"
          value={confirm}
          onChangeText={(v) => {
            setConfirm(v);
            setErrors({});
          }}
          error={confirmMismatch ? "Passwords do not match." : passwordsMatch ? null : errors.confirm}
          placeholder="Re-enter your new password"
          autoComplete="new-password"
          textContentType="newPassword"
          onSubmitEditing={savePassword}
          returnKeyType="go"
        />
        {passwordsMatch ? (
          <View className="-mt-3 mb-4 flex-row items-center gap-1.5">
            <Ionicons name="checkmark-circle" size={16} color={COLORS.success} />
            <Text className="text-sm text-success">Passwords match</Text>
          </View>
        ) : null}
        {action("Change password", savePassword)}
      </>
    );
  }

  return (
    <AuthShell
      onBack={step > 1 ? back : undefined}
      progress={{ step, total: 3 }}
    >
      {content}
      <View className="mt-8 flex-row justify-center">
        <Link href="/login">
          <Text className="text-sm font-semibold text-primary">Back to sign in</Text>
        </Link>
      </View>
    </AuthShell>
  );
}
