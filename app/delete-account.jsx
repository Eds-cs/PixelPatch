// app/delete-account.jsx — Settings -> Delete account.
// Only the signed-in owner can delete their account. The server
// (utils/accountDeletion.js) removes their personal details and keeps the
// repair, payment, review and chat records as "Deleted user". It refuses while
// anything is unfinished (GET /api/auth/account/deletion lists what), and asks
// for the password again, or Google for accounts without a password.
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { Stack, useRouter } from "expo-router";
import BackButton from "../components/BackButton";
import { Ionicons } from "@expo/vector-icons";

import Button from "../components/Button";
import PasswordField from "../components/PasswordField";
import { Checkbox, PolicyButton } from "../components/ConsentCheckbox";
import PolicyModal from "../components/PolicyModal";
import { PRIVACY } from "../lib/policies/client";
import { useAuth } from "../lib/auth";
import { useFetch } from "../lib/useFetch";
import api from "../lib/api";
import { idTokenFrom, isGoogleConfigured, useGoogleAuth } from "../lib/google";
import { useResponsive } from "../lib/useResponsive";
import { COLORS } from "../constants/theme";

const REMOVED = [
  "Your name, email, mobile number, birthday and profile photo",
  "Your password and sign-in with Google",
  "Saved addresses and devices (except the barangay and device model of past repairs)",
  "Your AI assistant chats",
];
const KEPT = [
  "Your past repairs, payments, reviews, disputes and warranty claims, because they're also the shops' records",
  "Your chat messages with shops",
];

function Bullets({ items, icon, color }) {
  return items.map((text) => (
    <View key={text} className="mt-2 flex-row items-start gap-2">
      <Ionicons name={icon} size={16} color={color} style={{ marginTop: 2 }} />
      <Text className="flex-1 text-sm leading-5 text-gray-700">{text}</Text>
    </View>
  ));
}

