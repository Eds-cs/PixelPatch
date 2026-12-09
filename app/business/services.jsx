// Shop service catalog: browse, add, edit and delete the shop's services.
// GET/POST /api/business/services, PUT/DELETE /api/business/services/:id
import { useState } from "react";
import { LIMITS } from "../../lib/inputLimits";
import { Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import AsyncList from "../../components/AsyncList";
import Button from "../../components/Button";
import TextField from "../../components/TextField";
import Modal from "../../components/Modal";
import api from "../../lib/api";
import { useFetch } from "../../lib/useFetch";
import { confirmAction } from "../../lib/confirm";
import { useResponsive } from "../../lib/useResponsive";
import { CUSTOM_CATEGORY_MAX, OFFERED_CATEGORIES, categoryLabel as deviceLabel, categoryProblem } from "../../lib/serviceCategories";
import { COLORS } from "../../constants/theme";

const METHODS = [
  { key: "accepts_pickup", label: "Pickup", icon: "car-outline", hint: "You collect the device" },
  { key: "accepts_dropoff", label: "Drop-off", icon: "storefront-outline", hint: "The client brings it in" },
  { key: "accepts_onsite", label: "On-site", icon: "location-outline", hint: "A technician visits" },
];
const EMPTY_FORM = {
  name: "", category: "", custom_category: "", description: "", base_price: "", estimated_timeframe: "",
  accepts_pickup: false, accepts_dropoff: true, accepts_onsite: false,
};
const money = (value) => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value))
  ? "₱" + Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  : "Not priced";
// "PC", "Tablet"… or, for Others, the typed device (lib/serviceCategories.js).
const categoryLabel = (value, custom) => (value ? deviceLabel(value, custom) : "Uncategorized");
const supports = (service, key) => Number(service[key]) === 1;
// shop_services.review_status: clients only see APPROVED services.
const REVIEW_STYLE = {
  PENDING: ["bg-amber-100", "text-amber-800", "Waiting for admin review"],
  REJECTED: ["bg-red-100", "text-red-800", "Rejected by admin"],
  APPROVED: ["bg-emerald-100", "text-emerald-800", "Live"],
};

function ReviewBadge({ status }) {
  const [background, foreground, label] = REVIEW_STYLE[status] ?? REVIEW_STYLE.APPROVED;
  return <View className={`self-start rounded-full px-2.5 py-1 ${background}`}><Text className={`text-xs font-semibold ${foreground}`}>{label}</Text></View>;
}

function Methods({ service }) {
  const enabled = METHODS.filter((method) => supports(service, method.key));
  return (
    <View className="flex-row flex-wrap gap-2">
      {enabled.length ? enabled.map((method) => (
        <View key={method.key} className="flex-row items-center gap-1.5 rounded-md bg-gray-50 px-2 py-1.5">
          <Ionicons name={method.icon} size={14} color={COLORS.textMuted} />
          <Text className="text-xs font-medium text-gray-600">{method.label}</Text>
        </View>
      )) : <Text className="text-xs text-gray-500">Service methods not specified</Text>}
    </View>
  );
}

