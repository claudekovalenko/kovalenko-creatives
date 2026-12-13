// Portfolio entries. Add, remove or reorder projects here — the page renders from this list.
// Fields: title, comment (the small "// label" on the dark card top), status (badge, e.g. 'Custom · private'
// until an app is public), description, tags[], slides[] (screenshot paths like 'images/app-1.webp' that
// visitors swipe through; leave empty to show the title on the dark card top instead), url (optional).

// Everything built so far, counted by kind. Only the total is shown on the page, never project names.
const BODY_OF_WORK = [
  { label: 'Apps & tools', count: 44, color: '#0E7C5A' },
  { label: 'Plans, guides & research', count: 18, color: '#4FD1A1' },
  { label: 'Websites', count: 6, color: '#0E1116' },
];

const PROJECTS = [
  {
    title: 'No Place Left SoCal',
    comment: '// ministry network app',
    status: 'In development',
    description: 'One home for a network of disciple-makers across Los Angeles and Orange County: a live map of the network, events you can add to your calendar, a 100-day prayer map for every neighborhood in English and Spanish, and a hub for a city-wide outreach week where teams log follow-ups from the street. Installs on a phone and works offline.',
    tags: ['Web app', 'Maps', 'Offline'],
    slides: ['images/npl-1.webp', 'images/npl-2.webp', 'images/npl-3.webp', 'images/npl-4.webp'],
  },
  {
    title: 'Redeemer Church',
    comment: '// church website',
    status: 'Client website',
    description: 'A new website for a church in Kailua-Kona, Hawaiʻi: plan a visit, sermons and the live stream, ministries and what the church believes, designed for phones first.',
    tags: ['Website', 'Church'],
    slides: ['images/redeemer-1.webp', 'images/redeemer-2.webp', 'images/redeemer-3.webp'],
  },
  {
    title: 'Neighbors & Nations',
    comment: '// church website',
    status: 'Client website',
    description: 'A church website for Buena Park: service times and directions up front, the Sunday livestream, house churches across the week and the story of the church, with a private staff area behind it.',
    tags: ['Website', 'Church'],
    slides: ['images/nnweb-1.webp', 'images/nnweb-2.webp', 'images/nnweb-3.webp'],
  },
  {
    title: 'Koine Quest',
    comment: '// 3d learning game',
    status: 'In development',
    description: 'A 3D adventure game that teaches Biblical Greek from the alphabet up. Play an apprentice wizard across nine worlds: teachers explain each rule, then trials, mini-games and spaced-repetition battles put it to work, all the way to reading the New Testament in Greek.',
    tags: ['Game', '3D', 'Offline'],
    slides: ['images/koinequest-1.webp', 'images/koinequest-2.webp', 'images/koinequest-3.webp', 'images/koinequest-4.webp'],
  },
  {
    title: 'N&N Reading Plan',
    comment: '// church app',
    status: 'Custom · private',
    description: 'A sermon companion app for a local church: read each Sunday’s passage through the week, catch up on past messages and follow along as a series unfolds.',
    tags: ['App', 'Church'],
    slides: ['images/nn-1.webp', 'images/nn-2.webp', 'images/nn-3.webp'],
  },
  {
    title: 'Time Cup',
    comment: '// time planning',
    status: 'Custom · private',
    description: 'A week drawn as a cup: non-negotiables settle first, the big things go in next, and everything else fills the gaps. It shows how many big things actually fit.',
    tags: ['App', 'Visual'],
    slides: ['images/timecup-1.webp', 'images/timecup-2.webp', 'images/timecup-3.webp'],
  },
  // Kept deliberately light: no screenshots or details until launch.
  {
    title: 'Next Steps',
    comment: '// creator platform',
    status: 'In development',
    description: 'A platform that helps content creators turn an audience into real next steps. More to share at launch.',
    tags: ['Platform', 'Creators'],
    slides: [],
  },
];
