// app/become-partner.jsx
// Shop registration (AGENTS.md, "Becoming a business"). Five steps; the server
// re-checks everything when the form is submitted (POST /api/business-register,
// multipart).
//
//   POST /api/business-register/email-code   { email }        sends a 6-digit code
//   POST /api/business-register/email-verify { email, code }  -> { token }
//   POST /api/business-register/check-phone  { phone }        is the number free?
//
// Every problem is shown on its own input (red outline and message). Server
// errors carry `field`, mapped to the step and input by FIELD_STEP.
import { useEffect, useRef, useState } from "react";
import { LIMITS } from "../lib/inputLimits";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { Stack, useRouter } from "expo-router";
import BackButton from "../components/BackButton";
import { Ionicons } from "@expo/vector-icons";

import Button from "../components/Button";
import TextField from "../components/TextField";
import TimeSelect from "../components/TimeSelect";
import BarangayPicker from "../components/BarangayPicker";
import ConsentCheckbox from "../components/ConsentCheckbox";
import PaymentTermsFields from "../components/PaymentTermsFields";
import PolicyModal from "../components/PolicyModal";
import api from "../lib/api";
import { useFetch } from "../lib/useFetch";
import { useAuth } from "../lib/auth";
import { useResponsive } from "../lib/useResponsive";
import { appendFile, multipartConfig, pickDocument } from "../lib/upload";
import { shopTermsLabel, shopTermsProblem } from "../lib/paymentTerms";
import { CUSTOM_CATEGORY_MAX, OFFERED_CATEGORIES, categoryLabel } from "../lib/serviceCategories";
import { BANKS, ENABLED_PAYOUT_METHODS, PAYOUT_LABELS } from "../lib/payoutMethods";
import { BUSINESS_PRIVACY, BUSINESS_TERMS } from "../lib/policies/business";
import { COLORS } from "../constants/theme";
import { clockLabel, openDaysLabel } from "../lib/openDays";
import {
  PHONE_MAX_LENGTH,
  PHONE_MESSAGE,
  PHONE_PLACEHOLDER,
  cleanPhoneInput,
  normalizePhone,
  phoneProblem,
} from "../lib/phone";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STEPS = ["Business", "Location", "Services", "Payout", "Documents"];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const TIME_UNITS = ["HOURS", "DAYS", "WEEKS"];
const WHOLE = /^\d{1,3}$/;
const TIN_RE = /^\d{9}(\d{3}|\d{5})?$/;
const tinDigits = (value) => String(value ?? "").replace(/[\s-]/g, "");
const normEmail = (value) => String(value ?? "").trim().toLowerCase();

const DELIVERY_OPTIONS = [
  { key: "dropoff", label: "Drop-off", hint: "Customers bring the device to your shop", icon: "storefront-outline" },
  { key: "pickup", label: "Pickup", hint: "You collect the device from the customer", icon: "car-outline" },
  { key: "onsite", label: "On-site", hint: "You repair at the customer's place", icon: "home-outline" },
];

// Keep in sync with DOCUMENT_TYPES in server/utils/shopDocuments.js.
const DOCUMENTS = [
  {
    key: "BUSINESS_PERMIT",
    label: "Business permit (Mayor's permit)",
    hint: "Issued by Zamboanga City Hall.",
    required: true,
  },
  { key: "DTI_SEC_REGISTRATION", label: "DTI or SEC registration", hint: "Helps us review your shop faster." },
  { key: "BIR_REGISTRATION", label: "BIR certificate of registration (Form 2303)", hint: "Helps us review your shop faster." },
];

const EMPTY_SERVICE = {
  category: "",
  custom_category: "",
  repair_service: "",
  description: "",
  price: "",
  time_from: "",
  time_to: "",
  time_unit: "DAYS",
};

// Which step each server field belongs to.
function fieldStep(field) {
  if (!field) return null;
  if (["business_name", "business_email", "email_code", "business_phone", "description"].includes(field)) return 0;
  if (["street", "barangay", "postal_code", "days", "open_time", "close_time"].includes(field)) return 1;
  if (field === "delivery" || field === "services" || field.startsWith("service.")) return 2;
  if (["payment_method", "bank_name", "account_name", "account_number", "tin", "deposit_percent"].includes(field)) return 3;
  if (field === "terms" || field.startsWith("documents")) return 4;
  return null;
}

const optional = (label) => `${label} (optional)`;

function Chip({ label, selected, onPress, invalid }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      className={`mb-2 mr-2 min-h-11 justify-center rounded-full border px-3.5 py-2 ${
        selected ? "border-primary bg-primary" : invalid ? "border-red-500 bg-white" : "border-gray-300 bg-white"
      }`}
    >
      <Text className={`text-xs font-semibold ${selected ? "text-white" : "text-gray-700"}`}>{label}</Text>
    </Pressable>
  );
}

// What each step is for, shown in the step list.
// The line under each step's title.
const STEP_INTROS = [
  "First, confirm your shop's email. Then tell us your business name and phone.",
  "Your shop must be in Zamboanga City. Clients see your opening hours.",
  "The repairs you offer. An admin approves each service before clients see it.",
  "Where PixelPatch sends your money, and how clients pay you by default.",
  "Upload proof of your business, check your details, then submit.",
];

const STEP_HINTS = [
  "Name, email and phone",
  "Address and opening hours",
  "What you repair",
  "Payout and payment terms",
  "Documents and review",
];

// Why join, for the page before the form. Only what PixelPatch actually does
// (AGENTS.md "Payment terms", "Business rules"): keep it in step with them.
const BENEFITS = [
  { icon: "cash-outline", title: "No commission on repairs", text: "What clients pay for a repair is yours. PixelPatch doesn't take a cut." },
  { icon: "shield-checkmark-outline", title: "A Verified badge", text: "Every shop is checked by a PixelPatch admin, so clients know you're a real business." },
  { icon: "sparkles-outline", title: "Clients sent your way", text: "The PixelPatch assistant recommends verified shops that offer the repair a client needs." },
  { icon: "card-outline", title: "Payments handled", text: "Clients pay online through PixelPatch, and you can choose to accept cash for the balance." },
  { icon: "people-outline", title: "Room for your team", text: "Add technicians to your shop and hand them repairs and client chats." },
];

const NEEDS = [
  { text: "A shop in Zamboanga City", required: true },
  { text: "Your business (Mayor's) permit, as a photo or PDF", required: true },
  { text: "A business email you can open (we send it a code)", required: true },
  { text: "A GCash account for payouts and your business TIN", required: true },
  { text: "DTI or SEC registration and BIR Form 2303, if you have them", required: false },
];

// Card for one part of a step.
function Card({ title, hint, children, invalid }) {
  return (
    <View className={`mb-4 rounded-2xl border bg-white p-4 sm:p-5 ${invalid ? "border-red-500" : "border-gray-200"}`}>
      {title ? <Text className="text-base font-bold text-gray-900">{title}</Text> : null}
      {hint ? <Text className="mt-0.5 text-sm leading-5 text-gray-500">{hint}</Text> : null}
      <View className={title || hint ? "mt-4" : ""}>{children}</View>
    </View>
  );
}

