// Starter plans for new projects. Accepting a request copies the template's tasks into the project;
// the studio assistant then suggests project-specific tasks for Ivan to approve.
export const TEMPLATES = {
  website: {
    label: 'Website',
    tasks: [
      'Discovery call: goals, audience and must-have pages',
      'Sitemap and page list agreed',
      'Homepage design ready for review',
      'Build the remaining pages',
      'Forms and next steps set up',
      'Phone and accessibility check',
      'Launch and connect the domain',
      'Handover: how to update the site yourselves',
    ],
    client: ['Send your logo, photos and brand colors', 'Send the wording for each page, or notes to write it from'],
  },
  'church-website': {
    label: 'Church website',
    tasks: [
      'Discovery call: goals, audience and must-have pages',
      'Sitemap and page list agreed',
      'Homepage design ready for review',
      'Build the remaining pages',
      'Sermons, events and service times set up',
      'Phone and accessibility check',
      'Launch and connect the domain',
      'Handover: how to update the site yourselves',
    ],
    client: [
      'Send your logo, photos and brand colors',
      'Send service times, address details for the site and your statement of beliefs',
    ],
  },
  'ministry-platform': {
    label: 'Ministry or network platform',
    tasks: [
      'Discovery call: who uses it and what they need to do',
      'Plan the data, roles and permissions',
      'Sign-in and accounts',
      'First version of the core screens',
      'Review round with your team',
      'Privacy, terms and consent pages',
      'Launch',
      'Handover and training',
    ],
    client: [
      'List the people who will test the first version',
      'Send the wording for your statement of faith and privacy needs',
    ],
  },
  'app-or-integration': {
    label: 'App or integration',
    tasks: [
      'Discovery call: the workflow today and what should change',
      'Map the systems and data involved',
      'Clickable prototype for review',
      'Build the first working version',
      'Test with real workflows',
      'Launch',
      'Handover and documentation',
    ],
    client: ['Share access or sample data for the systems involved'],
  },
  other: {
    label: 'Something else',
    tasks: ['Discovery call', 'Written scope and quote for review'],
    client: [],
  },
};
