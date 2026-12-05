export const team = [
  { id: 'alex', name: 'Alex Morgan', initials: 'AM', color: 'violet' },
  { id: 'sam', name: 'Sam Rivera', initials: 'SR', color: 'mint' },
  { id: 'jordan', name: 'Jordan Lee', initials: 'JL', color: 'rose' },
];

export const builtInChannels = [
  { id: 'instagram', name: 'Instagram', icon: 'instagram', guide: 'https://developers.facebook.com/documentation/business-messaging/instagram-messaging/', setup: 'Use an Instagram professional account and enable the messaging permissions in your Meta developer app.' },
  { id: 'email', name: 'Email', icon: 'mail', guide: 'https://developers.google.com/workspace/gmail/api/guides/push', setup: 'Use a Gmail or Google Workspace mailbox, or connect another mail provider through a webhook bridge.' },
  { id: 'facebook', name: 'Messenger', icon: 'messenger', guide: 'https://developers.facebook.com/docs/messenger-platform/getting-started/quick-start/', setup: 'Use a Facebook Page and grant your Meta developer app permission to manage Page messages.' },
  { id: 'tiktok', name: 'TikTok', icon: 'tiktok', guide: 'https://business-api.tiktok.com/portal/docs/business-messaging-api-get-started/v1.3', setup: 'Use an eligible TikTok Business Account with access to the Business Messaging API. Connect it through a webhook bridge.' },
  { id: 'whatsapp', name: 'WhatsApp', icon: 'whatsapp', guide: 'https://developers.facebook.com/docs/whatsapp/', setup: 'Use a WhatsApp Business number and connect it through a webhook bridge.' },
];

const seed = [
  ['maya', 'Maya Chen', 'MC', 'rose', 'instagram', '@mayachen', 'Sizing question', 'Hi! I’m looking at the Everyday Tote. Is it big enough for a 14-inch laptop, and does it have an inside pocket?', '10:42 AM', true, 'alex', ['Product question', 'Pre-sale']],
  ['james', 'James Wilson', 'JW', 'blue', 'email', 'james@example.com', 'Order #1048', 'I placed an order last week and haven’t seen a shipping update yet. Could you check when it’s expected to arrive?', '10:28 AM', true, '', ['Shipping']],
  ['sophie', 'Sophie Martin', 'SM', 'mint', 'facebook', 'Sophie Martin', 'Return request', 'Hey! I’d like to exchange my jacket for a medium. Is there a way to do that online?', '9:56 AM', true, 'sam', ['Returns']],
  ['daniel', 'Daniel Kim', 'DK', 'amber', 'tiktok', '@danielk', 'Restock question', 'Saw your video about the new collection! Do you know when the olive one will be back?', '9:31 AM', false, '', ['Product question']],
  ['olivia', 'Olivia Bennett', 'OB', 'peach', 'whatsapp', 'Olivia Bennett', 'Delivery address', 'Can I change the delivery address on my order? I just realized I used my old one.', '9:12 AM', false, 'jordan', ['Shipping']],
  ['noah', 'Noah Patel', 'NP', 'violet', 'email', 'noah@example.com', 'Wholesale inquiry', 'I run a small shop and would love to learn more about your wholesale options.', 'Yesterday', false, 'alex', ['Wholesale']],
  ['ava', 'Ava Thompson', 'AT', 'rose', 'instagram', '@avathompson', 'Product feedback', 'Just wanted to say the new packaging looks amazing. My order arrived this morning!', 'Yesterday', false, 'sam', ['Feedback']],
  ['leo', 'Leo Park', 'LP', 'blue', 'facebook', 'Leo Park', 'Gift card balance', 'Thanks for helping me check the balance on my gift card!', 'Yesterday', false, 'alex', []],
];

export const sampleThreads = seed.map(([id, name, initials, color, channel, handle, subject, body, time, unread, assignee, tags], index) => ({
  id, name, initials, color, channel, handle, subject, unread, assignee, tags,
  status: id === 'leo' ? 'resolved' : 'open',
  created: 'Dec 6, 2026',
  updated: Date.UTC(2026, 11, 5, 22, 42) - index * 900000,
  messages: [{ id: id + '-1', kind: 'inbound', text: body, time }],
}));

sampleThreads[0].messages.unshift(
  { id: 'maya-0', kind: 'inbound', text: 'Hi! I have a quick question about one of your bags.', time: '10:38 AM' },
  { id: 'maya-2', kind: 'outbound', text: 'Hi Maya! Happy to help. Which bag are you looking at?', time: '10:39 AM' },
);