export default function BusinessServices() {
  const { isMobile, isDesktop } = useResponsive();
  const { data, error, loading, refreshing, refresh } = useFetch("/business/services");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [method, setMethod] = useState("");
  const [sort, setSort] = useState("name");
  // "" = any, or a review_status: set from the review banner.
  const [review, setReview] = useState("");

  // null = closed, "new" = adding, otherwise the service being edited.
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);
  const [notice, setNotice] = useState(null);

  const services = data?.services ?? [];
  const waiting = services.filter((item) => item.review_status === "PENDING").length;
  const rejected = services.filter((item) => item.review_status === "REJECTED").length;
  // The five offered categories, plus an older one the edited service still uses.
  const legacyCategory = editing && editing !== "new" && !OFFERED_CATEGORIES.includes(editing.category) ? editing.category : null;
  const allCategories = legacyCategory ? [...OFFERED_CATEGORIES, legacyCategory] : OFFERED_CATEGORIES;
  const categories = [...new Set(services.map((item) => item.category).filter(Boolean))].sort();
  const needle = query.trim().toLowerCase();
  const filtered = services.filter((item) =>
    (!category || item.category === category) && (!method || supports(item, method)) &&
    (!review || item.review_status === review) &&
    (!needle || [item.name, item.description, item.category, item.custom_category, item.estimated_timeframe].join(" ").toLowerCase().includes(needle))
  ).sort((a, b) => {
    const nameOrder = String(a.name || "").localeCompare(String(b.name || "")) || Number(a.id) - Number(b.id);
    const priceA = a.base_price === null || a.base_price === "" || a.base_price === undefined ? NaN : Number(a.base_price);
    const priceB = b.base_price === null || b.base_price === "" || b.base_price === undefined ? NaN : Number(b.base_price);
    if (sort !== "name") {
      if (!Number.isFinite(priceA)) return Number.isFinite(priceB) ? 1 : nameOrder;
      if (!Number.isFinite(priceB)) return -1;
      return (sort === "lowest" ? priceA - priceB : priceB - priceA) || nameOrder;
    }
    return nameOrder;
  });

  const isNew = editing === "new";
  const setField = (key) => (value) => setForm((current) => ({ ...current, [key]: value }));

  const openNew = () => {
    setForm(EMPTY_FORM);
    setFormError(null);
    setEditing("new");
  };
  const openEdit = (service) => {
    setForm({
      name: service.name ?? "",
      category: service.category ?? "",
      custom_category: service.custom_category ?? "",
      description: service.description ?? "",
      base_price: service.base_price !== null && service.base_price !== undefined ? String(Number(service.base_price)) : "",
      estimated_timeframe: service.estimated_timeframe ?? "",
      accepts_pickup: supports(service, "accepts_pickup"),
      accepts_dropoff: supports(service, "accepts_dropoff"),
      accepts_onsite: supports(service, "accepts_onsite"),
    });
    setFormError(null);
    setEditing(service);
  };
  const close = () => { if (!busy) setEditing(null); };

  const validate = () => {
    if (!form.name.trim()) return "Enter a service name.";
    if (!form.category) return "Choose a device category.";
    if (form.category !== legacyCategory) {
      const problem = categoryProblem(form.category, form.custom_category);
      if (problem) return problem;
    }
    const price = Number(form.base_price);
    if (!form.base_price.trim() || !Number.isFinite(price) || price <= 0) return "Enter a base price above 0.";
    if (!form.estimated_timeframe.trim()) return "Enter how long the repair usually takes (for example, 1-2 days).";
    if (!form.accepts_pickup && !form.accepts_dropoff && !form.accepts_onsite) return "Choose at least one service method.";
    return null;
  };

  const submit = async () => {
    const problem = validate();
    if (problem) { setFormError(problem); return; }
    setBusy(true);
    setFormError(null);
    try {
      const payload = { ...form, name: form.name.trim(), description: form.description.trim(), estimated_timeframe: form.estimated_timeframe.trim(), base_price: Number(form.base_price) };
      const { data: saved } = isNew
        ? await api.post("/business/services", payload)
        : await api.put(`/business/services/${editing.id}`, payload);
      setNotice(saved?.reviewStatus === "PENDING"
        ? `"${payload.name}" was sent for admin review. Clients will see it once it's approved.`
        : `"${payload.name}" was updated.`);
      setEditing(null);
      await refresh();
    } catch (e) {
      setFormError(e.message || "Couldn't save this service.");
    } finally {
      setBusy(false);
    }
  };

  const remove = () => {
    const service = editing;
    confirmAction("Delete this service?", `"${service.name}" will be removed and clients will no longer be able to choose it. This can't be undone.`, async () => {
      setBusy(true);
      setFormError(null);
      try {
        await api.delete(`/business/services/${service.id}`);
        setEditing(null);
        await refresh();
      } catch (e) {
        setFormError(e.message || "Couldn't delete this service.");
      } finally {
        setBusy(false);
      }
    }, { confirmLabel: "Delete service", destructive: true });
  };

  const usedCount = Number(editing?.request_count) || 0;
  const priceLocked = !isNew && Number(editing?.open_quotation_count) > 0;

  return (
    <View className="flex-1 bg-gray-50">
      <AsyncList
        loading={loading} error={error} refreshing={refreshing} onRefresh={refresh}
        data={filtered} keyExtractor={(item) => String(item.id)}
        emptyText={services.length ? "No services match these filters. Try another category, method, or search." : "Your shop has no listed services yet. Add one so clients can request repairs."}
        ListHeaderComponent={
          <View>
            <View className="mb-5 flex-row flex-wrap items-center justify-between gap-3">
              <View className="flex-1">
                <Text accessibilityRole="header" className="text-2xl font-bold text-gray-900">Service catalog</Text>
                <Text className="mt-1 text-sm leading-5 text-gray-500">Manage your offerings, base prices, and service methods.</Text>
              </View>
              <View className="flex-row flex-wrap gap-2">
                <Button title="Refresh" variant="outline" onPress={refresh} loading={refreshing} />
                <Button title="Add service" onPress={openNew} />
              </View>
            </View>
            {notice ? (
              <View className="mb-4 flex-row items-start gap-3 rounded-xl border border-primary-soft bg-teal-50 p-4">
                <Ionicons name="checkmark-circle-outline" size={20} color={COLORS.primary} />
                <Text className="flex-1 text-sm leading-5 text-primary-soft-foreground">{notice}</Text>
                <Pressable onPress={() => setNotice(null)} accessibilityRole="button" accessibilityLabel="Dismiss" className="h-8 w-8 items-center justify-center"><Ionicons name="close" size={18} color={COLORS.textMuted} /></Pressable>
              </View>
            ) : null}
            {/* Review status as tabs: a quiet count, a red dot when something
                was rejected (each rejected card shows the admin's reason). */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-5 border-b border-gray-200" contentContainerStyle={{ gap: 4 }}>
              {[
                ["", "All", services.length],
                ["APPROVED", "Live", services.filter((item) => item.review_status === "APPROVED").length],
                ["PENDING", "In review", waiting],
                ["REJECTED", "Rejected", rejected],
              ].map(([key, label, count]) => {
                const on = review === key;
                const alert = key === "REJECTED" && count > 0;
                return (
                  <Pressable
                    key={key || "ALL"}
                    onPress={() => setReview(key)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${label}, ${count}${alert ? ", needs fixing" : ""}`}
                    className="min-h-11 flex-row items-center gap-1.5 px-3"
                    style={{ borderBottomWidth: 2, borderBottomColor: on ? COLORS.primary : "transparent", marginBottom: -1 }}
                  >
                    {alert ? <View className="h-1.5 w-1.5 rounded-full bg-red-600" /> : null}
                    <Text className={`text-sm ${on ? "font-semibold text-gray-900" : "font-medium text-gray-500"}`}>{label}</Text>
                    <Text className={`text-sm ${alert ? "font-semibold text-red-700" : "text-gray-500"}`}>{count}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            {/* Search and filters sit right on top of the list, so every tap
                visibly changes what's underneath. */}
            <View className="mb-3 h-11 flex-row items-center rounded-lg border border-gray-300 bg-white px-3">
              <Ionicons name="search-outline" size={18} color={COLORS.textMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search services"
                placeholderTextColor="#6B7280"
                maxLength={LIMITS.search}
                autoCapitalize="none"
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
            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-3" contentContainerStyle={{ gap: 8, alignItems: "center" }}>
              {[
                ...["", ...categories].map((value) => ({ group: "category", key: value, label: value ? categoryLabel(value) : "All devices", on: category === value, set: () => setCategory(value) })),
                { divider: true, key: "divider" },
                ...[{ key: "", label: "Any method" }, ...METHODS].map((item) => ({ group: "method", key: item.key, label: item.label, on: method === item.key, set: () => setMethod(item.key) })),
              ].map((chip) => chip.divider ? (
                <View key="divider" className="mx-1 h-6 w-px bg-gray-300" />
              ) : (
                <Pressable
                  key={`${chip.group}-${chip.key}`}
                  onPress={chip.set}
                  accessibilityRole="button"
                  accessibilityState={{ selected: chip.on }}
                  className={`min-h-11 justify-center rounded-full border px-3.5 ${chip.on ? "border-primary bg-teal-50" : "border-gray-200 bg-white active:bg-gray-100"}`}
                >
                  <Text className={`text-sm ${chip.on ? "font-semibold text-teal-800" : "font-medium text-gray-700"}`}>{chip.label}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <View className="mb-3 flex-row flex-wrap items-center justify-between gap-2">
              <View className="flex-row flex-wrap items-center gap-x-3">
                <Text className="text-sm text-gray-600">
                  {filtered.length === services.length ? `${services.length} service${services.length === 1 ? "" : "s"}` : `${filtered.length} of ${services.length} services`}
                </Text>
                {query || category || method || review ? (
                  <Pressable onPress={() => { setQuery(""); setCategory(""); setMethod(""); setReview(""); }} accessibilityRole="button" className="min-h-11 justify-center">
                    <Text className="text-sm font-semibold text-primary">Clear filters</Text>
                  </Pressable>
                ) : null}
              </View>
              {/* Sort: a small segmented control. */}
              <View className="flex-row rounded-lg border border-gray-200 bg-white p-0.5">
                {[["name", "Name", null], ["lowest", "Price", "arrow-up"], ["highest", "Price", "arrow-down"]].map(([key, label, icon]) => (
                  <Pressable
                    key={key}
                    onPress={() => setSort(key)}
                    accessibilityRole="button"
                    accessibilityLabel={key === "name" ? "Sort by name" : key === "lowest" ? "Sort by price, low to high" : "Sort by price, high to low"}
                    accessibilityState={{ selected: sort === key }}
                    className={`min-h-10 flex-row items-center gap-1 rounded-md px-3 ${sort === key ? "bg-gray-100" : ""}`}
                  >
                    <Text className={`text-sm ${sort === key ? "font-semibold text-gray-900" : "text-gray-600"}`}>{label}</Text>
                    {icon ? <Ionicons name={icon} size={13} color={sort === key ? COLORS.text : COLORS.textMuted} /> : null}
                  </Pressable>
                ))}
              </View>
            </View>
            {isDesktop && filtered.length ? <View className="mb-2 flex-row gap-5 px-4">{[["Service", 4], ["Service options", 3], ["Base price", 2]].map(([label, flex]) => <Text key={label} style={{ flex }} className="text-xs font-semibold uppercase text-gray-500">{label}</Text>)}</View> : null}
          </View>
        }
        renderItem={({ item }) => (
          <Pressable onPress={() => openEdit(item)} accessibilityRole="button" accessibilityLabel={`Edit service: ${item.name}, base price ${money(item.base_price)}`} className="mb-3 rounded-xl border border-gray-200 bg-white p-4 active:bg-teal-50">
            <View className={isDesktop ? "flex-row items-start gap-5" : ""}>
              <View style={isDesktop ? { flex: 4, minWidth: 0 } : undefined}>
                <View className="mb-2 flex-row flex-wrap items-center gap-2">
                  <ReviewBadge status={item.review_status} />
                  <Text className="text-xs font-semibold text-primary">{categoryLabel(item.category, item.custom_category)}</Text>
                </View>
                <Text className="text-base font-bold text-gray-900">{item.name || "Unnamed service"}</Text>
                {item.review_status === "REJECTED" && item.review_note ? <Text className="mt-2 rounded-lg bg-red-50 p-2 text-xs leading-5 text-red-700">Admin: {item.review_note}</Text> : null}
                <Text numberOfLines={2} className="mt-2 text-sm leading-5 text-gray-500">{item.description || "No service description provided."}</Text>
                {Number(item.request_count) ? <Text className="mt-2 text-xs text-gray-500">Used in {item.request_count} repair request{Number(item.request_count) === 1 ? "" : "s"}</Text> : null}
              </View>
              <View style={isDesktop ? { flex: 3, minWidth: 0 } : undefined} className={isDesktop ? "" : "mt-4"}>
                <Methods service={item} />
                <Text className="mt-3 text-xs leading-5 text-gray-500">Estimated repair time: {item.estimated_timeframe || "Not specified"}</Text>
              </View>
              <View style={isDesktop ? { flex: 2, minWidth: 0 } : undefined} className={isDesktop ? "" : "mt-4 flex-row flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3"}>
                <View><Text className="text-xs text-gray-500">Base price</Text><Text className="mt-1 text-lg font-bold text-primary">{money(item.base_price)}</Text></View>
                <View className="mt-3 flex-row items-center gap-1">
                  <Text className="text-sm font-semibold text-primary">Edit service</Text>
                  <Ionicons name="chevron-forward" size={16} color={COLORS.primary} />
                </View>
              </View>
            </View>
          </Pressable>
        )}
      />

      <Modal
        visible={editing !== null}
        onClose={close}
        title={isNew ? "Add service" : "Edit service"}
        footer={
          <View className={isMobile ? "gap-3" : "flex-row-reverse gap-3"}>
            <View className={isMobile ? "" : "flex-1"}><Button title="Save service" loading={busy} onPress={submit} /></View>
            {!isNew && !usedCount ? <View className={isMobile ? "" : "flex-1"}><Button title="Delete service" variant="outline" disabled={busy} onPress={remove} /></View> : null}
          </View>
        }
      >
        {formError ? <Text accessibilityRole="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{formError}</Text> : null}
        {!isNew && editing?.review_status === "REJECTED" ? (
          <View className="mb-4 rounded-lg bg-red-50 p-3">
            <Text className="text-xs font-semibold text-red-800">Rejected by admin</Text>
            <Text className="mt-1 text-sm leading-5 text-red-700">{editing.review_note || "No reason given."}</Text>
            <Text className="mt-2 text-xs leading-5 text-red-700">Fix the issue and save to send it for review again.</Text>
          </View>
        ) : null}
        <Text className="mb-4 text-xs leading-5 text-gray-500">
          {isNew
            ? "New services are reviewed by an admin before clients can see them."
            : "Changing the name, category or description sends this service back for admin review. Price, repair time and service methods update right away."}
        </Text>
        {!isNew && usedCount ? <Text className="mb-4 rounded-lg bg-teal-50 p-3 text-xs leading-5 text-primary-soft-foreground">This service is part of {usedCount} repair request{usedCount === 1 ? "" : "s"}, so it can&apos;t be deleted. You can still edit it.</Text> : null}

        <TextField label="Service name" value={form.name} onChangeText={setField("name")} placeholder="e.g. Screen replacement" maxLength={LIMITS.serviceName} editable={!busy} />

        <Text className="mb-2 text-sm font-medium text-gray-700">Device category</Text>
        <View className="mb-4 flex-row flex-wrap gap-2">
          {allCategories.map((value) => (
            <Pressable key={value} onPress={() => setField("category")(value)} disabled={busy} accessibilityRole="radio" accessibilityState={{ selected: form.category === value }} className={`min-h-11 justify-center rounded-lg border px-3 py-2 ${form.category === value ? "border-primary bg-teal-50" : "border-gray-200 bg-white"}`}>
              <Text className={`text-sm font-semibold ${form.category === value ? "text-teal-800" : "text-gray-600"}`}>{categoryLabel(value)}</Text>
            </Pressable>
          ))}
        </View>
        {form.category === "OTHER" ? (
          <TextField
            label="What device is it for?"
            value={form.custom_category}
            onChangeText={setField("custom_category")}
            placeholder="e.g. Game console, Smartwatch, Printer"
            maxLength={CUSTOM_CATEGORY_MAX}
            editable={!busy}
          />
        ) : null}

        <View className={isMobile ? "" : "flex-row gap-3"}>
          <View className={isMobile ? "" : "flex-1"}>
            <TextField label="Base price (₱)" maxLength={12} value={form.base_price} onChangeText={setField("base_price")} placeholder="1500" keyboardType="decimal-pad" inputMode="decimal" editable={!busy && !priceLocked} />
          </View>
          <View className={isMobile ? "" : "flex-1"}>
            <TextField label="Estimated repair time" value={form.estimated_timeframe} onChangeText={setField("estimated_timeframe")} placeholder="1-2 days" maxLength={LIMITS.turnaround} editable={!busy} />
          </View>
        </View>
        {priceLocked ? <Text className="-mt-2 mb-4 text-xs leading-5 text-amber-700">The price is locked while a quotation that includes this service is waiting for payment.</Text> : null}

        <TextField label="Description (optional)" maxLength={LIMITS.serviceDescription} value={form.description} onChangeText={setField("description")} placeholder="What does this service include?" multiline editable={!busy} style={{ minHeight: 96, paddingTop: 12, textAlignVertical: "top" }} />

        <Text className="mb-2 text-sm font-medium text-gray-700">Service methods</Text>
        {METHODS.map((item) => (
          <View key={item.key} className="mb-2 min-h-11 flex-row items-center justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2">
            <View className="flex-1 flex-row items-center gap-2">
              <Ionicons name={item.icon} size={18} color={COLORS.textMuted} />
              <View className="flex-1"><Text className="text-sm font-semibold text-gray-800">{item.label}</Text><Text className="text-xs text-gray-500">{item.hint}</Text></View>
            </View>
            <Switch value={form[item.key]} onValueChange={setField(item.key)} disabled={busy} trackColor={{ true: COLORS.primary }} accessibilityLabel={`${item.label} service method`} />
          </View>
        ))}
      </Modal>
    </View>
  );
}
