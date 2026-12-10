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
// Since 2026-12-10 (QA) it guides people so they never have to search the
// web: the brand is picked from a list for the device type ("Other" to type
// one; a desktop can be custom-built), the model gets suggestions for that
// brand, the operating system follows the brand (an Apple phone is iOS, and
// nothing else can be picked), every field says where to find it on the
// device, and text fields only take device text. Rules: lib/deviceCatalog.js.
// Tapping the photo shows it full size; only "Change photo" replaces it.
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
import PhotoViewer from "./PhotoViewer";
import api, { mediaUrl } from "../lib/api";
import { LIMITS } from "../lib/inputLimits";
import { appendImage, pickImages, multipartConfig } from "../lib/upload";
import { confirmAction } from "../lib/confirm";
import { useResponsive } from "../lib/useResponsive";
import { COLORS } from "../constants/theme";
import { DEVICE_TYPES, DEVICE_TYPE_KEYS, parseSpecs } from "../lib/deviceSpecs";
import {
  BRANDS,
  DEVICE_TEXT_MESSAGE,
  DEVICE_TEXT_RE,
  ID_TEXT_MESSAGE,
  ID_TEXT_RE,
  OTHER_BRAND,
  canonicalBrand,
  fieldTip,
  hiddenFields,
  isSuggestedModel,
  modelExample,
  modelNumberExample,
  modelSuggestions,
  osOptions,
} from "../lib/deviceCatalog";

const EMPTY = { device_type: "", brand: "", model: "", serial_number: "", model_number: "", specs: {} };
const ID_KEYS = ["serial_number", "model_number"];
// A desktop built from parts has no brand.
const CUSTOM_BUILD = "CUSTOM";

export const deviceUsedCount = (device) => Number(device?.request_count) || 0;
export const deviceTitle = (device) =>
  [device?.brand, device?.model].filter(Boolean).join(" ") || device?.name || "Device";

// The operating system has to match the brand: one choice is filled in, a
// choice the brand doesn't use is cleared.
function withMatchingOs(form) {
  if (!DEVICE_TYPES[form.device_type]) return form;
  const options = osOptions(form.device_type, form.brand);
  const os = form.specs.os ?? "";
  const next = options.length === 1 ? options[0] : options.includes(os) ? os : "";
  return next === os ? form : { ...form, specs: { ...form.specs, os: next } };
}

function formFor(device, initialType) {
  if (!device) return { ...EMPTY, device_type: DEVICE_TYPES[initialType] ? initialType : "" };
  const type = device.device_type ?? "";
  return withMatchingOs({
    device_type: type,
    brand: canonicalBrand(type, device.brand) ?? device.brand ?? "",
    model: device.model ?? "",
    serial_number: device.serial_number ?? "",
    model_number: device.model_number ?? "",
    specs: parseSpecs(device.specs),
  });
}

// Which brand button is on: a listed brand, Other (typed), custom-built, or none.
function brandChoiceFor(device) {
  if (!device) return "";
  const type = device.device_type;
  const listed = canonicalBrand(type, device.brand);
  if (listed) return listed;
  if (String(device.brand ?? "").trim()) return OTHER_BRAND;
  return type === "DESKTOP" ? CUSTOM_BUILD : "";
}

// Whether an existing device already has optional details filled in.
function hasExtraDetails(form) {
  const type = DEVICE_TYPES[form.device_type];
  if (!type) return false;
  return type.fields.some(
    (field) => !field.required && field.key !== "os" && String((field.column ? form[field.key] : form.specs[field.key]) ?? "").trim()
  );
}

