// app/(auth)/signup.jsx — ported from legacy-web/src/components/SignUp.jsx
//
// One question per screen, like Google's sign-up:
//   start     Continue with Google, or sign up with email
//   1 name    2 birthday (18+)    3 barangay    4 mobile number
//   5 email   -> POST /api/auth/signup/start sends a 6-digit code
//   6 code    -> POST /api/auth/signup/verify checks it right away
//   7 password + terms -> POST /api/auth/register creates the account (it
//     checks the code again), then signs in.
// No account exists until the email is proven. Everything stays in this
// screen's state, so going back never loses what was typed.
import { useEffect, useRef, useState } from "react";
import { BackHandler, Platform, Text, TextInput, View } from "react-native";
import { Link, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { COLORS } from "../../constants/theme";

import AuthShell, { AreaBadge } from "../../components/AuthShell";
import Button from "../../components/Button";
import TextField from "../../components/TextField";
import PasswordField from "../../components/PasswordField";
import DateField from "../../components/DateField";
import BarangayPicker from "../../components/BarangayPicker";
import CodeInput from "../../components/CodeInput";
import ConsentCheckbox, { PolicyButton } from "../../components/ConsentCheckbox";
import PolicyModal from "../../components/PolicyModal";
import GoogleSignInButton, { GoogleDivider, isGoogleConfigured } from "../../components/GoogleSignInButton";
import { useAuth } from "../../lib/auth";
import api from "../../lib/api";
import { LIMITS } from "../../lib/inputLimits";
import { useResponsive } from "../../lib/useResponsive";
import { EARLIEST_BIRTHDAY, birthdateProblem, latestAdultBirthday, MIN_AGE } from "../../lib/birthdate";
import { PRIVACY, TERMS } from "../../lib/policies/client";
import {
  PHONE_MAX_LENGTH,
  PHONE_MESSAGE,
  PHONE_PLACEHOLDER,
  cleanPhoneInput,
  formatPhone,
  normalizePhone,
  phoneProblem,
} from "../../lib/phone";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOTAL_STEPS = 7;
const RESEND_SECONDS = 60;
const NO_CONNECTION = "Couldn't reach PixelPatch. Check your internet connection and try again.";
// The clock, read in event handlers and timers (never while rendering).
const clock = () => Date.now();

// Which step a server error belongs to (its `field`).
const STEP_OF_FIELD = {
  first_name: 1,
  last_name: 1,
  middle_name: 1,
  birthdate: 2,
  barangay: 3,
  street: 3,
  phone: 4,
  email: 5,
  email_code: 6,
  phone_code: 6,
  password: 7,
  accepted_terms: 7,
};

function Heading({ title, subtitle }) {
  return (
    <View className="mb-6">
      <Text accessibilityRole="header" className="text-2xl font-bold text-gray-900">
        {title}
      </Text>
      {subtitle ? <Text className="mt-2 text-base leading-6 text-gray-500">{subtitle}</Text> : null}
    </View>
  );
}

export default function SignUp() {
  const { signup, login } = useAuth();
  const { isMobile } = useResponsive();
  // Keeps "where to go after signing in" when switching to sign-in.
  const { redirect } = useLocalSearchParams();
  const loginHref = redirect ? { pathname: "/login", params: { redirect } } : "/login";

  const [step, setStep] = useState(0);
  const [form, setForm] = useState({
    first_name: "",
    middle_name: "",
    last_name: "",
    birthdate: "",
    barangay: "",
    street: "",
    phone: "",
    email: "",
    password: "",
    confirmPassword: "",
    acceptedTerms: false,
  });
  const [codes, setCodes] = useState({ email: "", phone: "" });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [outsideArea, setOutsideArea] = useState(false);
  const [policy, setPolicy] = useState(null);

  // The details the current code was sent for, and when, for "Resend".
  const [sentFor, setSentFor] = useState(null);
  const [sentAt, setSentAt] = useState(0);
  const [phoneVerification, setPhoneVerification] = useState(false);
  const [now, setNow] = useState(0);

  const setField = (key) => (value) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));
  };
  const email = form.email.trim().toLowerCase();
  const phone = normalizePhone(form.phone);
  const detailsKey = `${email}|${phone}`;

  const secondsLeft = Math.max(0, RESEND_SECONDS - Math.floor((now - sentAt) / 1000));
  useEffect(() => {
    if (step !== 6 || secondsLeft === 0) return undefined;
    const timer = setInterval(() => setNow(clock()), 1000);
    return () => clearInterval(timer);
  }, [step, secondsLeft]);

  const back = () => {
    setErrors({});
    setStep((s) => Math.max(0, s - 1));
  };

  // Android's back button goes to the previous question, not out of sign-up.
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  }, [step]);
  useEffect(() => {
    if (Platform.OS !== "android") return undefined;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (stepRef.current === 0) return false;
      back();
      return true;
    });
    return () => sub.remove();
  }, []);

  // A server error: show it on its field, on the step that field belongs to.
  const showServerError = (error) => {
    const message = !error.response
      ? NO_CONNECTION
      : error.message || "Something went wrong. Please try again.";
    const field = error.response?.data?.field;
    if (field && STEP_OF_FIELD[field]) {
      setStep(STEP_OF_FIELD[field]);
      setErrors({ [field]: message });
    } else {
      setErrors({ form: message });
    }
  };

  // ---- Step checks ----------------------------------------------------------

  const nextFromName = () => {
    const next = {};
    if (!form.first_name.trim()) next.first_name = "Enter your first name.";
    if (!form.last_name.trim()) next.last_name = "Enter your last name.";
    setErrors(next);
    if (!Object.keys(next).length) setStep(2);
  };

  const nextFromBirthday = () => {
    const problem = birthdateProblem(form.birthdate);
    setErrors(problem ? { birthdate: problem } : {});
    if (!problem) setStep(3);
  };

  const nextFromLocation = () => {
    if (!form.barangay) {
      setErrors({ barangay: "Choose the barangay where you live or are staying." });
      return;
    }
    setErrors({});
    setStep(4);
  };

  const nextFromPhone = () => {
    if (!phone) {
      setErrors({ phone: PHONE_MESSAGE });
      return;
    }
    setErrors({});
    setStep(5);
  };

  const sendCode = async () => {
    const { data } = await api.post("/auth/signup/start", { email, phone });
    setPhoneVerification(Boolean(data?.phone_verification));
    setSentFor(detailsKey);
    const sent = clock();
    setSentAt(sent);
    setNow(sent);
    setCodes({ email: "", phone: "" });
  };

  const nextFromEmail = async () => {
    if (!EMAIL_RE.test(email)) {
      setErrors({ email: "Enter a valid email address." });
      return;
    }
    // Same details and the code is still fresh: just go back to it.
    if (sentFor === detailsKey && clock() - sentAt < 9 * 60 * 1000) {
      setErrors({});
      setStep(6);
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      await sendCode();
      setStep(6);
    } catch (error) {
      showServerError(error);
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setBusy(true);
    setErrors({});
    try {
      await sendCode();
      setErrors({ notice: "We sent a new code." });
    } catch (error) {
      setErrors({ email_code: error.response ? error.message || "Couldn't send a new code. Try again." : NO_CONNECTION });
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async (emailCode = codes.email) => {
    const next = {};
    if (emailCode.length !== 6) next.email_code = "Enter the 6-digit code from the email.";
    if (phoneVerification && codes.phone.length !== 6) next.phone_code = "Enter the 6-digit code from the text message.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      await api.post("/auth/signup/verify", {
        email,
        phone,
        email_code: emailCode,
        phone_code: phoneVerification ? codes.phone : undefined,
      });
      setStep(7);
    } catch (error) {
      const field = error.response?.data?.field;
      setErrors({
        [field === "phone_code" ? "phone_code" : "email_code"]: error.response
          ? error.message || "That code didn't work."
          : NO_CONNECTION,
      });
    } finally {
      setBusy(false);
    }
  };

  const confirmTyped = form.confirmPassword.length > 0;
  const passwordsMatch = confirmTyped && form.confirmPassword === form.password;
  const confirmMismatch =
    confirmTyped &&
    !passwordsMatch &&
    (!form.password.startsWith(form.confirmPassword) || form.confirmPassword.length >= form.password.length);

  const createAccount = async () => {
    const next = {};
    if (form.password.length < 8) next.password = "Use at least 8 characters.";
    if (form.password !== form.confirmPassword) next.confirmPassword = "Passwords do not match.";
    if (!form.acceptedTerms) next.accepted_terms = "Please agree to the Terms of Service and Privacy Policy to continue.";
    setErrors(next);
    if (Object.keys(next).length) return;

    setBusy(true);
    try {
      await signup({
        role_id: 1, // client account
        first_name: form.first_name.trim(),
        middle_name: form.middle_name.trim() || null,
        last_name: form.last_name.trim(),
        birthdate: form.birthdate,
        barangay: form.barangay,
        street: form.street.trim() || null,
        email,
        phone,
        password: form.password,
        accepted_terms: form.acceptedTerms,
        email_code: codes.email,
        phone_code: phoneVerification ? codes.phone : undefined,
      });
      // Register does not return a token, so sign in straight away. The root
      // layout then leaves the sign-up screens.
      await login(email, form.password, true);
    } catch (error) {
      showServerError(error);
    } finally {
      setBusy(false);
    }
  };

  // ---- Screens ---------------------------------------------------------------

  const formError = errors.form ? (
    <Text accessibilityRole="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
      {errors.form}
    </Text>
  ) : null;

  const nextButton = (onPress, title = "Next") => (
    <View className="mt-2 flex-row justify-end">
      <Button title={title} onPress={onPress} loading={busy} className={isMobile ? "flex-1" : "min-w-32"} />
    </View>
  );

  let content;
  if (step === 0) {
    content = (
      <>
        <Heading title="Create your account" subtitle="Book repairs from trusted shops and follow every step." />
        <View className="mb-6">
          <AreaBadge />
        </View>
        {formError}
        <Button title="Sign up with email" onPress={() => setStep(1)} />
        {/* Google goes below the email option (AGENTS.md section 6). */}
        {isGoogleConfigured() ? (
          <>
            <GoogleDivider />
            <GoogleSignInButton label="Sign up with Google" onError={(message) => setErrors(message ? { form: message } : {})} />
            <Text className="mt-2 text-center text-xs leading-5 text-gray-500">
              By continuing with Google you agree to the{" "}
              <PolicyButton onPress={() => setPolicy(TERMS)}>Terms of Service</PolicyButton> and{" "}
              <PolicyButton onPress={() => setPolicy(PRIVACY)}>Privacy Policy</PolicyButton>. You must be {MIN_AGE} or older.
            </Text>
          </>
        ) : null}

        <View className="mt-8 flex-row flex-wrap justify-center">
          <Text className="text-sm text-gray-600">Already have an account? </Text>
          <Link href={loginHref}>
            <Text className="text-sm font-semibold text-primary">Sign in</Text>
          </Link>
        </View>
        <View className="mt-4 flex-row justify-center">
          <Link href="/">
            <Text className="text-sm font-medium text-gray-500">Browse without an account</Text>
          </Link>
        </View>
      </>
    );
  } else if (step === 1) {
    content = (
      <>
        <Heading title="What's your name?" subtitle="Use the name shops will know you by." />
        {formError}
        <View className={isMobile ? "" : "flex-row gap-3"}>
          <View className={isMobile ? "" : "flex-1"}>
            <TextField
              label="First name"
              maxLength={LIMITS.personName}
              value={form.first_name}
              onChangeText={setField("first_name")}
              error={errors.first_name}
              placeholder="Juan"
              autoComplete="given-name"
              autoFocus
            />
          </View>
          <View className={isMobile ? "" : "flex-1"}>
            <TextField
              label="Last name"
              maxLength={LIMITS.personName}
              value={form.last_name}
              onChangeText={setField("last_name")}
              error={errors.last_name}
              placeholder="Dela Cruz"
              autoComplete="family-name"
            />
          </View>
        </View>
        <TextField
          label="Middle name (optional)"
          maxLength={LIMITS.personName}
          value={form.middle_name}
          onChangeText={setField("middle_name")}
          error={errors.middle_name}
          placeholder="Santos"
          autoComplete="additional-name"
          onSubmitEditing={nextFromName}
          returnKeyType="next"
        />
        {nextButton(nextFromName)}
      </>
    );
  } else if (step === 2) {
    content = (
      <>
        <Heading title="When's your birthday?" subtitle={`You must be ${MIN_AGE} or older to use PixelPatch.`} />
        {formError}
        <DateField
          label="Birthday"
          value={form.birthdate}
          onChange={setField("birthdate")}
          error={errors.birthdate}
          placeholder="Select your birthday"
          minDate={EARLIEST_BIRTHDAY}
          maxDate={latestAdultBirthday()}
          defaultDate="2000-01-01"
          initialView={form.birthdate ? "day" : "year"}
        />
        {nextButton(nextFromBirthday)}
      </>
    );
  } else if (step === 3) {
    content = (
      <>
        <Heading
          title="Where are you staying?"
          subtitle="PixelPatch serves Zamboanga City. Shops use this for pickups and on-site repairs."
        />
        {formError}
        <BarangayPicker
          label="Barangay"
          value={form.barangay}
          onChange={(name) => {
            setOutsideArea(false);
            setField("barangay")(name);
          }}
          onOutsideArea={() => {
            setOutsideArea(true);
            setField("barangay")("");
          }}
          error={outsideArea ? null : errors.barangay}
          placeholder="Select your barangay in Zamboanga City"
        />
        {outsideArea ? (
          <View className="-mt-2 mb-4 rounded-lg bg-amber-50 p-3">
            <Text className="text-sm font-semibold text-amber-900">Sorry, PixelPatch isn&apos;t available in your area yet</Text>
            <Text className="mt-1 text-sm leading-5 text-amber-900">
              We only serve Zamboanga City for now. If you&apos;re staying in the city, even for a few days, choose the
              barangay you&apos;re staying in.
            </Text>
          </View>
        ) : null}
        <TextField
          label="Street, house no. (optional)"
          maxLength={LIMITS.addressLine}
          value={form.street}
          onChangeText={setField("street")}
          error={errors.street}
          placeholder="123 Rizal St."
          autoComplete="street-address"
          onSubmitEditing={nextFromLocation}
        />
        {nextButton(nextFromLocation)}
      </>
    );
  } else if (step === 4) {
    content = (
      <>
        <Heading title="Your mobile number" subtitle="Shops may call this number to arrange pickups and on-site repairs." />
        {formError}
        <TextField
          label="Mobile number"
          value={form.phone}
          onChangeText={(value) => setField("phone")(cleanPhoneInput(value))}
          error={phoneProblem(form.phone) || errors.phone}
          placeholder={PHONE_PLACEHOLDER}
          keyboardType="phone-pad"
          inputMode="tel"
          autoComplete="tel"
          maxLength={PHONE_MAX_LENGTH}
          autoFocus
          onSubmitEditing={nextFromPhone}
        />
        {nextButton(nextFromPhone)}
      </>
    );
  } else if (step === 5) {
    content = (
      <>
        <Heading title="Your email address" subtitle="We'll send a 6-digit code to make sure it's yours. You'll sign in with it." />
        {formError}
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
          autoFocus
          onSubmitEditing={nextFromEmail}
        />
        {nextButton(nextFromEmail, "Send code")}
      </>
    );
  } else if (step === 6) {
    content = (
      <>
        <Heading
          title="Check your email"
          subtitle={
            <>
              Enter the 6-digit code we sent to <Text className="font-semibold text-gray-800">{email}</Text>
              {phoneVerification ? (
                <>
                  {" "}and the one texted to <Text className="font-semibold text-gray-800">{formatPhone(phone)}</Text>
                </>
              ) : null}
              . It expires in 10 minutes. Check your spam folder if you can&apos;t find it.
            </>
          }
        />
        {formError}
        {errors.notice ? (
          <Text className="mb-4 rounded-lg bg-teal-50 p-3 text-sm text-primary-soft-foreground">{errors.notice}</Text>
        ) : null}
        <CodeInput
          label="Email code"
          value={codes.email}
          onChange={(value) => {
            setCodes((c) => ({ ...c, email: value }));
            setErrors({});
          }}
          onComplete={phoneVerification ? undefined : (value) => verifyCode(value)}
          error={errors.email_code}
        />
        {phoneVerification ? (
          <>
            <Text className="mb-2 text-sm font-medium text-gray-700">Code from the text message</Text>
            <CodeInput
              label="Phone code"
              autoFocus={false}
              value={codes.phone}
              onChange={(value) => {
                setCodes((c) => ({ ...c, phone: value }));
                setErrors({});
              }}
              error={errors.phone_code}
            />
          </>
        ) : null}

        <View className="mb-4 flex-row flex-wrap items-center justify-between gap-2">
          {secondsLeft > 0 ? (
            <Text className="text-sm text-gray-500">Resend code in 0:{String(secondsLeft).padStart(2, "0")}</Text>
          ) : (
            <Text onPress={busy ? undefined : resend} accessibilityRole="button" className="text-sm font-semibold text-primary">
              Resend code
            </Text>
          )}
          <Text onPress={() => { setErrors({}); setStep(5); }} accessibilityRole="button" className="text-sm font-medium text-gray-600">
            Wrong email? Change it
          </Text>
        </View>
        {nextButton(() => verifyCode(), "Verify")}
      </>
    );
  } else {
    content = (
      <>
        <Heading title="Create a password" subtitle="Use at least 8 characters. A mix of letters, numbers and symbols is safest." />
        {formError}
        {/* The verified email, as text: it can't be edited or selected like a
            field (QA 2026-12-10). "Change" goes back to the email step. */}
        <View className="mb-4 flex-row flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-2.5">
          <View className="min-w-0 flex-1 flex-row items-center gap-2">
            <Ionicons name="checkmark-circle" size={18} color={COLORS.success} />
            <Text numberOfLines={1} selectable={false} className="min-w-0 flex-1 text-sm text-gray-800" style={{ userSelect: "none" }}>
              {email}
            </Text>
          </View>
          <Text
            onPress={() => { setErrors({}); setStep(5); }}
            accessibilityRole="button"
            accessibilityLabel="Use a different email"
            className="py-2 text-sm font-semibold text-primary"
          >
            Change
          </Text>
        </View>
        {/* Web only: a hidden username field, so password managers save the
            email with the new password. */}
        {Platform.OS === "web" ? (
          <TextInput
            value={email}
            editable={false}
            autoComplete="username"
            aria-hidden
            tabIndex={-1}
            importantForAutofill="yes"
            style={{ display: "none" }}
          />
        ) : null}
        <PasswordField
          label="Password"
          value={form.password}
          onChangeText={setField("password")}
          error={errors.password}
          placeholder="At least 8 characters"
          autoComplete="new-password"
          textContentType="newPassword"
          autoFocus
        />
        <PasswordField
          label="Confirm password"
          value={form.confirmPassword}
          onChangeText={setField("confirmPassword")}
          error={confirmMismatch ? "Passwords do not match." : passwordsMatch ? null : errors.confirmPassword}
          placeholder="Re-enter your password"
          autoComplete="new-password"
          textContentType="newPassword"
          onSubmitEditing={createAccount}
          returnKeyType="go"
        />
        {passwordsMatch ? (
          <View className="-mt-3 mb-4 flex-row items-center gap-1.5">
            <Ionicons name="checkmark-circle" size={16} color={COLORS.success} />
            <Text className="text-sm text-success">Passwords match</Text>
          </View>
        ) : null}
        <ConsentCheckbox
          checked={form.acceptedTerms}
          onChange={(value) => {
            setField("acceptedTerms")(value);
            if (value) setErrors((e) => ({ ...e, accepted_terms: undefined }));
          }}
          error={errors.accepted_terms}
          what="using PixelPatch"
        />
        {nextButton(createAccount, "Create account")}
      </>
    );
  }

  return (
    <AuthShell
      onBack={step > 0 ? back : undefined}
      backFallback="/login"
      progress={step > 0 ? { step, total: TOTAL_STEPS } : undefined}
    >
      {content}
      <PolicyModal policy={policy} visible={policy !== null} onClose={() => setPolicy(null)} />
    </AuthShell>
  );
}
