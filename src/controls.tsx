import { Icon } from './Icon';
import type { Channel, Person } from './types';

export function IconButton({
  label,
  glyph,
  onClick,
  className = '',
  pressed,
  disabled,
}: {
  label: string;
  glyph: string;
  onClick: () => void;
  className?: string;
  pressed?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={'icon-button ' + className}
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={glyph} />
    </button>
  );
}

export function Avatar({ person, size = '' }: { person: Person; size?: string }) {
  return (
    <span className={'avatar ' + person.color + ' ' + size} aria-hidden="true">
      {person.initials}
    </span>
  );
}

export function ChannelIcon({ channel, size = 14 }: { channel: Channel; size?: number }) {
  return (
    <span className={'channel-icon ' + channel.id}>
      <Icon name={channel.icon} size={size} />
    </span>
  );
}
