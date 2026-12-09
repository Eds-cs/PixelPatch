// Business dashboard (reworked 2026-12-04, "work first" layout agreed with
// the owner): shop header, alerts, to-do with due soon and unread messages,
// four figures, earnings and requests charts, top services, customers and
// team workload. Data: controllers/businessDashboardController.js.
// Charts follow the dataviz rules: single-hue bars <= 24px with 4px rounded
// ends, recessive axis, value on the highest bar, tap/hover shows the value.
// The two-part customers bar uses a validated pair (#0F9488 / #D97706).
import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import Button from "../../components/Button";
import { useFetch } from "../../lib/useFetch";
import { useResponsive } from "../../lib/useResponsive";
import { clockLabel, isOpenOnJsDay, openDaysLabel } from "../../lib/openDays";
import { COLORS } from "../../constants/theme";

const DAY_MS = 24 * 60 * 60 * 1000;
const RANGES = [
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
  { key: "year", label: "Year" },
];
const TODO_ICONS = {
  DECIDE: "mail-unread-outline", ASSESS: "search-outline", QUOTE: "receipt-outline", ASSIGN: "person-add-outline",
  START: "play-outline", BALANCE: "cash-outline", COMPLETE: "checkmark-done-outline", DISPUTE: "flag-outline", WARRANTY: "shield-outline",
};
const NEW_COLOR = "#0F9488";
const RETURNING_COLOR = "#D97706";

const peso = (value) => "₱" + Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 0 });
const compactPeso = (value) => {
  const v = Number(value) || 0;
  return v >= 1000 ? `₱${(v / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })}K` : `₱${v}`;
};
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "Today", "Yesterday", "3 days ago". */
function age(value) {
  const days = Math.floor((Date.now() - new Date(value).getTime()) / DAY_MS);
  if (!Number.isFinite(days) || days <= 0) return "Today";
  return days === 1 ? "Yesterday" : `${days} days ago`;
}

/** A deadline as { text, tone }: Overdue / Due today / Due tomorrow / Due Fri. */
function deadline(value, prefix = "Due") {
  const due = new Date(value);
  if (Number.isNaN(due.getTime())) return null;
  const dayOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((dayOf(due) - dayOf(new Date())) / DAY_MS);
  if (days < 0) return { text: "Overdue", tone: "red" };
  if (days === 0) return { text: `${prefix} today`, tone: "amber" };
  if (days === 1) return { text: `${prefix} tomorrow`, tone: "amber" };
  return { text: `${prefix} ${due.toLocaleDateString(undefined, { weekday: "short" })}`, tone: "gray" };
}
const TAG = { red: ["bg-red-50", "text-red-800"], amber: ["bg-amber-50", "text-amber-900"], gray: ["bg-gray-100", "text-gray-700"] };

function Tag({ tone, text }) {
  const [bg, fg] = TAG[tone] ?? TAG.gray;
  return (
    <View className={`rounded-full px-2.5 py-1 ${bg}`}>
      <Text className={`text-xs font-semibold ${fg}`}>{text}</Text>
    </View>
  );
}

