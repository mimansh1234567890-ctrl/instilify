/**
 * Starting points for a brief.
 *
 * Most brands cannot write one. They post "need Instagram reel, budget 20k",
 * creators guess at what is wanted, and the gap between the guess and the
 * expectation comes out as a revision round — or a dispute, which is the same
 * misunderstanding arriving after the money moved.
 *
 * These are plain text with the questions a creator actually needs answered.
 * Deliberately not AI-generated: a template a human wrote once and can read is
 * worth more than fresh prose nobody checked, and generated copy on a brief
 * that becomes a contract term is exactly the wrong place for invention.
 *
 * `dontSay` earns its place. Almost every revision round starts with something
 * the brand assumed was obvious — a competitor they will not sit beside, a
 * claim their legal team cannot make — and which the creator had no way to
 * know.
 */

export type BriefTemplate = {
  id: string;
  label: string;
  description: string;
  /** Filled into `Campaign.brief`. */
  brief: string;
  /** Suggested milestones, in paise-free proportions the brand sets amounts for. */
  milestones: { title: string; description: string }[];
  usageRightsHint: string;
  revisionsHint: number;
};

const SECTIONS = (body: {
  goal: string;
  deliverable: string;
  mustSay: string;
  dontSay: string;
  reference: string;
}) => `WHAT WE WANT
${body.goal}

WHAT YOU WILL MAKE
${body.deliverable}

PLEASE INCLUDE
${body.mustSay}

PLEASE DO NOT
${body.dontSay}

TONE AND REFERENCES
${body.reference}

HOW WE WILL REVIEW
We will approve or ask for changes within 3 working days of you submitting.
Payment is released from escrow once the work is approved.`;

export const BRIEF_TEMPLATES: BriefTemplate[] = [
  {
    id: 'instagram-reel',
    label: 'Instagram Reel',
    description: 'One short-form reel on the creator’s own profile.',
    brief: SECTIONS({
      goal: 'Introduce our product to your audience in a way that sounds like you, not like an ad.',
      deliverable:
        'One Reel, 20–45 seconds, posted to your own profile and kept up for at least 30 days.\nSend us the draft before posting.',
      mustSay:
        '- The product name, said out loud once\n- That this is a paid partnership (use Instagram’s paid partnership label)\n- Our handle tagged in the caption',
      dontSay:
        '- Do not compare us to a named competitor\n- Do not make medical, income or guaranteed-result claims\n- Do not use trending audio you do not have rights to',
      reference:
        'Conversational, shot on a phone is fine. We would rather it look real than polished.',
    }),
    milestones: [
      { title: 'Concept and script', description: 'A short outline of the idea and what you will say.' },
      { title: 'Draft reel', description: 'The edited reel for review before it goes live.' },
      { title: 'Posted and link shared', description: 'Live on your profile, link sent to us.' },
    ],
    usageRightsHint: 'Organic post only. We may reshare to our Stories with credit.',
    revisionsHint: 2,
  },
  {
    id: 'instagram-story',
    label: 'Instagram Story set',
    description: 'A short sequence of Stories with a link.',
    brief: SECTIONS({
      goal: 'Drive traffic to a page with a swipe-up or link sticker.',
      deliverable: '3–5 Story frames, posted in one sequence, with our link sticker on at least one.',
      mustSay:
        '- The paid partnership label\n- The link sticker to the URL we provide\n- One frame showing the product in use',
      dontSay: '- Do not post between 1am and 7am IST\n- Do not use a discount code we have not given you',
      reference: 'Casual and unscripted. Face to camera works better than text-only frames.',
    }),
    milestones: [
      { title: 'Story frames', description: 'The frames posted and screenshots sent to us.' },
    ],
    usageRightsHint: 'Organic Stories only, 24 hours. Highlight optional.',
    revisionsHint: 1,
  },
  {
    id: 'youtube-integration',
    label: 'YouTube integration',
    description: 'A segment inside a video you were already making.',
    brief: SECTIONS({
      goal: 'A 60–90 second segment inside one of your regular videos, in your own words.',
      deliverable:
        'One integrated segment in a video on your main channel.\nSend us the timestamped draft before publishing.',
      mustSay:
        '- Paid promotion disclosed in the video and ticked in YouTube’s settings\n- Our link in the description, above the fold\n- The product used on camera, not just described',
      dontSay:
        '- Do not place the segment in the last 20% of the video\n- Do not read our copy verbatim — say it your way\n- No claims about results we have not given you in writing',
      reference: 'Same energy as the rest of your video. A scripted-sounding read performs worse for both of us.',
    }),
    milestones: [
      { title: 'Talking points agreed', description: 'What you plan to say, in bullets.' },
      { title: 'Draft segment', description: 'Timestamped draft for review.' },
      { title: 'Video live', description: 'Published, link sent to us.' },
    ],
    usageRightsHint: 'Video stays up 12 months. We may link to it; we will not re-cut it without asking.',
    revisionsHint: 2,
  },
  {
    id: 'ugc-ad',
    label: 'UGC ad (we run it)',
    description: 'Footage for us to run as a paid ad. Not posted on your profile.',
    brief: SECTIONS({
      goal: 'Raw, authentic footage we can run as a paid advertisement on our own channels.',
      deliverable:
        '2–3 vertical clips, 15–30 seconds each, shot on a phone.\nNo posting on your own profile — this is for our ad account.',
      mustSay:
        '- Clear audio, spoken to camera\n- Product visible and in use within the first 3 seconds\n- Good natural light',
      dontSay:
        '- Do not add music or captions — we will\n- Do not include other brands in frame\n- Do not post this anywhere yourself',
      reference: 'Think "friend recommending something", not "advertisement".',
    }),
    milestones: [
      { title: 'Raw clips delivered', description: 'Files uploaded here for review.' },
    ],
    usageRightsHint:
      'Paid usage on our channels for 6 months, including boosting. Agree the term before you start — this is the one that gets disputed.',
    revisionsHint: 1,
  },
  {
    id: 'event-coverage',
    label: 'Event coverage',
    description: 'Attend and post from an event.',
    brief: SECTIONS({
      goal: 'Cover our event as you experience it, live and after.',
      deliverable:
        'Attend on the date given, post at least 3 Stories live from the venue, and one in-feed post within 48 hours.',
      mustSay:
        '- Location tag and our handle\n- Paid partnership label on the in-feed post\n- At least one frame with the venue or set visible',
      dontSay: '- Do not post the venue address before the event\n- Do not film other guests without asking them',
      reference: 'Documentary rather than promotional. Show what it was actually like.',
    }),
    milestones: [
      { title: 'Attendance and live Stories', description: 'Posted from the venue on the day.' },
      { title: 'In-feed post', description: 'Published within 48 hours, link sent to us.' },
    ],
    usageRightsHint: 'Organic only. We may reshare with credit for 30 days.',
    revisionsHint: 1,
  },
];
