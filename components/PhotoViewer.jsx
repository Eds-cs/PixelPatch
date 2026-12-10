// components/PhotoViewer.jsx
// Shows one photo full size over everything, on a dark backdrop. Tap the
// backdrop, the Close button or the back button to close it. Used by the
// device form (tapping a device photo views it; "Change photo" replaces it).
import { Image, Modal as RNModal, Pressable, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

export default function PhotoViewer({ uri, visible, onClose, title = "Photo" }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  // Room for the photo: the window less the safe areas, the top bar and a margin.
  const maxWidth = Math.max(0, width - insets.left - insets.right - 32);
  const maxHeight = Math.max(0, height - insets.top - insets.bottom - 120);

  return (
    <RNModal visible={visible && Boolean(uri)} transparent animationType="fade" onRequestClose={onClose} accessibilityViewIsModal>
      <View className="flex-1 bg-black" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <View className="flex-row items-center justify-between px-4 py-2">
          <Text numberOfLines={1} className="flex-1 text-base font-semibold text-white">{title}</Text>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close photo"
            className="h-11 flex-row items-center gap-1.5 rounded-full bg-white/10 px-4 active:bg-white/20"
          >
            <Ionicons name="close" size={20} color="#FFFFFF" />
            <Text className="text-sm font-semibold text-white">Close</Text>
          </Pressable>
        </View>
        <Pressable onPress={onClose} accessibilityLabel="Close photo" className="flex-1 items-center justify-center px-4">
          <Image
            source={{ uri }}
            resizeMode="contain"
            style={{ width: maxWidth, height: maxHeight }}
            accessibilityLabel={title}
            accessibilityIgnoresInvertColors
          />
        </Pressable>
      </View>
    </RNModal>
  );
}
