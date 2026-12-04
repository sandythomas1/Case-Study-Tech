import {
  GoogleSignin,
  isSuccessResponse,
} from "@react-native-google-signin/google-signin";
import type { GoogleButtonProps } from "./googleButtonProps";
import { GoogleSignInButton } from "./GoogleSignInButton";
export function GoogleButton({ onCredential, onError, busy }: GoogleButtonProps) {
  async function signIn() {
    try {
      const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
      if (!webClientId) throw new Error("Configuration unavailable");
      GoogleSignin.configure({
        webClientId,
        iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
        offlineAccess: false,
      });
      await GoogleSignin.hasPlayServices();
      const response = await GoogleSignin.signIn();
      if (isSuccessResponse(response) && response.data.idToken)
        onCredential(response.data.idToken);
    } catch {
      onError("unreachable");
    }
  }
  return (
    <GoogleSignInButton
      busy={busy}
      onPress={() => {
        void signIn();
      }}
    />
  );
}
export async function signOutGoogle() {
  await GoogleSignin.signOut();
}
