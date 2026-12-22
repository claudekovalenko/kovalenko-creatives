// Portfolio entries. Add, remove or reorder projects here — the page renders from this list.
// The first project is the large featured one. Fields: title, kind (what it is), status (shown after the kind, e.g. 'Custom · private'
// until an app is public), description, slides[] (screenshot paths like 'images/app-1.webp' that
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
    kind: 'Ministry network app',
    status: 'In development',
    description: 'One home for a network of disciple-makers across Los Angeles and Orange County: a live map, events, a 100-day prayer map in English and Spanish, and a hub for a city-wide outreach week. Installs on a phone and works offline.',
    slides: ['images/npl-2.webp', 'images/npl-4.webp', 'images/npl-1.webp', 'images/npl-3.webp'],
  },
  {
    title: 'Redeemer Church',
    kind: 'Church website',
    status: 'Client project',
    description: 'A church in Kailua-Kona, Hawaiʻi: plan a visit, watch sermons and find a ministry, designed for phones first.',
    slides: ['images/redeemer-1.webp', 'images/redeemer-2.webp', 'images/redeemer-3.webp'],
  },
  {
    title: 'Neighbors & Nations',
    kind: 'Church website',
    status: 'Client project',
    description: 'A church in Buena Park: service times up front, the Sunday livestream and events, with a private staff area.',
    slides: ['images/nnweb-1.webp', 'images/nnweb-2.webp', 'images/nnweb-3.webp'],
  },
  {
    title: 'Koine Quest',
    kind: '3D learning game',
    status: 'In development',
    description: 'A 3D adventure that teaches Biblical Greek from the alphabet up, across nine worlds of lessons, mini-games and battles.',
    slides: ['images/koinequest-1.webp', 'images/koinequest-2.webp', 'images/koinequest-3.webp', 'images/koinequest-4.webp'],
  },
  {
    title: 'N&N Reading Plan',
    kind: 'Church app',
    status: 'Custom · private',
    description: 'A sermon companion: read each Sunday’s passage through the week and catch up on past messages.',
    slides: ['images/nn-1.webp', 'images/nn-2.webp', 'images/nn-3.webp'],
  },
  {
    title: 'Time Cup',
    kind: 'Time planning app',
    status: 'Custom · private',
    description: 'Your week drawn as a cup. Non-negotiables settle first, and it shows how many big things actually fit.',
    slides: ['images/timecup-1.webp', 'images/timecup-2.webp', 'images/timecup-3.webp'],
  },
  // Kept deliberately light: no screenshots or details until launch.
  {
    title: 'Next Steps',
    kind: 'Creator platform',
    status: 'In development',
    description: 'A platform that helps content creators turn an audience into real next steps. More to share at launch.',
    slides: [],
  },
];
