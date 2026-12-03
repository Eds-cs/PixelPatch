// app/complete-profile.jsx — "Finish setting up".
// Shown by the root layout to a client account that still lacks a birthday
// (18+), a mobile number or a Zamboanga City address: accounts made with
// Google, and some older ones. Asks only for what's missing
// (user.missing_profile), then POST /api/auth/complete-profile.
import { useState } from "react";
import { Text, View } from "react-native";
import { confirmAction } from "../lib/confirm";
import { useRouter } from "expo-router";

import AuthShell, { AreaBadge } from "../components/AuthShell";
import Button from "../components/Button";
import TextField from "../components/TextField";
import DateField from "../components/DateField";
import BarangayPicker from "../components/BarangayPicker";
import { useAuth } from "../lib/auth";
import { useServiceArea } from "../lib/serviceArea";
import api from "../lib/api";
import { LIMITS } from "../lib/inputLimits";
import { EARLIEST_BIRTHDAY, MIN_AGE, birthdateProblem, latestAdultBirthday } from "../lib/birthdate";
import { PHONE_MAX_LENGTH, PHONE_MESSAGE, PHONE_PLACEHOLDER, cleanPhoneInput, normalizePhone, phoneProblem } from "../lib/phone";

export default function CompleteProfile() {
  const { user, updateUser, logout } = useAuth();
  const { recheck } = useServiceArea();
  const router = useRouter();
  const missing = user?.missing_profile ?? [];
  const needs = (item) => missing.includes(item);

  const [form, setForm] = useState({ birthdate: "", phone: "", barangay: "", street: "" });
  const [errors, setErrors] = useState({});
  const [outsideArea, setOutsideArea] = useState(false);
  const [saving, setSaving] = useState(false);

  const setField = (key) => (value) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => (e[key] || e.form ? { ...e, [key]: undefined, form: undefined } : e));
  };

  const save = async () => {
    const next = {};
    if (needs("birthdate")) {
      const problem = birthdateProblem(form.birthdate);
      if (problem) next.birthdate = problem;
    }
    if (needs("phone") && !normalizePhone(form.phone)) next.phone = PHONE_MESSAGE;
    if (needs("address") && !form.barangay) next.barangay = "Choose the barangay where you live or are staying.";
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      const { data } = await api.post("/auth/complete-profile", {
        birthdate: needs("birthdate") ? form.birthdate : undefined,
        phone: needs("phone") ? normalizePhone(form.phone) : undefined,
        barangay: needs("address") ? form.barangay : undefined,
        street: needs("address") ? form.street.trim() || null : undefined,
      });
      await recheck();
      // The root layout moves on once missing_profile is empty.
      await updateUser(data.user);
    } catch (error) {
      const field = error.response?.data?.field;
      setErrors({ [field && field !== "street" ? field : "form"]: error.message || "Couldn't save. Please try again." });
    } finally {
      setSaving(false);
    }
  };

  const firstName = user?.first_name?.trim();

  return (
    <AuthShell>
      <Text accessibilityRole="header" className="text-2xl font-bold text-gray-900">
        {firstName ? `Welcome, ${firstName}!` : "Welcome to PixelPatch!"}
      </Text>
      <Text className="mb-4 mt-2 text-base leading-6 text-gray-500">
        Just a few more details so shops can reach you and you can book repairs.
      </Text>
      {needs("address") ? (
        <View className="mb-6">
          <AreaBadge />
        </View>
      ) : null}

      {errors.form ? (
        <Text accessibilityRole="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {errors.form}
        </Text>
      ) : null}

      {needs("birthdate") ? (
        <>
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
          {!errors.birthdate ? (
            <Text className="-mt-2 mb-4 text-xs text-gray-500">You must be {MIN_AGE} or older to use PixelPatch.</Text>
          ) : null}
        </>
      ) : null}

      {needs("phone") ? (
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
        />
      ) : null}

      {needs("address") ? (
        <>
          <BarangayPicker
            label="Barangay where you live or are staying"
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
            placeholder="123 Rizal St."
            autoComplete="street-address"
          />
        </>
      ) : null}

      <Button title="Continue" onPress={save} loading={saving} disabled={outsideArea} />

      <View className="mt-6 flex-row flex-wrap justify-center">
        <Text className="text-sm text-gray-600">{user?.email ? `Signed in as ${user.email}. ` : ""}</Text>
        <Text
          onPress={() =>
            confirmAction(
              "Use a different account?",
              "You'll be signed out of this account. Anything you've entered here isn't saved.",
              () => logout().then(() => router.replace("/login")),
              { confirmLabel: "Sign out" }
            )
          }
          accessibilityRole="button"
          className="text-sm font-semibold text-primary">
          Use a different account
        </Text>
      </View>
      <View className="mt-3 flex-row justify-center">
        <Text onPress={() => router.push("/delete-account")} accessibilityRole="button" className="text-sm font-medium text-gray-500">
          Delete this account instead
        </Text>
      </View>
    </AuthShell>
  );
}
