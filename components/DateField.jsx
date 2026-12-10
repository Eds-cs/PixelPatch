// components/DateField.jsx
//
// Universal date / time field built on react-native-ui-datepicker (MIT).
// That library is pure JS — no native module and no config plugin — so the
// same calendar renders on web, iOS and Android and still runs in Expo Go.
// @react-native-community/datetimepicker was rejected here because it has no
// usable web target.
//
// Since 2026-12-10 (QA) dates use our own month calendar (MonthCalendar
// below) instead of the library's: the library's arrows and year list page
// back to year 0 and only grey out what's out of range. Ours never shows a
// month or year outside minDate..maxDate (a birthday lists only the last 100
// years; a repair date can't go before today), and days outside the range
// can't be picked. Times still use the library's wheels.
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import DateTimePicker, { useDefaultStyles } from "react-native-ui-datepicker";
import { Ionicons } from "@expo/vector-icons";

import Modal from "./Modal";
import Button from "./Button";
import { COLORS } from "../constants/theme";

const pad = (n) => String(n).padStart(2, "0");

/** Date -> "YYYY-MM-DD" using local time, so the day never shifts via UTC. */
export const toDateString = (d) =>
  d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : "";

/** Date -> "HH:mm" */
export const toTimeString = (d) => (d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : "");

/** Parses "YYYY-MM-DD" / "HH:mm" back into a Date without UTC drift. */
const parseValue = (value, mode) => {
  if (!value) return new Date();

  if (value instanceof Date) return new Date(value.getTime());
  if (typeof value === "number") return new Date(value);
  if (typeof value === "object" && typeof value.toDate === "function") {
    return value.toDate();
  }

  if (mode === "time") {
    const [h, m] = String(value).split(":").map(Number);
    const d = new Date();
    if (Number.isFinite(h)) d.setHours(h, Number.isFinite(m) ? m : 0, 0, 0);
    return d;
  }

  const [y, mo, day] = String(value).split("-").map(Number);
  if (Number.isFinite(y) && Number.isFinite(mo) && Number.isFinite(day)) {
    return new Date(y, mo - 1, day);
  }
  return new Date();
};

const displayDate = (value) => {
  if (!value) return "";
  const d = parseValue(value, "date");
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
};

