import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Linking from 'expo-linking';
import { baseUrl } from './api';

// A link that opens a screen of this app.
// Linking.createURL isn't reliable for a published app inside Expo Go (see its docs),
// so there we build the permanent link ourselves. exps:// = https, which mobile data needs.
export function appLink(path: string): string {
  const publishedInExpoGo =
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient && !Constants.expoGoConfig?.developer;
  if (!publishedInExpoGo) return Linking.createURL(path);
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  const runtime = Constants.expoConfig?.runtimeVersion ?? 'exposdk:58.0.0';
  return `exps://u.expo.dev/${projectId}/--/${path}?channel-name=main&runtime-version=${runtime}`;
}

// What friends get: a normal web link, so chat apps make it tappable.
export const inviteLink = (code: string) => `${baseUrl()}/j/${code}`;

// An invite opened before signing in: Home picks it up afterwards.
let pendingCode: string | null = null;
export function rememberInvite(code: string) {
  pendingCode = code;
}
export function takeInvite(): string | null {
  const code = pendingCode;
  pendingCode = null;
  return code;
}
