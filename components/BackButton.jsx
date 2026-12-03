// components/BackButton.jsx
// The one back control in PixelPatch, the same on Android, iOS and web, at
// the top left of every screen that isn't a starting point (tabs, portal
// dashboards and their menu pages). Screens don't use stack title bars or
// their own arrows.
//
// `fallback`: where to go when this screen has nothing to go back to (a link
// opened directly, or a reloaded web page). `onPress`: replaces going back,
// for steps inside one screen (a wizard step, a drill-down view).
import { Pressable, Text } from "react-native";
import { useNavigation, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { COLORS } from "../constants/theme";

// Whether there's an earlier page to go back to. Drawers (business, staff
// and admin portals) only use their own page history (backBehavior
// "history"), so Back never leaves the portal. Stacks look at the pages below
// this one, and below the group it's in (e.g. the page that opened sign-in).
function hasEarlierPage(navigation) {
  const state = navigation?.getState?.();
  if (!state) return false;
  if (state.type !== "stack") {
    const visited = (state.history ?? []).filter((entry) => entry.type === "route");
    return visited.length > 1;
  }
  if (state.index > 0) return true;
  const parent = navigation.getParent?.()?.getState?.();
  return parent?.type === "stack" && parent.index > 0;
}

export default function BackButton({ fallback = "/", onPress, label = "Back", disabled = false, className = "mb-2" }) {
  const router = useRouter();
  const navigation = useNavigation();

  const goBack = () => {
    if (onPress) return onPress();
    if (hasEarlierPage(navigation)) navigation.goBack();
    else router.replace(fallback);
  };

  return (
    <Pressable
      onPress={goBack}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      className={`-ml-2 min-h-11 flex-row items-center self-start rounded-lg py-2 pl-1 pr-3 active:bg-gray-100 ${
        disabled ? "opacity-50" : ""
      } ${className}`}
    >
      <Ionicons name="chevron-back" size={22} color={COLORS.text} />
      <Text className="ml-0.5 text-base font-semibold text-gray-900">{label}</Text>
    </Pressable>
  );
}
