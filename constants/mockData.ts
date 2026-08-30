/**
 * Demo data for the Instilify prototype.
 *
 * Chat and Conversation both need the same records (the conversation screen
 * looks a thread up by id), so they live here rather than being duplicated
 * per screen.
 */
import { gradients, palette, type Gradient } from './theme';

export type Conversation = {
  id: string;
  name: string;
  msg: string;
  time: string;
  unread: number;
  online: boolean;
  /** Who the other party is, so live presence can be matched to them. */
  otherUserId?: string | null;
  colors: Gradient;
};

export type Message = {
  id: string;
  from: 'me' | 'them';
  text: string;
  time: string;
};

export type Creator = {
  id: string;
  name: string;
  handle: string;
  followers: string;
  /* Whether `followers` is a platform-reported figure or one the creator typed
     in. Discovery labels the number by this, because the two used to share the
     word FOLLOWERS. */
  followersBasis?: 'platform' | 'self-reported' | 'none';
  engagement: string;
  rate: string;
  niche: string;
  category: string;
  colors: Gradient;
  verified: boolean;
};

export type Campaign = {
  id: string;
  title: string;
  brand: string;
  status: CampaignStatus;
  budget: string;
  creators: string;
  progress: number;
};

export type CampaignStatus = 'Active' | 'Open' | 'Draft' | 'Done';

export const conversations: Conversation[] = [
  { id: '1', name: 'Sarah Chen', msg: 'Sure, I can deliver by Friday! 🎬', time: '2m', unread: 2, online: true, colors: gradients.primary },
  { id: '2', name: 'Northwind Team', msg: 'Brief updated with new guidelines', time: '15m', unread: 0, online: true, colors: gradients.mint },
  { id: '3', name: 'Alex Rivera', msg: 'Thanks for the feedback on the video!', time: '1h', unread: 0, online: false, colors: gradients.blush },
  { id: '4', name: 'Priya Sharma', msg: 'Let me check the contract details...', time: '3h', unread: 1, online: true, colors: gradients.gold },
  { id: '5', name: 'Lumen Devices', msg: 'Approved! Great work on the edit 🎉', time: '5h', unread: 0, online: false, colors: gradients.ocean },
  { id: '6', name: 'Marcus Johnson', msg: 'When is the next shoot scheduled?', time: '1d', unread: 0, online: false, colors: ['#30e8bd', '#7c5cfc'] },
];

/** Seeded threads, keyed by conversation id. Ids not present fall back to `defaultThread`. */
export const threads: Record<string, Message[]> = {
  '1': [
    { id: '1', from: 'them', text: 'Hey! I loved the brief for the Summer Vibes campaign 🔥', time: '10:24 AM' },
    { id: '2', from: 'me', text: "Thanks! We're really excited about this collab. Let me know if you have any questions about the deliverables.", time: '10:26 AM' },
    { id: '3', from: 'them', text: 'Quick question — is the 3 Reels + 5 Stories the final count? I was thinking 2 Reels might be more impactful with longer format.', time: '10:28 AM' },
    { id: '4', from: 'me', text: 'Good point! Let me check with the team and get back to you. 2 longer Reels could work really well.', time: '10:30 AM' },
    { id: '5', from: 'them', text: 'Perfect, take your time! Also, when do you need the first draft? 📹', time: '10:31 AM' },
    { id: '6', from: 'me', text: "Friday would be ideal but we're flexible if you need until Monday.", time: '10:33 AM' },
    { id: '7', from: 'them', text: 'Sure, I can deliver by Friday! 🎬', time: '10:34 AM' },
  ],
  '2': [
    { id: '1', from: 'them', text: 'Morning! We pushed a revision to the Summer Vibes brief.', time: '9:02 AM' },
    { id: '2', from: 'me', text: 'Got it — anything major?', time: '9:10 AM' },
    { id: '3', from: 'them', text: 'Brief updated with new guidelines', time: '9:12 AM' },
  ],
  '4': [
    { id: '1', from: 'me', text: 'Hi Priya! Sent the contract over for the Fashion Week slot.', time: '2:40 PM' },
    { id: '2', from: 'them', text: 'Let me check the contract details...', time: '2:58 PM' },
  ],
};

export const defaultThread: Message[] = [
  { id: '1', from: 'them', text: 'Hey! Great to connect on Instilify 👋', time: '9:00 AM' },
];

/** Rendered as chips on /discover, so these are labels and not decoration. */
export const creatorCategories = ['All', 'Video', 'Photo', 'Blog', 'Podcast', 'Gaming'] as const;

