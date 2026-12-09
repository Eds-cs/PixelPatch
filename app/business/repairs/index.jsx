// Business repairs list (reworked 2026-12-04): tabs by stage, search, one
// compact list. Workflow fields stay separate; stages below are view filters.
import { useMemo, useState } from "react";
import { LIMITS } from "../../../lib/inputLimits";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import AsyncList from "../../../components/AsyncList";
import { isClientCancelled, RepairStatusBadge } from "../../../components/RepairSummary";
import { useFetch } from "../../../lib/useFetch";
import { useShop } from "../../../lib/shop";
import { useResponsive } from "../../../lib/useResponsive";
import { COLORS } from "../../../constants/theme";

// Tabs group the queue stages (getRepairQueueStage) the way a shop works.
const TABS = [
  { key: "open", label: "Open", stages: ["new", "review", "progress"] },
  { key: "new", label: "New requests", stages: ["new"] },
  { key: "completed", label: "Completed", stages: ["completed"] },
  { key: "closed", label: "Closed", stages: ["rejected", "cancelled"] },
  { key: "all", label: "All", stages: null },
];
const SORTS = [
  { key: "newest", label: "Newest" },
  { key: "oldest", label: "Oldest" },
];

// Presentation grouping only: never used to authorize or mutate a repair.
export function getRepairQueueStage(repair) {
  const decision = String(repair.decisionStatus ?? "").toUpperCase();
  const status = String(repair.status ?? "").toUpperCase();
  if (decision === "REJECTED") return "rejected";
  if (isClientCancelled(repair.client_approved)) return "cancelled";
  if (decision === "PENDING") return "new";
  if (decision !== "ACCEPTED") return "other";
  if (status === "COMPLETED") return "completed";
  if (status === "IN_PROGRESS") return "progress";
  return "review";
}

function timestamp(repair) {
  return new Date(String(repair.created_at ?? "").replace(" ", "T")).getTime() || 0;
}

function requestDate(repair) {
  const value = timestamp(repair);
  return value ? new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "Date unavailable";
}

function PaymentLabel({ repair }) {
  if (["rejected", "cancelled"].includes(getRepairQueueStage(repair))) {
    return <Text className="text-xs text-gray-500">Payment not applicable</Text>;
  }
  const status = String(repair.payment_status ?? "").toUpperCase();
  const paid = status === "PAID";
  const failed = status === "FAILED";
  // Deposit paid (or none needed), balance still to collect.
  const partly = !paid && Boolean(repair.deposit_paid_at);
  return (
    <View className="flex-row items-center gap-1.5">
      <Ionicons name={paid ? "checkmark-circle" : failed ? "alert-circle-outline" : "time-outline"} size={14} color={paid ? COLORS.success : failed ? COLORS.danger : COLORS.textMuted} />
      <Text className={`text-xs font-medium ${paid ? "text-emerald-700" : failed ? "text-red-700" : "text-gray-500"}`}>
        {paid ? "Paid" : failed ? "Payment failed" : partly ? "Balance due" : status === "PENDING" ? "Payment pending" : "Payment not recorded"}
      </Text>
    </View>
  );
}

function QueueItem({ repair, desktop, first, onPress }) {
  const stage = getRepairQueueStage(repair);
  const device = repair.deviceType || "Device not specified";
  const flags = [
    stage === "new" ? { text: "Needs your decision", tone: "text-amber-800" } : null,
    Number(repair.open_warranty_claims) > 0 ? { text: "Warranty claim waiting", tone: "text-amber-800" } : null,
    Number(repair.is_warranty_repair) === 1 ? { text: "Warranty repair", tone: "text-teal-800" } : null,
  ].filter(Boolean);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={`Repair #${repair.id}, ${device}, ${repair.client || "Client"}`}
      className={`flex-row items-center gap-4 bg-white px-4 py-3.5 active:bg-gray-50 ${first ? "" : "border-t border-gray-100"}`}
      style={{ minHeight: 64 }}
    >
      <View className="min-w-0 flex-1">
        <View className="flex-row flex-wrap items-baseline gap-x-2">
          <Text numberOfLines={1} className="text-base font-semibold text-gray-900">{device}</Text>
          <Text className="text-sm text-gray-500">#{repair.id}</Text>
        </View>
        <Text numberOfLines={1} className="mt-0.5 text-sm text-gray-600">
          {[repair.client || "Client", repair.services || "No listed service"].join(" · ")}
        </Text>
        {flags.length ? (
          <Text className="mt-0.5 text-sm font-semibold">
            {flags.map((flag, index) => (
              <Text key={flag.text} className={flag.tone}>{index ? ` · ${flag.text}` : flag.text}</Text>
            ))}
          </Text>
        ) : null}
        {!desktop ? (
          <View className="mt-2 flex-row flex-wrap items-center gap-x-3 gap-y-1">
            <RepairStatusBadge status={repair.status} decision={repair.decisionStatus} clientApproved={repair.client_approved} />
            <PaymentLabel repair={repair} />
          </View>
        ) : null}
      </View>
      {desktop ? (
        <>
          <View style={{ width: 150 }} className="items-start gap-1.5">
            <RepairStatusBadge status={repair.status} decision={repair.decisionStatus} clientApproved={repair.client_approved} />
            <PaymentLabel repair={repair} />
          </View>
          <Text style={{ width: 96 }} className="text-right text-sm text-gray-500">{requestDate(repair)}</Text>
        </>
      ) : null}
      <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
    </Pressable>
  );
}

