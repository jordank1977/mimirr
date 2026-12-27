'use client'

export interface NotificationRules {
  inAppEnabled: boolean
  pushEnabled: boolean
  emailEnabled: boolean
  notifyKindleReady: boolean
  notifyBookloreReady: boolean
  notifyAudiobookReady: boolean
  confirmAudiobookshelf: boolean
  notifyRequestApproved: boolean
  notifyRequestDeclined: boolean
  notifyKindleFailure: boolean
  notifyAdminNewRequests: boolean
  notifyAdminCancelledRequests: boolean
  notifyAdminBookshelfErrors: boolean
  notifyAdminKindleErrors: boolean
  notifyAdminUnverified: boolean
}

export interface NotificationServerStatus {
  pushEnabled: boolean
  emailEnabled: boolean
  emailAvailable: boolean
  kindleConfigured: boolean
  bookloreConfigured: boolean
  audiobookshelfConfigured: boolean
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
  noteTone?: 'muted' | 'warn'
  onChange: (value: boolean) => void
}

function RuleRow({
  id,
  label,
  description,
  checked,
  disabled,
  note,
  noteTone = 'muted',
  onChange,
}: RuleRowProps) {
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
        {note && (
          <span
            className={`block text-xs mt-1 ${
              noteTone === 'warn' ? 'text-accent-yellow' : 'text-foreground-muted'
            }`}
          >
            {note}
          </span>
        )}
      </label>
    </div>
  )
}

interface ChannelRowProps {
  id: string
  label: string
  description: string
  checked: boolean
  disabled?: boolean
  statusText: string
  statusTone: 'active' | 'warn' | 'muted'
  note?: string
  noteTone?: 'muted' | 'warn'
  onChange: (value: boolean) => void
}

function ChannelRow({
  id,
  label,
  description,
  checked,
  disabled,
  statusText,
  statusTone,
  note,
  noteTone = 'muted',
  onChange,
}: ChannelRowProps) {
  const dotClass =
    statusTone === 'active'
      ? 'bg-accent-green'
      : statusTone === 'warn'
        ? 'bg-accent-yellow'
        : 'bg-foreground-muted/50'
  const textClass =
    statusTone === 'active'
      ? 'text-foreground-secondary'
      : statusTone === 'warn'
        ? 'text-accent-yellow'
        : 'text-foreground-muted'

  return (
    <div className="flex items-start justify-between gap-4 px-4 py-3">
      <div className="flex items-start gap-3 min-w-0">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 accent-primary cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
        />
        <label htmlFor={id} className={disabled ? 'cursor-not-allowed min-w-0' : 'cursor-pointer min-w-0'}>
          <span className="block text-sm font-medium text-foreground">{label}</span>
          <span className="block text-xs text-foreground-muted mt-0.5 break-words">{description}</span>
          {note && (
            <span
              className={`block text-xs mt-1 ${
                noteTone === 'warn' ? 'text-accent-yellow' : 'text-foreground-muted'
              }`}
            >
              {note}
            </span>
          )}
        </label>
      </div>
      <span className={`inline-flex items-center gap-1.5 shrink-0 font-mono text-[11px] tabular-nums pt-0.5 ${textClass}`}>
        <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
        {statusText}
      </span>
    </div>
  )
}

interface NotificationRulesFieldsProps {
  idPrefix: string
  rules: NotificationRules
  server: NotificationServerStatus
  role: 'admin' | 'user'
  email: string
  deviceCount?: number
  disabled?: boolean
  onChange: (key: keyof NotificationRules, value: boolean) => void
}

/**
 * Channel routing and granular alert rules shared by User Notification Preferences
 * and Admin User Notification Controls.
 */
