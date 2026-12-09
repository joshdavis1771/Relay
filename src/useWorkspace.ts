import { useCallback, useEffect, useRef, useState } from 'react';
import { builtInChannels, team } from '../shared/data.mjs';
import { api, errorText } from './lib/api';
import { readStorage } from './lib/browser';
import { sampleThreads } from './sampleThreads';
import type { AssignmentNotice, Bootstrap, Channel, Person, Thread, ThreadPatch } from './types';

type DemoWorkspace = {
  threads: Thread[];
  extra: Channel[];
  notifications: Record<string, AssignmentNotice[]>;
};

const demoStorageKey = 'relay-inbox-v1';
const maxAssignmentNotices = 100;
const syncIntervalMs = 4000;
export const roster: Person[] = team;
export const defaultMember = roster[0];

function loadDemo(): DemoWorkspace {
  const saved = readStorage<Partial<DemoWorkspace>>(demoStorageKey, {});
  return {
    threads: saved.threads ?? structuredClone(sampleThreads),
    extra: saved.extra ?? [],
    notifications: saved.notifications ?? {},
  };
}

export function useWorkspace(notify: (message: string) => void) {
  const [demo, setDemo] = useState(loadDemo);
  const [workspace, setWorkspace] = useState<Bootstrap>();
  const revision = useRef(0);
  const live = workspace?.mode === 'live';
  const viewer = workspace?.viewer ?? defaultMember.id;
  const threads = live ? workspace.threads : demo.threads;
  const channels = [...builtInChannels, ...(live ? workspace.channels : demo.extra)];

  const sync = useCallback(
    async (source: 'background' | 'manual' | 'notification' = 'background') => {
      const started = revision.current;
      try {
        const manual = source === 'manual';
        if (manual) await api('sync', 'POST', {});
        const result = await api<Bootstrap>('bootstrap');
        if (manual) notify('Inbox is up to date.');

        // A poll started before a successful mutation must not overwrite that change.
        if (result.mode !== 'live' || started !== revision.current) return;
        setWorkspace((previous) =>
          JSON.stringify(previous) === JSON.stringify(result) ? previous : result,
        );
        return result;
      } catch (error) {
        if (source !== 'background') notify(errorText(error));
      }
    },
    [notify],
  );

  useEffect(() => {
    void sync();
  }, [sync]);
  useEffect(() => {
    if (!live) return;
    const refreshWhenVisible = () => {
      if (!document.hidden) void sync();
    };
    const timer = setInterval(refreshWhenVisible, syncIntervalMs);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [live, sync]);
  useEffect(() => {
    if (live) return;
    try {
      localStorage.setItem(demoStorageKey, JSON.stringify(demo));
    } catch {
      notify('Your browser could not save changes.');
    }
  }, [demo, live, notify]);

  function replaceLiveThread(thread: Thread) {
    revision.current++;
    setWorkspace(
      (previous) =>
        previous && {
          ...previous,
          threads: previous.threads.map((item) => (item.id === thread.id ? thread : item)),
        },
    );
  }

  async function patchThread(target: Thread, changes: ThreadPatch, demoAssigneeName?: string) {
    const assignee = changes.assignee;
    const assigning = assignee !== undefined && assignee !== target.assignee;
    try {
      if (live) {
        const result = await api<{ thread: Thread; assignmentNotified: boolean }>(
          'threads/' + target.id,
          'PATCH',
          changes,
        );
        replaceLiveThread(result.thread);
        if (result.assignmentNotified) {
          const name = roster.find(({ id }) => id === result.thread.assignee)?.name;
          notify('Assigned to ' + name + '. Relay notification added.');
        } else if (assigning && !result.thread.assignee) {
          notify('Conversation unassigned.');
        }
        if (assigning && result.thread.assignee === viewer) void sync();
        return;
      }

      const notice =
        assigning && assignee
          ? { id: crypto.randomUUID(), threadId: target.id, created: Date.now(), read: false }
          : null;
      setDemo((previous) => ({
        ...previous,
        threads: previous.threads.map((item) =>
          item.id === target.id ? { ...item, ...changes } : item,
        ),
        notifications:
          notice && assignee
            ? {
                ...previous.notifications,
                [assignee]: [notice, ...(previous.notifications[assignee] ?? [])].slice(
                  0,
                  maxAssignmentNotices,
                ),
              }
            : previous.notifications,
      }));
      if (assigning) {
        notify(
          assignee
            ? 'Assigned to ' + demoAssigneeName + '. Preview their alert in Notifications.'
            : 'Conversation unassigned.',
        );
      }
    } catch (error) {
      notify(errorText(error));
    }
  }

  async function markNotificationRead(notice: AssignmentNotice, demoRecipient: string) {
    if (notice.read) return;
    if (live) {
      const result = await api<{ notifications: AssignmentNotice[] }>(
        'notifications/read',
        'POST',
        { id: notice.id },
      );
      revision.current++;
      setWorkspace((current) => current && { ...current, notifications: result.notifications });
      return;
    }
    setDemo((current) => ({
      ...current,
      notifications: {
        ...current.notifications,
        [demoRecipient]: (current.notifications[demoRecipient] ?? []).map((item) =>
          item.id === notice.id ? { ...item, read: true } : item,
        ),
      },
    }));
  }

  async function sendMessage(
    thread: Thread,
    kind: 'note' | 'outbound',
    text: string,
    requestId: string,
  ) {
    if (live) {
      const result = await api<{ thread: Thread }>('threads/' + thread.id + '/messages', 'POST', {
        kind,
        text,
        requestId,
      });
      replaceLiveThread(result.thread);
      return;
    }
    setDemo((previous) => ({
      ...previous,
      threads: previous.threads.map((item) =>
        item.id === thread.id
          ? {
              ...item,
              unread: false,
              updated: Date.now(),
              messages: [
                ...item.messages,
                { id: requestId, kind, text, time: timeLabel(), author: viewer },
              ],
            }
          : item,
      ),
    }));
  }

  function addDemoChannel(name: string) {
    const id = 'custom-' + crypto.randomUUID();
    const now = new Date();
    const sample: Thread = {
      id,
      channel: id,
      name: 'Taylor Brooks',
      initials: 'TB',
      color: 'violet',
      handle: 'Taylor Brooks',
      subject: 'Sample message',
      unread: true,
      assignee: '',
      tags: [],
      status: 'open',
      updated: +now,
      created: now.toLocaleDateString(undefined, { dateStyle: 'medium' }),
      messages: [
        {
          id: id + '-sample',
          kind: 'inbound',
          text: 'Hi! I have a question about my order. Can you help?',
          time: timeLabel(now),
        },
      ],
    };
    setDemo((previous) => ({
      ...previous,
      threads: [sample, ...previous.threads],
      extra: [...previous.extra, { id, name, icon: 'chat' }],
    }));
    return id;
  }

  return {
    demoNotifications: demo.notifications,
    workspace,
    live,
    viewer,
    threads,
    channels,
    sync,
    patchThread,
    markNotificationRead,
    sendMessage,
    addDemoChannel,
  };
}

function timeLabel(date = new Date()) {
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}
