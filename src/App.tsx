import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { Conversation, Details, type ComposeMode } from './Conversation';
import {
  appearanceOptions,
  AppearanceSettings,
  ChannelSetup,
  ChannelsList,
  Choice,
  Dialog,
  NotificationsPanel,
  ProfileForm,
  TextEntryForm,
  WorkspaceMembers,
  type Appearance,
  type Profile,
} from './Dialogs';
import { Icon } from './Icon';
import { InboxList, Sidebar, type Tab } from './Inbox';
import { errorText } from './lib/api';
import { readStorage, useMedia } from './lib/browser';
import type { AssignmentNotice, Channel, Thread, ThreadPatch } from './types';
import { useDeviceAlerts } from './useDeviceAlerts';
import { defaultMember, roster, useWorkspace } from './useWorkspace';

type DialogName =
  | 'workspace'
  | 'settings'
  | 'channels'
  | 'channel'
  | 'custom'
  | 'filters'
  | 'notifications'
  | 'actions'
  | 'tag'
  | 'saved'
  | 'emoji';
const themeKey = 'relay-appearance';

export function App() {
  const [toast, setToast] = useState('');
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const notify = useCallback((message: string) => {
    clearTimeout(timeout.current);
    setToast(message);
    timeout.current = setTimeout(() => setToast(''), 3800);
  }, []);
  useEffect(() => () => clearTimeout(timeout.current), []);

  const {
    workspace,
    live,
    viewer,
    threads,
    channels: allChannels,
    demoNotifications,
    sync,
    patchThread,
    markNotificationRead,
    sendMessage,
    addDemoChannel,
  } = useWorkspace(notify);
  const initialThreadId = new URLSearchParams(location.search).get('conversation');
  const initialDemoThread = threads.find(({ id }) => id === initialThreadId);
  const [channelId, setChannel] = useState('all');
  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');
  const [selected, setSelected] = useState(initialDemoThread?.id);
  const [mobileThread, setMobileThread] = useState(Boolean(initialDemoThread));
  const [mobileNav, setMobileNav] = useState(false);
  const [wideDetails, setWideDetails] = useState(true);
  const [narrowDetails, setNarrowDetails] = useState(false);
  const [composeMode, setComposeMode] = useState<ComposeMode>('reply');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [dialog, setDialog] = useState<DialogName>();
  const [dialogChannel, setDialogChannel] = useState('');
  const [formError, setFormError] = useState('');
  const [demoRecipient, setDemoRecipient] = useState(defaultMember.id);
  const [theme, setTheme] = useState<Appearance>(() => {
    let value: Appearance | null = null;
    try {
      value = localStorage.getItem(themeKey) as Appearance | null;
    } catch {
      /* Follow the device theme. */
    }
    return value && appearanceOptions.includes(value) ? value : 'system';
  });
  const systemDark = useMedia('(prefers-color-scheme: dark)');
  const narrow = useMedia('(max-width: 1040px)');
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const messageList = useRef<HTMLDivElement>(null);
  const inboxScroll = useRef<HTMLDivElement>(null);
  const draftInput = useRef<HTMLTextAreaElement>(null);
  const firstLink = useRef(false);
  const requestIds = useRef<Record<string, string>>({});
  const sending = useRef(false);

  const member = roster.find(({ id }) => id === viewer) ?? defaultMember;
  const profileKey = viewer === defaultMember.id ? 'relay-profile' : 'relay-profile:' + viewer;
  const stored = readStorage<Partial<Profile>>(profileKey, {});
  const profile = profiles[viewer] ?? {
    name: typeof stored.name === 'string' && stored.name.trim() ? stored.name.trim() : member.name,
    initials: typeof stored.initials === 'string' ? stored.initials : '',
  };
  const profileAvatar = {
    ...member,
    name: profile.name,
    initials:
      profile.initials ||
      profile.name
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => Array.from(word)[0])
        .join('')
        .toUpperCase(),
  };
  const members = live ? roster : [profileAvatar, ...roster.slice(1)];
  const notices = workspace?.notifications ?? demoNotifications[demoRecipient] ?? [];
  const channelFor = (id: string): Channel =>
    allChannels.find((channel) => channel.id === id) ?? { id, name: id, icon: 'chat' };
  const headings: Record<string, string> = {
    all: 'Inbox',
    mine: 'Assigned to me',
    resolved: 'Resolved',
  };
  const base = threads.filter((thread) =>
    channelId === 'resolved'
      ? thread.status === 'resolved'
      : thread.status === 'open' &&
        (channelId === 'all' ||
          (channelId === 'mine' ? thread.assignee === viewer : thread.channel === channelId)),
  );
  const term = query.trim().toLowerCase();
  const rows = base
    .filter(
      (thread) =>
        (tab !== 'unread' || thread.unread) &&
        (tab !== 'unassigned' || !thread.assignee) &&
        (!term ||
          [
            thread.name,
            thread.handle,
            thread.subject,
            ...thread.messages.map((message) => message.text),
          ].some((value) => value.toLowerCase().includes(term))),
    )
    .sort((a, b) => (sort === 'newest' ? b.updated - a.updated : a.updated - b.updated));
  const thread = threads.find(({ id }) => id === selected) ?? rows[0];
  const channel = thread && channelFor(thread.channel);
  const details = narrow ? narrowDetails : wideDetails;
  const draftKey = thread?.id + ':' + composeMode;
  const draft = drafts[draftKey] ?? '';
  const canReply = !live || Boolean(thread && workspace?.ready.includes(thread.channel));

  const push = useDeviceAlerts(workspace?.pushKey ?? null, viewer, notify);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = getComputedStyle(
      root,
    )
      .getPropertyValue('--soft')
      .trim();
    try {
      localStorage.setItem(themeKey, theme);
    } catch {
      /* The current theme can still be used. */
    }
  }, [theme, systemDark]);

  useLayoutEffect(() => {
    if (messageList.current) messageList.current.scrollTop = messageList.current.scrollHeight;
  }, [thread?.id, thread?.messages.length, mobileThread]);
  useLayoutEffect(() => {
    if (inboxScroll.current) inboxScroll.current.scrollTop = 0;
  }, [channelId]);

  function openDialog(name: DialogName) {
    setFormError('');
    setDialog(name);
  }
  function close() {
    setDialog(undefined);
  }
  function selectChannel(id: string) {
    setChannel(id);
    setTab('all');
    setQuery('');
    setSelected(undefined);
    setMobileThread(false);
    setMobileNav(false);
    setComposeMode('reply');
  }
  function openThread(target: Thread, fromNotice = false) {
    if (fromNotice) {
      setChannel(target.status === 'resolved' ? 'resolved' : 'all');
      setTab('all');
      setQuery('');
    }
    setSelected(target.id);
    setMobileThread(true);
    setMobileNav(false);
    setNarrowDetails(false);
    setComposeMode('reply');
    if (target.unread) void patch(target, { unread: false });
  }
  function patch(thread: Thread, change: ThreadPatch) {
    const assigneeName = members.find(({ id }) => id === change.assignee)?.name;
    return patchThread(thread, change, assigneeName);
  }

  async function openNotification(notice: AssignmentNotice, sourceThreads = threads) {
    const target = sourceThreads.find(({ id }) => id === notice.threadId);
    try {
      await markNotificationRead(notice, demoRecipient);
    } catch (error) {
      notify(errorText(error));
    }
    close();
    if (target) openThread(target, true);
    else notify('This conversation is no longer available.');
  }

  useEffect(() => {
    if (!workspace || firstLink.current) return;
    firstLink.current = true;
    const params = new URLSearchParams(location.search);
    const notice = workspace.notifications.find(({ id }) => id === params.get('notification'));
    const target = workspace.threads.find(({ id }) => id === params.get('conversation'));
    if (notice) void openNotification(notice);
    else if (target) openThread(target, true);
  }, [workspace]);

  useEffect(() => {
    if (!live || !('serviceWorker' in navigator)) return;
    const receive = async (event: MessageEvent) => {
      if (event.data?.type !== 'relay-assignment') return;
      try {
        const result = await sync('notification');
        if (!result) return;
        const notice = result.notifications.find(({ id }) => id === event.data.notificationId);
        if (notice) await openNotification(notice, result.threads);
      } catch (error) {
        notify(errorText(error));
      }
    };
    navigator.serviceWorker.addEventListener('message', receive);
    return () => navigator.serviceWorker.removeEventListener('message', receive);
  }, [live, viewer]);

  function setDraft(text: string) {
    delete requestIds.current[draftKey];
    setDrafts((previous) => ({ ...previous, [draftKey]: text }));
  }
  async function submit() {
    const text = draft.trim();
    if (!thread || !text || sending.current || (!canReply && composeMode === 'reply')) return;
    const kind = composeMode === 'note' ? 'note' : 'outbound';
    const requestId = requestIds.current[draftKey] ?? crypto.randomUUID();
    requestIds.current[draftKey] = requestId;
    sending.current = true;
    setPending(true);
    try {
      await sendMessage(thread, kind, text, requestId);
      setDraft('');
      notify(kind === 'note' ? 'Internal note added.' : live ? 'Reply sent.' : 'Demo reply added.');
    } catch (error) {
      notify(errorText(error));
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  function insert(text: string) {
    const input = draftInput.current;
    const start = input?.selectionStart ?? draft.length;
    const end = input?.selectionEnd ?? start;
    setDraft((draft.slice(0, start) + text + draft.slice(end)).slice(0, 4000));
    close();
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(start + text.length, start + text.length);
    });
  }
  function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get('name') ?? '')
      .trim()
      .replace(/\s+/g, ' ');
    const initials = String(fields.get('initials') ?? '')
      .trim()
      .toUpperCase();
    if (!name || name.length > 60 || initials.length > 6)
      return setFormError('Enter a display name and up to six characters for initials.');
    try {
      localStorage.setItem(profileKey, JSON.stringify({ name, initials }));
      setProfiles((previous) => ({ ...previous, [viewer]: { name, initials } }));
      close();
      notify('Profile saved.');
    } catch {
      setFormError('This browser could not save your profile.');
    }
  }

  const appearance = <AppearanceSettings theme={theme} setTheme={setTheme} />;

  function addChannel(name: string) {
    if (!name) return;
    if (allChannels.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      setFormError('This channel already exists.');
      return;
    }
    selectChannel(addDemoChannel(name));
    close();
    notify(name + ' added as a demo channel.');
  }

  function dialogContent(): [string, ReactNode] {
    switch (dialog) {
      case 'workspace':
        return [
          'Studio North',
          <>
            {appearance}
            <WorkspaceMembers live={live} members={members} />
          </>,
        ];
      case 'settings':
        return [
          'Settings',
          <>
            <ProfileForm
              profile={profile}
              formError={formError}
              cancel={close}
              save={saveProfile}
            />
            {appearance}
          </>,
        ];
      case 'notifications':
        return [
          'Notifications',
          <NotificationsPanel
            live={live}
            push={push}
            pushConfigured={Boolean(workspace?.pushKey)}
            demoRecipient={demoRecipient}
            setDemoRecipient={setDemoRecipient}
            members={members}
            notices={notices}
            threads={threads}
            openNotice={(notice) => void openNotification(notice)}
          />,
        ];
      case 'filters':
        return [
          'Sort conversations',
          <>
            <Choice
              onClick={() => {
                setSort('newest');
                close();
              }}
            >
              {sort === 'newest' ? '✓ ' : ''}Newest activity first
            </Choice>
            <Choice
              onClick={() => {
                setSort('oldest');
                close();
              }}
            >
              {sort === 'oldest' ? '✓ ' : ''}Oldest activity first
            </Choice>
          </>,
        ];
      case 'actions':
        return [
          'Conversation actions',
          <>
            {thread && (
              <Choice
                onClick={() => {
                  close();
                  void patch(thread, { unread: !thread.unread });
                }}
              >
                {thread.unread ? 'Mark as read' : 'Mark as unread'}
              </Choice>
            )}
            <Choice onClick={() => openDialog('channels')}>
              <Icon name="link" size={16} /> Manage channels
            </Choice>
          </>,
        ];
      case 'tag':
        return [
          'Add a tag',
          <TextEntryForm
            label="Tag name"
            button="Add tag"
            maxLength={24}
            submit={(label) => {
              if (thread && label && !thread.tags.includes(label))
                void patch(thread, { tags: [...thread.tags, label] });
              close();
            }}
          />,
        ];
      case 'saved':
        return [
          'Saved replies',
          [
            'Thanks for reaching out! I’m happy to help.',
            'Could you share your order number so I can look into this?',
            'Thanks for your patience. I’ll follow up with an update shortly.',
          ].map((text) => (
            <Choice key={text} onClick={() => insert(text)}>
              {text}
            </Choice>
          )),
        ];
      case 'emoji':
        return [
          'Insert emoji',
          ['😊', '👋', '👍', '🙌', '✨', '💜'].map((text) => (
            <Choice key={text} onClick={() => insert(text)}>
              {text}
            </Choice>
          )),
        ];
      case 'custom':
        return [
          'Add a custom channel',
          <>
            <p>Create a demo channel with a sample conversation to try the reply workflow.</p>
            <TextEntryForm
              label="Channel name"
              button="Add channel"
              maxLength={35}
              placeholder="Website chat, SMS…"
              error={formError}
              submit={addChannel}
            />
          </>,
        ];
      case 'channel': {
        const item = channelFor(dialogChannel);
        return [
          'Set up ' + item.name,
          <ChannelSetup
            channel={item}
            configured={Boolean(workspace?.ready.includes(item.id))}
            back={() => openDialog('channels')}
          />,
        ];
      }
      default:
        return [
          'Messaging channels',
          <ChannelsList
            channels={allChannels}
            ready={workspace?.ready ?? []}
            live={live}
            setup={(id) => {
              setDialogChannel(id);
              openDialog('channel');
            }}
            add={() => openDialog('custom')}
          />,
        ];
    }
  }

  const [dialogTitle, body] = dialog ? dialogContent() : ['', null];
  return (
    <>
      <div id="app">
        <div
          className={[
            'shell',
            (!details || !thread) && 'no-details',
            mobileThread && 'mobile-thread',
            mobileNav && 'mobile-nav',
          ]
            .filter(Boolean)
            .join(' ')}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && mobileNav && !dialog) setMobileNav(false);
          }}
        >
          <Sidebar
            channelId={channelId}
            channels={allChannels}
            unread={threads.filter((item) => item.unread && item.status === 'open').length}
            profile={profileAvatar}
            navigate={selectChannel}
            open={openDialog}
          />
          {mobileNav && (
            <button
              className="nav-scrim mobile-only"
              aria-label="Close navigation"
              onClick={() => setMobileNav(false)}
            />
          )}
          <InboxList
            title={headings[channelId] ?? channelFor(channelId).name}
            count={base.length}
            rows={rows}
            selected={thread?.id}
            channelFor={channelFor}
            query={query}
            setQuery={setQuery}
            tab={tab}
            setTab={setTab}
            openThread={openThread}
            menu={() => setMobileNav(true)}
            filters={() => openDialog('filters')}
            notifications={() => openDialog('notifications')}
            unreadNotices={notices.filter((notice) => !notice.read).length}
            refresh={live ? () => void sync('manual') : undefined}
            scrollRef={inboxScroll}
          />
          <Conversation
            thread={thread}
            channel={channel}
            members={members}
            details={details}
            scrollRef={messageList}
            draftRef={draftInput}
            back={() => {
              setMobileThread(false);
              setNarrowDetails(false);
            }}
            toggleDetails={() =>
              narrow ? setNarrowDetails(!narrowDetails) : setWideDetails(!wideDetails)
            }
            actions={() => openDialog('actions')}
            patch={(changes) => {
              if (thread) void patch(thread, changes);
            }}
            composeMode={composeMode}
            setComposeMode={(mode) => {
              setComposeMode(mode);
              draftInput.current?.focus();
            }}
            draft={draft}
            setDraft={setDraft}
            pending={pending}
            live={Boolean(live)}
            canReply={canReply}
            submit={() => void submit()}
            saved={() => openDialog('saved')}
            emoji={() => openDialog('emoji')}
          />
          {thread && channel && details && (
            <Details
              thread={thread}
              channel={channel}
              members={members}
              close={() => (narrow ? setNarrowDetails(false) : setWideDetails(false))}
              patch={(changes) => void patch(thread, changes)}
              tag={() => openDialog('tag')}
            />
          )}
        </div>
      </div>
      <div id="toast" role="status" aria-live="polite">
        {toast}
      </div>
      {dialog && (
        <Dialog title={dialogTitle} close={close}>
          {body}
        </Dialog>
      )}
    </>
  );
}