export default function DeleteAccount() {
  const router = useRouter();
  const { logout } = useAuth();
  const { horizontalPadding } = useResponsive();
  const { data, error, loading } = useFetch("/auth/account/deletion");
  const [password, setPassword] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState({});
  const [showPrivacy, setShowPrivacy] = useState(false);

  const confirmWithGoogle = data?.confirm_with === "GOOGLE";
  const [googleRequest, googleResponse, promptGoogle] = useGoogleAuth();

  const remove = async (proof) => {
    setBusy(true);
    setProblem({});
    try {
      await api.post("/auth/account/delete", proof);
      await logout();
      router.replace({ pathname: "/login", params: { deleted: "1" } });
    } catch (e) {
      const field = e.response?.data?.field;
      setProblem({ [field === "password" ? "password" : "form"]: e.message || "Couldn't delete your account." });
      setBusy(false);
    }
  };

  // Google answers after its window closes.
  useEffect(() => {
    if (!confirmWithGoogle || googleResponse?.type !== "success") return;
    const credential = idTokenFrom(googleResponse);
    // Outside the effect body: remove() sets state.
    if (credential) Promise.resolve().then(() => remove({ google_credential: credential }));
    // Runs once per Google answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [googleResponse]);

  const onDelete = () => {
    if (!understood) {
      setProblem({ understood: "Tick the box to confirm you understand." });
      return;
    }
    if (confirmWithGoogle) {
      setProblem({});
      promptGoogle();
      return;
    }
    if (!password) {
      setProblem({ password: "Enter your password." });
      return;
    }
    remove({ password });
  };

  return (
    <ScrollView
      className="flex-1 bg-gray-50"
      contentContainerStyle={{ padding: horizontalPadding, paddingBottom: 40, maxWidth: 720, width: "100%", alignSelf: "center" }}
      keyboardShouldPersistTaps="handled"
    >
      <Stack.Screen options={{ title: "Delete account" }} />
      <BackButton fallback="/settings" />

      <View className="mb-4 rounded-xl border border-gray-200 bg-white p-5">
        <Text accessibilityRole="header" className="text-xl font-bold text-gray-900">
          Delete your PixelPatch account
        </Text>
        <Text className="mt-2 text-sm leading-6 text-gray-600">
          This can&apos;t be undone. You won&apos;t be able to sign in again, but you can make a new account with the same
          email later.
        </Text>

        <Text className="mt-5 text-sm font-semibold text-gray-900">What we delete</Text>
        <Bullets items={REMOVED} icon="trash-outline" color={COLORS.danger} />
        <Text className="mt-5 text-sm font-semibold text-gray-900">What we keep, without your name</Text>
        <Bullets items={KEPT} icon="archive-outline" color={COLORS.textMuted} />
        <Text className="mt-4 text-xs leading-5 text-gray-500">
          They&apos;ll show as &quot;Deleted user&quot;. See the{" "}
          <PolicyButton onPress={() => setShowPrivacy(true)}>Privacy Policy</PolicyButton> for details.
        </Text>
        <PolicyModal policy={PRIVACY} visible={showPrivacy} onClose={() => setShowPrivacy(false)} />
      </View>

      {loading ? (
        <ActivityIndicator color={COLORS.primary} />
      ) : error ? (
        <Text className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</Text>
      ) : data && !data.can_delete ? (
        <View className="rounded-xl border border-amber-200 bg-amber-50 p-5">
          <Text className="text-base font-bold text-amber-900">You can&apos;t delete your account yet</Text>
          {data.blockers.map((b) => (
            <View key={b.code} className="mt-3 flex-row items-start gap-2">
              <Ionicons name="alert-circle-outline" size={18} color={COLORS.warning} style={{ marginTop: 1 }} />
              <Text className="flex-1 text-sm leading-5 text-amber-900">{b.message}</Text>
            </View>
          ))}
          <View className="mt-4 flex-row flex-wrap gap-3">
            <Button title="My repairs" variant="outline" onPress={() => router.push("/repairs")} />
            <Button title="Help centre" variant="outline" onPress={() => router.push("/help")} />
          </View>
        </View>
      ) : data ? (
        <View className="rounded-xl border border-red-200 bg-white p-5">
          <Text className="mb-4 text-base font-bold text-gray-900">Confirm it&apos;s you</Text>
          {problem.form ? (
            <Text accessibilityRole="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {problem.form}
            </Text>
          ) : null}

          {confirmWithGoogle ? (
            isGoogleConfigured() ? (
              <Text className="mb-4 text-sm leading-5 text-gray-600">
                You signed up with Google. When you press the button below, sign in with the same Google account to
                confirm.
              </Text>
            ) : (
              <Text className="mb-4 rounded-lg bg-amber-50 p-3 text-sm leading-5 text-amber-900">
                Your account uses Google sign-in, which isn&apos;t available here. Set a password with &quot;Forgot
                password&quot; on the sign-in page, then come back.
              </Text>
            )
          ) : (
            <PasswordField
              label="Your password"
              value={password}
              onChangeText={(v) => {
                setPassword(v);
                setProblem({});
              }}
              error={problem.password}
              placeholder="Enter your password"
              autoComplete="current-password"
            />
          )}

          <Checkbox
            checked={understood}
            onChange={(v) => {
              setUnderstood(v);
              setProblem({});
            }}
            error={problem.understood}
            label="I understand this can't be undone"
          >
            <Text className="text-sm leading-6 text-gray-700">I understand my account will be deleted and this can&apos;t be undone.</Text>
          </Checkbox>

          <Button
            title={confirmWithGoogle ? "Confirm with Google and delete" : "Delete my account"}
            variant="danger"
            onPress={onDelete}
            loading={busy}
            disabled={confirmWithGoogle && (!isGoogleConfigured() || !googleRequest)}
          />
          <Button title="Keep my account" variant="ghost" className="mt-2" onPress={() => (router.canGoBack() ? router.back() : router.replace("/settings"))} disabled={busy} />
        </View>
      ) : null}
    </ScrollView>
  );
}