function StepDot({ index, current }) {
  const done = index < current;
  const active = index === current;
  return (
    <View className={`h-8 w-8 items-center justify-center rounded-full ${done || active ? "bg-primary" : "border border-gray-300 bg-white"}`}>
      {done ? (
        <Ionicons name="checkmark" size={16} color="#fff" />
      ) : (
        <Text className={`text-sm font-bold ${active ? "text-white" : "text-gray-500"}`}>{index + 1}</Text>
      )}
    </View>
  );
}

// Desktop: the steps down the left side. Finished steps can be reopened.
function StepRail({ step, onOpen, disabled }) {
  return (
    <View accessibilityRole="list" className="rounded-2xl border border-gray-200 bg-white p-3">
      {STEPS.map((label, i) => {
        const canOpen = i < step && !disabled;
        const active = i === step;
        return (
          <Pressable
            key={label}
            onPress={() => canOpen && onOpen(i)}
            disabled={!canOpen}
            accessibilityRole="button"
            accessibilityState={{ selected: active, disabled: !canOpen }}
            accessibilityLabel={`Step ${i + 1}, ${label}${i < step ? ", done" : active ? ", current" : ""}`}
            className={`flex-row items-center gap-3 rounded-xl px-3 py-3 ${active ? "bg-teal-50" : canOpen ? "active:bg-gray-50" : ""}`}
          >
            <StepDot index={i} current={step} />
            <View className="flex-1">
              <Text className={`text-sm font-semibold ${active ? "text-teal-900" : i < step ? "text-gray-900" : "text-gray-500"}`}>{label}</Text>
              <Text className="text-xs text-gray-500">{STEP_HINTS[i]}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

// Phones and tablets: "Step 2 of 5" with a bar of segments.
function StepProgress({ step }) {
  return (
    <View className="mb-5">
      <View className="mb-2 flex-row items-baseline justify-between">
        <Text className="text-sm font-semibold text-teal-900">{`Step ${step + 1} of ${STEPS.length}`}</Text>
        <Text className="text-xs text-gray-500">{step < STEPS.length - 1 ? `Next: ${STEPS[step + 1]}` : "Last step"}</Text>
      </View>
      <View className="flex-row gap-1.5" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {STEPS.map((label, i) => (
          <View key={label} className={`h-1.5 flex-1 rounded-full ${i <= step ? "bg-primary" : "bg-gray-200"}`} />
        ))}
      </View>
    </View>
  );
}

// One line of the review: what was entered, and a link back to that step.
function ReviewRow({ label, value, onEdit, last }) {
  return (
    <View className={`flex-row items-start gap-3 py-3 ${last ? "" : "border-b border-gray-100"}`}>
      <View className="flex-1">
        <Text className="text-xs font-medium text-gray-500">{label}</Text>
        <Text className="mt-0.5 text-sm leading-5 text-gray-900">{value || "Not given"}</Text>
      </View>
      {onEdit ? (
        <Pressable onPress={onEdit} accessibilityRole="button" accessibilityLabel={`Edit ${label}`} hitSlop={6} className="min-h-11 justify-center px-1">
          <Text className="text-sm font-semibold text-primary">Edit</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// The page before the form: why join, what to have ready, what happens next.
function PartnerIntro({ onStart, isMobile, isDesktop }) {
  return (
    <View>
      <View className="mb-6 overflow-hidden rounded-3xl bg-teal-900 p-6 sm:p-8">
        <View className="mb-4 h-12 w-12 items-center justify-center rounded-2xl bg-teal-700">
          <Ionicons name="storefront" size={24} color="#fff" />
        </View>
        <Text accessibilityRole="header" className={`font-extrabold text-white ${isMobile ? "text-3xl" : "text-4xl"}`}>
          List your repair shop on PixelPatch
        </Text>
        <Text className="mt-3 max-w-xl text-base leading-6 text-teal-100">
          People in Zamboanga City use PixelPatch to find a verified repair shop, chat with it and pay safely. Apply
          once, and your shop goes live after an admin checks it.
        </Text>
        <View className="mt-6" style={isMobile ? undefined : { maxWidth: 260 }}>
          <Pressable
            onPress={onStart}
            accessibilityRole="button"
            className="h-12 flex-row items-center justify-center gap-2 rounded-lg bg-white px-5 active:bg-teal-50"
          >
            <Text className="text-base font-semibold text-teal-900">Start application</Text>
            <Ionicons name="arrow-forward" size={18} color={COLORS.primary} />
          </Pressable>
        </View>
      </View>

      <View className={isDesktop ? "flex-row items-start gap-6" : ""}>
        <View className="mb-6" style={isDesktop ? { flex: 3 } : undefined}>
          <Text className="mb-3 text-lg font-bold text-gray-900">Why shops join</Text>
          <View className="rounded-2xl border border-gray-200 bg-white px-4">
            {BENEFITS.map((item, i) => (
              <View key={item.title} className={`flex-row items-start gap-3 py-4 ${i < BENEFITS.length - 1 ? "border-b border-gray-100" : ""}`}>
                <View className="h-10 w-10 items-center justify-center rounded-xl bg-primary-soft">
                  <Ionicons name={item.icon} size={20} color={COLORS.primary} />
                </View>
                <View className="flex-1">
                  <Text className="text-base font-semibold text-gray-900">{item.title}</Text>
                  <Text className="mt-0.5 text-sm leading-5 text-gray-600">{item.text}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        <View style={isDesktop ? { flex: 2 } : undefined}>
          <Text className="mb-3 text-lg font-bold text-gray-900">What you&apos;ll need</Text>
          <View className="mb-6 rounded-2xl border border-gray-200 bg-white p-4">
            {NEEDS.map((item) => (
              <View key={item.text} className="mb-3 flex-row items-start gap-2.5">
                <Ionicons
                  name={item.required ? "checkmark-circle" : "ellipse-outline"}
                  size={18}
                  color={item.required ? COLORS.primary : COLORS.textMuted}
                  style={{ marginTop: 1 }}
                />
                <Text className={`flex-1 text-sm leading-5 ${item.required ? "text-gray-800" : "text-gray-600"}`}>
                  {item.text}
                  {item.required ? "" : " (optional)"}
                </Text>
              </View>
            ))}
          </View>

          <Text className="mb-3 text-lg font-bold text-gray-900">What happens next</Text>
          <View className="mb-6 rounded-2xl border border-gray-200 bg-white p-4">
            {[
              ["Apply", "Five short steps about your shop, services and payout."],
              ["We check your shop", "A PixelPatch admin reviews your details and documents, then emails you."],
              ["Start taking repairs", "Your business portal opens and clients can find your shop."],
            ].map(([title, text], i) => (
              <View key={title} className="flex-row gap-3">
                <View className="items-center">
                  <View className="h-7 w-7 items-center justify-center rounded-full bg-primary">
                    <Text className="text-xs font-bold text-white">{i + 1}</Text>
                  </View>
                  {i < 2 ? <View className="my-1 w-0.5 flex-1 bg-teal-100" /> : null}
                </View>
                <View className={`flex-1 ${i < 2 ? "pb-4" : ""}`}>
                  <Text className="text-sm font-semibold text-gray-900">{title}</Text>
                  <Text className="mt-0.5 text-sm leading-5 text-gray-600">{text}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      </View>

      <Button title="Start application" onPress={onStart} className={isMobile ? "" : "self-start px-8"} />
    </View>
  );
}

// After applying: where the application is.
function ApplicationTimeline({ approved }) {
  const stages = [
    { title: "Application sent", text: "We have your shop details and documents.", done: true },
    {
      title: "Admin review",
      text: approved ? "Your shop and documents were checked." : "A PixelPatch admin is checking your shop. We'll email you.",
      done: approved,
      current: !approved,
    },
    { title: "Business portal", text: approved ? "Your shop is live." : "Opens as soon as your shop is approved.", done: approved },
  ];
  return (
    <View className="mt-6 w-full">
      {stages.map((stage, i) => (
        <View key={stage.title} className="flex-row gap-3">
          <View className="items-center">
            <View
              className={`h-8 w-8 items-center justify-center rounded-full ${
                stage.done ? "bg-primary" : stage.current ? "border-2 border-amber-500 bg-amber-50" : "border border-gray-300 bg-white"
              }`}
            >
              {stage.done ? (
                <Ionicons name="checkmark" size={16} color="#fff" />
              ) : stage.current ? (
                <Ionicons name="time-outline" size={16} color={COLORS.warning} />
              ) : (
                <Text className="text-xs font-bold text-gray-500">{i + 1}</Text>
              )}
            </View>
            {i < stages.length - 1 ? <View className={`my-1 w-0.5 flex-1 ${stage.done ? "bg-primary" : "bg-gray-200"}`} /> : null}
          </View>
          <View className={`flex-1 ${i < stages.length - 1 ? "pb-5" : ""}`}>
            <Text className={`text-sm font-semibold ${stage.done || stage.current ? "text-gray-900" : "text-gray-500"}`}>{stage.title}</Text>
            <Text className="mt-0.5 text-sm leading-5 text-gray-600">{stage.text}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const FieldError = ({ message }) =>
  message ? <Text accessibilityRole="alert" className="mb-3 text-sm text-red-600">{message}</Text> : null;

export default function BecomePartner() {
  const router = useRouter();
  const scrollRef = useRef(null);
  const { isMobile, isDesktop, horizontalPadding } = useResponsive();
  // false = the page explaining what joining means; true = the form.
  const [started, setStarted] = useState(false);
  const { isBusiness, refreshSession } = useAuth();
  // An existing registration: waiting for an admin, or already approved.
  const myShop = useFetch("/my-shop");
  const [checking, setChecking] = useState(false);
  const [statusNote, setStatusNote] = useState(null);

  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [policy, setPolicy] = useState(null); // BUSINESS_TERMS | BUSINESS_PRIVACY | null

  const [biz, setBiz] = useState({ business_name: "", business_email: "", business_phone: "", description: "" });
  const [loc, setLoc] = useState({
    barangay: "",
    street: "",
    postal_code: "",
    // Open days as a set, week order (lib/openDays.js).
    open_days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    open_time: "09:00",
    close_time: "18:00",
  });
  const [services, setServices] = useState([{ ...EMPTY_SERVICE }]);
  const [delivery, setDelivery] = useState({ dropoff: true, pickup: false, onsite: false });
  const [payment, setPayment] = useState({
    payment_method: ENABLED_PAYOUT_METHODS[0],
    bank_name: "",
    bank_other: "",
    account_name: "",
    account_number: "",
    tin: "",
    // Default payment terms for the shop's quotations (lib/paymentTerms.js).
    accepts_cash: false,
    deposit_percent: "100",
    terms: false,
    privacy: false,
  });
  // { [DOCUMENTS key]: document-picker asset }
  const [documents, setDocuments] = useState({});

  // ---------- business email code ----------
  const [emailCode, setEmailCode] = useState("");
  const [codeSentTo, setCodeSentTo] = useState(null);
  const [sendingCode, setSendingCode] = useState(false);
  const [verifyingCode, setVerifyingCode] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [emailNote, setEmailNote] = useState(null);
  // { email, token } once the code is verified; only valid for that email.
  const [verified, setVerified] = useState(null);
  const emailVerified = Boolean(verified) && verified.email === normEmail(biz.business_email);

  // Counts the resend wait down one second at a time.
  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  // ---------- field helpers ----------
  const clearError = (...keys) =>
    setErrors((prev) => {
      if (!keys.some((k) => k in prev)) return prev;
      const next = { ...prev };
      keys.forEach((k) => delete next[k]);
      return next;
    });
  const setBizField = (k) => (v) => {
    setBiz((s) => ({ ...s, [k]: v }));
    clearError(k);
  };
  const setLocField = (k) => (v) => {
    setLoc((s) => ({ ...s, [k]: v }));
    clearError(k, k === "open_days" ? "days" : k);
  };
  const setPayField = (k) => (v) => {
    setPayment((s) => ({ ...s, [k]: v }));
    clearError(k, k === "bank_other" ? "bank_name" : k);
  };
  const setServiceField = (i, k) => (v) => {
    setServices((prev) => prev.map((s, j) => (j === i ? { ...s, [k]: v } : s)));
    clearError(`service.${i}.${k}`, k.startsWith("time_") ? `service.${i}.turnaround` : "", "services");
  };
  const showErrors = (errs, message = "Fix the highlighted fields to continue.") => {
    setErrors(errs);
    setFormError(message);
    scrollRef.current?.scrollTo?.({ y: 0, animated: true });
  };

  // ---------- per-step checks (mirror the server) ----------
  function validateStep(n) {
    const e = {};
    if (n === 0) {
      const name = biz.business_name.trim();
      if (name.length < 2 || name.length > 100) e.business_name = "Enter your business name (2 to 100 characters).";
      if (!EMAIL_RE.test(biz.business_email.trim())) e.business_email = "Enter a valid email address, like shop@gmail.com.";
      else if (!emailVerified) e.business_email = "Verify this email: send a code and enter it below.";
      if (!normalizePhone(biz.business_phone)) e.business_phone = PHONE_MESSAGE;
      const about = biz.description.trim().length;
      if (about < 20 || about > 1000) e.description = "Describe your shop in 20 to 1000 characters.";
    }
    if (n === 1) {
      if (!loc.street.trim()) e.street = "Enter the shop's street address.";
      if (!loc.barangay) e.barangay = "Choose your shop's barangay in Zamboanga City.";
      if (loc.postal_code.trim() && !/^\d{4}$/.test(loc.postal_code.trim())) e.postal_code = "Postal code must be 4 digits.";
      if (!loc.open_days.length) e.days = "Choose at least one day you're open.";
      if (!loc.open_time) e.open_time = "Choose your opening time.";
      if (!loc.close_time) e.close_time = "Choose your closing time.";
      else if (loc.open_time && loc.close_time.slice(0, 5) <= loc.open_time.slice(0, 5)) {
        e.close_time = "Closing time must be after opening time.";
      }
    }
    if (n === 2) {
      if (!delivery.dropoff && !delivery.pickup && !delivery.onsite) {
        e.delivery = "Choose at least one way customers can get their device repaired.";
      }
      if (services.length === 0) e.services = "Add at least one service.";
      services.forEach((s, i) => {
        const f = (k) => `service.${i}.${k}`;
        if (!OFFERED_CATEGORIES.includes(s.category)) e[f("category")] = "Choose a device category.";
        else if (s.category === "OTHER") {
          const typed = s.custom_category.trim();
          if (typed.length < 2 || typed.length > CUSTOM_CATEGORY_MAX) e[f("custom_category")] = "Type the device, e.g. Game console.";
        }
        if (!s.repair_service.trim()) e[f("repair_service")] = "Name the repair service.";
        if (!s.description.trim()) e[f("description")] = "Describe what the service includes.";
        const price = Number(s.price);
        if (!s.price || !Number.isFinite(price) || price <= 0) e[f("price")] = "Enter a price above 0.";
        if (!WHOLE.test(s.time_from.trim()) || !WHOLE.test(s.time_to.trim()) || Number(s.time_from) < 1
          || Number(s.time_from) > Number(s.time_to)) {
          e[f("turnaround")] = "Enter a range like 1 to 3, smaller number first.";
        }
      });
    }
    if (n === 3) {
      if (payment.payment_method === "BANK") {
        const bank = payment.bank_name === "Other" ? payment.bank_other.trim() : payment.bank_name;
        if (!bank || bank.length < 2) e.bank_name = "Choose or type your bank.";
        if (!/^\d{6,20}$/.test(payment.account_number.replace(/[\s-]/g, ""))) {
          e.account_number = "Bank account number must be 6 to 20 digits.";
        }
      } else if (!normalizePhone(payment.account_number)) {
        e.account_number = PHONE_MESSAGE;
      }
      if (!payment.account_name.trim()) e.account_name = "Enter the account holder's name.";
      if (!TIN_RE.test(tinDigits(payment.tin))) e.tin = "Enter the TIN: 9 digits, or 12 to 14 with the branch code.";
      const termsProblem = shopTermsProblem({ acceptsCash: payment.accepts_cash, depositPercent: payment.deposit_percent });
      if (termsProblem) e.deposit_percent = termsProblem;
    }
    if (n === 4) {
      DOCUMENTS.forEach((d) => {
        if (d.required && !documents[d.key]) e[`documents.${d.key}`] = "This document is required.";
      });
      if (!payment.terms || !payment.privacy) e.terms = "Agree to the Business Terms and Business Privacy Policy to submit.";
    }
    return e;
  }

  // ---------- email code ----------
  const sendCode = async () => {
    const email = normEmail(biz.business_email);
    if (!EMAIL_RE.test(email)) {
      setErrors((p) => ({ ...p, business_email: "Enter a valid email address, like shop@gmail.com." }));
      return;
    }
    setSendingCode(true);
    setEmailNote(null);
    clearError("business_email", "email_code");
    try {
      const { data } = await api.post("/business-register/email-code", { email });
      setCodeSentTo(email);
      setEmailCode("");
      setCooldown(Number(data?.retry_after) || 60);
      setEmailNote(data?.message || `We sent a 6-digit code to ${email}.`);
    } catch (e) {
      const retry = Number(e.response?.data?.retry_after);
      if (retry) {
        setCooldown(retry);
        setCodeSentTo(email);
      }
      setErrors((p) => ({ ...p, business_email: e.message || "Couldn't send the code." }));
    } finally {
      setSendingCode(false);
    }
  };

  const verifyCode = async () => {
    const email = codeSentTo;
    if (!/^\d{6}$/.test(emailCode)) {
      setErrors((p) => ({ ...p, email_code: "Enter the 6-digit code from the email." }));
      return;
    }
    setVerifyingCode(true);
    clearError("email_code");
    try {
      const { data } = await api.post("/business-register/email-verify", { email, code: emailCode });
      setVerified({ email, token: data.token });
      setEmailNote(null);
      setCodeSentTo(null);
      setEmailCode("");
      clearError("business_email");
    } catch (e) {
      setErrors((p) => ({ ...p, email_code: e.message || "That code didn't work." }));
    } finally {
      setVerifyingCode(false);
    }
  };

  // ---------- navigation ----------
  const next = async () => {
    const errs = validateStep(step);
    if (Object.keys(errs).length) {
      showErrors(errs);
      return;
    }
    if (step === 0) {
      // Is the business number already used by another shop or account?
      setBusy(true);
      try {
        await api.post("/business-register/check-phone", { phone: normalizePhone(biz.business_phone) });
      } catch (e) {
        setBusy(false);
        const field = e.response?.data?.field;
        if (field) showErrors({ [field]: e.message });
        else setFormError(e.message || "Couldn't check the phone number. Try again.");
        return;
      }
      setBusy(false);
    }
    setErrors({});
    setFormError(null);
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
    scrollRef.current?.scrollTo?.({ y: 0, animated: false });
  };

  const back = () => {
    setErrors({});
    setFormError(null);
    setStep((s) => Math.max(s - 1, 0));
    scrollRef.current?.scrollTo?.({ y: 0, animated: false });
  };

  // Reopen a finished step (the step list and the review's Edit links).
  const openStep = (n) => {
    if (n >= step || busy) return;
    setErrors({});
    setFormError(null);
    setStep(n);
    scrollRef.current?.scrollTo?.({ y: 0, animated: false });
  };

  const start = () => {
    setStarted(true);
    scrollRef.current?.scrollTo?.({ y: 0, animated: false });
  };

  const submit = async () => {
    // Check every step, and go to the first one with a problem.
    for (let n = 0; n < STEPS.length; n += 1) {
      const errs = validateStep(n);
      if (Object.keys(errs).length) {
        setStep(n);
        showErrors(errs);
        return;
      }
    }
    setBusy(true);
    setFormError(null);
    try {
      const fd = new FormData();
      const fields = {
        ...biz,
        business_email: normEmail(biz.business_email),
        business_email_token: verified?.token ?? "",
        business_phone: normalizePhone(biz.business_phone),
        ...loc,
      };
      Object.entries(fields).forEach(([key, value]) => fd.append(key, String(value ?? "").trim()));
      // Nested values travel as JSON text in a multipart form.
      fd.append(
        "services",
        JSON.stringify(
          services.map((s) => ({
            ...s,
            custom_category: s.category === "OTHER" ? s.custom_category.trim() : "",
            price: String(Number(s.price)),
          }))
        )
      );
      fd.append("delivery", JSON.stringify(delivery));
      const { bank_other: bankOther, ...pay } = payment;
      fd.append(
        "payment",
        JSON.stringify({ ...pay, bank_name: pay.bank_name === "Other" ? bankOther.trim() : pay.bank_name })
      );
      for (const doc of DOCUMENTS) {
        if (documents[doc.key]) await appendFile(fd, doc.key, documents[doc.key]);
      }
      await api.post("/business-register", fd, { ...multipartConfig(), timeout: 120000 });
      // The account becomes a business once an admin approves the shop.
      await myShop.refresh();
    } catch (e) {
      const field = e.response?.data?.field;
      const target = fieldStep(field?.startsWith("documents") ? "documents" : field);
      if (target !== null) {
        setStep(target);
        showErrors({ [field]: e.message }, e.message);
      } else {
        setFormError(e.message || "Registration failed. Please review your details.");
        scrollRef.current?.scrollTo?.({ y: 0, animated: true });
      }
    } finally {
      setBusy(false);
    }
  };

  // "Check status": picks up an approval without signing out and in again.
  const checkStatus = async () => {
    setChecking(true);
    setStatusNote(null);
    try {
      const current = await refreshSession();
      if (Number(current?.role_id) === 3) {
        router.replace("/business/dashboard");
        return;
      }
      await myShop.refresh();
      setStatusNote("Still under review. We'll email you as soon as an admin has checked your shop.");
    } catch (e) {
      setStatusNote(e.message || "Couldn't check right now. Try again in a moment.");
    } finally {
      setChecking(false);
    }
  };

  const chooseDocument = async (key) => {
    clearError(`documents.${key}`, "documents");
    try {
      const asset = await pickDocument();
      if (asset) setDocuments((d) => ({ ...d, [key]: asset }));
    } catch (e) {
      setErrors((p) => ({ ...p, [`documents.${key}`]: e.message || "Couldn't open that file." }));
    }
  };
  const removeDocument = (key) =>
    setDocuments((d) => {
      const rest = { ...d };
      delete rest[key];
      return rest;
    });

  const application = myShop.data?.success ? myShop.data : null;

  if (myShop.loading) {
    return (
      <View className="flex-1 items-center justify-center bg-gray-50">
        <Stack.Screen options={{ title: "Become a partner" }} />
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  if (isBusiness || application) {
    const approved = isBusiness || application?.isVerified;
    return (
      <ScrollView
        className="flex-1 bg-gray-50"
        contentContainerStyle={{ paddingVertical: 16, paddingHorizontal: horizontalPadding, maxWidth: 640, width: "100%", alignSelf: "center" }}
      >
        <Stack.Screen options={{ title: "Become a partner" }} />
        <BackButton fallback="/profile" />
        <View className="rounded-2xl border border-gray-200 bg-white p-6">
          <View className="flex-row items-center gap-4">
            <View className={`h-14 w-14 items-center justify-center rounded-2xl ${approved ? "bg-success-soft" : "bg-warning-soft"}`}>
              <Ionicons name={approved ? "storefront" : "time"} size={28} color={approved ? COLORS.success : COLORS.warning} />
            </View>
            <View className="flex-1">
              <Text accessibilityRole="header" className="text-xl font-bold text-gray-900">
                {approved ? "Your shop is approved" : "Your application is under review"}
              </Text>
              {application?.shopName ? <Text className="mt-0.5 text-base font-semibold text-primary">{application.shopName}</Text> : null}
            </View>
          </View>
          <Text className="mt-4 text-sm leading-6 text-gray-600">
            {approved
              ? "Your business portal is ready. You can still browse PixelPatch and book repairs at other shops."
              : "Until it's approved you can keep using PixelPatch as a customer. Most of the review is checking your business permit, so make sure it's readable."}
          </Text>

          <ApplicationTimeline approved={approved} />

          {statusNote ? (
            <View className="mt-2 flex-row items-start gap-2 rounded-lg bg-gray-50 p-3">
              <Ionicons name="information-circle-outline" size={18} color={COLORS.textMuted} />
              <Text className="flex-1 text-sm leading-5 text-gray-700">{statusNote}</Text>
            </View>
          ) : null}
          <View className={`mt-5 ${isMobile ? "" : "flex-row"}`}>
            {isBusiness ? (
              <Button title="Open business portal" onPress={() => router.replace("/business/dashboard")} className={isMobile ? "" : "px-8"} />
            ) : (
              <Button
                title={approved ? "Open business portal" : "Check status"}
                variant={approved ? "primary" : "outline"}
                loading={checking}
                onPress={checkStatus}
                className={isMobile ? "" : "px-8"}
              />
            )}
          </View>
        </View>
      </ScrollView>
    );
  }

  const singlePayout = ENABLED_PAYOUT_METHODS.length === 1;
  const isBank = payment.payment_method === "BANK";

  const deliveryLabels = DELIVERY_OPTIONS.filter((opt) => delivery[opt.key]).map((opt) => opt.label);
  const filledServices = services.filter((svc) => svc.repair_service.trim());
  const accountNumber = payment.account_number.replace(/\D/g, "");

  return (
    <KeyboardAvoidingView className="flex-1 bg-gray-50" behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={{
          paddingVertical: 16,
          paddingHorizontal: horizontalPadding,
          maxWidth: isDesktop ? 1120 : 760,
          width: "100%",
          alignSelf: "center",
        }}
        keyboardShouldPersistTaps="handled"
      >
        <Stack.Screen options={{ title: "Become a partner" }} />
        {/* Back: the previous step; on the first step, the page before the form; there, out. */}
        <BackButton
          fallback="/profile"
          onPress={!started ? undefined : step > 0 ? back : () => setStarted(false)}
          disabled={busy}
        />

        {!started ? (
          <PartnerIntro onStart={start} isMobile={isMobile} isDesktop={isDesktop} />
        ) : (
        <View className={isDesktop ? "flex-row items-start gap-8" : ""}>
          {isDesktop ? (
            <View style={{ width: 280 }}>
              <Text className="mb-3 text-sm font-semibold text-gray-500">Your application</Text>
              <StepRail step={step} onOpen={openStep} disabled={busy} />
            </View>
          ) : null}

          <View className="flex-1" style={{ minWidth: 0 }}>
        {isDesktop ? null : <StepProgress step={step} />}
        <Text accessibilityRole="header" className="text-2xl font-bold text-gray-900">{STEPS[step]}</Text>
        <Text className="mb-5 mt-1 text-sm leading-5 text-gray-600">{STEP_INTROS[step]}</Text>

        {formError ? (
          <View accessibilityRole="alert" className="mb-4 flex-row items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3">
            <Ionicons name="alert-circle" size={18} color="#b91c1c" />
            <Text className="flex-1 text-sm text-red-700">{formError}</Text>
          </View>
        ) : null}

        {/* ---------- 1. Business ---------- */}
        {step === 0 ? (
          emailVerified ? (
            <Card title="Business details">
              {/* Verified: the email is shown, with a way to use another. */}
              <View className="mb-4 flex-row flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-2.5">
                <View className="min-w-0 flex-1 flex-row items-center gap-2">
                  <Ionicons name="checkmark-circle" size={18} color={COLORS.success} />
                  <Text numberOfLines={1} className="min-w-0 flex-1 text-sm text-gray-800">{normEmail(biz.business_email)}</Text>
                </View>
                <Pressable onPress={() => setVerified(null)} accessibilityRole="button" accessibilityLabel="Use a different business email" className="min-h-11 justify-center px-1">
                  <Text className="text-sm font-semibold text-primary">Change</Text>
                </Pressable>
              </View>
              <TextField
                label="Business name"
                value={biz.business_name}
                onChangeText={setBizField("business_name")}
                error={errors.business_name}
                placeholder="PixelFix Repairs"
                maxLength={LIMITS.shopName}
              />

              <TextField
                label="Business phone"
                value={biz.business_phone}
                onChangeText={(value) => setBizField("business_phone")(cleanPhoneInput(value))}
                error={errors.business_phone || phoneProblem(biz.business_phone)}
                placeholder={PHONE_PLACEHOLDER}
                keyboardType="phone-pad"
                inputMode="tel"
                maxLength={PHONE_MAX_LENGTH}
              />
              <Text className="-mt-2 mb-4 text-xs text-gray-500">
                Your shop&apos;s own number. It can&apos;t be one another shop or PixelPatch account already uses.
              </Text>

              <TextField
                label="About your shop"
                value={biz.description}
                onChangeText={setBizField("description")}
                error={errors.description}
                placeholder="What you repair, your experience, brands you specialise in…"
                multiline
                numberOfLines={4}
                maxLength={LIMITS.shopDescription}
                style={{ minHeight: 96, textAlignVertical: "top" }}
              />
              <Text className="-mt-2 text-xs text-gray-500">
                Customers see this on your shop page. {biz.description.trim().length}/1000, at least 20.
              </Text>
            </Card>
          ) : (
            <Card title="Verify your business email" hint="We'll send a 6-digit code to make sure the email is real and your shop gets our messages.">
              <TextField
                label="Business email"
                value={biz.business_email}
                onChangeText={(v) => {
                  setBizField("business_email")(v);
                  clearError("email_code");
                }}
                error={errors.business_email}
                autoComplete="email"
                placeholder="shop@gmail.com"
                autoCapitalize="none"
                keyboardType="email-address"
                inputMode="email"
                maxLength={LIMITS.email}
                onSubmitEditing={() => (codeSentTo === normEmail(biz.business_email) || cooldown > 0 ? null : sendCode())}
              />
              {codeSentTo && codeSentTo === normEmail(biz.business_email) ? (
                <View>
                  {emailNote ? <Text className="mb-3 text-sm leading-5 text-gray-700">{emailNote}</Text> : null}
                  <TextField
                    label="6-digit code"
                    value={emailCode}
                    onChangeText={(v) => {
                      setEmailCode(v.replace(/\D/g, "").slice(0, 6));
                      clearError("email_code");
                    }}
                    error={errors.email_code}
                    placeholder="123456"
                    keyboardType="number-pad"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    onSubmitEditing={() => (emailCode.length === 6 ? verifyCode() : null)}
                  />
                  <Button title="Verify email" loading={verifyingCode} disabled={emailCode.length !== 6} onPress={verifyCode} />
                  <Pressable
                    onPress={sendCode}
                    disabled={cooldown > 0 || sendingCode}
                    accessibilityRole="button"
                    className="mt-2 min-h-11 items-center justify-center"
                  >
                    <Text className={`text-sm font-semibold ${cooldown > 0 || sendingCode ? "text-gray-500" : "text-primary"}`}>
                      {cooldown > 0 ? `Resend code in ${cooldown}s` : sendingCode ? "Sending…" : "Resend code"}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <Button
                  title={cooldown > 0 ? `Send code in ${cooldown}s` : "Send code"}
                  loading={sendingCode}
                  disabled={cooldown > 0 || sendingCode || !biz.business_email.trim()}
                  onPress={sendCode}
                />
              )}
            </Card>
          )
        ) : null}

        {/* ---------- 2. Location ---------- */}
        {step === 1 ? (
          <View>
            <Card title="Address" hint="Where clients drop off devices, and where pickups start.">
              <TextField
                label="Street"
                value={loc.street}
                onChangeText={setLocField("street")}
                error={errors.street}
                placeholder="123 Rizal St."
                maxLength={LIMITS.addressLine}
              />
              <BarangayPicker
                label="Barangay (Zamboanga City)"
                value={loc.barangay}
                onChange={setLocField("barangay")}
                error={errors.barangay}
                placeholder="Select your shop's barangay"
              />
              <Text className="-mt-2 mb-4 text-xs text-gray-500">
                PixelPatch is only available in Zamboanga City, so shops must be located there.
              </Text>
              <TextField
                label={optional("Postal code")}
                value={loc.postal_code}
                onChangeText={setLocField("postal_code")}
                error={errors.postal_code}
                placeholder="7000"
                keyboardType="number-pad"
                inputMode="numeric"
                maxLength={4}
              />
            </Card>

            <Card title="Opening hours" invalid={Boolean(errors.days)}>
              <Text className="mb-1.5 text-sm font-medium text-gray-700">Days open</Text>
              {/* One row: tap each day the shop is open. */}
              <View className="flex-row gap-1.5" accessibilityRole="none">
                {DAYS.map((d) => {
                  const on = loc.open_days.includes(d);
                  return (
                    <Pressable
                      key={d}
                      onPress={() =>
                        setLocField("open_days")(on ? loc.open_days.filter((x) => x !== d) : DAYS.filter((x) => x === d || loc.open_days.includes(x)))
                      }
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={d}
                      className={`min-h-11 flex-1 items-center justify-center rounded-lg border ${
                        on ? "border-primary bg-primary" : errors.days ? "border-red-500 bg-white" : "border-gray-300 bg-white active:bg-gray-100"
                      }`}
                    >
                      <Text className={`text-sm font-semibold ${on ? "text-white" : "text-gray-700"}`}>{isMobile ? d.slice(0, 2) : d}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text className="mb-4 mt-1.5 text-sm text-gray-600">
                {loc.open_days.length ? `Open ${openDaysLabel(loc.open_days.map((d) => DAYS.indexOf(d)))}` : "Tap the days you're open."}
              </Text>
              <FieldError message={errors.days} />
              <View className="flex-row flex-wrap gap-3">
                <View className="flex-1" style={{ minWidth: 140 }}>
                  <TimeSelect label="Opens at" value={loc.open_time} onChange={setLocField("open_time")} error={errors.open_time} />
                </View>
                <View className="flex-1" style={{ minWidth: 140 }}>
                  <TimeSelect label="Closes at" value={loc.close_time} onChange={setLocField("close_time")} error={errors.close_time} />
                </View>
              </View>
            </Card>
          </View>
        ) : null}

        {/* ---------- 3. Services ---------- */}
        {step === 2 ? (
          <View>
            <Card title="How customers reach you" hint="Choose every option your shop offers." invalid={Boolean(errors.delivery)}>
              {DELIVERY_OPTIONS.map((opt) => {
                const on = delivery[opt.key];
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => {
                      setDelivery((d) => ({ ...d, [opt.key]: !d[opt.key] }));
                      clearError("delivery");
                    }}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    className={`mb-2 min-h-12 flex-row items-center rounded-lg border px-3 py-2.5 ${
                      on ? "border-primary bg-teal-50" : "border-gray-200 bg-white"
                    }`}
                  >
                    <Ionicons name={opt.icon} size={20} color={on ? COLORS.primary : COLORS.textMuted} />
                    <View className="ml-3 flex-1">
                      <Text className="text-sm font-semibold text-gray-900">{opt.label}</Text>
                      <Text className="text-xs text-gray-500">{opt.hint}</Text>
                    </View>
                    <Ionicons name={on ? "checkbox" : "square-outline"} size={22} color={on ? COLORS.primary : COLORS.textMuted} />
                  </Pressable>
                );
              })}
              <FieldError message={errors.delivery} />
            </Card>

            <FieldError message={errors.services} />
            {services.map((svc, i) => {
              const f = (k) => errors[`service.${i}.${k}`];
              return (
                <Card key={i} title={`Service ${i + 1}`}>
                  <Text className="mb-1.5 text-sm font-medium text-gray-700">Device</Text>
                  <View className="mb-1 flex-row flex-wrap">
                    {OFFERED_CATEGORIES.map((c) => (
                      <Chip
                        key={c}
                        label={categoryLabel(c)}
                        selected={svc.category === c}
                        invalid={Boolean(f("category"))}
                        onPress={() => {
                          setServiceField(i, "category")(c);
                          clearError(`service.${i}.custom_category`);
                        }}
                      />
                    ))}
                  </View>
                  <FieldError message={f("category")} />
                  {svc.category === "OTHER" ? (
                    <TextField
                      label="What device is it for?"
                      value={svc.custom_category}
                      onChangeText={setServiceField(i, "custom_category")}
                      error={f("custom_category")}
                      placeholder="e.g. Game console, Smartwatch, Printer"
                      maxLength={CUSTOM_CATEGORY_MAX}
                    />
                  ) : null}

                  <TextField
                    label="Repair service"
                    value={svc.repair_service}
                    onChangeText={setServiceField(i, "repair_service")}
                    error={f("repair_service")}
                    placeholder="e.g. Screen replacement"
                    maxLength={LIMITS.serviceName}
                  />
                  <TextField
                    label="What's included"
                    value={svc.description}
                    onChangeText={setServiceField(i, "description")}
                    error={f("description")}
                    placeholder="e.g. Original-quality screen, fitting and a 30-day check"
                    multiline
                    numberOfLines={3}
                    maxLength={LIMITS.serviceDescription}
                    style={{ minHeight: 72, textAlignVertical: "top" }}
                  />
                  <TextField
                    label="Price (₱)"
                    maxLength={12}
                    value={svc.price}
                    onChangeText={setServiceField(i, "price")}
                    error={f("price")}
                    placeholder="1500"
                    keyboardType="decimal-pad"
                    inputMode="decimal"
                  />

                  <Text className="mb-1.5 text-sm font-medium text-gray-700">Estimated repair time</Text>
                  <View className="flex-row gap-3">
                    <View className="flex-1">
                      <TextField
                        label="From"
                        value={svc.time_from}
                        onChangeText={setServiceField(i, "time_from")}
                        error={f("turnaround") ? " " : null}
                        placeholder="1"
                        keyboardType="number-pad"
                        inputMode="numeric"
                        maxLength={3}
                      />
                    </View>
                    <View className="flex-1">
                      <TextField
                        label="To"
                        value={svc.time_to}
                        onChangeText={setServiceField(i, "time_to")}
                        error={f("turnaround") ? " " : null}
                        placeholder="3"
                        keyboardType="number-pad"
                        inputMode="numeric"
                        maxLength={3}
                      />
                    </View>
                  </View>
                  <View className="flex-row flex-wrap">
                    {TIME_UNITS.map((u) => (
                      <Chip key={u} label={u.charAt(0) + u.slice(1).toLowerCase()} selected={svc.time_unit === u} onPress={() => setServiceField(i, "time_unit")(u)} />
                    ))}
                  </View>
                  <FieldError message={f("turnaround")} />

                  {services.length > 1 ? (
                    <Button
                      title="Remove this service"
                      variant="ghost"
                      onPress={() => {
                        setServices((prev) => prev.filter((_, j) => j !== i));
                        setErrors({});
                      }}
                    />
                  ) : null}
                </Card>
              );
            })}

            <Button
              title="Add another service"
              variant="outline"
              className="mb-4"
              onPress={() => setServices((prev) => [...prev, { ...EMPTY_SERVICE }])}
            />
          </View>
        ) : null}

        {/* ---------- 4. Payout ---------- */}
        {step === 3 ? (
          <View>
            <Card title="Payout account">
              {singlePayout ? (
                <View className="mb-4 flex-row items-start gap-2 rounded-lg bg-teal-50 p-3">
                  <Ionicons name="wallet-outline" size={18} color={COLORS.primary} />
                  <Text className="flex-1 text-sm leading-5 text-teal-900">
                    Payouts are sent to a {PAYOUT_LABELS[ENABLED_PAYOUT_METHODS[0]]} account for now.
                  </Text>
                </View>
              ) : (
                <View>
                  <Text className="mb-1.5 text-sm font-medium text-gray-700">Payout method</Text>
                  <View className="mb-3 flex-row flex-wrap">
                    {ENABLED_PAYOUT_METHODS.map((m) => (
                      <Chip
                        key={m}
                        label={PAYOUT_LABELS[m]}
                        selected={payment.payment_method === m}
                        invalid={Boolean(errors.payment_method)}
                        onPress={() => {
                          setPayField("payment_method")(m);
                          clearError("account_number", "bank_name");
                        }}
                      />
                    ))}
                  </View>
                  <FieldError message={errors.payment_method} />
                </View>
              )}

              {isBank ? (
                <View>
                  <Text className="mb-1.5 text-sm font-medium text-gray-700">Bank</Text>
                  <View className="mb-1 flex-row flex-wrap">
                    {BANKS.map((b) => (
                      <Chip key={b} label={b} selected={payment.bank_name === b} invalid={Boolean(errors.bank_name)} onPress={() => setPayField("bank_name")(b)} />
                    ))}
                  </View>
                  {payment.bank_name === "Other" ? (
                    <TextField
                      label="Bank name"
                      value={payment.bank_other}
                      onChangeText={setPayField("bank_other")}
                      error={errors.bank_name}
                      placeholder="Your bank"
                      maxLength={LIMITS.bankName}
                    />
                  ) : (
                    <FieldError message={errors.bank_name} />
                  )}
                </View>
              ) : null}

              <TextField
                label="Account holder's name"
                value={payment.account_name}
                onChangeText={setPayField("account_name")}
                error={errors.account_name}
                placeholder="Juan Dela Cruz"
                maxLength={LIMITS.personName}
              />
              <TextField
                label={isBank ? "Account number" : `${PAYOUT_LABELS[payment.payment_method]} number`}
                value={payment.account_number}
                onChangeText={(v) => setPayField("account_number")(isBank ? v : cleanPhoneInput(v))}
                error={errors.account_number}
                placeholder={isBank ? "e.g. 001234567890" : PHONE_PLACEHOLDER}
                keyboardType="number-pad"
                inputMode="numeric"
                maxLength={isBank ? 24 : PHONE_MAX_LENGTH}
              />
              <TextField
                label="Business TIN"
                value={payment.tin}
                onChangeText={setPayField("tin")}
                error={errors.tin}
                placeholder="123-456-789-00000"
                keyboardType="number-pad"
                inputMode="numeric"
                maxLength={18}
              />
              <Text className="-mt-2 text-xs leading-5 text-gray-500">
                The tax identification number on your BIR registration.
              </Text>
            </Card>

            <Card title="How clients pay you" invalid={Boolean(errors.deposit_percent)}>
              <Text className="mb-3 text-sm leading-5 text-gray-600">
                Clients can always pay online. Online payments are held by PixelPatch until 7 days after the repair,
                then released to you. These are your defaults: you can change them for any quotation, and later in
                Shop profile.
              </Text>
              <PaymentTermsFields
                value={{ depositPercent: payment.deposit_percent, acceptsCash: payment.accepts_cash }}
                onChange={(next) => {
                  setPayment((p) => ({ ...p, deposit_percent: next.depositPercent, accepts_cash: next.acceptsCash }));
                  clearError("deposit_percent");
                }}
              />
              <FieldError message={errors.deposit_percent} />
            </Card>
          </View>
        ) : null}

        {/* ---------- 5. Documents ---------- */}
        {step === 4 ? (
          <View>
            <Card title="Proof of business" hint="An admin checks these before your shop goes live. A clear photo or PDF, up to 10 MB each.">
              {DOCUMENTS.map((doc) => {
                const file = documents[doc.key];
                const err = errors[`documents.${doc.key}`];
                return (
                  <View key={doc.key} className={`mb-3 rounded-lg border p-3 ${err ? "border-red-500" : "border-gray-200"}`}>
                    <View className="flex-row flex-wrap items-center gap-2">
                      <Ionicons
                        name={file ? "checkmark-circle" : "document-text-outline"}
                        size={20}
                        color={file ? COLORS.success : err ? "#b91c1c" : COLORS.textMuted}
                      />
                      <View className="flex-1" style={{ minWidth: 180 }}>
                        <Text className="text-sm font-semibold text-gray-900">
                          {doc.required ? doc.label : optional(doc.label)}
                        </Text>
                        <Text className="text-xs text-gray-500" numberOfLines={1}>
                          {file ? file.name : doc.hint}
                        </Text>
                      </View>
                      <View className="flex-row gap-2">
                        {file ? <Button title="Remove" variant="ghost" onPress={() => removeDocument(doc.key)} /> : null}
                        <Button title={file ? "Replace" : "Upload"} variant="outline" onPress={() => chooseDocument(doc.key)} />
                      </View>
                    </View>
                    {err ? <Text accessibilityRole="alert" className="mt-2 text-sm text-red-600">{err}</Text> : null}
                  </View>
                );
              })}
              <FieldError message={errors.documents} />
            </Card>

            <Card title="Check your details" hint="This is what the admin reviews. Tap Edit to change anything.">
              <ReviewRow label="Business" value={[biz.business_name.trim(), normEmail(biz.business_email), biz.business_phone.trim()].filter(Boolean).join(" · ")} onEdit={() => openStep(0)} />
              <ReviewRow
                label="Location and hours"
                value={[
                  [loc.street.trim(), loc.barangay].filter(Boolean).join(", "),
                  `${openDaysLabel(loc.open_days.map((d) => DAYS.indexOf(d))) ?? "No days"}, ${clockLabel(loc.open_time)} to ${clockLabel(loc.close_time)}`,
                ].filter(Boolean).join(" · ")}
                onEdit={() => openStep(1)}
              />
              <ReviewRow
                label={`Services (${filledServices.length})`}
                value={[filledServices.map((svc) => svc.repair_service.trim()).join(", "), deliveryLabels.join(", ")].filter(Boolean).join(" · ")}
                onEdit={() => openStep(2)}
              />
              <ReviewRow
                label="Payout and payment terms"
                value={[
                  accountNumber ? `${PAYOUT_LABELS[payment.payment_method]} ending ${accountNumber.slice(-4)}` : "",
                  shopTermsLabel({ default_deposit_percent: payment.deposit_percent, accepts_cash: payment.accepts_cash ? 1 : 0 }),
                ].filter(Boolean).join(" · ")}
                onEdit={() => openStep(3)}
                last
              />
            </Card>

            <Card title="Agreement">
              <ConsentCheckbox
                checked={payment.terms && payment.privacy}
                onChange={(value) => {
                  setPayment((p) => ({ ...p, terms: value, privacy: value }));
                  clearError("terms");
                }}
                error={errors.terms}
                what="listing my shop on PixelPatch"
                termsLabel="Business Terms of Service"
                privacyLabel="Business Privacy Policy"
                onOpenTerms={() => setPolicy(BUSINESS_TERMS)}
                onOpenPrivacy={() => setPolicy(BUSINESS_PRIVACY)}
              />
              <Text className="text-xs leading-5 text-gray-500">
                After you submit, a PixelPatch admin reviews your shop and documents. You stay a customer account until
                it&apos;s approved.
              </Text>
            </Card>
          </View>
        ) : null}

        <View className={`mt-2 ${isMobile ? "" : "flex-row justify-end"}`}>
          <View style={isMobile ? undefined : { minWidth: 240 }}>
            {step === 0 && !emailVerified ? null : step < STEPS.length - 1 ? (
              <Button title={`Continue to ${STEPS[step + 1]}`} loading={busy} onPress={next} />
            ) : (
              <Button title="Submit application" loading={busy} onPress={submit} />
            )}
          </View>
        </View>
          </View>
        </View>
        )}

        <View className="h-10" />
      </ScrollView>

      <PolicyModal policy={policy} visible={policy !== null} onClose={() => setPolicy(null)} />
    </KeyboardAvoidingView>
  );
}