export function NotificationRulesFields({
  idPrefix,
  rules,
  server,
  role,
  email,
  deviceCount = 0,
  disabled,
  onChange,
}: NotificationRulesFieldsProps) {
  const isEmailBlockedWhenOn = rules.emailEnabled && (!server.emailAvailable || !server.emailEnabled)
  const emailNote = !server.emailAvailable
    ? 'Email needs an SMTP login under Settings → Kindle'
    : !server.emailEnabled
      ? 'An admin turned off email alerts for this server'
      : undefined
  const emailNoteTone: 'muted' | 'warn' = isEmailBlockedWhenOn ? 'warn' : 'muted'

  const pushNote = !server.pushEnabled
    ? 'An admin turned off push alerts for this server'
    : rules.pushEnabled && deviceCount === 0
      ? 'Link a device below to receive push banners'
      : undefined
  const pushNoteTone: 'muted' | 'warn' = !server.pushEnabled && rules.pushEnabled ? 'warn' : 'muted'

  const pushStatusText = !server.pushEnabled
    ? 'Off on server'
    : !rules.pushEnabled
      ? 'Off'
      : deviceCount === 0
        ? '0 devices'
        : `${deviceCount} ${deviceCount === 1 ? 'device' : 'devices'}`
  const pushStatusTone: 'active' | 'warn' | 'muted' = !server.pushEnabled
    ? rules.pushEnabled
      ? 'warn'
      : 'muted'
    : !rules.pushEnabled
      ? 'muted'
      : deviceCount === 0
        ? 'muted'
        : 'active'

  const emailStatusText = !server.emailAvailable
    ? 'Needs SMTP'
    : !server.emailEnabled
      ? 'Off on server'
      : rules.emailEnabled
        ? 'Active'
        : 'Off'
  const emailStatusTone: 'active' | 'warn' | 'muted' = isEmailBlockedWhenOn
    ? 'warn'
    : rules.emailEnabled && server.emailAvailable && server.emailEnabled
      ? 'active'
      : 'muted'

  const allChannelsOff = !rules.inAppEnabled && !rules.pushEnabled && !rules.emailEnabled

  return (
    <div className="space-y-6">
      <div role="group" aria-labelledby={`${idPrefix}-channels-heading`} className="space-y-3">
        <div>
          <h4 id={`${idPrefix}-channels-heading`} className="text-sm font-medium text-foreground">
            Delivery channels
          </h4>
          <p className="text-xs text-foreground-muted mt-1">
            Every enabled alert below sends to your active channels
          </p>
        </div>
        <div className="divide-y divide-border rounded-lg border border-border bg-background-deep/40">
          <ChannelRow
            id={`${idPrefix}-in-app`}
            label="Inbox"
            description="Keep alerts in the bell menu inside Mimirr"
            checked={rules.inAppEnabled}
            disabled={disabled}
            statusText={rules.inAppEnabled ? 'Active' : 'Off'}
            statusTone={rules.inAppEnabled ? 'active' : 'muted'}
            onChange={(v) => onChange('inAppEnabled', v)}
          />
          <ChannelRow
            id={`${idPrefix}-push`}
            label="Push alerts"
            description="Lock screen and desktop banners on registered devices"
            checked={rules.pushEnabled}
            disabled={disabled}
            statusText={pushStatusText}
            statusTone={pushStatusTone}
            note={pushNote}
            noteTone={pushNoteTone}
            onChange={(v) => onChange('pushEnabled', v)}
          />
          <ChannelRow
            id={`${idPrefix}-email`}
            label="Email"
            description={`Send alerts to ${email}`}
            checked={rules.emailEnabled}
            disabled={disabled}
            statusText={emailStatusText}
            statusTone={emailStatusTone}
            note={emailNote}
            noteTone={emailNoteTone}
            onChange={(v) => onChange('emailEnabled', v)}
          />
        </div>
        {allChannelsOff && (
          <p className="text-xs text-accent-yellow">
            All delivery channels are off, so turn on at least one channel above to receive alerts
          </p>
        )}
      </div>

      <div className="border-t border-border pt-6 space-y-4">
        <div>
          <h4 className="text-sm font-medium text-foreground">Reader alerts</h4>
          <p className="text-xs text-foreground-muted mt-0.5">
            Updates for your own book and audiobook requests
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <div role="group" aria-labelledby={`${idPrefix}-ready-group`} className="space-y-4">
            <h5 id={`${idPrefix}-ready-group`} className="font-mono text-xs text-foreground-muted">
              When books are ready
            </h5>
            <RuleRow
              id={`${idPrefix}-kindle-ready`}
              label="Kindle delivery ready"
              description="When a requested eBook is sent to your Kindle"
              checked={rules.notifyKindleReady}
              disabled={disabled}
              note={server.kindleConfigured ? undefined : 'Send to Kindle is not set up on this server'}
              noteTone="muted"
              onChange={(v) => onChange('notifyKindleReady', v)}
            />
            <RuleRow
              id={`${idPrefix}-booklore-ready`}
              label="BookLore ready"
              description={
                server.bookloreConfigured
                  ? 'When a requested eBook is indexed in BookLore'
                  : 'When a requested eBook finishes downloading (BookLore is not connected)'
              }
              checked={rules.notifyBookloreReady}
              disabled={disabled}
              onChange={(v) => onChange('notifyBookloreReady', v)}
            />
            <div>
              <RuleRow
                id={`${idPrefix}-audiobook-ready`}
                label="Audiobook ready"
                description="When a requested audiobook is ready to listen to"
                checked={rules.notifyAudiobookReady}
                disabled={disabled}
                onChange={(v) => onChange('notifyAudiobookReady', v)}
              />
              <div
                role="radiogroup"
                aria-labelledby={`${idPrefix}-abs-timing-label`}
                className="ml-7 mt-3 pl-4 border-l border-border space-y-3"
              >
                <p id={`${idPrefix}-abs-timing-label`} className="font-mono text-xs text-foreground-muted">
                  Alert timing
                </p>
                <div className="flex items-start gap-3">
                  <input
                    id={`${idPrefix}-abs-indexed`}
                    type="radio"
                    name={`${idPrefix}-abs-timing`}
                    checked={rules.confirmAudiobookshelf}
                    disabled={disabled || !rules.notifyAudiobookReady || !server.audiobookshelfConfigured}
                    onChange={() => onChange('confirmAudiobookshelf', true)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-primary cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <label
                    htmlFor={`${idPrefix}-abs-indexed`}
                    className={
                      disabled || !rules.notifyAudiobookReady || !server.audiobookshelfConfigured
                        ? 'cursor-not-allowed opacity-65'
                        : 'cursor-pointer'
                    }
                  >
                    <span className="block text-xs font-medium text-foreground">When indexed in Audiobookshelf</span>
                    <span className="block text-xs text-foreground-muted mt-0.5">
                      Wait until Audiobookshelf scans and lists the audiobook
                    </span>
                  </label>
                </div>
                <div className="flex items-start gap-3">
                  <input
                    id={`${idPrefix}-abs-immediate`}
                    type="radio"
                    name={`${idPrefix}-abs-timing`}
                    checked={!rules.confirmAudiobookshelf}
                    disabled={disabled || !rules.notifyAudiobookReady}
                    onChange={() => onChange('confirmAudiobookshelf', false)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-primary cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <label
                    htmlFor={`${idPrefix}-abs-immediate`}
                    className={
                      disabled || !rules.notifyAudiobookReady ? 'cursor-not-allowed opacity-65' : 'cursor-pointer'
                    }
                  >
                    <span className="block text-xs font-medium text-foreground">Immediate on download</span>
                    <span className="block text-xs text-foreground-muted mt-0.5">
                      Alert as soon as Bookshelf finishes downloading the files
                    </span>
                  </label>
                </div>
                {!server.audiobookshelfConfigured && (
                  <p className="text-xs text-foreground-muted">
                    Audiobookshelf is not connected on this server, so alerts send on download
                  </p>
                )}
              </div>
            </div>
          </div>

          <div role="group" aria-labelledby={`${idPrefix}-updates-group`} className="space-y-4">
            <h5 id={`${idPrefix}-updates-group`} className="font-mono text-xs text-foreground-muted">
              Request &amp; delivery updates
            </h5>
            <RuleRow
              id={`${idPrefix}-request-approved`}
              label="Request approved"
              description="When an administrator approves your pending request"
              checked={rules.notifyRequestApproved}
              disabled={disabled}
              onChange={(v) => onChange('notifyRequestApproved', v)}
            />
            <RuleRow
              id={`${idPrefix}-request-declined`}
              label="Request declined"
              description="When an administrator declines your request"
              checked={rules.notifyRequestDeclined}
              disabled={disabled}
              onChange={(v) => onChange('notifyRequestDeclined', v)}
            />
            <RuleRow
              id={`${idPrefix}-kindle-failure`}
              label="Personal Kindle failure"
              description="When an automatic Kindle delivery fails on your request"
              checked={rules.notifyKindleFailure}
              disabled={disabled}
              onChange={(v) => onChange('notifyKindleFailure', v)}
            />
          </div>
        </div>
      </div>

      {role === 'admin' && (
        <div className="border-t border-border pt-6 space-y-4">
          <div>
            <h4 className="text-sm font-medium text-foreground">Administrator alerts</h4>
            <p className="text-xs text-foreground-muted mt-0.5">
              Operational alerts for requests and library servers
            </p>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <div role="group" aria-labelledby={`${idPrefix}-admin-queue-group`} className="space-y-4">
              <h5 id={`${idPrefix}-admin-queue-group`} className="font-mono text-xs text-foreground-muted">
                Request queue
              </h5>
              <RuleRow
                id={`${idPrefix}-admin-new-requests`}
                label="New request submitted"
                description="When a reader submits a request waiting for review"
                checked={rules.notifyAdminNewRequests}
                disabled={disabled}
                onChange={(v) => onChange('notifyAdminNewRequests', v)}
              />
              <RuleRow
                id={`${idPrefix}-admin-cancelled-requests`}
                label="Request cancelled"
                description="When a reader cancels a pending request"
                checked={rules.notifyAdminCancelledRequests}
                disabled={disabled}
                onChange={(v) => onChange('notifyAdminCancelledRequests', v)}
              />
            </div>

            <div role="group" aria-labelledby={`${idPrefix}-admin-errors-group`} className="space-y-4">
              <h5 id={`${idPrefix}-admin-errors-group`} className="font-mono text-xs text-foreground-muted">
                Library &amp; delivery errors
              </h5>
              <RuleRow
                id={`${idPrefix}-admin-bookshelf-errors`}
                label="Bookshelf errors"
                description="When adding or syncing a request in Bookshelf fails"
                checked={rules.notifyAdminBookshelfErrors}
                disabled={disabled}
                onChange={(v) => onChange('notifyAdminBookshelfErrors', v)}
              />
              <RuleRow
                id={`${idPrefix}-admin-kindle-errors`}
                label="Kindle failures"
                description="When automatic Kindle delivery fails for any reader"
                checked={rules.notifyAdminKindleErrors}
                disabled={disabled}
                onChange={(v) => onChange('notifyAdminKindleErrors', v)}
              />
              <RuleRow
                id={`${idPrefix}-admin-unverified`}
                label="Indexing timeouts"
                description="When a downloaded title is still missing from BookLore or Audiobookshelf after 6 hours"
                checked={rules.notifyAdminUnverified}
                disabled={disabled}
                onChange={(v) => onChange('notifyAdminUnverified', v)}
              />
            </div>
          </div>
        </div>
      )}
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
    return <p className="text-sm text-foreground-muted">No devices linked for push alerts yet</p>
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
