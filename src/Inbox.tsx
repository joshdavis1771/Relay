import type { ReactNode, RefObject } from 'react';
import { Avatar, ChannelIcon, IconButton } from './controls';
import { Icon } from './Icon';
import type { Channel, Person, Thread } from './types';

export function Sidebar({
  channelId,
  channels,
  unread,
  profile,
  navigate,
  open,
}: {
  channelId: string;
  channels: Channel[];
  unread: number;
  profile: Person;
  navigate: (id: string) => void;
  open: (name: 'workspace' | 'channels' | 'settings') => void;
}) {
  const nav = (id: string, name: string, graphic: ReactNode, count?: number) => (
    <button
      key={id}
      className={'nav-button' + (channelId === id ? ' active' : '')}
      aria-current={channelId === id ? 'page' : undefined}
      onClick={() => navigate(id)}
    >
      {graphic}
      <span>{name}</span>
      {count ? <span className="count">{count}</span> : null}
    </button>
  );

  return (
    <aside className="sidebar" aria-label="Inbox navigation">
      <button
        type="button"
        className="brand"
        aria-label="Relay inbox"
        onClick={() => navigate('all')}
      >
        <img className="brand-light" src="./relay-logo.png" alt="" width="480" height="120" />
        <img className="brand-dark" src="./relay-logo-dark.png" alt="" width="480" height="120" />
      </button>
      <button className="workspace" onClick={() => open('workspace')}>
        <span className="workspace-icon">S</span>
        <span>
          <strong>Studio North</strong>
          <small>Workspace</small>
        </span>
        <Icon name="chevrons" size={15} />
      </button>
      <div className="nav-group">
        <h2 className="nav-label">Inbox</h2>
        {nav('all', 'All conversations', <Icon name="inbox" />, unread)}
        {nav('mine', 'Assigned to me', <Icon name="user" />)}
        {nav('resolved', 'Resolved', <Icon name="circleCheck" />)}
      </div>
      <div className="nav-group">
        <div className="nav-label-row">
          <h2 className="nav-label">Channels</h2>
          <IconButton
            label="Add channel"
            glyph="plus"
            className="mini"
            onClick={() => open('channels')}
          />
        </div>
        {channels.map((channel) =>
          nav(channel.id, channel.name, <ChannelIcon channel={channel} />),
        )}
      </div>
      <div className="sidebar-bottom">
        <button className="nav-button" onClick={() => open('channels')}>
          <Icon name="link" />
          <span>Manage channels</span>
        </button>
        <button
          className="profile"
          aria-label="Profile settings"
          aria-haspopup="dialog"
          onClick={() => open('settings')}
        >
          <Avatar person={profile} size="small" />
          <span>
            <strong>{profile.name}</strong>
            <small>Support workspace</small>
          </span>
          <Icon name="settings" size={16} />
        </button>
      </div>
    </aside>
  );
}

export type Tab = 'all' | 'unread' | 'unassigned';
export function InboxList({
  title,
  count,
  rows,
  selected,
  channelFor,
  query,
  setQuery,
  tab,
  setTab,
  openThread,
  menu,
  filters,
  notifications,
  unreadNotices,
  refresh,
  scrollRef,
}: {
  title: string;
  count: number;
  rows: Thread[];
  selected?: string;
  channelFor: (id: string) => Channel;
  query: string;
  setQuery: (query: string) => void;
  tab: Tab;
  setTab: (tab: Tab) => void;
  openThread: (thread: Thread) => void;
  menu: () => void;
  filters: () => void;
  notifications: () => void;
  unreadNotices: number;
  refresh?: () => void;
  scrollRef: RefObject<HTMLDivElement | null>;
}) {
  const tabs: [Tab, string][] = [
    ['all', 'All'],
    ['unread', 'Unread'],
    ['unassigned', 'Unassigned'],
  ];
  return (
    <section className="list" aria-label="Conversations">
      <div className="list-head">
        <div className="list-title">
          <IconButton label="Open navigation" glyph="menu" className="mobile-only" onClick={menu} />
          <h1>{title}</h1>
          <span className="count">{count}</span>
          <div className="inbox-actions">
            <button
              className="icon-button notification-button"
              aria-haspopup="dialog"
              onClick={notifications}
              aria-label={
                unreadNotices ? `Notifications, ${unreadNotices} unread` : 'Notifications'
              }
            >
              <Icon name="bell" />
              {unreadNotices > 0 && <span className="notification-dot" aria-hidden="true" />}
            </button>
            {refresh && <IconButton label="Sync channels" glyph="refresh" onClick={refresh} />}
          </div>
        </div>
        <div className="search-row">
          <label className="search">
            <Icon name="search" size={16} />
            <input
              type="search"
              autoComplete="off"
              aria-label="Search conversations"
              placeholder="Search conversations"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <IconButton label="Sort conversations" glyph="sliders" onClick={filters} />
        </div>
        <div className="tabs" aria-label="Conversation filters">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              className={'tab' + (tab === id ? ' active' : '')}
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div ref={scrollRef} className="list-items">
        {rows.length === 0 && (
          <div className="empty">
            <Icon name="inbox" size={25} />
            <strong>No conversations found</strong>
            <span>Try a different search or filter.</span>
          </div>
        )}
        {rows.map((thread) => {
          const last = thread.messages.at(-1);
          const channel = channelFor(thread.channel);
          return (
            <button
              key={thread.id}
              className={'conversation' + (selected === thread.id ? ' selected' : '')}
              aria-current={selected === thread.id || undefined}
              onClick={() => openThread(thread)}
            >
              <Avatar person={thread} />
              <span className="conversation-body">
                <span className="conversation-top">
                  <strong>{thread.name}</strong>
                  <time>{last?.time}</time>
                </span>
                <span className="conversation-meta">
                  <ChannelIcon channel={channel} size={18} />
                  <span className="conversation-channel">{channel.name}</span>
                  {thread.unread && <span className="unread" aria-label="Unread" />}
                </span>
                <span className="snippet">{last?.text}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
