import { AppRoot } from '@fixzeo/app-shell';
import { SplashScreen } from 'expo-router';

// Keep the splash up until the saved session and language are loaded.
SplashScreen.preventAutoHideAsync();

// Public values only (see .env.example). Expo inlines EXPO_PUBLIC_* at build time.
const env = {
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL,
  supabasePublishableKey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
};

export default function RootLayout() {
  return <AppRoot role="pro" env={env} />;
}
