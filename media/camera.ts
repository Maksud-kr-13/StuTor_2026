import * as ImagePicker from "expo-image-picker";
import { Platform } from "react-native";

export type ChatCameraApi = Pick<
  typeof ImagePicker,
  "requestCameraPermissionsAsync" | "launchCameraAsync"
>;

export type ChatCameraOutcome =
  | { kind: "captured"; asset: ImagePicker.ImagePickerAsset }
  | { kind: "cancelled" }
  | { kind: "denied"; message: string }
  | { kind: "unavailable"; message: string };

export const CHAT_CAMERA_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ["images"],
  allowsMultipleSelection: false,
  allowsEditing: false,
  quality: 0.88,
  exif: false,
  base64: false,
  legacy: false,
};

const deniedMessage =
  "Allow camera access to take a study photo in chat, then try again.";

function unavailableMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return `Camera unavailable: ${error.message}`;
  }
  return "Camera unavailable on this device. Choose a photo instead.";
}

/**
 * Opens the camera without reading a library or selecting Documents.
 * On Web, do not await a permission request before launchCameraAsync: the
 * browser's capture input must be opened within the original user gesture.
 */
export async function captureChatPhoto(
  api: ChatCameraApi = ImagePicker,
  platform: string = Platform.OS,
): Promise<ChatCameraOutcome> {
  if (platform !== "web") {
    let permission: ImagePicker.CameraPermissionResponse;
    try {
      permission = await api.requestCameraPermissionsAsync();
    } catch (error) {
      return { kind: "unavailable", message: unavailableMessage(error) };
    }
    if (!permission.granted) {
      return {
        kind: "denied",
        message:
          permission.canAskAgain === false
            ? "Camera access is off. Enable Camera for StuTor in system settings, then try again."
            : deniedMessage,
      };
    }
  }

  try {
    const result = await api.launchCameraAsync(CHAT_CAMERA_OPTIONS);
    if (result.canceled) return { kind: "cancelled" };
    const asset = result.assets?.[0];
    if (!asset?.uri) {
      return {
        kind: "unavailable",
        message:
          "The camera returned no usable photo. Try again or choose a photo instead.",
      };
    }
    return { kind: "captured", asset };
  } catch (error) {
    return { kind: "unavailable", message: unavailableMessage(error) };
  }
}
