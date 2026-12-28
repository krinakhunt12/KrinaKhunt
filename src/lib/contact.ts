// The contact form's rules, used by both the page and the Worker so they cannot disagree.

export const LIMITS = { name: 100, email: 200, subject: 150, message: 5000 } as const;

/** Turnstile action. The Worker refuses a token made for anything else. */
export const TURNSTILE_ACTION = 'contact_form';

export type ContactField = keyof typeof LIMITS;
export type ContactValues = Record<ContactField, string>;
export type ContactErrors = Partial<Record<ContactField, string>>;

// Control characters and the invisible ones that reorder text. A line break in a header would start a new header.
const UNSAFE_LINE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g;
// The same, but keeping tabs and new lines.
const UNSAFE_TEXT = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;
const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

const text = (value: unknown) => (typeof value === 'string' ? value : '');

export const cleanLine = (value: unknown) => text(value).replace(UNSAFE_LINE, ' ').replace(/\s+/g, ' ').trim();
const cleanText = (value: unknown) => text(value).replace(/\r\n?|[\u2028\u2029]/g, '\n').replace(UNSAFE_TEXT, '').trim();

const LABELS: Record<ContactField, string> = { name: 'your full name', email: 'your email address', subject: 'a subject', message: 'a message' };

/** Returns the cleaned values, and a message for each field that cannot be accepted. */
export function validateContact(input: Partial<Record<ContactField, unknown>>): { values: ContactValues; errors: ContactErrors } {
  const values: ContactValues = {
    name: cleanLine(input.name),
    email: text(input.email).trim(),
    subject: cleanLine(input.subject),
    message: cleanText(input.message),
  };
  const errors: ContactErrors = {};
  for (const field of Object.keys(LIMITS) as ContactField[]) {
    if (!values[field]) errors[field] = `Enter ${LABELS[field]}.`;
    else if (values[field].length > LIMITS[field]) errors[field] = `Keep this under ${LIMITS[field]} characters.`;
  }
  if (!errors.email && !EMAIL.test(values.email)) errors.email = 'Enter a valid email address, like name@example.com.';
  return { values, errors };
}
