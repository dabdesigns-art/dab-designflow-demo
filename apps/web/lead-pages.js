import { contactFields } from './staff-ui.js';
import { contactDetails } from './staff-store.js';
import { enquiryCopy, topics, link } from './site-content.js';
import { feedback } from './interface.js';
import { escapeHtml as h, selected } from './format.js';

const prefixFor = service => service.slug === 'general' ? '' : service.name + ' · ';

export function enquiryValues(values) {
  const subject = String(values.topic ?? '').trim();
  const message = String(values.message ?? '').trim();
  const service = topics.find(t => t.slug === values.service);
  if (!service) throw new Error('Choose a service or select General enquiry.');
  if (!subject || !message) throw new Error('Enter a topic and a project brief.');
  const prefix = prefixFor(service);
  if (subject.length + prefix.length > 100) throw new Error(`Keep the topic within ${100 - prefix.length} characters for this service.`);
  if (message.length > 1200) throw new Error('Keep the brief within 1,200 characters.');
  return { topic: prefix + subject, message, contact: contactDetails(values) };
}

export function contactMarkup(params) {
  const choice = topics.find(t => t.slug === params.get('service')) ?? topics.at(-1);
  const intro = `<div class="page-lead display-intro"><h1>${enquiryCopy.title}</h1><p>${enquiryCopy.intro}</p><p>Synthetic demo only.</p></div>`;
  const selector = `<label class="field">Service<select name="service">${topics.map(t => `<option value="${t.slug}"${selected(t.slug, choice.slug)}>${h(t.name)}</option>`).join('')}</select></label>`;
  return `<div class="split-intro contact-layout"><div>${intro}
    <aside class="site-card stack"><h2>Before you start</h2><p>Use fictional details only. ${enquiryCopy.demo}</p>
    <p>Planning rooms? Start with dimensions and services for an indicative budget.</p>
    ${link('/designflow#/designflow/client', 'Start client requirements', 'text-link')}</aside></div>
    <form class="site-card form-layout" id="enquiry" method="post" inert>
      <h2>Project enquiry</h2>
      ${selector}
      <label class="field">Topic<input name="topic" required maxlength="100" placeholder="What would you like to discuss?"></label>
      <label class="field">Project brief<textarea name="message" required maxlength="1200" rows="4" placeholder="Scope, approximate size, formats or timing"></textarea></label>
      ${contactFields({}, true, true)}
      <div><button class="primary" disabled>Record demo enquiry</button></div>
      <noscript>Enable JavaScript to submit an enquiry.</noscript>
      <p role="status" tabindex="-1"></p>
    </form></div>`;
}

export function renderContact(root, store, params) {
  if (!root.querySelector('#enquiry')) root.innerHTML = contactMarkup(params);
  const form = root.querySelector('#enquiry');
  const status = form.querySelector('[role=status]');
  const { service, topic } = form.elements;
  function checkTopic() {
    const choice = topics.find(t => t.slug === service.value);
    const limit = choice ? 100 - prefixFor(choice).length : 100;
    topic.setCustomValidity(topic.value.trim().length > limit ? `Keep the topic within ${limit} characters for this service.` : '');
  }
  form.oninput = () => { status.textContent = ''; checkTopic(); };
  service.onchange = checkTopic;
  form.onsubmit = async event => {
    event.preventDefault();
    if (form.hasAttribute('aria-busy')) return;
    const fields = new FormData(form);
    let values;
    try { values = enquiryValues(Object.fromEntries(fields)); }
    catch (error) { feedback(status, error.message, 'error'); status.focus(); return; }
    form.setAttribute('aria-busy','true');
    feedback(status, 'Saving enquiry…', 'loading');
    const unchanged = () => [...fields].every(([key,value]) => form.elements.namedItem(key).value === value);
    try {
      const saved = await store.recordEnquiry(values);
      if (!form.isConnected) return;
      if (!unchanged()) {
        feedback(status, 'Previous enquiry saved. Your latest edits have not been submitted.');
        return;
      }
      if (!saved.duplicate) form.reset();
      feedback(status, saved.duplicate ? 'This enquiry is already saved in this browser.' : 'Enquiry saved in this browser. No email was sent.');
      status.focus();
    } catch (error) {
      if (!form.isConnected) return;
      const message = error.status === 429 ? 'Too many requests. Please wait before trying again.'
        : 'Could not confirm your enquiry. Your entries are still here. Please try again.';
      feedback(status, message, 'error');
      if (unchanged()) status.focus();
    } finally {
      form.removeAttribute('aria-busy');
    }
  };
  checkTopic();
  form.querySelector('button').disabled = false;
  form.inert = false;
}
