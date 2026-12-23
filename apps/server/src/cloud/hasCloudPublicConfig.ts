import { normalizeSecureRelayUrl } from "@gentic/shared/relayUrl";

declare const __GENTIC_BUILD_RELAY_URL__: string | undefined;
declare const __GENTIC_BUILD_CLERK_PUBLISHABLE_KEY__: string | undefined;
declare const __GENTIC_BUILD_CLERK_CLI_OAUTH_CLIENT_ID__: string | undefined;

export function readBuildTimeValue(value: string | undefined): string {
  return typeof value === "undefined" ? "" : value.trim();
}

export const buildTimeRelayUrl =
  typeof __GENTIC_BUILD_RELAY_URL__ === "undefined"
    ? ""
    : (normalizeSecureRelayUrl(__GENTIC_BUILD_RELAY_URL__) ?? "");

export const buildTimeClerkPublishableKey = readBuildTimeValue(
  typeof __GENTIC_BUILD_CLERK_PUBLISHABLE_KEY__ === "undefined"
    ? undefined
    : __GENTIC_BUILD_CLERK_PUBLISHABLE_KEY__,
);

export const buildTimeClerkCliOAuthClientId = readBuildTimeValue(
  typeof __GENTIC_BUILD_CLERK_CLI_OAUTH_CLIENT_ID__ === "undefined"
    ? undefined
    : __GENTIC_BUILD_CLERK_CLI_OAUTH_CLIENT_ID__,
);

export const hasCloudPublicConfig = Boolean(
  (normalizeSecureRelayUrl(process.env.GENTIC_RELAY_URL ?? "") ?? buildTimeRelayUrl) &&
  (process.env.GENTIC_CLERK_PUBLISHABLE_KEY?.trim() || buildTimeClerkPublishableKey) &&
  (process.env.GENTIC_CLERK_CLI_OAUTH_CLIENT_ID?.trim() || buildTimeClerkCliOAuthClientId),
);