export default function BusinessRepairs() {
  const router = useRouter();
  const { isDesktop } = useResponsive();
  const { shopId, loading: shopLoading, error: shopError } = useShop();
  const [tab, setTab] = useState("open");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("newest");
  const { data, error, loading, refreshing, refresh } = useFetch(
    shopId ? `/business/repairs/${shopId}` : null,
    (d) => d.repairs ?? []
  );

  const { filtered, counts } = useMemo(() => {
    const list = data ?? [];
    const inTab = (key, repair) => {
      const stages = TABS.find((t) => t.key === key)?.stages;
      return !stages || stages.includes(getRepairQueueStage(repair));
    };
    const totals = Object.fromEntries(TABS.map((t) => [t.key, list.filter((repair) => inTab(t.key, repair)).length]));
    const needle = query.trim().toLowerCase().replace(/^#/, "");
    const matches = list.filter((repair) =>
      inTab(tab, repair) &&
      (!needle || [repair.id, repair.deviceType, repair.client, repair.issue_description, repair.services]
        .join(" ").toLowerCase().includes(needle))
    ).sort((a, b) => {
      const dateOrder = timestamp(b) - timestamp(a) || Number(b.id) - Number(a.id);
      return sort === "oldest" ? -dateOrder : dateOrder;
    });
    return { filtered: matches, counts: totals };
  }, [data, tab, query, sort]);

  if (shopLoading) {
    return <View className="flex-1 items-center justify-center bg-gray-50"><ActivityIndicator size="large" color={COLORS.primary} /></View>;
  }
  if (shopError || !shopId) {
    return <View className="flex-1 items-center justify-center bg-gray-50 p-6"><Text className="text-center text-sm text-gray-500">{shopError || "No shop is associated with this account."}</Text></View>;
  }

  return (
    <AsyncList
      loading={loading}
      error={error}
      refreshing={refreshing}
      onRefresh={refresh}
      data={filtered}
      keyExtractor={(item) => String(item.id)}
      emptyText={
        query.trim()
          ? "No repairs match that search."
          : tab === "open" ? "No open repairs. New requests will show up here."
          : tab === "new" ? "No new requests right now."
          : "Nothing here yet."
      }
      ListHeaderComponent={
        <View>
          <Text accessibilityRole="header" className="text-2xl font-bold text-gray-900">Repairs</Text>
          <Text className="mb-5 mt-1 text-sm text-gray-600">Every request sent to your shop. Open one to take the next step.</Text>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-4 border-b border-gray-200" contentContainerStyle={{ gap: 4 }}>
            {TABS.map((item) => {
              const on = tab === item.key;
              const alert = item.key === "new" && counts.new > 0;
              return (
                <Pressable
                  key={item.key}
                  onPress={() => setTab(item.key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${item.label}, ${counts[item.key] || 0}`}
                  className="min-h-11 flex-row items-center gap-1.5 px-3"
                  style={{ borderBottomWidth: 2, borderBottomColor: on ? COLORS.primary : "transparent", marginBottom: -1 }}
                >
                  {alert ? <View className="h-1.5 w-1.5 rounded-full bg-amber-500" /> : null}
                  <Text className={`text-sm ${on ? "font-semibold text-gray-900" : "font-medium text-gray-600"}`}>{item.label}</Text>
                  <Text className={`text-sm ${alert ? "font-semibold text-amber-800" : "text-gray-500"}`}>{counts[item.key] || 0}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View className="mb-3 flex-row flex-wrap items-center gap-3">
            <View className="h-11 min-w-0 flex-1 flex-row items-center rounded-lg border border-gray-300 bg-white px-3" style={{ minWidth: 220 }}>
              <Ionicons name="search-outline" size={18} color={COLORS.textMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search device, client, service or #"
                placeholderTextColor="#6B7280"
                maxLength={LIMITS.search}
                autoCapitalize="none"
                accessibilityLabel="Search repairs"
                className="ml-2 h-full flex-1 text-sm text-gray-900"
                style={{ outlineStyle: "none" }}
              />
              {query ? (
                <Pressable onPress={() => setQuery("")} accessibilityRole="button" accessibilityLabel="Clear search" className="h-11 w-9 items-center justify-center">
                  <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
                </Pressable>
              ) : null}
            </View>
            <View className="flex-row rounded-lg border border-gray-200 bg-white p-0.5">
              {SORTS.map((item) => (
                <Pressable
                  key={item.key}
                  onPress={() => setSort(item.key)}
                  accessibilityRole="button"
                  accessibilityLabel={`Sort: ${item.label}`}
                  accessibilityState={{ selected: sort === item.key }}
                  className={`min-h-10 justify-center rounded-md px-3 ${sort === item.key ? "bg-gray-100" : ""}`}
                >
                  <Text className={`text-sm ${sort === item.key ? "font-semibold text-gray-900" : "text-gray-600"}`}>{item.label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
          {filtered.length ? (
            <Text className="mb-2 text-sm text-gray-600">{`${filtered.length} repair${filtered.length === 1 ? "" : "s"}`}</Text>
          ) : null}
        </View>
      }
      // One list: rows joined in a single bordered box.
      renderItem={({ item, index }) => (
        <View
          className={`overflow-hidden border-x border-gray-200 bg-white ${index === 0 ? "rounded-t-xl border-t" : ""} ${index === filtered.length - 1 ? "rounded-b-xl border-b" : ""}`}
        >
          <QueueItem repair={item} desktop={isDesktop} first={index === 0} onPress={() => router.push(`/business/repairs/${item.id}`)} />
        </View>
      )}
    />
  );
}
