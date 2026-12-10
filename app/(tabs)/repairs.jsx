// Customer repair tracking. Filters are presentation groups, not workflow states.
// Since 2026-12-10 (QA) several groups can be on at once (e.g. "Awaiting shop"
// and "In review"); "All repairs" turns them all off.
import { useState } from "react";
import { LIMITS } from "../../lib/inputLimits";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import AsyncList from "../../components/AsyncList";
import Button from "../../components/Button";
import { isClientCancelled, RepairStatusBadge } from "../../components/RepairSummary";
import { useFetch } from "../../lib/useFetch";
import { useResponsive } from "../../lib/useResponsive";
import { COLORS } from "../../constants/theme";

const FILTERS = [
  { key: "all", label: "All repairs" },
  { key: "waiting", label: "Awaiting shop" },
  { key: "review", label: "In review" },
  { key: "progress", label: "In progress" },
  { key: "completed", label: "Completed" },
  { key: "rejected", label: "Not accepted" },
  { key: "cancelled", label: "Cancelled" },
];
function stage(repair) {
  const decision = String(repair.decision || "").toUpperCase();
  const status = String(repair.status || "").toUpperCase();
  if (decision === "REJECTED") return "rejected";
  if (isClientCancelled(repair.client_approved)) return "cancelled";
  if (decision === "PENDING") return "waiting";
  if (decision !== "ACCEPTED") return "other";
  if (status === "COMPLETED") return "completed";
  if (status === "IN_PROGRESS") return "progress";
  return "review";
}
function timestamp(repair) {
  return new Date(String(repair.created_at || "").replace(" ", "T")).getTime() || 0;
}
function requestedDate(repair) {
  const value = timestamp(repair);
  return value ? new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "Date unavailable";
}
function deviceName(repair) {
  return [repair.device_brand, repair.device_model].filter(Boolean).join(" ") || repair.device_name || "Your device";
}
function nextStep(repair) {
  const current = stage(repair);
  if (current === "rejected") return "The shop did not accept this request. Open it to see the reason.";
  if (current === "cancelled") return "You cancelled this repair request.";
  if (current === "waiting") return "Your request is waiting for the shop's decision.";
  if (current === "progress") return "Repair work is underway. Open your repair for details.";
  if (current === "completed") return "Your repair is complete. View the details and your review options.";
  if (Number(repair.client_approved) === 1 && (repair.payment_status === "PAID" || repair.deposit_paid_at)) return "Payment confirmed. Check technician and repair updates.";
  if (Number(repair.client_approved) === 1) return "Quotation approved. Open your repair to check payment options.";
  return "Check the assessment and quotation in your repair details.";
}
function PaymentState({ repair }) {
  if (["rejected", "cancelled"].includes(stage(repair))) return <Text className="text-xs text-gray-500">Payment not applicable</Text>;
  const value = String(repair.payment_status || "").toUpperCase();
  const paid = value === "PAID";
  const failed = value === "FAILED";
  // Deposit paid (or none needed), balance still to pay.
  const partly = !paid && Boolean(repair.deposit_paid_at);
  return (
    <View className="flex-row items-center gap-1.5">
      <Ionicons name={paid ? "checkmark-circle" : failed ? "alert-circle-outline" : "time-outline"} size={15} color={paid ? COLORS.success : failed ? COLORS.danger : COLORS.textMuted} />
      <Text className={`text-xs font-medium ${paid ? "text-emerald-700" : failed ? "text-red-700" : "text-gray-500"}`}>{paid ? "Payment confirmed" : failed ? "Payment failed" : partly ? "Balance due when done" : value === "PENDING" ? "Payment pending" : "Payment not recorded"}</Text>
    </View>
  );
}