function OptionChips({ options, value, onChange, disabled, allowClear = true }) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {options.map((option) => {
        const key = typeof option === "string" ? option : option.value;
        const label = typeof option === "string" ? option : option.label;
        const selected = value === key;
        return (
          <Pressable
            key={key}
            onPress={() => onChange(selected && allowClear ? "" : key)}
            disabled={disabled}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled }}
            className={`min-h-11 justify-center rounded-full border px-4 ${
              selected ? "border-primary bg-primary" : "border-gray-300 bg-white active:bg-gray-50"
            }`}
          >
            <Text className={`text-sm ${selected ? "font-semibold text-white" : "text-gray-700"}`}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// "Where to find it" under a field.
function Tip({ text }) {
  if (!text) return null;
  return (
    <View className="-mt-2 mb-4 flex-row items-start gap-1.5">
      <Ionicons name="information-circle-outline" size={15} color={COLORS.textMuted} style={{ marginTop: 2 }} />
      <Text className="flex-1 text-xs leading-5 text-gray-600">{text}</Text>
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
  const [brandChoice, setBrandChoice] = useState(() => brandChoiceFor(device));
  // Open when the device already has optional details or a photo to show.
  const [moreOpen, setMoreOpen] = useState(() => hasExtraDetails(formFor(device, initialType)) || Boolean(device?.photo_url));
  const [photo, setPhoto] = useState(null);
  const [viewing, setViewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});

  const typeKey = form.device_type;
  const type = DEVICE_TYPES[typeKey];
  const hidden = type ? hiddenFields(typeKey, form.brand) : [];
  const brandPicked = brandChoice !== "" && (brandChoice !== OTHER_BRAND || form.brand.trim() !== "");
  const fieldValue = (field) => (field.column ? form[field.key] : form.specs[field.key]) ?? "";

  const clearFieldError = (key) => setFieldErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));
  const setFieldValue = (field) => (value) => {
    clearFieldError(field.key);
    setForm((f) => {
      const next = field.column ? { ...f, [field.key]: value } : { ...f, specs: { ...f.specs, [field.key]: value } };
      return field.key === "brand" ? withMatchingOs(next) : next;
    });
  };

  const chooseType = (key) => {
    setFieldErrors({});
    // A brand this kind of device doesn't come in is cleared, with a model
    // picked from that brand's suggestions.
    // A typed brand that this kind of device lists ("Apple" on an older
    // device without a type) becomes that brand's button.
    const listed = canonicalBrand(key, form.brand);
    if (listed && brandChoice !== CUSTOM_BUILD) {
      setBrandChoice(listed);
      setForm(withMatchingOs({ ...form, device_type: key, brand: listed }));
      return;
    }
    const keepBrand =
      (brandChoice === OTHER_BRAND && form.brand.trim() !== "") ||
      (brandChoice === CUSTOM_BUILD && key === "DESKTOP");
    if (keepBrand) {
      setForm(withMatchingOs({ ...form, device_type: key }));
      return;
    }
    setBrandChoice("");
    const model = isSuggestedModel(form.device_type, form.brand, form.model) || form.model === "Custom build" ? "" : form.model;
    setForm(withMatchingOs({ ...form, device_type: key, brand: "", model }));
  };

  const chooseBrand = (choice) => {
    clearFieldError("brand");
    let brand = choice;
    if (choice === CUSTOM_BUILD) brand = "";
    // "Other brand" starts empty, unless a typed brand is already there.
    if (choice === OTHER_BRAND) brand = brandChoice === OTHER_BRAND ? form.brand : "";
    // A model suggested for the previous brand doesn't fit the new one.
    let model = brand !== form.brand && isSuggestedModel(form.device_type, form.brand, form.model) ? "" : form.model;
    if (choice === CUSTOM_BUILD && !model.trim()) model = "Custom build";
    if (choice !== CUSTOM_BUILD && model === "Custom build") model = "";
    setBrandChoice(choice);
    setForm(withMatchingOs({ ...form, brand, model }));
  };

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

  // Field problems before saving: { key: message }.
  const problems = () => {
    const errors = {};
    if (!type) return errors;
    if (typeKey !== "DESKTOP" || brandChoice === OTHER_BRAND) {
      if (brandChoice === "") errors.brand = "Choose the brand.";
      else if (brandChoice === OTHER_BRAND && !form.brand.trim()) errors.brand = "Type the brand.";
    }
    for (const field of type.fields) {
      if (field.key === "brand" || hidden.includes(field.key) || field.options) continue;
      const value = String(fieldValue(field)).trim();
      const isId = ID_KEYS.includes(field.key);
      if (field.required && !value) errors[field.key] = `Enter the ${field.label.toLowerCase()}.`;
      else if (value && isId && !ID_TEXT_RE.test(value)) errors[field.key] = ID_TEXT_MESSAGE;
      else if (value && !isId && !DEVICE_TEXT_RE.test(value)) errors[field.key] = DEVICE_TEXT_MESSAGE;
    }
    if (!errors.brand && form.brand.trim() && !DEVICE_TEXT_RE.test(form.brand.trim())) errors.brand = DEVICE_TEXT_MESSAGE;
    return errors;
  };

  const submit = async () => {
    if (!type) {
      setFormError("Choose what kind of device this is.");
      return;
    }
    const errors = problems();
    setFieldErrors(errors);
    const first = Object.keys(errors)[0];
    if (first) {
      // Problems in the optional details stay visible.
      if (!["brand", "model"].includes(first)) setMoreOpen(true);
      setFormError("Check the highlighted fields.");
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      // Only this type's specifications are sent, minus what this brand doesn't show.
      const specs = Object.fromEntries(
        type.fields
          .filter((field) => !field.column && !hidden.includes(field.key))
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

  // ---- Fields ----------------------------------------------------------------

  const renderOs = (field) => {
    const label = `${field.label} (optional)`;
    const options = osOptions(typeKey, form.brand);
    let body;
    if (!brandPicked && brandChoice !== CUSTOM_BUILD) {
      body = <Text className="text-sm text-gray-500">Choose the brand first.</Text>;
    } else if (options.length === 1) {
      // One possibility: filled in from the brand, nothing to pick.
      body = (
        <View className="min-h-11 flex-row items-center gap-2 self-start rounded-full border border-gray-200 bg-gray-50 px-4">
          <Ionicons name="lock-closed-outline" size={14} color={COLORS.textMuted} />
          <Text className="text-sm font-semibold text-gray-800">{options[0]}</Text>
          <Text className="text-sm text-gray-500">· set by the brand</Text>
        </View>
      );
    } else {
      body = <OptionChips options={options} value={fieldValue(field)} onChange={setFieldValue(field)} disabled={busy} />;
    }
    return (
      <View key={field.key} className="mb-4" style={isMobile ? undefined : { width: "100%", paddingHorizontal: 6 }}>
        <Text className="mb-1.5 text-sm font-medium text-gray-700">{label}</Text>
        {body}
      </View>
    );
  };

  const renderField = (field) => {
    if (field.key === "os") return renderOs(field);
    const label = `${field.label}${field.required ? "" : " (optional)"}`;
    // Chips take the full row; text inputs sit two to a row on wider screens.
    const style = isMobile ? undefined : { width: field.options ? "100%" : "50%", paddingHorizontal: 6 };
    const tip = fieldTip(typeKey, form.brand, field.key);
    const placeholder = field.key === "model_number" ? modelNumberExample(typeKey, form.brand) || undefined : field.placeholder;
    return (
      <View key={field.key} style={style}>
        {field.options ? (
          <View className="mb-4">
            <Text className="mb-1.5 text-sm font-medium text-gray-700">{label}</Text>
            <OptionChips options={field.options} value={fieldValue(field)} onChange={setFieldValue(field)} disabled={busy} />
            {tip ? <View className="mt-3"><Tip text={tip} /></View> : null}
          </View>
        ) : (
          <>
            <TextField
              label={label}
              value={fieldValue(field)}
              onChangeText={setFieldValue(field)}
              placeholder={placeholder}
              autoCapitalize={field.caps ? "characters" : "sentences"}
              editable={!busy}
              maxLength={LIMITS.deviceField}
              error={fieldErrors[field.key]}
            />
            <Tip text={tip} />
          </>
        )}
      </View>
    );
  };

  const fieldRow = (fields) => (
    <View className={isMobile ? "" : "flex-row flex-wrap"} style={isMobile ? undefined : { marginHorizontal: -6 }}>
      {fields.map(renderField)}
    </View>
  );

  // Brand: a button per brand this kind of device comes in, plus Other.
  const brandOptions = type
    ? [
        ...BRANDS[typeKey].map((name) => ({ value: name, label: name })),
        { value: OTHER_BRAND, label: "Other brand" },
        ...(typeKey === "DESKTOP" ? [{ value: CUSTOM_BUILD, label: "Custom-built (no brand)" }] : []),
      ]
    : [];
  const brandSection = type ? (
    <View className="mb-4">
      <Text className="mb-1.5 text-sm font-medium text-gray-700">Brand</Text>
      <OptionChips options={brandOptions} value={brandChoice} onChange={(value) => chooseBrand(value)} disabled={busy} allowClear={false} />
      {brandChoice === OTHER_BRAND ? (
        <View className="mt-3">
          <TextField
            label="Brand name"
            value={form.brand}
            onChangeText={(value) => setFieldValue({ key: "brand", column: true })(value)}
            placeholder={typeKey === "PHONE" ? "e.g. Cherry Mobile" : "e.g. Chuwi"}
            maxLength={LIMITS.deviceField}
            editable={!busy}
            autoFocus={!canonicalBrand(typeKey, form.brand) && !form.brand}
            error={fieldErrors.brand}
          />
        </View>
      ) : fieldErrors.brand ? (
        <Text className="mt-1 text-sm text-red-600">{fieldErrors.brand}</Text>
      ) : null}
    </View>
  ) : null;

  // Model: typed, with suggestions for the chosen brand.
  const modelField = type?.fields.find((f) => f.key === "model");
  const suggestions = type && brandPicked ? modelSuggestions(typeKey, form.brand, form.model) : [];
  const modelSection = modelField ? (
    <View>
      <TextField
        label={modelField.label}
        value={form.model}
        onChangeText={setFieldValue(modelField)}
        placeholder={modelExample(typeKey, form.brand) || modelField.placeholder}
        editable={!busy}
        maxLength={LIMITS.deviceField}
        error={fieldErrors.model}
      />
      {/* Always visible (not only while typing), so a tap on a suggestion
          isn't lost when the field loses focus. */}
      {suggestions.length ? (
        <View className="-mt-2 mb-3">
          <Text className="mb-1.5 text-xs text-gray-600">{form.model.trim() ? "Did you mean" : `Popular ${canonicalBrand(typeKey, form.brand)} models`}</Text>
          <View className="flex-row flex-wrap gap-2">
            {suggestions.map((model) => (
              <Pressable
                key={model}
                onPress={() => setFieldValue(modelField)(model)}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={`Use ${model}`}
                className="min-h-11 justify-center rounded-full border border-teal-200 bg-teal-50 px-3.5 active:bg-teal-100"
              >
                <Text className="text-sm font-medium text-teal-900">{model}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
      <Tip text={fieldTip(typeKey, form.brand, "model")} />
    </View>
  ) : null;

  const specFields = type ? type.fields.filter((f) => !f.required && f.key !== "brand" && !ID_KEYS.includes(f.key) && !hidden.includes(f.key)) : [];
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
              onPress={() => chooseType(key)}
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
          {brandSection}
          {modelSection}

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
                Only if you know them. Each one says where to find it on your device.
              </Text>
              {fieldRow(specFields)}
              {fieldRow(idFields)}

              <Text className="mb-1.5 text-sm font-medium text-gray-700">Photo (optional)</Text>
              <View className="mb-2 flex-row items-center gap-4">
                {/* With a photo, tapping it shows it full size; only the
                    "Change photo" text replaces it. */}
                <Pressable
                  onPress={previewUri ? () => setViewing(true) : choosePhoto}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={previewUri ? "View photo" : "Choose a photo"}
                  className={`h-20 w-20 items-center justify-center overflow-hidden rounded-xl ${
                    previewUri ? "bg-gray-100 active:opacity-80" : "border-2 border-dashed border-gray-300 bg-gray-50 active:bg-gray-100"
                  }`}
                >
                  {previewUri ? (
                    <>
                      <Image source={{ uri: previewUri }} className="h-full w-full" resizeMode="cover" accessibilityIgnoresInvertColors />
                      <View className="absolute bottom-1 right-1 h-6 w-6 items-center justify-center rounded-full bg-black/60">
                        <Ionicons name="expand-outline" size={13} color="#FFFFFF" />
                      </View>
                    </>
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

      <PhotoViewer uri={previewUri} visible={viewing} onClose={() => setViewing(false)} title={deviceTitle({ brand: form.brand, model: form.model }) || "Device photo"} />
    </Modal>
  );
}
