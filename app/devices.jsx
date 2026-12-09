// app/devices.jsx
// The client's devices: GET /api/user/devices (includes request_count).
// Adding, editing and deleting happen in components/DeviceFormModal.jsx,
// which Request a repair uses too.
//
// Layout: a header with the Add button, then device cards in 1 column on
// phones, 2 on tablets and 3 on desktops.
import { useState } from "react";
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { Stack } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import BackButton from "../components/BackButton";
import Button from "../components/Button";
import DeviceFormModal, { deviceTitle, deviceUsedCount } from "../components/DeviceFormModal";
import { mediaUrl } from "../lib/api";
import { useFetch } from "../lib/useFetch";
import { useResponsive } from "../lib/useResponsive";
import { COLORS } from "../constants/theme";
import { DEVICE_TYPES, DEVICE_TYPE_KEYS, parseSpecs, typeIcon, typeLabel } from "../lib/deviceSpecs";

/** Up to three specifications for a card, e.g. "Intel Core i5", "16 GB RAM", "512 GB SSD". */
function specTags(device) {
  const type = DEVICE_TYPES[device.device_type];
  if (!type) return [];
  const specs = parseSpecs(device.specs);
  return type.fields
    .filter((field) => !field.column)
    .map((field) => {
      const value = String(specs[field.key] ?? "").trim();
      if (!value) return null;
      return field.key === "ram" ? `${value} RAM` : value;
    })
    .filter(Boolean)
    .slice(0, 3);
}

function DeviceThumb({ device, size = 64 }) {
  if (device.photo_url) {
    return (
      <Image
        source={{ uri: mediaUrl(device.photo_url) }}
        style={{ width: size, height: size }}
        className="rounded-xl bg-gray-100"
        resizeMode="cover"
        accessibilityIgnoresInvertColors
      />
    );
  }
  return (
    <View style={{ width: size, height: size }} className="items-center justify-center rounded-xl bg-primary-soft">
      <Ionicons name={typeIcon(device.device_type)} size={Math.round(size * 0.42)} color={COLORS.primary} />
    </View>
  );
}

function DeviceCard({ device, onPress }) {
  const used = deviceUsedCount(device);
  const tags = specTags(device);
  const needsType = !device.device_type;
  const subtitle = typeLabel(device.device_type);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Edit ${deviceTitle(device)}`}
      className={`h-full rounded-2xl border bg-white p-4 active:bg-gray-50 ${needsType ? "border-amber-300" : "border-gray-200"}`}
    >
      <View className="flex-row items-start gap-3">
        <DeviceThumb device={device} />
        <View className="flex-1" style={{ minWidth: 0 }}>
          <Text numberOfLines={1} className="text-base font-bold text-gray-900">
            {deviceTitle(device)}
          </Text>
          <Text numberOfLines={1} className="mt-0.5 text-sm text-gray-600">{subtitle}</Text>
          {device.serial_number ? (
            <Text numberOfLines={1} className="mt-0.5 text-xs text-gray-500">SN {device.serial_number}</Text>
          ) : null}
        </View>
        <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
      </View>

      {tags.length ? (
        <View className="mt-3 flex-row flex-wrap gap-1.5">
          {tags.map((tag) => (
            <View key={tag} className="rounded-md bg-gray-100 px-2 py-1">
              <Text className="text-xs font-medium text-gray-700">{tag}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {needsType || used ? (
        <View className="mt-3 flex-row items-center gap-1.5 border-t border-gray-100 pt-3">
          <Ionicons
            name={needsType ? "alert-circle-outline" : "construct-outline"}
            size={15}
            color={needsType ? COLORS.warning : COLORS.primary}
          />
          <Text className={`flex-1 text-xs font-medium ${needsType ? "text-amber-800" : "text-teal-800"}`}>
            {needsType
              ? "Add its type to use it in a repair request"
              : `Used in ${used} repair request${used === 1 ? "" : "s"}`}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function EmptyState({ onAdd }) {
  return (
    <View className="items-center rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-12">
      <View className="mb-4 flex-row gap-2">
        {DEVICE_TYPE_KEYS.map((key) => (
          <View key={key} className="h-12 w-12 items-center justify-center rounded-xl bg-primary-soft">
            <Ionicons name={DEVICE_TYPES[key].icon} size={22} color={COLORS.primary} />
          </View>
        ))}
      </View>
      <Text className="text-center text-lg font-bold text-gray-900">No devices yet</Text>
      <Text className="mt-1 max-w-sm text-center text-sm leading-5 text-gray-600">
        Add the phone, tablet, laptop or desktop you want repaired. Shops see its details when you send a repair request.
      </Text>
      <Button title="Add your first device" className="mt-5 self-stretch sm:self-center" onPress={onAdd} />
    </View>
  );
}

// ---------- Screen ----------

export default function Devices() {
  const { isMobile, isTablet, isDesktop, horizontalPadding } = useResponsive();
  const { data, error, loading, refreshing, refresh } = useFetch("/user/devices", (d) => d.devices ?? []);
  const devices = data ?? [];
  const columns = isDesktop ? 3 : isTablet ? 2 : 1;

  // null = closed, "new" = adding, otherwise the device being edited.
  const [editing, setEditing] = useState(null);
  const done = async () => {
    setEditing(null);
    await refresh();
  };

  return (
    <View className="flex-1 bg-gray-50">
      <Stack.Screen options={{ title: "My devices" }} />

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{
            paddingVertical: 16,
            paddingHorizontal: horizontalPadding,
            maxWidth: isDesktop ? 1200 : 960,
            width: "100%",
            alignSelf: "center",
          }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={COLORS.primary} />}
        >
          <BackButton fallback="/profile" />

          <View className={`mb-6 ${isMobile ? "gap-4" : "flex-row items-end justify-between gap-6"}`}>
            <View className="flex-1">
              <Text accessibilityRole="header" className="text-2xl font-bold text-gray-900">My devices</Text>
              <Text className="mt-1 text-sm leading-5 text-gray-600">
                Phones, tablets, laptops and desktops you can choose when you request a repair.
              </Text>
            </View>
            {devices.length ? (
              <View style={isMobile ? undefined : { minWidth: 180 }}>
                <Button title="Add device" onPress={() => setEditing("new")} />
              </View>
            ) : null}
          </View>

          {error ? (
            <View accessibilityRole="alert" className="items-center rounded-2xl border border-red-200 bg-red-50 p-6">
              <Text className="text-base font-semibold text-red-800">Couldn&apos;t load your devices</Text>
              <Text className="mt-1 text-center text-sm text-red-700">{error}</Text>
              <Button title="Try again" variant="outline" className="mt-4" loading={refreshing} onPress={refresh} />
            </View>
          ) : !devices.length ? (
            <EmptyState onAdd={() => setEditing("new")} />
          ) : (
            <View className="flex-row flex-wrap" style={{ marginHorizontal: -6 }}>
              {devices.map((device) => (
                <View key={device.id} style={{ width: `${100 / columns}%`, padding: 6 }}>
                  <DeviceCard device={device} onPress={() => setEditing(device)} />
                </View>
              ))}
            </View>
          )}
          <View className="h-8" />
        </ScrollView>
      )}

      {editing ? (
        <DeviceFormModal
          key={editing === "new" ? "new" : editing.id}
          visible
          device={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={done}
          onDeleted={done}
        />
      ) : null}
    </View>
  );
}
