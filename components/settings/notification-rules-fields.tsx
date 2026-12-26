'use client'

export interface NotificationRules {
  inAppEnabled: boolean
  pushEnabled: boolean
  emailEnabled: boolean
  notifyReady: boolean
  notifyAdminRequests: boolean
  notifyAdminErrors: boolean
}

export interface NotificationServerStatus {
  pushEnabled: boolean
  emailEnabled: boolean
  emailAvailable: boolean
}

export interface NotificationDevice {
  id: number
  deviceLabel: string
  pushService: string
  createdAt: string
  lastSuccessAt: string | null
}

export interface NotificationAccount {
  userId: number
  username: string
  email: string
  role: 'admin' | 'user'
  rules: NotificationRules
  devices: NotificationDevice[]
  server: NotificationServerStatus
}

interface RuleRowProps {
  id: string
  label: string
  description: string
  checked: boolean
  disabled?: boolean
  note?: string
  onChange: (value: boolean) => void
}

function RuleRow({ id, label, description, checked, disabled, note, onChange }: RuleRowProps) {
  return (
    <div className="flex items-start gap-3">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-primary cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
      />
      <label htmlFor={id} className={disabled ? 'cursor-not-allowed' : 'cursor-pointer'}>
        <span className="block text-sm font-medium text-foreground">{label}</span>
        <span className="block text-xs text-foreground-muted mt-0.5">{description}</span>
        {note && <span className="block text-xs text-accent-yellow mt-1">{note}</span>}
      </label>
    </div>
  )
}

interface NotificationRulesFieldsProps {
  idPrefix: string
  rules: NotificationRules
  server: NotificationServerStatus
  role: 'admin' | 'user'
  email: string
  disabled?: boolean
  onChange: (key: keyof NotificationRules, value: boolean) => void
}

/**
 * Channel and category checkboxes shared by User Notification Preferences
 * and Admin User Notification Controls.
 */
export function NotificationRulesFields({
  idPrefix,
  rules,
  server,
  role,
  email,
  disabled,
  onChange,
}: NotificationRulesFieldsProps) {
  const emailNote = !server.emailAvailable
    ? 'Email needs an SMTP login under Settings → Kindle.'
    : !server.emailEnabled
      ? 'An admin turned off email alerts for this server.'
      : undefined
  const pushNote = server.pushEnabled ? undefined : 'An admin turned off push alerts for this server.'

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <fieldset className="space-y-4">
        <legend className="font-mono text-[11px] text-foreground-muted mb-3">Channels</legend>
        <RuleRow
          id={`${idPrefix}-in-app`}
          label="Inbox"
          description="Keep alerts in the bell menu inside Mimirr."
          checked={rules.inAppEnabled}
          disabled={disabled}
          onChange={(v) => onChange('inAppEnabled', v)}
        />
        <RuleRow
          id={`${idPrefix}-push`}
          label="Push alerts"
          description="Lock screen and desktop banners on every device turned on below."
          checked={rules.pushEnabled}
          disabled={disabled}
          note={pushNote}
          onChange={(v) => onChange('pushEnabled', v)}
        />
        <RuleRow
          id={`${idPrefix}-email`}
          label="Email"
          description={`Send alerts to ${email}.`}
          checked={rules.emailEnabled}
          disabled={disabled}
          note={emailNote}
          onChange={(v) => onChange('emailEnabled', v)}
        />
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="font-mono text-[11px] text-foreground-muted mb-3">Alerts</legend>
        <RuleRow
          id={`${idPrefix}-ready`}
          label="Requested books are ready"
          description="When a request reaches your Kindle, BookLore, or Audiobookshelf."
          checked={rules.notifyReady}
          disabled={disabled}
          onChange={(v) => onChange('notifyReady', v)}
        />
        {role === 'admin' && (
          <>
            <RuleRow
              id={`${idPrefix}-admin-requests`}
              label="New and cancelled requests"
              description="When a reader submits or cancels a request."
              checked={rules.notifyAdminRequests}
              disabled={disabled}
              onChange={(v) => onChange('notifyAdminRequests', v)}
            />
            <RuleRow
              id={`${idPrefix}-admin-errors`}
              label="Delivery and sync problems"
              description="Bookshelf errors, failed Kindle sends, and titles missing from BookLore or Audiobookshelf."
              checked={rules.notifyAdminErrors}
              disabled={disabled}
              onChange={(v) => onChange('notifyAdminErrors', v)}
            />
          </>
        )}
      </fieldset>
    </div>
  )
}

interface DeviceListProps {
  devices: NotificationDevice[]
  currentDeviceId?: number | null
  busyId?: number | null
  onRemove: (id: number) => void
  onTest?: (id: number) => void
}

export function NotificationDeviceList({ devices, currentDeviceId, busyId, onRemove, onTest }: DeviceListProps) {
  if (devices.length === 0) {
    return <p className="text-sm text-foreground-muted">No devices receive push alerts yet.</p>
  }

  return (
    <ul className="divide-y divide-border rounded-lg border border-border">
      {devices.map((device) => (
        <li key={device.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm text-foreground">
              {device.deviceLabel}
              {currentDeviceId === device.id && (
                <span className="ml-2 font-mono text-[11px] text-foreground-muted">This device</span>
              )}
            </p>
            <p className="font-mono text-[11px] text-foreground-muted mt-0.5 tabular-nums">
              Added {new Date(device.createdAt).toLocaleDateString()}
              {device.lastSuccessAt
                ? ` · Last alert ${new Date(device.lastSuccessAt).toLocaleDateString()}`
                : ' · No alerts yet'}
            </p>
          </div>
          <div className="flex gap-2">
            {onTest && (
              <button
                type="button"
                onClick={() => onTest(device.id)}
                disabled={busyId === device.id}
                className="h-8 px-3 rounded-md text-xs border border-border text-foreground-secondary hover:text-foreground hover:bg-background-hover transition-colors duration-150 ease-unslop disabled:opacity-45"
              >
                Test
              </button>
            )}
            <button
              type="button"
              onClick={() => onRemove(device.id)}
              disabled={busyId === device.id}
              className="h-8 px-3 rounded-md text-xs border border-border text-foreground-secondary hover:text-accent-red hover:border-accent-red/40 transition-colors duration-150 ease-unslop disabled:opacity-45"
            >
              Remove
            </button>
          </div>
        </li>
      ))}
    </ul>
  )
}

export function FeedbackLine({ feedback }: { feedback: { type: 'success' | 'error'; text: string } | null }) {
  if (!feedback) return null
  return (
    <p
      role="status"
      className={`text-sm ${feedback.type === 'success' ? 'text-accent-green' : 'text-accent-red'}`}
    >
      {feedback.text}
    </p>
  )
}
