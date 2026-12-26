// HOREMOW 2027 assignment defaults (Admin-editable via the
// `targets-2027` Setting; seeded insert-only, never overwritten).
//
// The assignment begins after the December 2026 General conference;
// prayer recording counts from 1 January 2027. Each conference target
// must be met BEFORE that conference starts: the prayer target is the
// daily rate x the days from periodStart through the day before the
// conference start, inclusive (see lib/targets2027.js).

export const ADULT_BOOKS_2027 = [
  'Faith in God that Gives Success and Victory to the Righteous',
  'Man does not live in the righteousness of God for too long, Except…',
  'Understanding Witchcrafts and their activities in the Church',
  'Instructions to Women on Godly Living with any kind of Husband',
  'Evangelism the Second Touch',
  'Challenge of Children to Christian families',
  'Love, Headship and Submission in Marriage',
  'Spiritual Discipline for undefeatable Christianity',
  'Discovering True and False Preachers in the church',
]

export const YOUTH_BOOKS_2027 = [
  'The key of Your Life is in Your Hand',
  'Raising up Godly Children for Jesus',
  'Daniel: The Youth with exemplary Holiness',
  'Importance of Counsel and Good Advice for Wise Decision and Safety',
  'Understanding Witchcrafts and their activities in the Church',
  'The Danger of not Evangelizing',
  'Faith in God that Gives Success and Victory to the Righteous',
  'Success and Achievement Through Prayer Counsel and Wisdom',
  'The Truth about Anointing Oil in the Scriptures',
  'Joseph: The Youth with a bright future',
]

// books: null = the whole list for the user's audience (adults 9,
// youth 10). fasting/souls: null = derived (fastingPerMonth pro-rated
// over the period; soulsPerYear, one per soulPeriodMonths).
export const TARGETS_2027_DEFAULTS = {
  periodStart: '2027-01-01',
  prayerDailyMinutes: { members: 60, leaders: 90 },
  fastingPerMonth: 2,
  soulsPerYear: 2,
  soulPeriodMonths: 6,
  commentaryForLeaders: true,
  commentaryNote:
    'Leaders: read the commentary alongside the Bible range (Proverbs–Ezekiel).',
  audio: {
    listenRepeats: 3,
    note: 'If you cannot read, listen to the audio books and audio Bible at least 3 times.',
  },
  books: {
    adults: ADULT_BOOKS_2027,
    youth: YOUTH_BOOKS_2027,
    // Must be among the books completed before the Women conference
    // (only those present in the user's own list apply).
    requiredBeforeWomen: [
      'Understanding Witchcrafts and their activities in the Church',
      'Instructions to Women on Godly Living with any kind of Husband',
    ],
  },
  conferences: {
    women: {
      startDate: '2027-04-06',
      endDate: '2027-04-09',
      messages: 30,
      books: 3,
      bibleFrom: 'Proverbs',
      bibleTo: 'Song of Solomon',
      fasting: null,
      souls: null,
    },
    ministries: {
      startDate: '2027-07-20',
      endDate: '2027-07-23',
      messages: 60,
      books: 6,
      bibleFrom: 'Proverbs',
      bibleTo: 'Isaiah',
      fasting: null,
      souls: null,
    },
    youth: {
      startDate: '2027-08-31',
      endDate: '2027-09-03',
      messages: 60,
      books: 6,
      bibleFrom: 'Proverbs',
      bibleTo: 'Isaiah',
      fasting: null,
      souls: null,
    },
    general: {
      startDate: '2027-12-14',
      endDate: '2027-12-17',
      messages: 100,
      books: null,
      bibleFrom: 'Proverbs',
      bibleTo: 'Ezekiel',
      fasting: null,
      // Both souls must be complete before General starts (14 Dec),
      // not by 31 Dec, so General carries the full-year 2 explicitly.
      souls: 2,
    },
  },
}