export default function Repairs() {
  const router = useRouter();
  const { isMobile, isDesktop } = useResponsive();
  // The groups switched on; none = all repairs.
  const [filters, setFilters] = useState([]);
  const toggleFilter = (key) => {
    if (key === "all") return setFilters([]);
    setFilters((on) => (on.includes(key) ? on.filter((k) => k !== key) : [...on, key]));
  };
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("newest");
  const { data, error, loading, refreshing, refresh } = useFetch("/client/repairs", (d) => d.repairs ?? []);
  const repairs = data ?? [];
  const counts = Object.fromEntries(FILTERS.map((item) => [item.key, item.key === "all" ? repairs.length : repairs.filter((repair) => stage(repair) === item.key).length]));
  const active = repairs.filter((repair) => !["completed", "rejected", "cancelled"].includes(stage(repair))).length;
  const needle = query.trim().toLowerCase();
  const filtered = repairs.filter((repair) =>
    (!filters.length || filters.includes(stage(repair))) &&
    (!needle || [repair.id, `#${repair.id}`, repair.device_name, repair.device_brand, repair.device_model, repair.shop_name].join(" ").toLowerCase().includes(needle))
  ).sort((a, b) => {
    if (sort === "active") {
      const closed = (repair) => Number(["completed", "rejected", "cancelled"].includes(stage(repair)));
      const priority = closed(a) - closed(b);
      if (priority) return priority;
    }
    const byDate = timestamp(b) - timestamp(a) || Number(b.id) - Number(a.id);
    return sort === "oldest" ? -byDate : byDate;
  });

  return (
    <AsyncList
      loading={loading} error={error} refreshing={refreshing} onRefresh={refresh}
      data={filtered} keyExtractor={(item) => String(item.id)}
      emptyText={repairs.length ? "No repairs match these filters. Try another device, shop, or repair number." : "No repair requests yet. Browse services above to find a shop for your device."}
      ListHeaderComponent={
        <View>
          <View className="mb-5 flex-row flex-wrap items-center justify-between gap-3">
            <View className="flex-1">
              <Text accessibilityRole="header" className="text-2xl font-bold text-gray-900">My repairs</Text>
              <Text className="mt-1 text-sm leading-5 text-gray-500">Stay close to every update, from request to repair.</Text>
            </View>
            <Button title="Find a service" variant="outline" onPress={() => router.push("/services")} />
          </View>
          <View className="mb-5 flex-row flex-wrap justify-between gap-y-3">
            {[
              { key: "active", label: "Active requests", value: active, icon: "layers-outline", note: "Awaiting a decision or repair work" },
              { key: "waiting", label: "Awaiting shop", value: counts.waiting, icon: "hourglass-outline", note: "Waiting for acceptance" },
              { key: "progress", label: "In progress", value: counts.progress, icon: "construct-outline", note: "Repair work underway" },
              { key: "completed", label: "Completed", value: counts.completed, icon: "checkmark-circle-outline", note: "Finished repairs" },
            ].map((stat) => (
              <View key={stat.key} style={{ width: isMobile ? "48%" : "24%" }} className="rounded-xl border border-gray-200 bg-white p-4">
                <Ionicons name={stat.icon} size={22} color={COLORS.primary} />
                <Text className="mt-3 text-2xl font-bold text-gray-900">{stat.value}</Text>
                <Text className="mt-1 text-sm font-semibold text-gray-800">{stat.label}</Text>
                <Text className="mt-1 text-xs leading-5 text-gray-500">{stat.note}</Text>
              </View>
            ))}
          </View>

          {/* Search and filters right on top of the list (same as Services). */}
          <View className="mb-3 h-11 flex-row items-center rounded-lg border border-gray-300 bg-white px-3">
            <Ionicons name="search-outline" size={18} color={COLORS.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search device, shop or repair #"
              placeholderTextColor="#6B7280"
              maxLength={LIMITS.search}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Search your repairs"
              className="ml-2 h-full flex-1 text-sm text-gray-900"
              style={{ outlineStyle: "none" }}
            />
            {query ? (
              <Pressable onPress={() => setQuery("")} accessibilityRole="button" accessibilityLabel="Clear search" className="h-11 w-9 items-center justify-center">
                <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
              </Pressable>
            ) : null}
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-3" contentContainerStyle={{ gap: 8 }}>
            {FILTERS.map((item) => {
              const on = item.key === "all" ? !filters.length : filters.includes(item.key);
              return (
                <Pressable
                  key={item.key}
                  onPress={() => toggleFilter(item.key)}
                  accessibilityRole={item.key === "all" ? "button" : "checkbox"}
                  accessibilityState={item.key === "all" ? { selected: on } : { checked: on }}
                  accessibilityLabel={`${item.label}, ${counts[item.key]}`}
                  className={`min-h-11 flex-row items-center gap-1.5 rounded-full border px-3.5 ${on ? "border-primary bg-teal-50" : "border-gray-200 bg-white active:bg-gray-100"}`}
                >
                  {on && item.key !== "all" ? <Ionicons name="checkmark" size={15} color={COLORS.primaryDark} /> : null}
                  <Text className={`text-sm ${on ? "font-semibold text-teal-800" : "font-medium text-gray-700"}`}>{item.label}</Text>
                  <Text className={`text-sm ${on ? "text-teal-800" : "text-gray-500"}`}>{counts[item.key]}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <View className="mb-4 flex-row flex-wrap items-center justify-between gap-2">
            <View className="flex-row flex-wrap items-center gap-x-3">
              <Text className="text-sm text-gray-600">
                {filtered.length === repairs.length ? `${repairs.length} request${repairs.length === 1 ? "" : "s"}` : `${filtered.length} of ${repairs.length} requests`}
              </Text>
              {query || filters.length ? (
                <Pressable onPress={() => { setQuery(""); setFilters([]); }} accessibilityRole="button" className="min-h-11 justify-center">
                  <Text className="text-sm font-semibold text-primary">Clear filters</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={refresh} disabled={refreshing} accessibilityRole="button" accessibilityState={{ busy: refreshing, disabled: refreshing }} className="min-h-11 justify-center">
                <Text className="text-sm font-semibold text-primary">{refreshing ? "Refreshing…" : "Refresh"}</Text>
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }}>
              <View className="flex-row rounded-lg border border-gray-200 bg-white p-0.5">
                {[["newest", "Newest"], ["oldest", "Oldest"], ["active", "Active first"]].map(([key, label]) => (
                  <Pressable
                    key={key}
                    onPress={() => setSort(key)}
                    accessibilityRole="button"
                    accessibilityLabel={`Sort: ${label}`}
                    accessibilityState={{ selected: sort === key }}
                    className={`min-h-10 justify-center rounded-md px-3 ${sort === key ? "bg-gray-100" : ""}`}
                  >
                    <Text className={`text-sm ${sort === key ? "font-semibold text-gray-900" : "text-gray-600"}`}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          </View>
          {isDesktop && filtered.length ? <View className="mb-2 flex-row gap-5 px-5">{[["Device & shop", 3], ["Repair update", 4], ["Request details", 2]].map(([label, flex]) => <Text key={label} style={{ flex }} className="text-xs font-semibold uppercase text-gray-500">{label}</Text>)}</View> : null}
        </View>
      }
      renderItem={({ item }) => (
        <Pressable onPress={() => router.push(`/repair/${item.id}`)} accessibilityRole="button" accessibilityLabel={`View repair #${item.id} for ${deviceName(item)} at ${item.shop_name || "your shop"}`} className="mb-4 rounded-2xl border border-gray-200 bg-white p-5 active:bg-teal-50">
          <View className={isDesktop ? "flex-row items-start gap-5" : ""}>
            <View style={isDesktop ? { flex: 3, minWidth: 0 } : undefined}>
              <View className="mb-3 flex-row flex-wrap items-center justify-between gap-2">
                <Text className="text-xs font-semibold text-gray-500">Repair #{item.id}</Text>
                {!isDesktop ? <RepairStatusBadge status={item.status} decision={item.decision} clientApproved={item.client_approved} /> : null}
              </View>
              <Text className="text-lg font-bold text-gray-900">{deviceName(item)}</Text>
              {item.device_name && item.device_name !== deviceName(item) ? <Text className="mt-1 text-xs text-gray-500">{item.device_name}</Text> : null}
              <View className="mt-3 flex-row items-start gap-2"><Ionicons name="storefront-outline" size={16} color={COLORS.textMuted} /><Text className="flex-1 text-sm text-gray-600">{item.shop_name || "Shop not specified"}</Text></View>
            </View>
            <View style={isDesktop ? { flex: 4, minWidth: 0 } : undefined} className={isDesktop ? "" : "mt-4"}>
              {isDesktop ? <RepairStatusBadge status={item.status} decision={item.decision} clientApproved={item.client_approved} /> : null}
              <Text className={`text-sm leading-6 text-gray-600 ${isDesktop ? "mt-3" : ""}`}>{nextStep(item)}</Text>
              <View className="mt-3"><PaymentState repair={item} /></View>
            </View>
            <View style={isDesktop ? { flex: 2, minWidth: 0 } : undefined} className={isDesktop ? "" : "mt-4 border-t border-gray-100 pt-3"}>
              <Text className="text-xs text-gray-500">Requested</Text>
              <Text className="mt-1 text-xs text-gray-600">{requestedDate(item)}</Text>
              <View className="mt-4 flex-row items-center gap-2"><Text className="text-sm font-bold text-primary">View repair</Text><Ionicons name="arrow-forward-outline" size={17} color={COLORS.primary} /></View>
            </View>
          </View>
        </Pressable>
      )}
    />
  );
}