// A white panel with a title (and an optional link on the right).
function Panel({ title, count, action, onAction, children, style }) {
  return (
    <View style={style} className="rounded-xl border border-gray-200 bg-white">
      <View className="min-h-12 flex-row items-center justify-between gap-3 border-b border-gray-100 pl-4 pr-2">
        <View className="flex-row items-baseline gap-2">
          <Text accessibilityRole="header" className="text-base font-bold text-gray-900">{title}</Text>
          {count ? <Text className="text-sm text-gray-600">{count}</Text> : null}
        </View>
        {onAction ? (
          <Pressable onPress={onAction} accessibilityRole="link" className="min-h-11 flex-row items-center gap-0.5 px-2">
            <Text className="text-sm font-semibold text-primary">{action}</Text>
            <Ionicons name="chevron-forward" size={15} color={COLORS.primary} />
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function Empty({ text }) {
  return <Text className="px-4 py-4 text-sm text-gray-600">{text}</Text>;
}

// One tappable row in a panel.
function Row({ first, onPress, label, children }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={label}
      className={`flex-row items-center gap-3 px-4 py-3 active:bg-gray-50 ${first ? "" : "border-t border-gray-100"}`}
      style={{ minHeight: 56 }}
    >
      {children}
    </Pressable>
  );
}

// ---------- shop header ----------
function ShopHeader({ shop, router, isMobile }) {
  if (!shop) return null;
  const now = new Date();
  const hhmm = (v) => String(v ?? "").slice(0, 5);
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const openToday = isOpenOnJsDay(shop, now.getDay());
  const open = openToday && time >= hhmm(shop.open_time) && time < hhmm(shop.closing_time);
  const days = openDaysLabel(shop);
  return (
    <View className={`mb-4 flex-row flex-wrap items-center gap-x-4 gap-y-3 ${isMobile ? "" : "justify-between"}`}>
      <View className="min-w-0 flex-1 flex-row items-center gap-3" style={{ minWidth: 240 }}>
        <View className="h-12 w-12 items-center justify-center rounded-full bg-teal-50">
          <Text className="text-lg font-bold text-teal-800">{String(shop.name || "?").trim().charAt(0).toUpperCase()}</Text>
        </View>
        <View className="min-w-0 flex-1">
          <Text accessibilityRole="header" numberOfLines={1} className="text-xl font-bold text-gray-900">{shop.name}</Text>
          <View className="mt-0.5 flex-row flex-wrap items-center gap-x-3 gap-y-1">
            {Number(shop.is_verified) === 1 ? (
              <View className="flex-row items-center gap-1">
                <Ionicons name="checkmark-circle" size={14} color={COLORS.success} />
                <Text className="text-sm font-medium text-emerald-800">Verified</Text>
              </View>
            ) : null}
            <View className="flex-row items-center gap-1.5">
              <View className={`h-2 w-2 rounded-full ${open ? "bg-emerald-600" : "bg-gray-400"}`} />
              <Text className="text-sm text-gray-700">
                {open ? `Open now · closes ${clockLabel(shop.closing_time)}` : `Closed${days ? ` · ${days}, ${clockLabel(shop.open_time)}–${clockLabel(shop.closing_time)}` : ""}`}
              </Text>
            </View>
          </View>
        </View>
      </View>
      <Pressable onPress={() => router.push(`/shop/${shop.id}`)} accessibilityRole="link" className="min-h-11 flex-row items-center gap-1 rounded-lg border border-gray-300 bg-white px-3 active:bg-gray-50">
        <Ionicons name="open-outline" size={16} color={COLORS.text} />
        <Text className="text-sm font-semibold text-gray-800">View shop page</Text>
      </Pressable>
    </View>
  );
}

// ---------- figures ----------
function Figure({ label, value, detail, detailTone, onPress, style }) {
  const Box = onPress ? Pressable : View;
  return (
    <Box
      {...(onPress ? { onPress, accessibilityRole: "link" } : {})}
      style={style}
      className={`rounded-xl border border-gray-200 bg-white p-4 ${onPress ? "active:bg-gray-50" : ""}`}
    >
      <Text className="text-sm text-gray-600">{label}</Text>
      <Text className="mt-1 text-2xl font-semibold text-gray-900">{value}</Text>
      {detail ? <Text className={`mt-1 text-sm ${detailTone ?? "text-gray-600"}`}>{detail}</Text> : null}
    </Box>
  );
}

// ---------- column chart ----------
const pad = (n) => String(n).padStart(2, "0");
function buckets(range) {
  const now = new Date();
  if (range === "year") {
    return Array.from({ length: 12 }, (_, m) => ({ key: `${now.getFullYear()}-${pad(m + 1)}`, short: new Date(now.getFullYear(), m, 1).toLocaleDateString(undefined, { month: "short" }) }));
  }
  const start = range === "week"
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7))
    : new Date(now.getFullYear(), now.getMonth(), 1);
  const count = range === "week" ? 7 : new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    return {
      key: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      short: range === "week" ? d.toLocaleDateString(undefined, { weekday: "short" }) : String(d.getDate()),
      long: d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }),
    };
  });
}
const niceMax = (v) => {
  if (v <= 0) return 1;
  const step = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / step) * step;
};

