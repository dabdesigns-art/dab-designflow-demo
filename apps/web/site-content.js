export const services = [
  { slug: 'interiors', name: 'Interior Design & Drafting' },
  { slug: 'web', name: 'Website Design & Development' },
  { slug: 'graphics', name: 'Graphic Design' },
  { slug: 'video', name: 'Video Editing' },
];

export function readRoute(hash) {
  const [path, query = ''] = hash.slice(1).split('?');
  return { path: path || '/', params: new URLSearchParams(query) };
}

export function link(path, label, className = '') {
  const href = path.startsWith('/designflow/') ? '#' + path : path;
  return `<a href="${href}" class="${className}">${label}</a>`;
}

export const enquiryCopy = {
  title: 'Let’s discuss your project',
  intro: 'Tell us about your requirements, the type of service you need and your expected deliverables.',
  demo: 'This preview stores demo enquiries locally in the browser. It does not send an enquiry to the studio.',
};

export const topics = [...services, { slug: 'content', name: 'Content Creation' },
  { slug: 'social', name: 'Social Media Management' }, { slug: 'general', name: 'General enquiry' }];
