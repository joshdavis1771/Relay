export interface Person {
  id: string;
  name: string;
  initials: string;
  color: string;
}

export interface Channel {
  id: string;
  name: string;
  icon: string;
  guide?: string;
  setup?: string;
}

export type MessageKind = 'inbound' | 'outbound' | 'note';
export interface Message {
  id: string;
  kind: MessageKind;
  text: string;
  time: string;
  author?: string;
}

export interface Thread extends Person {
  channel: string;
  handle: string;
  subject: string;
  created: string;
  updated: number;
  unread: boolean;
  assignee: string;
  tags: string[];
  status: 'open' | 'resolved';
  messages: Message[];
}

export interface AssignmentNotice {
  id: string;
  threadId: string;
  created: number;
  read: boolean;
}

export interface Bootstrap {
  mode: 'demo' | 'live';
  viewer: string;
  ready: string[];
  channels: Channel[];
  threads: Thread[];
  notifications: AssignmentNotice[];
  pushKey: string | null;
}

export type ThreadPatch = Partial<Pick<Thread, 'assignee' | 'status' | 'tags' | 'unread'>>;