function ColumnChart({ title, series, range, format, axisFormat }) {
  const [active, setActive] = useState(null);
  const slots = buckets(range);
  const byKey = Object.fromEntries((series ?? []).map((row) => [String(row.bucket).slice(0, range === "year" ? 7 : 10), row.value]));
  const values = slots.map((slot) => Number(byKey[slot.key]) || 0);
  const total = values.reduce((a, b) => a + b, 0);
  const top = niceMax(Math.max(...values));
  const peak = values.indexOf(Math.max(...values));
  const HEIGHT = 140;
  const shown = active ?? null;
  const labelEvery = slots.length > 12 ? 7 : 1;

  if (total === 0) {
    return (
      <View>
        <Text className="mb-3 text-sm font-semibold text-gray-800">{title}</Text>
        <View style={{ height: 120 }} className="items-center justify-center rounded-lg bg-gray-50">
          <Text className="text-sm text-gray-600">{range === "week" ? "Nothing yet this week." : range === "year" ? "Nothing yet this year." : "Nothing yet this month."}</Text>
        </View>
      </View>
    );
  }
  return (
    <View>
      <View className="mb-3 flex-row flex-wrap items-baseline justify-between gap-2">
        <Text className="text-sm font-semibold text-gray-800">{title}</Text>
        <Text className="text-sm text-gray-700">
          {shown !== null ? `${slots[shown].long ?? slots[shown].short}: ${format(values[shown])}` : `Total ${format(total)}`}
        </Text>
      </View>
      <View className="flex-row">
        {/* Axis: the top value and zero, recessive. */}
        <View style={{ height: HEIGHT, width: 40 }} className="justify-between">
          <Text className="text-xs text-gray-500">{axisFormat(top)}</Text>
          <Text className="text-xs text-gray-500">0</Text>
        </View>
        <View className="flex-1">
          <View style={{ height: HEIGHT }} className="flex-row items-end border-b border-gray-200">
            <View pointerEvents="none" style={{ position: "absolute", top: 7, left: 0, right: 0, height: 1, backgroundColor: "#F1F5F5" }} />
            {values.map((value, i) => (
              <Pressable
                key={slots[i].key}
                onPress={() => setActive(active === i ? null : i)}
                onHoverIn={() => setActive(i)}
                onHoverOut={() => setActive(null)}
                accessibilityRole="button"
                accessibilityLabel={`${slots[i].long ?? slots[i].short}: ${format(value)}`}
                style={{ flex: 1, height: HEIGHT, justifyContent: "flex-end", alignItems: "center", paddingHorizontal: 1 }}
              >
                {value > 0 && i === peak && shown === null ? (
                  <Text className="mb-1 text-xs font-semibold text-gray-700" numberOfLines={1}>{axisFormat(value)}</Text>
                ) : null}
                <View
                  style={{
                    width: "100%",
                    maxWidth: 24,
                    height: value > 0 ? Math.max(3, (value / top) * (HEIGHT - 22)) : 0,
                    backgroundColor: shown === i ? "#0B5F59" : COLORS.primary,
                    borderTopLeftRadius: 4,
                    borderTopRightRadius: 4,
                  }}
                />
              </Pressable>
            ))}
          </View>
          <View className="mt-1 flex-row">
            {slots.map((slot, i) => (
              <Text key={slot.key} style={{ flex: 1 }} className="text-center text-xs text-gray-500" numberOfLines={1}>
                {i % labelEvery === 0 || i === slots.length - 1 ? slot.short : ""}
              </Text>
            ))}
          </View>
        </View>
      </View>
    </View>
  );
}

