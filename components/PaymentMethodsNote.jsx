// components/PaymentMethodsNote.jsx
// The ways a client can pay online (lib/paymentTerms.js ONLINE_PAYMENT_WAYS),
// so someone without GCash knows they can still pay. Display only; the
// payment page itself is Xendit's.
import { Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ONLINE_PAYMENT_WAYS } from "../lib/paymentTerms";

/**
 *   title      heading line (default "Ways to pay online")
 *   className  outer spacing
 */
export default function PaymentMethodsNote({ title = "Ways to pay online", className = "" }) {
  return (
    <View className={`rounded-xl border border-gray-100 bg-gray-50 p-3 ${className}`}>
      <Text className="mb-2 text-xs font-semibold text-gray-700">{title}</Text>
      <View className="flex-row flex-wrap gap-2">
        {ONLINE_PAYMENT_WAYS.map((way) => (
          <View
            key={way.key}
            className="flex-row items-center gap-1.5 rounded-full border border-gray-200 bg-white px-2.5 py-1"
            style={{ maxWidth: "100%" }}
          >
            <Ionicons name={way.icon} size={13} color="#4B5563" />
            <Text className="flex-shrink text-xs text-gray-700">{way.label}</Text>
          </View>
        ))}
      </View>
      <Text className="mt-2 text-xs leading-5 text-gray-500">
        You choose on the payment page. At an outlet you get a code to pay with, and the repair updates once the payment is confirmed.
      </Text>
    </View>
  );
}
