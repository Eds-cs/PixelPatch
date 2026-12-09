// app/request/[shopId].jsx
// POST /api/service-requests  (multipart)
//   shop_id, delivery_method, device_id, issue_description,
//   pickup_address_id, preferred_date, notes, services[], attachments[],
//   other_service ("1" = "Other": no listed service fits)
// Devices are added in place (components/DeviceFormModal.jsx) and selected.
import { useMemo, useState } from "react";
import { LIMITS } from "../../lib/inputLimits";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import BackButton from "../../components/BackButton";
import { Ionicons } from "@expo/vector-icons";

import Button from "../../components/Button";
import TextField from "../../components/TextField";
import DateField from "../../components/DateField";
import DeviceFormModal from "../../components/DeviceFormModal";
import api from "../../lib/api";
import { isInServiceArea } from "../../constants/serviceArea";
import { useFetch } from "../../lib/useFetch";
import { appendImage, pickImages, multipartConfig } from "../../lib/upload";
import { formatAddress } from "../../lib/format";
import { COLORS } from "../../constants/theme";
import { typeLabel } from "../../lib/deviceSpecs";
import { PREFERRED_DATE_MAX_DAYS, preferredDateRange } from "../../lib/preferredDate";

const PESO = "₱";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Labels say who goes where (2026-12-03: "On-site" alone confused people).
// The keys stay PICKUP / DROPOFF / ONSITE.
const DELIVERY = [
  { key: "DROPOFF", label: "I'll bring it to the shop", flag: "is_dropoff", hint: "Drop-off: you visit the shop with your device.", icon: "storefront-outline" },
  { key: "PICKUP", label: "The shop picks it up", flag: "is_pickup", hint: "Pickup: the shop collects it from your address and repairs it at the shop.", icon: "car-outline" },
  { key: "ONSITE", label: "A technician comes to me", flag: "is_onsite", hint: "On-site: the repair is done at your address.", icon: "home-outline" },
];

function Card({ title, children, right }) {
  return (
    <View className="mb-4 rounded-xl border border-gray-200 bg-white p-4">
      <View className="mb-3 flex-row items-center justify-between">
        <Text className="text-sm font-bold uppercase tracking-wide text-gray-500">{title}</Text>
        {right}
      </View>
      {children}
    </View>
  );
}

function SelectRow({ selected, title, subtitle, onPress, icon }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      className={`mb-2 flex-row items-center rounded-lg border p-3 ${
        selected ? "border-primary bg-teal-50" : "border-gray-200 bg-white"
      }`}
    >
      <Ionicons
        name={selected ? "radio-button-on" : "radio-button-off"}
        size={18}
        color={selected ? COLORS.primary : COLORS.textMuted}
      />
      {icon ? <Ionicons name={icon} size={20} color={selected ? COLORS.primary : COLORS.textMuted} style={{ marginLeft: 12 }} /> : null}
      <View className="ml-3 flex-1">
        <Text className={`text-sm font-semibold ${selected ? "text-teal-800" : "text-gray-900"}`}>
          {title}
        </Text>
        {subtitle ? <Text className="mt-0.5 text-xs text-gray-500">{subtitle}</Text> : null}
      </View>
    </Pressable>
  );
}

// From the AI assistant (components/AssistantShops.jsx): ?issue= the chat's
// summary, ?serviceId= the matching service, ?deviceType= PHONE|TABLET|LAPTOP|DESKTOP.
const ISSUE_PARAM_MAX = 1000;
const param = (value) => (typeof value === "string" ? value : "");

