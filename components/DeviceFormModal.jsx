// components/DeviceFormModal.jsx
// Add or edit a device, in a pop-up. Used by My devices (app/devices.jsx) and
// by Request a repair (app/request/[shopId].jsx), which selects the new
// device as soon as it's saved.
//
// Kept short on purpose (2026-12-03): the device type, then only what
// identifies it (brand and model; a desktop only its model). Every other
// specification, the serial number and a photo sit under "More details
// (optional)". There's no nickname: the server names a device after its
// brand and model. Field definitions: lib/deviceSpecs.js.
//
//   POST /api/user/devices      -> { id }
//   PUT  /api/user/devices/:id
//   DELETE /api/user/devices/:id (refused while a repair request uses it)
import { useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import Button from "./Button";
import TextField from "./TextField";
import Modal from "./Modal";
import api, { mediaUrl } from "../lib/api";
import { LIMITS } from "../lib/inputLimits";
import { appendImage, pickImages, multipartConfig } from "../lib/upload";
import { confirmAction } from "../lib/confirm";
import { useResponsive } from "../lib/useResponsive";
import { COLORS } from "../constants/theme";
import { DEVICE_TYPES, DEVICE_TYPE_KEYS, parseSpecs } from "../lib/deviceSpecs";

const EMPTY = { device_type: "", brand: "", model: "", serial_number: "", model_number: "", specs: {} };
const ID_KEYS = ["serial_number", "model_number"];

export const deviceUsedCount = (device) => Number(device?.request_count) || 0;
export const deviceTitle = (device) =>
  [device?.brand, device?.model].filter(Boolean).join(" ") || device?.name || "Device";

function formFor(device, initialType) {
  if (!device) return { ...EMPTY, device_type: DEVICE_TYPES[initialType] ? initialType : "" };
  return {
    device_type: device.device_type ?? "",
    brand: device.brand ?? "",
    model: device.model ?? "",
    serial_number: device.serial_number ?? "",
    model_number: device.model_number ?? "",
    specs: parseSpecs(device.specs),
  };
}

// Whether an existing device already has optional details filled in.
function hasExtraDetails(form) {
  const type = DEVICE_TYPES[form.device_type];
  if (!type) return false;
  return type.fields.some((field) => !field.required && String((field.column ? form[field.key] : form.specs[field.key]) ?? "").trim());
}

function OptionChips({ options, value, onChange, disabled }) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {options.map((option) => {
        const selected = value === option;
        return (
          <Pressable
            key={option}
            onPress={() => onChange(selected ? "" : option)}
            disabled={disabled}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled }}
            className={`min-h-11 justify-center rounded-full border px-4 ${
              selected ? "border-primary bg-primary" : "border-gray-300 bg-white active:bg-gray-50"
            }`}
          >
            <Text className={`text-sm ${selected ? "font-semibold text-white" : "text-gray-700"}`}>{option}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * `device`: the device to edit, or null to add one. `initialType`: a type to
 * start a new device with (PHONE, TABLET, LAPTOP or DESKTOP).
 * `onSaved({ id })` after adding or saving; `onDeleted()` after deleting.
 * Remount it (a `key`) for each device so the form starts fresh.
 */
export default function DeviceFormModal({ visible, device = null, initialType, onClose, onSaved, onDeleted }) {
  const { isMobile } = useResponsive();
  const isNew = !device;
  const [form, setForm] = useState(() => formFor(device, initialType));
  const [moreOpen, setMoreOpen] = useState(() => hasExtraDetails(formFor(device, initialType)));
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);

  const type = DEVICE_TYPES[form.device_type];
  const fieldValue = (field) => (field.column ? form[field.key] : form.specs[field.key]) ?? "";
  const setFieldValue = (field) => (value) =>
    setForm((f) => (field.column ? { ...f, [field.key]: value } : { ...f, specs: { ...f.specs, [field.key]: value } }));

  const close = () => {
    if (!busy) onClose?.();
  };

  const choosePhoto = async () => {
    setFormError(null);
    try {
      const [asset] = await pickImages();
      if (asset) setPhoto(asset);
    } catch (e) {
      setFormError(e.message);
    }
  };

  const submit = async () => {
    if (!type) {
      setFormError("Choose what kind of device this is.");
      return;
    }
    const missing = type.fields.find((field) => field.required && !String(fieldValue(field)).trim());
    if (missing) {
      setFormError(`Enter the ${missing.label.toLowerCase()}.`);
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      // Only this type's specifications are sent.
      const specs = Object.fromEntries(
        type.fields
          .filter((field) => !field.column)
          .map((field) => [field.key, String(form.specs[field.key] ?? "").trim()])
          .filter(([, value]) => value)
      );
      const fd = new FormData();
      ["device_type", "brand", "model", "serial_number", "model_number"].forEach((key) =>
        fd.append(key, String(form[key] ?? "").trim())
      );
      fd.append("specs", JSON.stringify(specs));
      if (photo) await appendImage(fd, "photo", photo);

      if (isNew) {
        const { data } = await api.post("/user/devices", fd, multipartConfig());
        onSaved?.({ id: data?.id ?? null });
      } else {
        await api.put(`/user/devices/${device.id}`, fd, multipartConfig());
        onSaved?.({ id: device.id });
      }
    } catch (e) {
      setFormError(e.message || "Couldn't save this device.");
    } finally {
      setBusy(false);
    }
  };

  const remove = () => {
    confirmAction(
      "Delete this device?",
      `"${deviceTitle(device)}" will be removed from your devices. This can't be undone.`,
      async () => {
        setBusy(true);
        setFormError(null);
        try {
          await api.delete(`/user/devices/${device.id}`);
          onDeleted?.();
        } catch (e) {
          setFormError(e.message || "Couldn't delete this device.");
        } finally {
          setBusy(false);
        }
      },
      { confirmLabel: "Delete device", destructive: true }
    );
  };

  const existingPhoto = !isNew && device?.photo_url ? mediaUrl(device.photo_url) : null;
  const previewUri = photo?.uri ?? existingPhoto;
  const canDelete = !isNew && !deviceUsedCount(device) && onDeleted;

  const renderField = (field) => {
    const label = `${field.label}${field.required ? "" : " (optional)"}`;
    // Chips take the full row; text inputs sit two to a row on wider screens.
    const style = isMobile ? undefined : { width: field.options ? "100%" : "50%", paddingHorizontal: 6 };
    return (
      <View key={field.key} style={style}>
        {field.options ? (
          <View className="mb-4">
            <Text className="mb-1.5 text-sm font-medium text-gray-700">{label}</Text>
            <OptionChips options={field.options} value={fieldValue(field)} onChange={setFieldValue(field)} disabled={busy} />
          </View>
        ) : (
          <TextField
            label={label}
            value={fieldValue(field)}
            onChangeText={setFieldValue(field)}
            placeholder={field.placeholder}
            autoCapitalize={field.caps ? "characters" : "sentences"}
            editable={!busy}
            maxLength={LIMITS.deviceField}
          />
        )}
      </View>
    );
  };
  const fieldRow = (fields) => (
    <View className={isMobile ? "" : "flex-row flex-wrap"} style={isMobile ? undefined : { marginHorizontal: -6 }}>
      {fields.map(renderField)}
    </View>
  );

  const requiredFields = type ? type.fields.filter((f) => f.required) : [];
  const specFields = type ? type.fields.filter((f) => !f.required && !ID_KEYS.includes(f.key)) : [];
  const idFields = type ? type.fields.filter((f) => !f.required && ID_KEYS.includes(f.key)) : [];

  return (
    <Modal
      visible={visible}
      onClose={close}
      title={isNew ? "Add a device" : "Edit device"}
      footer={
        <View className={isMobile ? "gap-2" : "flex-row-reverse items-center gap-3"}>
          <View style={isMobile ? undefined : { minWidth: 180 }}>
            <Button title={isNew ? "Add device" : "Save changes"} loading={busy} onPress={submit} />
          </View>
          {canDelete ? (
            <Pressable
              onPress={remove}
              disabled={busy}
              accessibilityRole="button"
              className={`min-h-11 flex-row items-center justify-center gap-1.5 rounded-lg px-3 active:bg-red-50 ${busy ? "opacity-50" : ""} ${isMobile ? "" : "mr-auto"}`}
            >
              <Ionicons name="trash-outline" size={18} color={COLORS.danger} />
              <Text className="text-sm font-semibold text-red-700">Delete device</Text>
            </Pressable>
          ) : null}
        </View>
      }
    >
      {formError ? (
        <View accessibilityRole="alert" className="mb-4 flex-row items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3">
          <Ionicons name="alert-circle" size={18} color={COLORS.danger} />
          <Text className="flex-1 text-sm text-red-700">{formError}</Text>
        </View>
      ) : null}

      {!isNew && deviceUsedCount(device) ? (
        <View className="mb-4 flex-row items-start gap-2 rounded-lg bg-teal-50 p-3">
          <Ionicons name="information-circle-outline" size={18} color={COLORS.primary} />
          <Text className="flex-1 text-sm leading-5 text-teal-900">
            This device is part of a repair request, so it can&apos;t be deleted. You can still update its details.
          </Text>
        </View>
      ) : null}

      <Text className="mb-2 text-sm font-medium text-gray-700">What kind of device is it?</Text>
      <View className="mb-5 flex-row gap-2">
        {DEVICE_TYPE_KEYS.map((key) => {
          const selected = form.device_type === key;
          return (
            <Pressable
              key={key}
              onPress={() => setForm((f) => ({ ...f, device_type: key }))}
              disabled={busy}
              accessibilityRole="radio"
              accessibilityState={{ selected, disabled: busy }}
              accessibilityLabel={DEVICE_TYPES[key].label}
              className={`min-h-16 flex-1 items-center justify-center rounded-xl border-2 px-2 py-3 ${
                selected ? "border-primary bg-teal-50" : "border-gray-200 bg-white active:bg-gray-50"
              }`}
            >
              <Ionicons name={DEVICE_TYPES[key].icon} size={24} color={selected ? COLORS.primary : COLORS.textMuted} />
              <Text className={`mt-1 text-center text-sm font-semibold ${selected ? "text-teal-900" : "text-gray-700"}`}>
                {DEVICE_TYPES[key].label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {type ? (
        <>
          {fieldRow(requiredFields)}

          <Pressable
            onPress={() => setMoreOpen((open) => !open)}
            accessibilityRole="button"
            accessibilityState={{ expanded: moreOpen }}
            className="mb-2 min-h-12 flex-row items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-4 active:bg-gray-100"
          >
            <Ionicons name="options-outline" size={18} color={COLORS.textMuted} />
            <View className="flex-1">
              <Text className="text-sm font-semibold text-gray-900">More details (optional)</Text>
              {!moreOpen ? (
                <Text numberOfLines={1} className="text-xs text-gray-500">
                  {[...specFields, ...idFields].map((f) => f.label).join(", ")}, photo
                </Text>
              ) : null}
            </View>
            <Ionicons name={moreOpen ? "chevron-up" : "chevron-down"} size={18} color={COLORS.textMuted} />
          </Pressable>

          {moreOpen ? (
            <View className="mt-2">
              <Text className="mb-3 text-sm leading-5 text-gray-500">
                Only if you know them. The shop can look most of this up from the model.
              </Text>
              {fieldRow(specFields)}
              {fieldRow(idFields)}

              <Text className="mb-1.5 text-sm font-medium text-gray-700">Photo (optional)</Text>
              <View className="mb-2 flex-row items-center gap-4">
                <Pressable
                  onPress={choosePhoto}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={previewUri ? "Change photo" : "Choose a photo"}
                  className={`h-20 w-20 items-center justify-center overflow-hidden rounded-xl ${
                    previewUri ? "bg-gray-100" : "border-2 border-dashed border-gray-300 bg-gray-50 active:bg-gray-100"
                  }`}
                >
                  {previewUri ? (
                    <Image source={{ uri: previewUri }} className="h-full w-full" resizeMode="cover" accessibilityIgnoresInvertColors />
                  ) : (
                    <Ionicons name="camera-outline" size={24} color={COLORS.textMuted} />
                  )}
                </Pressable>
                <View className="flex-1 gap-1">
                  <Pressable onPress={choosePhoto} disabled={busy} accessibilityRole="button" className="min-h-11 justify-center self-start">
                    <Text className="text-sm font-semibold text-primary">{previewUri ? "Change photo" : "Choose a photo"}</Text>
                  </Pressable>
                  {photo ? (
                    <Pressable onPress={() => setPhoto(null)} disabled={busy} accessibilityRole="button" className="min-h-11 justify-center self-start">
                      <Text className="text-sm font-semibold text-gray-600">{existingPhoto ? "Keep the old photo" : "Remove"}</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            </View>
          ) : null}
        </>
      ) : (
        <Text className="text-sm leading-5 text-gray-500">PixelPatch repairs phones, tablets, laptops and desktop computers.</Text>
      )}
    </Modal>
  );
}