// "18:30" -> "6:30 PM"
const displayTime = (value) => {
  const d = parseValue(value, "time");
  const h = d.getHours();
  return `${h % 12 || 12}:${pad(d.getMinutes())} ${h < 12 ? "AM" : "PM"}`;
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const YEAR_ROW_HEIGHT = 52;

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const sameDay = (a, b) => Boolean(a && b) && toDateString(a) === toDateString(b);
const monthIndex = (year, month) => year * 12 + month;

/** First and last year the calendar offers. Open ends get 100 years back / 5 ahead. */
function yearBounds(minDay, maxDay) {
  const thisYear = new Date().getFullYear();
  const maxYear = maxDay ? maxDay.getFullYear() : Math.max(minDay ? minDay.getFullYear() : thisYear, thisYear) + 5;
  const minYear = minDay ? minDay.getFullYear() : maxYear - 100;
  return { minYear, maxYear };
}

/** The month to show for `date`, moved inside the allowed range. */
function viewFor(date, minDay, maxDay) {
  let view = { year: date.getFullYear(), month: date.getMonth() };
  const index = monthIndex(view.year, view.month);
  if (minDay && index < monthIndex(minDay.getFullYear(), minDay.getMonth())) view = { year: minDay.getFullYear(), month: minDay.getMonth() };
  if (maxDay && index > monthIndex(maxDay.getFullYear(), maxDay.getMonth())) view = { year: maxDay.getFullYear(), month: maxDay.getMonth() };
  return view;
}

/**
 * A month of days with its own header. `panel` is "day", "year" or "month":
 * the header opens the year list, a year opens its months, a month its days.
 * Only years and months that hold an allowed day are listed.
 */
function MonthCalendar({ selected, onSelect, view, setView, panel, setPanel, minDay, maxDay, canPickYear, canPickMonth }) {
  const today = startOfDay(new Date());
  const { minYear, maxYear } = yearBounds(minDay, maxDay);
  const minIndex = minDay ? monthIndex(minDay.getFullYear(), minDay.getMonth()) : -Infinity;
  const maxIndex = maxDay ? monthIndex(maxDay.getFullYear(), maxDay.getMonth()) : Infinity;
  const current = monthIndex(view.year, view.month);
  const canPrev = current - 1 >= Math.max(minIndex, monthIndex(minYear, 0));
  const canNext = current + 1 <= Math.min(maxIndex, monthIndex(maxYear, 11));
  const step = (delta) => {
    const index = current + delta;
    setView({ year: Math.floor(index / 12), month: index % 12 });
  };

  // Birthdays (a range in the past) list the newest years first.
  const years = [];
  for (let y = minYear; y <= maxYear; y += 1) years.push(y);
  if (maxYear <= today.getFullYear()) years.reverse();

  // The year list opens scrolled to the year on screen.
  const yearScroll = useRef(null);
  useEffect(() => {
    if (panel !== "year") return undefined;
    const row = Math.floor(Math.max(0, years.indexOf(view.year)) / 4);
    const timer = setTimeout(() => yearScroll.current?.scrollTo({ y: Math.max(0, (row - 1) * YEAR_ROW_HEIGHT), animated: false }), 0);
    return () => clearTimeout(timer);
    // Only when the list opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel]);

  const navButton = (icon, label, enabled, onPress) => (
    <Pressable
      onPress={onPress}
      disabled={!enabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      className={`h-11 w-11 items-center justify-center rounded-full border ${enabled ? "border-gray-300 bg-white active:bg-gray-50" : "border-gray-100 bg-gray-50"}`}
    >
      <Ionicons name={icon} size={20} color={enabled ? COLORS.primary : "#D1D5DB"} />
    </Pressable>
  );

  const headerTappable = canPickYear || canPickMonth;
  const header = (
    <View className="mb-3 flex-row items-center justify-between gap-2">
      {panel === "day" ? navButton("chevron-back", "Previous month", canPrev, () => step(-1)) : <View className="h-11 w-11" />}
      <Pressable
        onPress={() => setPanel(panel === "day" ? (canPickYear ? "year" : "month") : "day")}
        disabled={!headerTappable}
        accessibilityRole="button"
        accessibilityLabel={panel === "day" ? `${MONTHS[view.month]} ${view.year}. Choose another month or year` : "Back to the days"}
        className="min-h-11 flex-row items-center gap-1 rounded-lg px-3 active:bg-gray-100"
      >
        <Text className="text-base font-semibold text-gray-900">
          {panel === "year" ? "Choose a year" : panel === "month" ? `${view.year}` : `${MONTHS[view.month]} ${view.year}`}
        </Text>
        {headerTappable ? <Ionicons name={panel === "day" ? "chevron-down" : "chevron-up"} size={16} color={COLORS.textMuted} /> : null}
      </Pressable>
      {panel === "day" ? navButton("chevron-forward", "Next month", canNext, () => step(1)) : <View className="h-11 w-11" />}
    </View>
  );

  if (panel === "year") {
    return (
      <View>
        {header}
        <ScrollView ref={yearScroll} style={{ maxHeight: YEAR_ROW_HEIGHT * 5 }} nestedScrollEnabled>
          <View className="flex-row flex-wrap">
            {years.map((year) => {
              // Filled: the chosen day's year. Outlined: the year on screen
              // (nothing is chosen until a day is tapped).
              const on = Boolean(selected) && selected.getFullYear() === year;
              const viewing = !on && year === view.year;
              return (
                <View key={year} style={{ width: "25%", height: YEAR_ROW_HEIGHT }} className="p-1">
                  <Pressable
                    onPress={() => {
                      // Keep the month when that year allows it.
                      setView(viewFor(new Date(year, view.month, 1), minDay, maxDay));
                      setPanel(canPickMonth ? "month" : "day");
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    className={`flex-1 items-center justify-center rounded-lg ${on ? "bg-primary" : viewing ? "border border-primary active:bg-teal-50" : "active:bg-gray-100"}`}
                  >
                    <Text className={`text-base ${on ? "font-semibold text-white" : viewing ? "font-semibold text-primary" : "text-gray-800"}`}>{year}</Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        </ScrollView>
      </View>
    );
  }

  if (panel === "month") {
    const months = MONTHS.map((name, month) => ({ name, month })).filter(({ month }) => {
      const index = monthIndex(view.year, month);
      return index >= minIndex && index <= maxIndex;
    });
    return (
      <View>
        {header}
        <View className="flex-row flex-wrap">
          {months.map(({ name, month }) => {
            const on = Boolean(selected) && selected.getFullYear() === view.year && selected.getMonth() === month;
            const viewing = !on && month === view.month;
            return (
              <View key={name} style={{ width: "33.33%", height: YEAR_ROW_HEIGHT }} className="p-1">
                <Pressable
                  onPress={() => {
                    setView({ year: view.year, month });
                    setPanel("day");
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  className={`flex-1 items-center justify-center rounded-lg ${on ? "bg-primary" : viewing ? "border border-primary active:bg-teal-50" : "active:bg-gray-100"}`}
                >
                  <Text className={`text-base ${on ? "font-semibold text-white" : viewing ? "font-semibold text-primary" : "text-gray-800"}`}>{name.slice(0, 3)}</Text>
                </Pressable>
              </View>
            );
          })}
        </View>
      </View>
    );
  }

  const first = new Date(view.year, view.month, 1);
  const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();
  const cells = [...Array(first.getDay()).fill(null)];
  for (let day = 1; day <= daysInMonth; day += 1) cells.push(new Date(view.year, view.month, day));
  while (cells.length % 7) cells.push(null);

  return (
    <View>
      {header}
      <View className="mb-1 flex-row">
        {WEEKDAYS.map((name) => (
          <Text key={name} style={{ width: `${100 / 7}%` }} className="text-center text-xs font-medium text-gray-500">
            {name}
          </Text>
        ))}
      </View>
      <View className="flex-row flex-wrap">
        {cells.map((date, index) => {
          if (!date) return <View key={`blank-${index}`} style={{ width: `${100 / 7}%`, height: 44 }} />;
          const outside = (minDay && date < minDay) || (maxDay && date > maxDay);
          const on = sameDay(date, selected);
          const isToday = sameDay(date, today);
          return (
            <View key={toDateString(date)} style={{ width: `${100 / 7}%`, height: 44 }} className="items-center justify-center">
              <Pressable
                onPress={() => onSelect(date)}
                disabled={outside}
                accessibilityRole="button"
                accessibilityLabel={date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
                accessibilityState={{ selected: on, disabled: outside }}
                className={`h-10 w-10 items-center justify-center rounded-full ${
                  on ? "bg-primary" : isToday && !outside ? "border border-primary active:bg-teal-50" : outside ? "" : "active:bg-gray-100"
                }`}
              >
                <Text
                  className={`text-base ${on ? "font-semibold text-white" : outside ? "text-gray-300 line-through" : isToday ? "font-semibold text-primary" : "text-gray-900"}`}
                >
                  {date.getDate()}
                </Text>
              </Pressable>
            </View>
          );
        })}
      </View>
      {(minDay || maxDay) && !(minDay && maxDay && maxDay - minDay > 366 * 24 * 60 * 60 * 1000) ? (
        <Text className="mt-2 text-xs text-gray-500">
          {minDay && maxDay
            ? `Choose a day from ${minDay.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })} to ${maxDay.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}.`
            : minDay
              ? `Choose ${sameDay(minDay, today) ? "today" : minDay.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })} or a later day.`
              : `Choose ${maxDay.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })} or an earlier day.`}
        </Text>
      ) : null}
    </View>
  );
}

export default function DateField({
  label,
  value,
  onChange,
  mode = "date", // "date" | "time"
  placeholder,
  error,
  minDate,
  maxDate,
  disableMonthPicker = false,
  disableYearPicker = false,
  // Where the calendar opens while no value is set (defaults to today).
  defaultDate,
  // "day" | "month" | "year": the view the calendar opens on. Use "year" for
  // dates far in the past, such as birthdays.
  initialView = "day",
  className = "",
}) {
  const isTime = mode === "time";
  const defaultStyles = useDefaultStyles("light");
  // The library only draws the time wheels now; teal for the selection.
  const styles = {
    ...defaultStyles,
    selected: { ...defaultStyles.selected, backgroundColor: COLORS.primary },
  };
  // Days outside minDate..maxDate can't be picked.
  const minDay = !isTime && minDate ? startOfDay(parseValue(minDate, "date")) : null;
  const maxDay = !isTime && maxDate ? startOfDay(parseValue(maxDate, "date")) : null;

  // The chosen day, or null until the user taps one. A date field with no
  // value never starts with a day chosen: Confirm used to save the starting
  // date (e.g. Jan 1, 2000 for birthdays) when nothing was picked. Times
  // always have a value on the wheels.
  const initialDraft = () => (value || isTime ? parseValue(value || defaultDate, mode) : null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(initialDraft);
  // The month on screen and whether the days, the year list or the months show.
  const [view, setView] = useState(() => ({ year: new Date().getFullYear(), month: new Date().getMonth() }));
  const [panel, setPanel] = useState("day");

  const openPicker = () => {
    const start = initialDraft();
    setDraft(start);
    if (!isTime) {
      // Until a day is chosen, the calendar opens at defaultDate (or today)
      // without showing it as selected.
      setView(viewFor(start ?? parseValue(defaultDate, "date"), minDay, maxDay));
      setPanel(!start && initialView === "year" && !disableYearPicker ? "year" : !start && initialView === "month" && !disableMonthPicker ? "month" : "day");
    }
    setOpen(true);
  };

  const inRange = (d) => {
    const day = startOfDay(d);
    return !(minDay && day < minDay) && !(maxDay && day > maxDay);
  };

  const confirm = () => {
    if (!draft) return;
    if (!isTime && !inRange(draft)) return;
    onChange(isTime ? toTimeString(draft) : toDateString(draft));
    setOpen(false);
  };

  const shown = value ? (isTime ? displayTime(value) : displayDate(value)) : "";

  return (
    <View className={`mb-4 ${className}`}>
      {label ? (
        <Text className="mb-1.5 text-sm font-medium text-gray-700">{label}</Text>
      ) : null}

      <Pressable
        onPress={openPicker}
        accessibilityRole="button"
        accessibilityLabel={label ? `${label}: ${shown || "not set"}` : "Choose a date"}
        className={`h-12 flex-row items-center rounded-lg border bg-white px-4 active:bg-gray-50 ${
          error ? "border-red-500" : "border-gray-300"
        }`}
      >
        <Ionicons
          name={isTime ? "time-outline" : "calendar-outline"}
          size={18}
          color={COLORS.textMuted}
        />
        <Text className={`ml-3 flex-1 text-base ${shown ? "text-gray-900" : "text-gray-500"}`}>
          {shown || placeholder || (isTime ? "Select a time" : "Select a date")}
        </Text>
        <Ionicons name="chevron-down" size={16} color={COLORS.textMuted} />
      </Pressable>

      {error ? <Text className="mt-1 text-sm text-red-600">{error}</Text> : null}

      <Modal
        visible={open}
        onClose={() => setOpen(false)}
        title={label || (isTime ? "Select a time" : "Select a date")}
        footer={<Button title="Confirm" onPress={confirm} disabled={!draft || (!isTime && !inRange(draft))} />}
      >
        {isTime ? (
          // Times (e.g. shop opening hours) show only the hour/minute wheels.
          <DateTimePicker
            mode="single"
            date={draft ?? new Date()}
            onChange={({ date }) => date && setDraft(parseValue(date, mode))}
            timePicker
            initialView="time"
            hideHeader
            use12Hours
            styles={styles}
          />
        ) : (
          <MonthCalendar
            selected={draft}
            onSelect={(date) => setDraft(date)}
            view={view}
            setView={setView}
            panel={panel}
            setPanel={setPanel}
            minDay={minDay}
            maxDay={maxDay}
            canPickYear={!disableYearPicker}
            canPickMonth={!disableMonthPicker}
          />
        )}
      </Modal>
    </View>
  );
}