export default function NewRequest() {
  const { shopId, issue: issueParam, serviceId: serviceParam, deviceType: deviceTypeParam, from } = useLocalSearchParams();
  const router = useRouter();
  const fromAssistant = param(from) === "assistant";

  const devices = useFetch("/user/devices", (d) => d.devices ?? []);
  const addresses = useFetch("/addresses", (d) => d.addresses ?? []);
  // Pickup and on-site repairs are only offered inside Zamboanga City.
  const serviceAddresses = (addresses.data ?? []).filter(isInServiceArea);
  const shopServices = useFetch(`/shops/${shopId}/services`, (d) => d.services ?? []);
  const types = useFetch(`/shop-services/types/${shopId}`, (d) => d.serviceTypes ?? {});

  const [pickedDeviceId, setDeviceId] = useState(null);
  const [pickedServiceIds, setServiceIds] = useState(() => {
    const id = Number(param(serviceParam));
    return Number.isInteger(id) && id > 0 ? [id] : [];
  });
  const [otherService, setOtherService] = useState(false);
  const [pickedDelivery, setDelivery] = useState(null);
  const [pickedAddressId, setAddressId] = useState(null);
  // Adding a device without leaving the form: true while the pop-up is open,
  // or the older device (no type yet) being completed.
  const [deviceForm, setDeviceForm] = useState(null);
  const [issue, setIssue] = useState(() => param(issueParam).slice(0, ISSUE_PARAM_MAX));

  // Only services this shop lists count (a pre-selected one may be gone).
  const serviceIds = pickedServiceIds.filter((id) => (shopServices.data ?? []).some((s) => s.id === id));

  // From the assistant: when exactly one registered device has that type,
  // treat it as chosen until the person picks another.
  const autoDeviceId = useMemo(() => {
    const type = param(deviceTypeParam);
    if (!type) return null;
    const matches = (devices.data ?? []).filter((d) => d.device_type === type);
    return matches.length === 1 ? matches[0].id : null;
  }, [devices.data, deviceTypeParam]);
  const deviceId = pickedDeviceId ?? autoDeviceId;
  // One saved address in Zamboanga City: it's the one, until another is picked.
  const addressId = pickedAddressId ?? (serviceAddresses.length === 1 ? serviceAddresses[0].id : null);
  // Today to 30 days ahead (server/utils/preferredDate.js checks the same).
  const dateRange = preferredDateRange();
  const [notes, setNotes] = useState("");
  const [preferredDate, setPreferredDate] = useState("");
  const [attachments, setAttachments] = useState([]);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);

  // Only offer the delivery methods this shop actually enables.
  const allowedDelivery = useMemo(
    () => DELIVERY.filter((d) => Number(types.data?.[d.flag]) === 1),
    [types.data]
  );

  // When a shop offers exactly one delivery method, treat it as chosen.
  // Derived rather than written back via an effect, which would cause an
  // extra render pass and can desync if the shop data reloads.
  const delivery =
    pickedDelivery ?? (allowedDelivery.length === 1 ? allowedDelivery[0].key : null);

  const needsAddress = delivery && delivery !== "DROPOFF";

  const toggleService = (id) =>
    setServiceIds(serviceIds.includes(id) ? serviceIds.filter((s) => s !== id) : [...serviceIds, id]);

  const addAttachments = async () => {
    setFormError(null);
    try {
      const picked = await pickImages({ multiple: true, limit: 10 });
      setAttachments((prev) => [...prev, ...picked].slice(0, 10));
    } catch (e) {
      setFormError(e.message);
    }
  };

  const validate = () => {
    if (!deviceId) return "Choose the device that needs repair.";
    if (!delivery) return "Choose a delivery method.";
    if (serviceIds.length === 0 && !otherService) return "Choose a service, or \"Other\" if none fits.";
    if (needsAddress && !addressId) return "Pickup and on-site service need an address.";
    if (!issue.trim()) return "Describe the issue.";
    if (!DATE_RE.test(preferredDate.trim())) return "Choose a preferred date.";
    if (preferredDate.trim() < dateRange.min) return "Choose today or a later date.";
    if (preferredDate.trim() > dateRange.max) return `Choose a date within the next ${PREFERRED_DATE_MAX_DAYS} days.`;
    return null;
  };

  const submit = async () => {
    const problem = validate();
    if (problem) {
      setFormError(problem);
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const fd = new FormData();
      fd.append("shop_id", String(shopId));
      fd.append("device_id", String(deviceId));
      fd.append("delivery_method", delivery);
      fd.append("issue_description", issue.trim());
      fd.append("preferred_date", preferredDate.trim());
      if (notes.trim()) fd.append("notes", notes.trim());
      if (needsAddress) fd.append("pickup_address_id", String(addressId));

      // The server normalises a single value into an array, so repeated
      // appends are the right shape for both one and many services.
      serviceIds.forEach((sid) => fd.append("services", String(sid)));
      if (otherService) fd.append("other_service", "1");

      for (let i = 0; i < attachments.length; i += 1) {
        await appendImage(fd, "attachments", attachments[i], i);
      }

      await api.post("/service-requests", fd, multipartConfig());
      router.replace("/repairs");
    } catch (e) {
      setFormError(e.message || "Couldn't submit this request.");
    } finally {
      setSubmitting(false);
    }
  };

  const loading = devices.loading || addresses.loading || shopServices.loading || types.loading;

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center bg-gray-50">
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-gray-50"
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={{ padding: 16, maxWidth: 720, width: "100%", alignSelf: "center" }}
        keyboardShouldPersistTaps="handled"
      >
        <Stack.Screen options={{ title: "Request a repair" }} />
        <BackButton fallback={`/shop/${shopId}`} />
        <Text accessibilityRole="header" className="mb-5 text-2xl font-bold text-gray-900">Request a repair</Text>

        {fromAssistant ? (
          <View className="mb-4 flex-row items-start gap-2 rounded-xl bg-teal-50 p-3">
            <Ionicons name="sparkles-outline" size={16} color={COLORS.primary} />
            <Text className="flex-1 text-sm leading-5 text-teal-900">
              Some details were filled in from your chat with the assistant. Check everything before you submit.
            </Text>
          </View>
        ) : null}

        <Card
          title="Device"
          right={
            <Pressable onPress={() => router.push("/devices")} accessibilityRole="button">
              <Text className="text-xs font-semibold text-primary">Manage</Text>
            </Pressable>
          }
        >
          {(devices.data ?? []).length === 0 ? (
            <Text className="mb-3 text-sm text-gray-500">
              Add the device that needs repair. Only its brand and model are needed.
            </Text>
          ) : (
            (devices.data ?? []).map((d) =>
              d.device_type ? (
                <SelectRow
                  key={d.id}
                  selected={deviceId === d.id}
                  title={d.name}
                  subtitle={[typeLabel(d.device_type), [d.brand, d.model].filter(Boolean).join(" ")]
                    .filter(Boolean)
                    .join(" · ")}
                  onPress={() => setDeviceId(d.id)}
                />
              ) : (
                // Older devices need their type first; completed right here.
                <SelectRow
                  key={d.id}
                  selected={false}
                  title={d.name}
                  subtitle="Tap to add its type, then you can choose it"
                  onPress={() => setDeviceForm(d)}
                />
              )
            )
          )}
          <Pressable
            onPress={() => setDeviceForm("new")}
            accessibilityRole="button"
            className="min-h-12 flex-row items-center justify-center gap-2 rounded-lg border border-dashed border-gray-300 px-3 active:bg-gray-50"
          >
            <Ionicons name="add" size={20} color={COLORS.primary} />
            <Text className="text-sm font-semibold text-primary">
              {(devices.data ?? []).length ? "Add another device" : "Add a device"}
            </Text>
          </Pressable>
        </Card>

        <Card title="Services">
          {(shopServices.data ?? []).length === 0 ? null : (
            (shopServices.data ?? []).map((s) => {
              const on = serviceIds.includes(s.id);
              return (
                <Pressable
                  key={s.id}
                  onPress={() => toggleService(s.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  className={`mb-2 flex-row items-center rounded-lg border p-3 ${
                    on ? "border-primary bg-teal-50" : "border-gray-200 bg-white"
                  }`}
                >
                  <Ionicons
                    name={on ? "checkbox" : "square-outline"}
                    size={18}
                    color={on ? COLORS.primary : COLORS.textMuted}
                  />
                  <Text
                    className={`ml-3 flex-1 text-sm font-semibold ${
                      on ? "text-teal-800" : "text-gray-900"
                    }`}
                  >
                    {s.name}
                  </Text>
                  <Text className="text-sm font-bold text-price">
                    {PESO}
                    {s.base_price}
                  </Text>
                </Pressable>
              );
            })
          )}
          {/* No listed service fits: the shop quotes from the description. */}
          <Pressable
            onPress={() => setOtherService((on) => !on)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: otherService }}
            className={`flex-row items-center rounded-lg border p-3 ${
              otherService ? "border-primary bg-teal-50" : "border-gray-200 bg-white"
            }`}
          >
            <Ionicons
              name={otherService ? "checkbox" : "square-outline"}
              size={18}
              color={otherService ? COLORS.primary : COLORS.textMuted}
            />
            <View className="ml-3 flex-1">
              <Text className={`text-sm font-semibold ${otherService ? "text-teal-800" : "text-gray-900"}`}>
                Other
              </Text>
              <Text className="mt-0.5 text-xs text-gray-500">
                {"Not listed, or not sure what's wrong? Describe the problem below. The shop checks the device and quotes the price."}
              </Text>
            </View>
          </Pressable>
        </Card>

        <Card title="Delivery method">
          {allowedDelivery.length === 0 ? (
            <Text className="text-sm text-gray-500">
              This shop hasn&apos;t configured any delivery methods, so it can&apos;t take
              requests yet.
            </Text>
          ) : (
            allowedDelivery.map((d) => (
              <SelectRow
                key={d.key}
                selected={delivery === d.key}
                title={d.label}
                subtitle={d.hint}
                icon={d.icon}
                onPress={() => setDelivery(d.key)}
              />
            ))
          )}
        </Card>

        {needsAddress ? (
          <Card
            title="Address"
            right={
              <Pressable onPress={() => router.push("/addresses")} accessibilityRole="button">
                <Text className="text-xs font-semibold text-primary">Manage</Text>
              </Pressable>
            }
          >
            {serviceAddresses.length === 0 ? (
              <View>
                <Text className="mb-3 text-sm text-gray-500">
                  No saved address in Zamboanga City. PixelPatch only serves Zamboanga City.
                </Text>
                <Button
                  title="Add an address"
                  variant="outline"
                  onPress={() => router.push("/addresses")}
                />
              </View>
            ) : (
              serviceAddresses.map((a) => (
                <SelectRow
                  key={a.id}
                  selected={addressId === a.id}
                  title={a.label || "Address"}
                  subtitle={formatAddress(a)}
                  onPress={() => setAddressId(a.id)}
                />
              ))
            )}
          </Card>
        ) : null}

        <Card title="Details">
          <TextField
            label="What's wrong?" maxLength={LIMITS.issueDescription}
            value={issue}
            onChangeText={setIssue}
            placeholder="Describe the problem in your own words"
            multiline
          />
          <DateField
            label="Preferred date"
            value={preferredDate}
            onChange={setPreferredDate}
            minDate={dateRange.min}
            maxDate={dateRange.max}
            placeholder="Choose a date"
          />
          <Text className="-mt-2 mb-4 text-xs text-gray-500">
            {`Any day from today up to ${PREFERRED_DATE_MAX_DAYS} days ahead.`}
          </Text>
          <TextField
            label="Notes (optional)" maxLength={LIMITS.requestNotes}
            value={notes}
            onChangeText={setNotes}
            placeholder="Anything else the shop should know"
            multiline
          />
        </Card>

        <Card
          title="Photos (optional)"
          right={
            attachments.length ? (
              <Text className="text-xs text-gray-500">{attachments.length}/10</Text>
            ) : null
          }
        >
          {attachments.length ? (
            <View className="mb-3 flex-row flex-wrap gap-2">
              {attachments.map((a, i) => (
                <Pressable
                  key={`${a.uri}-${i}`}
                  onPress={() => setAttachments((prev) => prev.filter((_, j) => j !== i))}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove photo ${i + 1}`}
                >
                  <Image
                    source={{ uri: a.uri }}
                    className="h-20 w-20 rounded-lg bg-gray-100"
                    resizeMode="cover"
                  />
                </Pressable>
              ))}
            </View>
          ) : null}
          <Button title="Add photos" variant="outline" onPress={addAttachments} />
          {attachments.length ? (
            <Text className="mt-2 text-xs text-gray-500">Tap a photo to remove it.</Text>
          ) : null}
        </Card>

        {formError ? (
          <Text className="mb-3 text-center text-sm text-red-600">{formError}</Text>
        ) : null}

        <Button title="Submit request" loading={submitting} onPress={submit} />
        <View className="h-10" />
      </ScrollView>

      {deviceForm ? (
        <DeviceFormModal
          key={deviceForm === "new" ? "new" : deviceForm.id}
          visible
          device={deviceForm === "new" ? null : deviceForm}
          initialType={param(deviceTypeParam)}
          onClose={() => setDeviceForm(null)}
          onSaved={async ({ id }) => {
            setDeviceForm(null);
            await devices.refresh();
            // The device just added (or completed) is the one being repaired.
            if (id) setDeviceId(id);
          }}
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}