// The charts, with their own range switch: switching reloads only the
// charts, keeping the last ones on screen meanwhile (the page doesn't jump).
function ActivityCard({ initial, isDesktop }) {
  const [range, setRange] = useState("month");
  const [charts, setCharts] = useState(initial);
  const [shownRange, setShownRange] = useState("month");
  const fetched = useFetch(range === "month" && shownRange === "month" ? null : `/business/dashboard?only=charts&range=${range}`);
  if (fetched.data?.charts && fetched.data.range === range && shownRange !== range) {
    setCharts(fetched.data.charts);
    setShownRange(range);
  }
  const switching = range !== shownRange;
  const half = isDesktop ? { flex: 1, minWidth: 0 } : undefined;
  return (
    <View className="mt-6 rounded-xl border border-gray-200 bg-white p-4">
      <View className="mb-4 flex-row flex-wrap items-center justify-between gap-3">
        <View className="flex-row items-center gap-2">
          <Text accessibilityRole="header" className="text-base font-bold text-gray-900">Activity</Text>
          {switching ? <ActivityIndicator size="small" color={COLORS.primary} /> : null}
        </View>
        <View className="flex-row rounded-lg border border-gray-200 p-0.5">
          {RANGES.map((item) => (
            <Pressable
              key={item.key}
              onPress={() => setRange(item.key)}
              accessibilityRole="button"
              accessibilityState={{ selected: range === item.key }}
              accessibilityLabel={`Show this ${item.label.toLowerCase()}`}
              className={`min-h-10 justify-center rounded-md px-3 ${range === item.key ? "bg-gray-100" : ""}`}
            >
              <Text className={`text-sm ${range === item.key ? "font-semibold text-gray-900" : "text-gray-600"}`}>{`This ${item.label.toLowerCase()}`}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      {fetched.error && switching ? <Text className="mb-3 text-sm text-red-800">{`Couldn't load: ${fetched.error}`}</Text> : null}
      <View className={isDesktop ? "flex-row gap-8" : "gap-8"} style={{ opacity: switching ? 0.5 : 1 }}>
        <View style={half}>
          <ColumnChart title="Earnings" series={charts.earnings} range={shownRange} format={peso} axisFormat={compactPeso} />
        </View>
        <View style={half}>
          <ColumnChart title="Repair requests" series={charts.requests} range={shownRange} format={(v) => plural(v, "request")} axisFormat={(v) => String(v)} />
        </View>
      </View>
    </View>
  );
}

// ---------- page ----------
export default function BusinessDashboard() {
  const router = useRouter();
  const { isMobile, isDesktop, horizontalPadding } = useResponsive();
  const { data, error, loading, refreshing, refresh } = useFetch("/business/dashboard");

  if (loading) {
    return <View className="flex-1 items-center justify-center bg-gray-50"><ActivityIndicator size="large" color={COLORS.primary} /></View>;
  }
  if (!data) {
    return (
      <View className="flex-1 items-center justify-center bg-gray-50 p-6">
        <Text className="mb-4 text-center text-base text-gray-700">{error || "The dashboard couldn't load."}</Text>
        <Button title="Try again" onPress={refresh} loading={refreshing} />
      </View>
    );
  }
  if (!data.todo || !data.charts) {
    // An older server without these fields (restart it after updating).
    return (
      <View className="flex-1 items-center justify-center bg-gray-50 p-6">
        <Text className="mb-4 max-w-md text-center text-base text-gray-700">{"The dashboard needs the latest server. Restart the server, then try again."}</Text>
        <Button title="Try again" onPress={refresh} loading={refreshing} />
      </View>
    );
  }

  const items = data.todo.items ?? [];
  const waiting = data.todo.waiting ?? {};
  const month = data.month ?? {};
  const stages = data.stages ?? {};
  const speed = data.speed ?? {};
  const customers = data.customers ?? { new: 0, returning: 0 };
  const team = data.team ?? [];
  const change = month.earned_last_month > 0 ? Math.round(((month.earned - month.earned_last_month) / month.earned_last_month) * 100) : null;
  const waitingParts = [
    waiting.approval ? `${waiting.approval} to approve a quotation` : null,
    waiting.deposit ? `${waiting.deposit} to pay a deposit` : null,
  ].filter(Boolean);
  const tileWidth = isMobile ? "48.5%" : "23.8%";

  const todoPanel = (
    <Panel title="To do" count={items.length || null} action="All repairs" onAction={() => router.push("/business/repairs")}>
      {items.length ? items.map((item, index) => {
        const due = item.due ? deadline(item.due) : null;
        const detail = [item.device, item.client, `#${item.request_id}`].filter(Boolean).join(" · ");
        return (
          <Row key={item.key} first={index === 0} onPress={() => router.push(item.link)} label={`${item.title}. ${detail}`}>
            <Ionicons name={TODO_ICONS[item.kind] || "ellipse-outline"} size={20} color={COLORS.text} />
            <View className="min-w-0 flex-1">
              <Text className="text-base font-semibold text-gray-900">{item.title}</Text>
              <Text numberOfLines={1} className="text-sm text-gray-600">{detail}</Text>
            </View>
            {due ? <Tag tone={due.tone} text={due.text} /> : <Text className="text-sm text-gray-500">{age(item.since)}</Text>}
          </Row>
        );
      }) : <Empty text="You're all caught up. New requests and next steps show up here." />}
      {waitingParts.length ? (
        <Text className="border-t border-gray-100 px-4 py-3 text-sm text-gray-600">{`Waiting on clients: ${waitingParts.join(", ")}.`}</Text>
      ) : null}
    </Panel>
  );

  const dueSoonPanel = (
    <Panel title="Due soon">
      {(data.due_soon ?? []).length ? data.due_soon.map((row, index) => {
        const due = deadline(row.ready_by, "Ready by");
        return (
          <Row key={row.request_id} first={index === 0} onPress={() => router.push(`/business/repairs/${row.request_id}`)} label={`${row.device || "Repair"} #${row.request_id}, ${due?.text}`}>
            <View className="min-w-0 flex-1">
              <Text numberOfLines={1} className="text-sm font-semibold text-gray-900">{row.device || "Repair"} <Text className="font-normal text-gray-500">#{row.request_id}</Text></Text>
              <Text numberOfLines={1} className="text-sm text-gray-600">{row.client}</Text>
            </View>
            {due ? <Tag tone={due.tone} text={due.text} /> : null}
          </Row>
        );
      }) : <Empty text="No repairs due in the next 3 days." />}
    </Panel>
  );

  const messagesPanel = (
    <Panel title="Messages" count={(data.messages ?? []).length || null} action="All" onAction={() => router.push("/business/messages")}>
      {(data.messages ?? []).length ? data.messages.map((row, index) => (
        <Row key={row.chat_id} first={index === 0} onPress={() => router.push(`/chat/${row.chat_id}`)} label={`${row.client}: ${row.last_text}`}>
          <View className="min-w-0 flex-1">
            <Text numberOfLines={1} className="text-sm font-semibold text-gray-900">
              {row.client}{row.request_id ? <Text className="font-normal text-gray-500">{` · #${row.request_id}`}</Text> : null}
            </Text>
            <Text numberOfLines={1} className="text-sm text-gray-600">{row.last_text || "New message"}</Text>
          </View>
          <View className="min-w-5 items-center rounded-full bg-primary px-1.5 py-0.5">
            <Text className="text-xs font-bold text-white">{row.unread}</Text>
          </View>
        </Row>
      )) : <Empty text="No unread messages." />}
    </Panel>
  );

  const total = customers.new + customers.returning;

  return (
    <ScrollView
      className="flex-1 bg-gray-50"
      contentContainerStyle={{ paddingTop: isMobile ? 16 : 28, paddingBottom: 40, paddingHorizontal: horizontalPadding, maxWidth: 1200, width: "100%", alignSelf: "center" }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={COLORS.primary} />}
    >
      <ShopHeader shop={data.shop} router={router} isMobile={isMobile} />

      {error ? <Text accessibilityRole="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{`Couldn't refresh: ${error}.`}</Text> : null}

      {/* Alerts: only when something is wrong. */}
      {(data.alerts ?? []).map((alert) => (
        <Pressable
          key={alert.key}
          onPress={() => router.push(alert.link)}
          accessibilityRole="link"
          className="mb-3 flex-row items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 active:bg-red-100"
        >
          <Ionicons name="alert-circle-outline" size={20} color="#B91C1C" />
          <Text className="min-w-0 flex-1 text-sm text-red-900">{alert.text}</Text>
          <Text className="text-sm font-semibold text-red-900">{alert.action}</Text>
          <Ionicons name="chevron-forward" size={16} color="#B91C1C" />
        </Pressable>
      ))}

      {/* Work: to-do, due soon, messages. */}
      <View className={`mt-1 ${isDesktop ? "flex-row items-start gap-4" : "gap-4"}`}>
        <View style={isDesktop ? { flex: 2, minWidth: 0 } : undefined}>{todoPanel}</View>
        <View style={isDesktop ? { flex: 1, minWidth: 0 } : undefined} className="gap-4">
          {dueSoonPanel}
          {messagesPanel}
        </View>
      </View>

      {/* Figures */}
      <View className="mt-6 flex-row flex-wrap justify-between gap-y-3">
        <Figure
          style={{ width: tileWidth }}
          label="Earnings this month"
          value={peso(month.earned)}
          detail={change === null ? "Online and cash" : `${change >= 0 ? "+" : ""}${change}% vs last month`}
          detailTone={change === null ? undefined : change >= 0 ? "text-emerald-800" : "text-red-800"}
        />
        <Figure
          style={{ width: tileWidth }}
          label="Repairs in progress"
          value={String(stages.in_progress ?? 0)}
          detail={`${stages.new_requests ?? 0} new · ${stages.awaiting_payment ?? 0} awaiting payment · ${stages.completed_month ?? 0} done this month`}
          onPress={() => router.push("/business/repairs")}
        />
        <Figure
          style={{ width: tileWidth }}
          label="Rating"
          value={month.reviews ? `${Number(month.rating).toFixed(1)} ★` : "No reviews"}
          detail={month.reviews ? plural(month.reviews, "review") : "Reviews come after completed repairs"}
          onPress={() => router.push("/business/reviews")}
        />
        <Figure
          style={{ width: tileWidth }}
          label="Speed (last 90 days)"
          value={speed.avg_days !== null && speed.avg_days !== undefined ? `${speed.avg_days} days` : "No data yet"}
          detail={speed.with_date ? `${speed.on_time} of ${speed.with_date} done by the ready-by date` : "Average time to finish a repair"}
        />
      </View>

      {/* Charts: one range switch for both. */}
      <ActivityCard initial={data.charts} isDesktop={isDesktop} />

      {/* Top services, customers, team */}
      <View className={`mt-6 ${isDesktop ? "flex-row items-start gap-4" : "gap-4"}`}>
        <Panel title="Top services" style={isDesktop ? { flex: 2, minWidth: 0 } : undefined} action="Services" onAction={() => router.push("/business/services")}>
          {(data.top_services ?? []).length ? (
            <View className="gap-3 p-4">
              {data.top_services.map((row) => {
                const max = data.top_services[0].requests || 1;
                return (
                  <View key={row.id} accessibilityLabel={`${row.name}: ${plural(row.requests, "request")}`}>
                    <Text numberOfLines={1} className="mb-1 text-sm text-gray-800">{row.name}</Text>
                    <View className="flex-row items-center gap-2">
                      <View style={{ width: `${Math.max(4, (row.requests / max) * 85)}%`, height: 12, backgroundColor: COLORS.primary, borderTopRightRadius: 4, borderBottomRightRadius: 4 }} />
                      <Text className="text-sm font-semibold text-gray-700">{row.requests}</Text>
                    </View>
                  </View>
                );
              })}
            </View>
          ) : <Empty text="Your most requested services will show here." />}
        </Panel>

        <Panel title="Customers this month" style={isDesktop ? { flex: 1, minWidth: 0 } : undefined}>
          {total ? (
            <View className="p-4">
              <View className="h-3 flex-row overflow-hidden rounded-full" accessibilityLabel={`${customers.new} new, ${customers.returning} returning`}>
                {customers.new ? <View style={{ flex: customers.new, backgroundColor: NEW_COLOR }} /> : null}
                {customers.new && customers.returning ? <View style={{ width: 2, backgroundColor: "#fff" }} /> : null}
                {customers.returning ? <View style={{ flex: customers.returning, backgroundColor: RETURNING_COLOR }} /> : null}
              </View>
              <View className="mt-3 gap-2">
                {[["New", customers.new, NEW_COLOR], ["Returning", customers.returning, RETURNING_COLOR]].map(([label, value, color]) => (
                  <View key={label} className="flex-row items-center gap-2">
                    <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: color }} />
                    <Text className="flex-1 text-sm text-gray-700">{label}</Text>
                    <Text className="text-sm font-semibold text-gray-900">{value}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : <Empty text="No customers yet this month." />}
        </Panel>

        <Panel title="Team" style={isDesktop ? { flex: 1, minWidth: 0 } : undefined} action="Employees" onAction={() => router.push("/business/employees")}>
          {team.length ? team.map((member, index) => (
            <View key={member.id} className={`flex-row items-center gap-3 px-4 py-3 ${index ? "border-t border-gray-100" : ""}`}>
              <View className="min-w-0 flex-1">
                <Text numberOfLines={1} className="text-sm font-semibold text-gray-900">{member.first_name}</Text>
                <Text numberOfLines={1} className="text-sm text-gray-600">{member.role}</Text>
              </View>
              <Text className="text-sm text-gray-700">{member.open_repairs ? plural(member.open_repairs, "open repair") : "Free"}</Text>
            </View>
          )) : <Empty text="Add employees to assign repairs to them." />}
        </Panel>
      </View>
    </ScrollView>
  );
}
