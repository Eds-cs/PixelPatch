// Featured repair services from verified shops.
import { useCallback, useState } from "react";
import { LIMITS } from "../../lib/inputLimits";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import AsyncList from "../../components/AsyncList";
import BarangayPicker from "../../components/BarangayPicker";
import { SERVICE_ICONS, ServiceRating, compareServicePrices, servicePriceRange } from "../../components/ServiceSummary";
import { useFetch } from "../../lib/useFetch";
import { useResponsive } from "../../lib/useResponsive";
import { COLORS } from "../../constants/theme";
import { OFFERED_CATEGORIES, categoryLabel } from "../../lib/serviceCategories";
import { matchesTerms, searchTerms } from "../../lib/search";
import { isOpenNow } from "../../lib/openDays";
import { recentServices } from "../../lib/recentServices";

const SORTS = [
  { key: "recommended", label: "Featured" },
  { key: "lowest", label: "Lowest price" },
  { key: "highest", label: "Highest price" },
  { key: "rating", label: "Top rated" },
  { key: "shops", label: "Most shops" },
];

const CATEGORY_ICONS = { ...SERVICE_ICONS, OTHER: "hardware-chip-outline" };

// Budget filter, on each shop's listed base price.
const PRICES = [
  { key: "any", label: "Any price", ok: () => true },
  { key: "under500", label: "Under ₱500", ok: (p) => p < 500 },
  { key: "500to1000", label: "₱500–₱1,000", ok: (p) => p >= 500 && p <= 1000 },
  { key: "over1000", label: "Over ₱1,000", ok: (p) => p > 1000 },
];

/** "TechFix Pro, Fix-It Hub +2 more" */
function shopNames(offers) {
  const names = [...new Set(offers.map((o) => o.shop_name).filter(Boolean))];
  if (!names.length) return null;
  return names.length <= 2 ? names.join(", ") : `${names.slice(0, 2).join(", ")} +${names.length - 2} more`;
}

