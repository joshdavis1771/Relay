import type { ChangeEventHandler, ReactNode, RefObject } from 'react';
import { Avatar, ChannelIcon, IconButton } from './controls';
import { Icon } from './Icon';
import type { Channel, Person, Thread, ThreadPatch } from './types';

export type ComposeMode = 'reply' | 'note';
export function Conversation({
  thread,
  channel,
  members,
  details,
  back,
  toggleDetails,
  actions,
  patch,
  composeMode,
  setComposeMode,
  draft,
  setDraft,
  pending,
  live,
  canReply,
  submit,
  saved,
  emoji,
  scrollRef,
  draftRef,
}: {
  thread?: Thread;
  channel?: Channel;
  members: Person[];
  details: boolean;
  back: () => void;
  toggleDetails: () => void;
  actions: () => void;
  patch: (change: ThreadPatch) => void;
  composeMode: ComposeMode;
  setComposeMode: (mode: ComposeMode) => void;
  draft: string;
  setDraft: (draft: string) => void;
  pending: boolean;
  live: boolean;
  canReply: boolean;
  submit: () => void;
  saved: () => void;
  emoji: () => void;
  scrollRef: RefObject<HTMLDivElement | null>;
  draftRef: RefObject<HTMLTextAreaElement | null>;
}) {
  if (!thread || !channel)
    return (
      <main className="thread">
        <div className="empty">
          <Icon name="chat" size={31} />
          <strong>Select a conversation</strong>
          <span>Replies and notes appear here.</span>
        </div>
      </main>
    );
  const resolved = thread.status === 'resolved';
  const note = composeMode === 'note';
  const disabled = pending || (!note && !canReply);

  return (
    <main className="thread" aria-label="Conversation">
      <header className="thread-head">
        <div className="thread-title">
          <IconButton
            label="Back to conversations"
            glyph="back"
            className="mobile-only"
            onClick={back}
          />
          <Avatar person={thread} />
          <div>
            <h2>{thread.name}</h2>
            <p>
              <ChannelIcon channel={channel} size={12} />
              <span>
                {channel.name} · {thread.handle}
              </span>
            </p>
          </div>
        </div>
        <div className="thread-actions">
          <button
            className="button"
            aria-label={resolved ? 'Reopen' : 'Resolve'}
            onClick={() => patch({ status: resolved ? 'open' : 'resolved' })}
          >
            <Icon name={resolved ? 'refresh' : 'check'} size={16} />
            <span>{resolved ? 'Reopen' : 'Resolve'}</span>
          </button>
          <IconButton label="Conversation actions" glyph="more" onClick={actions} />
          <IconButton
            label={details ? 'Hide details' : 'Show details'}
            glyph="panel"
            pressed={details}
            onClick={toggleDetails}
          />
        </div>
      </header>
      <div className="thread-content" ref={scrollRef}>
        <div className="day">
          <span>{thread.created}</span>
        </div>
        {thread.messages.map((message) => {
          const person =
            message.kind === 'inbound'
              ? thread
              : (members.find((member) => member.id === message.author) ?? members[0]);
          return (
            <div className={'message ' + message.kind} key={message.id}>
              <Avatar person={person} size="small" />
              <div className="message-body">
                <p>{message.text}</p>
                <small>
                  {message.kind === 'note' ? 'Internal note' : person.name.split(' ')[0]} ·{' '}
                  {message.time}
                </small>
              </div>
            </div>
          );
        })}
      </div>
      <div className="composer-wrap">
        <form
          className={'composer' + (note ? ' note' : '')}
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="composer-tabs">
            <button
              type="button"
              className={note ? '' : 'active'}
              aria-pressed={!note}
              onClick={() => setComposeMode('reply')}
            >
              <Icon name="chat" size={15} /> Reply
            </button>
            <button
              type="button"
              className={note ? 'note active' : 'note'}
              aria-pressed={note}
              onClick={() => setComposeMode('note')}
            >
              <Icon name="note" size={15} /> Internal note
            </button>
          </div>
          <textarea
            ref={draftRef}
            id="draft"
            maxLength={4000}
            aria-label={note ? 'Internal note' : 'Reply'}
            disabled={disabled}
            value={draft}
            placeholder={
              note
                ? 'Write a note for your team…'
                : canReply
                  ? 'Write a reply…'
                  : 'Connect this channel to send replies'
            }
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <div className="composer-bottom">
            <IconButton
              label="Saved replies"
              glyph="bolt"
              className="mini"
              disabled={disabled}
              onClick={saved}
            />
            <IconButton
              label="Insert emoji"
              glyph="smile"
              className="mini"
              disabled={disabled}
              onClick={emoji}
            />
            <button className="button primary" disabled={!draft.trim() || disabled} type="submit">
              <Icon name={note ? 'note' : 'send'} size={15} />
              {pending ? 'Saving…' : note ? 'Add note' : 'Send'}
            </button>
          </div>
        </form>
        <div className="composer-hint">
          <span>
            {note
              ? 'Visible to your team only'
              : live
                ? 'Reply via ' + channel.name
                : 'Demo mode · Replies stay in this browser'}
          </span>
          <span>Ctrl / ⌘ + Enter</span>
        </div>
      </div>
    </main>
  );
}

