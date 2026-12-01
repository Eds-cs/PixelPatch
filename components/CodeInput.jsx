// components/CodeInput.jsx
// A 6-digit verification code shown as six boxes. One real text field sits
// invisibly on top, so typing, pasting and the keyboard's one-time-code
// autofill all work the same on Android, iOS and the web.
import { useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

export default function CodeInput({ value, onChange, onComplete, error, length = 6, label = "Verification code", autoFocus = true }) {
  const inputRef = useRef(null);
  const [focused, setFocused] = useState(false);
  const digits = String(value ?? "").split("");
  // The box the next digit goes into (the last one once all are filled).
  const active = Math.min(digits.length, length - 1);

  return (
    <View className="mb-4">
      <Pressable
        onPress={() => inputRef.current?.focus()}
        accessible={false}
        className="relative flex-row justify-between gap-2"
      >
        {Array.from({ length }, (_, i) => {
          const isActive = focused && i === active;
          return (
            <View
              key={i}
              className={`h-14 flex-1 items-center justify-center rounded-lg border-2 bg-white ${
                error ? "border-red-500" : isActive ? "border-primary" : digits[i] ? "border-gray-400" : "border-gray-300"
              }`}
              style={{ maxWidth: 56 }}
            >
              <Text className="text-2xl font-semibold text-gray-900">{digits[i] ?? ""}</Text>
            </View>
          );
        })}
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={(text) => {
            const next = text.replace(/\D/g, "").slice(0, length);
            onChange(next);
            if (next.length === length) onComplete?.(next);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoFocus={autoFocus}
          maxLength={length}
          keyboardType="number-pad"
          inputMode="numeric"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          accessibilityLabel={label}
          caretHidden
          // Covers the boxes, invisible: taps land on it and the real text is hidden.
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: 0.011, color: "transparent" }}
        />
      </Pressable>
      {error ? (
        <Text accessibilityRole="alert" className="mt-2 text-sm text-red-600">
          {error}
        </Text>
      ) : null}
    </View>
  );
}