export default function Services() {
  const router = useRouter();
  const { isMobile, isDesktop } = useResponsive();
  // `q`: a search started elsewhere (the home page search or its chips).
  const { q } = useLocalSearchParams();
  const [query, setQuery] = useState(typeof q === "string" ? q.slice(0, LIMITS.search) : "");
  const [seenQ, setSeenQ] = useState(q);
  if (q !== seenQ) {
    setSeenQ(q);
    setQuery(typeof q === "string" ? q.slice(0, LIMITS.search) : "");
  }
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState("recommended");
  const [barangay, setBarangay] = useState("");
  const [openNow, setOpenNow] = useState(false);
  const [price, setPrice] = useState("any");
  const [recent, setRecent] = useState([]);
  // Refreshed whenever the page comes back into view.
  useFocusEffect(useCallback(() => {
    let alive = true;
    recentServices().then((list) => { if (alive) setRecent(list); });
    return () => { alive = false; };
  }, []));
  const { data, error, loading, refreshing, refresh } = useFetch("/public/services?all=1", (d) => d.services ?? []);
  const services = data ?? [];
  // Shop-level filters: a service stays when one of its shops passes all of them.
  const shopFiltering = Boolean(barangay || openNow || price !== "any");
  const priceOk = PRICES.find((p) => p.key === price)?.ok ?? (() => true);
  const offerOk = (o) => (!barangay || o.barangay === barangay) && (!openNow || isOpenNow(o)) && (o.price === null || priceOk(Number(o.price)));
  const matching = (service) => (shopFiltering ? (service.offers ?? []).filter(offerOk) : service.offers ?? []);
  // Every device type PixelPatch offers, even before a shop lists one, plus
  // any older type a listed service still uses.
  const categories = [...new Set([...OFFERED_CATEGORIES, ...services.map((service) => service.category).filter(Boolean)])];
  const needle = query.trim().toLowerCase();
  const terms = searchTerms(needle);
  const filtered = services.filter((service) =>
    (!category || service.category === category) &&
    (!shopFiltering || matching(service).length > 0) &&
    (!terms.length || matchesTerms([service.name, service.category, categoryLabel(service.category)].join(" "), terms))
  ).sort((a, b) => {
    if (sort === "recommended") return 0;
    const names = String(a.name || "").localeCompare(String(b.name || ""));
    if (sort === "lowest" || sort === "highest") return compareServicePrices(a.min_price, b.min_price, sort === "highest") || names;
    if (sort === "rating") return Number(b.avg_shop_rating || 0) - Number(a.avg_shop_rating || 0) || names;
    return Number(b.shop_count || 0) - Number(a.shop_count || 0) || names;
  });
  const columns = isMobile ? 1 : isDesktop ? 3 : 2;
  const rows = [];
  for (let index = 0; index < filtered.length; index += columns) rows.push(filtered.slice(index, index + columns));
  const cardWidth = isMobile ? "100%" : isDesktop ? "32%" : "48.5%";
  // Gaps are margins, not "spread apart", so a short last row starts on the left.
  const cardGap = isDesktop ? "2%" : "3%";

  return (
    <AsyncList
      loading={loading} error={error} refreshing={refreshing} onRefresh={refresh}
      data={rows} keyExtractor={(row) => row[0].service_key}
      emptyText={
        !services.length
          ? "No services are listed yet. Check back soon, or ask the AI assistant what's wrong with your device."
          : shopFiltering
            ? "No shops match these filters. Try another barangay or budget, or turn off Open now."
          : category && !needle
            ? `No ${categoryLabel(category)} repairs are listed yet. Try All devices, or ask the AI assistant.`
            : "Nothing matches that search. Try other words, or All devices."
      }
      ListHeaderComponent={
        <View>
          <View className="mb-5">
            <Text accessibilityRole="header" className="text-2xl font-bold text-gray-900">Find a repair service</Text>
            <Text className="mt-1 text-sm leading-5 text-gray-600">
              From verified shops in Zamboanga City. Prices are starting prices; the shop quotes after checking your device.
            </Text>
          </View>

          {/* Search and filters sit right on top of the results. */}
          <View className="mb-3 h-11 flex-row items-center rounded-lg border border-gray-300 bg-white px-3">
            <Ionicons name="search-outline" size={18} color={COLORS.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search, e.g. screen, battery, laptop"
              placeholderTextColor="#6B7280"
              maxLength={LIMITS.search}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Search services"
              className="ml-2 h-full flex-1 text-sm text-gray-900"
              style={{ outlineStyle: "none" }}
            />
            {query ? (
              <Pressable onPress={() => setQuery("")} accessibilityRole="button" accessibilityLabel="Clear search" className="h-11 w-9 items-center justify-center">
                <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
              </Pressable>
            ) : null}
          </View>
          <Pressable onPress={() => router.push("/assistant")} accessibilityRole="link" className="mb-3 min-h-11 flex-row items-center gap-1.5 self-start">
            <Ionicons name="sparkles-outline" size={16} color={COLORS.primary} />
            <Text className="text-sm text-gray-700">Not sure what&apos;s wrong? <Text className="font-semibold text-primary">Ask the AI assistant</Text></Text>
          </Pressable>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-3" contentContainerStyle={{ gap: 8 }}>
            {["", ...categories].map((value) => {
              const on = category === value;
              return (
                <Pressable
                  key={value || "ALL"}
                  onPress={() => setCategory(value)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  className={`min-h-11 flex-row items-center gap-1.5 rounded-full border px-3.5 ${on ? "border-primary bg-teal-50" : "border-gray-200 bg-white active:bg-gray-100"}`}
                >
                  <Ionicons name={value ? CATEGORY_ICONS[value] || "build-outline" : "apps-outline"} size={16} color={on ? COLORS.primary : COLORS.textMuted} />
                  <Text className={`text-sm ${on ? "font-semibold text-teal-800" : "font-medium text-gray-700"}`}>{value ? categoryLabel(value) : "All devices"}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          {/* Shop filters: barangay, open now, budget (same chip style). */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-3" contentContainerStyle={{ gap: 8, alignItems: "center" }}>
            <BarangayPicker
              value={barangay}
              onChange={setBarangay}
              renderTrigger={({ open }) => (
                <Pressable
                  onPress={open}
                  accessibilityRole="button"
                  accessibilityLabel={barangay ? `Barangay: ${barangay}. Change` : "Filter by barangay"}
                  className={`min-h-11 flex-row items-center gap-1.5 rounded-full border px-3.5 ${barangay ? "border-primary bg-teal-50" : "border-gray-200 bg-white active:bg-gray-100"}`}
                >
                  <Ionicons name="location-outline" size={16} color={barangay ? COLORS.primary : COLORS.textMuted} />
                  <Text className={`text-sm ${barangay ? "font-semibold text-teal-800" : "font-medium text-gray-700"}`}>{barangay || "Any barangay"}</Text>
                  <Ionicons name="chevron-down" size={14} color={barangay ? COLORS.primary : COLORS.textMuted} />
                </Pressable>
              )}
            />
            {barangay ? (
              <Pressable onPress={() => setBarangay("")} accessibilityRole="button" accessibilityLabel="Any barangay" className="-ml-1 h-11 w-8 items-center justify-center">
                <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => setOpenNow((v) => !v)}
              accessibilityRole="switch"
              accessibilityState={{ checked: openNow }}
              className={`min-h-11 flex-row items-center gap-1.5 rounded-full border px-3.5 ${openNow ? "border-primary bg-teal-50" : "border-gray-200 bg-white active:bg-gray-100"}`}
            >
              <Ionicons name="time-outline" size={16} color={openNow ? COLORS.primary : COLORS.textMuted} />
              <Text className={`text-sm ${openNow ? "font-semibold text-teal-800" : "font-medium text-gray-700"}`}>Open now</Text>
            </Pressable>
            <View className="mx-1 h-6 w-px bg-gray-300" />
            {PRICES.map((item) => {
              const on = price === item.key;
              return (
                <Pressable
                  key={item.key}
                  onPress={() => setPrice(item.key)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  className={`min-h-11 justify-center rounded-full border px-3.5 ${on ? "border-primary bg-teal-50" : "border-gray-200 bg-white active:bg-gray-100"}`}
                >
                  <Text className={`text-sm ${on ? "font-semibold text-teal-800" : "font-medium text-gray-700"}`}>{item.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          {recent.length ? (
            <View className="mb-3 flex-row flex-wrap items-center gap-2">
              <Text className="text-sm text-gray-600">Recently viewed:</Text>
              {recent.map((item) => (
                <Pressable
                  key={item.service_key}
                  onPress={() => router.push(`/service/${encodeURIComponent(item.service_key)}`)}
                  accessibilityRole="link"
                  className="min-h-11 justify-center"
                >
                  <Text className="text-sm font-semibold text-primary">{item.name}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <View className="mb-4 flex-row flex-wrap items-center justify-between gap-2">
            <View className="flex-row flex-wrap items-center gap-x-3">
              <Text className="text-sm text-gray-600">
                {filtered.length === services.length ? `${services.length} service${services.length === 1 ? "" : "s"}` : `${filtered.length} of ${services.length} services`}
              </Text>
              {query || category || shopFiltering ? (
                <Pressable onPress={() => { setQuery(""); setCategory(""); setBarangay(""); setOpenNow(false); setPrice("any"); }} accessibilityRole="button" className="min-h-11 justify-center">
                  <Text className="text-sm font-semibold text-primary">Clear filters</Text>
                </Pressable>
              ) : null}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }}>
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
            </ScrollView>
          </View>
        </View>
      }
      renderItem={({ item: row }) => (
        <View className="mb-4 flex-row items-stretch">
          {row.map((service, index) => (
            <Pressable key={service.service_key} onPress={() => router.push(`/service/${encodeURIComponent(service.service_key)}`)} accessibilityRole="button" accessibilityLabel={`Compare shops for ${service.name}, ${categoryLabel(service.category)}`} style={{ width: cardWidth, marginRight: index < columns - 1 ? cardGap : 0 }} className="rounded-2xl border border-gray-200 bg-white p-5 active:bg-teal-50">
              <View className="mb-4 flex-row items-center gap-3">
                <View className="h-16 w-16 items-center justify-center rounded-2xl bg-teal-50"><Ionicons name={CATEGORY_ICONS[service.category] || "build-outline"} size={34} color={COLORS.primary} /></View>
                <Text className="flex-1 text-xs font-semibold text-primary">{categoryLabel(service.category)}</Text>
              </View>
              <Text className="text-lg font-bold text-gray-900">{service.name}</Text>
              <View className="mt-3"><ServiceRating rating={service.avg_shop_rating} average /></View>
              <View className="my-4 rounded-xl bg-gray-50 p-3">
                <Text className="text-xs text-gray-500">Listed base price range</Text>
                <Text className="mt-1 text-lg font-bold text-price">{servicePriceRange(service.min_price, service.max_price)}</Text>
                <Text className="mt-1 text-xs leading-5 text-gray-500">Final quotation follows assessment.</Text>
              </View>
              <View className="flex-row items-center gap-2">
                <Ionicons name="storefront-outline" size={16} color={COLORS.textMuted} />
                <Text numberOfLines={2} className="flex-1 text-sm text-gray-600">
                  {shopNames(matching(service)) ?? `${service.shop_count} verified shop${Number(service.shop_count) === 1 ? "" : "s"}`}
                </Text>
              </View>
              <View className="mt-5 flex-row items-center justify-between gap-2 border-t border-gray-100 pt-4">
                <Text className="flex-1 text-sm font-bold text-primary">Compare shops</Text>
                <Ionicons name="arrow-forward-outline" size={19} color={COLORS.primary} />
              </View>
            </Pressable>
          ))}
        </View>
      )}
    />
  );
}
