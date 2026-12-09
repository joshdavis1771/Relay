import { useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { Avatar, ChannelIcon, IconButton } from './controls';
import { Icon } from './Icon';
import type { AssignmentNotice, Channel, Person, Thread } from './types';
import type { useDeviceAlerts } from './useDeviceAlerts';

export const appearanceOptions = ['system', 'light', 'dark'] as const;
export type Appearance = (typeof appearanceOptions)[number];
export type Profile = { name: string; initials: string };

export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const element = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = element.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={element}
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="dialog-head">
        <h2 id="dialog-title">{title}</h2>
        <IconButton label="Close dialog" glyph="x" onClick={close} />
      </div>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}

export function Choice({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="menu-choice" onClick={onClick}>
      {children}
    </button>
  );
}

export function AppearanceSettings({
  theme,
  setTheme,
}: {
  theme: Appearance;
  setTheme: (theme: Appearance) => void;
}) {
  return (
    <fieldset className="appearance">
      <legend>Appearance</legend>
      <div>
        {appearanceOptions.map((option) => (
          <label key={option}>
            <input
              type="radio"
              name="appearance"
              checked={theme === option}
              onChange={() => setTheme(option)}
            />
            <span>{option[0].toUpperCase() + option.slice(1)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function WorkspaceMembers({ live, members }: { live: boolean; members: Person[] }) {
  return (
    <>
      <p>
        {live
          ? 'Messages and notes are shared across the workspace.'
          : 'You’re trying Relay with sample conversations.'}
      </p>
      {members.map((person) => (
        <div className="channel-row" key={person.id}>
          <Avatar person={person} size="small" />
          <strong>{person.name}</strong>
        </div>
      ))}
    </>
  );
}

export function ProfileForm({
  profile,
  formError,
  cancel,
  save,
}: {
  profile: Profile;
  formError: string;
  cancel: () => void;
  save: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <form id="profile-form" onSubmit={save}>
      <h3>Profile</h3>
      <p>Your profile is saved in this browser.</p>
      <label className="field">
        <span>Display name</span>
        <input
          name="name"
          autoComplete="name"
          maxLength={60}
          required
          defaultValue={profile.name}
        />
      </label>
      <label className="field">
        <span>Avatar initials</span>
        <input
          name="initials"
          maxLength={6}
          placeholder="Automatic"
          defaultValue={profile.initials}
        />
      </label>
      <p className="form-feedback" role="alert">
        {formError}
      </p>
      <div className="action-row">
        <button type="button" className="button" onClick={cancel}>
          Cancel
        </button>
        <button className="button primary" type="submit">
          Save profile
        </button>
      </div>
    </form>
  );
}

export function NotificationsPanel({
  live,
  push,
  pushConfigured,
  demoRecipient,
  setDemoRecipient,
  members,
  notices,
  threads,
  openNotice,
}: {
  live: boolean;
  push: ReturnType<typeof useDeviceAlerts>;
  pushConfigured: boolean;
  demoRecipient: string;
  setDemoRecipient: (recipient: string) => void;
  members: Person[];
  notices: AssignmentNotice[];
  threads: Thread[];
  openNotice: (notice: AssignmentNotice) => void;
}) {
  return (
    <>
      <div className="notification-controls">
        {live ? (
          <>
            {push.registration ? (
              <button
                type="button"
                className="button"
                disabled={push.pending}
                onClick={() => void push.toggle()}
              >
                {push.enabled ? 'Turn off device alerts' : 'Enable device alerts'}
              </button>
            ) : (
              <p>
                {push.status ||
                  (pushConfigured
                    ? 'Preparing device alerts…'
                    : 'Device alerts are unavailable for this workspace.')}
              </p>
            )}
            {push.registration && push.status && <p role="status">{push.status}</p>}
          </>
        ) : (
          <p>Try an assignment, then choose the assignee to see their notification.</p>
        )}
      </div>
      {!live && (
        <label className="field">
          <span>Preview as teammate</span>
          <select value={demoRecipient} onChange={(event) => setDemoRecipient(event.target.value)}>
            {members.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="notification-list">
        {notices.length === 0 && (
          <p className="notification-empty">No assignment notifications yet.</p>
        )}
        {notices.map((notice) => (
          <button
            key={notice.id}
            className={'notification-row' + (notice.read ? '' : ' is-new')}
            type="button"
            onClick={() => openNotice(notice)}
          >
            <Icon name="bell" size={17} />
            <span>
              <strong>
                {threads.find(({ id }) => id === notice.threadId)?.name ?? 'Conversation'}
              </strong>
              <small>Assigned to you · {new Date(notice.created).toLocaleString()}</small>
            </span>
            {!notice.read && <span className="unread" aria-label="Unread" />}
          </button>
        ))}
      </div>
    </>
  );
}

export function ChannelsList({
  channels,
  ready,
  live,
  setup,
  add,
}: {
  channels: Channel[];
  ready: string[];
  live: boolean;
  setup: (id: string) => void;
  add: () => void;
}) {
  return (
    <>
      <p>
        {live
          ? 'Live channels are configured on the Relay server.'
          : 'Explore channels using sample conversations.'}
      </p>
      {channels.map((channel) => (
        <div className="channel-row" key={channel.id}>
          <ChannelIcon channel={channel} />
          <strong>{channel.name}</strong>
          <small>
            {ready.includes(channel.id) ? 'Configured' : live ? 'Setup required' : 'Demo'}
          </small>
          <button className="button" onClick={() => setup(channel.id)}>
            Setup
          </button>
        </div>
      ))}
      {!live && (
        <div className="action-row">
          <button className="button primary" onClick={add}>
            <Icon name="plus" size={15} /> Add a custom channel
          </button>
        </div>
      )}
    </>
  );
}

export function ChannelSetup({
  channel,
  configured,
  back,
}: {
  channel: Channel;
  configured: boolean;
  back: () => void;
}) {
  return (
    <>
      <p>
        {channel.setup ??
          'Use the Relay bridge to connect a messaging provider with a webhook and a reply API.'}
      </p>
      <p>
        {configured
          ? 'The server has the required settings for this channel.'
          : 'Server configuration is required to send or receive live messages.'}
      </p>
      <div className="action-row">
        <button className="button" onClick={back}>
          All channels
        </button>
        {channel.guide && (
          <a className="button primary" href={channel.guide} target="_blank" rel="noreferrer">
            Provider documentation
          </a>
        )}
      </div>
    </>
  );
}

export function TextEntryForm({
  label,
  button,
  maxLength,
  placeholder,
  error,
  submit,
}: {
  label: string;
  button: string;
  maxLength: number;
  placeholder?: string;
  error?: string;
  submit: (text: string) => void;
}) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit(String(new FormData(event.currentTarget).get('value') ?? '').trim());
      }}
    >
      <label className="field">
        <span>{label}</span>
        <input name="value" maxLength={maxLength} placeholder={placeholder} required />
      </label>
      {error !== undefined && <p role="alert">{error}</p>}
      <div className="action-row">
        <button className="button primary">{button}</button>
      </div>
    </form>
  );
}
