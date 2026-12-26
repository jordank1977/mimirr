/**
 * Per-user Send to Kindle settings: one merge rule shared by the self-service
 * profile route and admin user management, so both behave identically.
 */

export interface KindleUserSettingsInput {
  /** `''` or `null` clears the address; `undefined` keeps the current one. */
  kindleEmail?: string | null
  /** `undefined` keeps the current value. */
  autoSendToKindle?: boolean
}

export interface KindleUserSettings {
  kindleEmail: string | null
  autoSendToKindle: boolean
}

/**
 * Apply a partial update to a user's current Kindle settings.
 * Auto-send is always off when the user has no Kindle address.
 */
export function resolveKindleUserSettings(
  input: KindleUserSettingsInput,
  current: { kindleEmail?: string | null; autoSendToKindle?: boolean | null }
): KindleUserSettings {
  const kindleEmail =
    input.kindleEmail !== undefined
      ? input.kindleEmail === '' || input.kindleEmail === null
        ? null
        : input.kindleEmail
      : (current.kindleEmail ?? null)

  const autoSendToKindle =
    kindleEmail === null
      ? false
      : input.autoSendToKindle !== undefined
        ? input.autoSendToKindle
        : Boolean(current.autoSendToKindle)

  return { kindleEmail, autoSendToKindle }
}

export function hasKindleUserSettingsUpdate(input: KindleUserSettingsInput): boolean {
  return input.kindleEmail !== undefined || input.autoSendToKindle !== undefined
}