export const creators: Creator[] = [
  { id: '1', name: 'Sarah Chen', handle: '@sarahcreates', followers: '2.4M', engagement: '4.8%', rate: '₹2.5K', niche: 'Lifestyle', category: 'Video', colors: gradients.primary, verified: true },
  { id: '2', name: 'Alex Rivera', handle: '@alexrivera', followers: '890K', engagement: '6.2%', rate: '₹1.2K', niche: 'Tech', category: 'Podcast', colors: gradients.mint, verified: true },
  { id: '3', name: 'Priya Sharma', handle: '@priyastyle', followers: '1.8M', engagement: '5.1%', rate: '₹3K', niche: 'Fashion', category: 'Photo', colors: gradients.blush, verified: false },
  { id: '4', name: 'Marcus Johnson', handle: '@marcusfits', followers: '560K', engagement: '7.8%', rate: '₹800', niche: 'Fitness', category: 'Video', colors: gradients.gold, verified: true },
  { id: '5', name: 'Yuki Tanaka', handle: '@yukieats', followers: '1.2M', engagement: '5.5%', rate: '₹1.8K', niche: 'Food', category: 'Blog', colors: gradients.brand, verified: false },
  { id: '6', name: 'David Kim', handle: '@davidfilms', followers: '3.1M', engagement: '3.9%', rate: '₹5K', niche: 'Film', category: 'Gaming', colors: gradients.ocean, verified: true },
];

export const campaigns: Campaign[] = [
  { id: '1', title: 'Summer Vibes Collection', brand: 'Northwind', status: 'Active', budget: '₹15K', creators: '12/20', progress: 0.75 },
  { id: '2', title: 'Tech Unboxing Series', brand: 'Lumen Devices', status: 'Active', budget: '₹28K', creators: '8/10', progress: 0.42 },
  { id: '3', title: 'Fitness Challenge 2026', brand: 'Trailhead', status: 'Open', budget: '₹12.5K', creators: '0/20', progress: 0 },
  { id: '4', title: 'Beauty Essentials Launch', brand: 'Verve Beauty', status: 'Draft', budget: '₹35K', creators: '0/15', progress: 0 },
  { id: '5', title: 'Sustainable Fashion Week', brand: 'Wildgrain', status: 'Done', budget: '₹18K', creators: '15/15', progress: 1 },
];

export type NotifType = 'payment' | 'campaign' | 'social' | 'system' | 'ai';

export type Notification = {
  id: string;
  type: NotifType;
  title: string;
  body: string;
  time: string;
  read: boolean;
  /**
   * What the notification is *about*.
   *
   * The server has always attached this — `{ applicationId, campaignId,
   * escrowId, milestoneId }` — and the client dropped it on the way in, so
   * every notification could only ever open a modal repeating its own text.
   * Being told "a brand wants to work with you" and having no way to reach the
   * offer is barely a notification at all.
   */
  data?: Record<string, unknown>;
  /** The provider's own type, which is more specific than the filter chip. */
  serverType?: string;
};

/** Filter chip label -> the types it admits. `All` admits everything. */
export const notifFilters: Record<string, NotifType[] | null> = {
  All: null,
  Payments: ['payment'],
  Campaigns: ['campaign'],
  Social: ['social'],
  AI: ['ai'],
  System: ['system'],
};

export const notifications: Notification[] = [
  { id: '1', type: 'payment', title: 'Escrow Released', body: 'Northwind campaign — ₹2,50,000 has been credited to your wallet.', time: '2 min ago', read: false },
  { id: '2', type: 'social', title: 'New Application', body: 'Sarah Chen applied to your Summer Vibes campaign.', time: '15 min ago', read: false },
  { id: '3', type: 'ai', title: 'AI Match Found', body: '5 new creators match your Trailhead Fitness campaign criteria.', time: '1 hour ago', read: false },
  { id: '4', type: 'campaign', title: 'Milestone Completed', body: 'Alex Rivera submitted Reel #2 for the Lumen Tech Series.', time: '3 hours ago', read: true },
  { id: '5', type: 'payment', title: 'Invoice Paid', body: 'Lumen Devices paid invoice #INV-2026-089 — ₹1,80,000.', time: '5 hours ago', read: true },
  { id: '6', type: 'system', title: 'Profile Verified', body: 'Your identity verification has been approved ✅', time: '1 day ago', read: true },
  { id: '7', type: 'campaign', title: 'Campaign Published', body: 'Fitness Challenge 2026 is now live and accepting applications.', time: '2 days ago', read: true },
  { id: '8', type: 'social', title: 'Contract Signed', body: 'Priya Sharma signed the contract for Beauty Essentials.', time: '3 days ago', read: true },
];

// Unread counts are derived in the chat and notification providers, which own
// the live state — this file only holds seeds.

/** Initials for avatar placeholders: "Sarah Chen" -> "SC". */
export function initials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n[0])
    .join('')
    .toUpperCase();
}