function SelectField({
  title,
  value,
  onChange,
  options,
  prefix,
}: {
  title: string;
  value: string;
  onChange: ChangeEventHandler<HTMLSelectElement>;
  options: [string, string][];
  prefix: ReactNode;
}) {
  return (
    <label className="field">
      <span>{title}</span>
      <span className="select-shell with-icon">
        <span className="select-icon">{prefix}</span>
        <select value={value} onChange={onChange}>
          {options.map(([id, label]) => (
            <option value={id} key={id}>
              {label}
            </option>
          ))}
        </select>
        <Icon name="down" size={14} />
      </span>
    </label>
  );
}

export function Details({
  thread,
  channel,
  members,
  close,
  patch,
  tag,
}: {
  thread: Thread;
  channel: Channel;
  members: Person[];
  close: () => void;
  patch: (change: ThreadPatch) => void;
  tag: () => void;
}) {
  const assignee = members.find((member) => member.id === thread.assignee);
  return (
    <aside className="details" aria-label="Conversation details">
      <div className="details-title">
        <h2>Contact details</h2>
        <IconButton label="Close details" glyph="x" className="mini" onClick={close} />
      </div>
      <div className="contact">
        <Avatar person={thread} size="large" />
        <h3>{thread.name}</h3>
        <p>
          <ChannelIcon channel={channel} size={13} />
          <span>{thread.handle}</span>
        </p>
      </div>
      <div className="section">
        <h3>Conversation</h3>
        <SelectField
          title="Status"
          value={thread.status}
          options={[
            ['open', 'Open'],
            ['resolved', 'Resolved'],
          ]}
          onChange={(e) => patch({ status: e.target.value as Thread['status'] })}
          prefix={<i className={'state-dot ' + thread.status} />}
        />
        <SelectField
          title="Assigned to"
          value={thread.assignee}
          options={[
            ['', 'Unassigned'],
            ...members.map((member): [string, string] => [member.id, member.name]),
          ]}
          onChange={(e) => patch({ assignee: e.target.value })}
          prefix={
            assignee ? (
              <span className="tag assignee-badge">{assignee.initials}</span>
            ) : (
              <Icon name="user" size={16} />
            )
          }
        />
      </div>
      <div className="section">
        <h3>Tags</h3>
        <div className="tags">
          {thread.tags.map((label) => (
            <button
              key={label}
              className="tag"
              aria-label={'Remove tag ' + label}
              onClick={() => patch({ tags: thread.tags.filter((item) => item !== label) })}
            >
              {label}
              <Icon name="x" size={11} />
            </button>
          ))}
          <IconButton label="Add tag" glyph="plus" className="mini tag-add" onClick={tag} />
        </div>
      </div>
      <div className="footnote">
        <Icon name="clock" size={15} /> Started {thread.created}
      </div>
    </aside>
  );
}
