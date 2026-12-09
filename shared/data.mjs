export const team = [
  { id: 'alex', name: 'Alex Morgan', initials: 'AM', color: 'violet' },
  { id: 'sam', name: 'Sam Rivera', initials: 'SR', color: 'mint' },
  { id: 'jordan', name: 'Jordan Lee', initials: 'JL', color: 'rose' },
];

export const builtInChannels = [
  {
    id: 'instagram',
    name: 'Instagram',
    icon: 'instagram',
    guide: 'https://developers.facebook.com/documentation/business-messaging/instagram-messaging/',
    setup:
      'Use an Instagram professional account and enable the messaging permissions in your Meta developer app.',
  },
  {
    id: 'email',
    name: 'Email',
    icon: 'mail',
    guide: 'https://developers.google.com/workspace/gmail/api/guides/push',
    setup:
      'Use a Gmail or Google Workspace mailbox, or connect another mail provider through a webhook bridge.',
  },
  {
    id: 'facebook',
    name: 'Messenger',
    icon: 'messenger',
    guide: 'https://developers.facebook.com/docs/messenger-platform/getting-started/quick-start/',
    setup:
      'Use a Facebook Page and grant your Meta developer app permission to manage Page messages.',
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    icon: 'tiktok',
    guide: 'https://business-api.tiktok.com/portal/docs/business-messaging-api-get-started/v1.3',
    setup:
      'Use an eligible TikTok Business Account with access to the Business Messaging API. Connect it through a webhook bridge.',
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    icon: 'whatsapp',
    guide: 'https://developers.facebook.com/docs/whatsapp/',
    setup: 'Use a WhatsApp Business number and connect it through a webhook bridge.',
  },
];
