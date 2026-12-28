'use client';

import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { LIMITS, validateContact, type ContactErrors, type ContactField } from '@/lib/contact';
import { SITE } from '@/lib/site';
import { track } from '@/lib/track';
import CopyEmail from './CopyEmail';
import Turnstile from './Turnstile';

const EMAIL = SITE.email;
// `label` is what arrives in the email, so it stays readable there.
const TOPICS = [
  { symbol: 'Jb', label: 'Job opportunity', hint: 'A role on your team' },
  { symbol: 'Fr', label: 'Freelance project', hint: 'Something to build' },
  { symbol: 'Cb', label: 'Collaboration', hint: 'Work on it together' },
  { symbol: 'Hi', label: 'General question', hint: 'Or just say hello' },
];
const LINKS = [
  { symbol: 'Em', name: 'Email', value: EMAIL, href: `mailto:${EMAIL}` },
  { symbol: 'In', name: 'LinkedIn', value: 'in/krinakhunt', href: SITE.linkedin },
  { symbol: 'Gh', name: 'GitHub', value: 'krinakhunt12', href: SITE.github },
];
// Off under `next dev`, which has no Worker to verify the check or send the message.
const SITE_KEY = process.env.NODE_ENV === 'development' ? '' : process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
// Must stay on this site's own origin: the Worker sends no CORS headers.
const API = process.env.NEXT_PUBLIC_CONTACT_API_URL || '/api/contact';

type Errors = ContactErrors & { topic?: string };
type Reply = { ok?: boolean; error?: { message?: string; fields?: ContactErrors } };

const Problem = ({ id, text }: { id: string; text?: string }) =>
  text ? <span id={id} className="mt-1 block text-sm font-normal text-accent">⚠ {text}</span> : null;

const Contact = () => {
  const [sending, setSending] = useState(false);
  // A token works once, so the widget is redrawn after every attempt.
  const [attempt, setAttempt] = useState(0);
  const [name, setName] = useState('');
  const [topic, setTopic] = useState('');
  const [length, setLength] = useState(0);
  const [token, setToken] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const busy = useRef(false);

  const chosen = TOPICS.find(t => t.label === topic);
  const first = name.trim().split(/\s+/)[0];
  const waiting = Boolean(SITE_KEY) && !token;

  // What a screen reader needs to tie a field to its message.
  const invalid = (field: keyof Errors) => ({ 'aria-invalid': Boolean(errors[field]), 'aria-describedby': errors[field] ? `${field}-error` : undefined });

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // A ref, because a second click can arrive before the button has been redrawn as disabled.
    if (busy.current) return;
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form)) as Partial<Record<ContactField | 'topic' | 'botcheck', string>>;
    const found: Errors = { ...(!data.topic && { topic: 'Choose what it is about.' }), ...validateContact(data).errors };
    setErrors(found);
    const wrong = Object.keys(found)[0];
    if (wrong) {
      form.querySelector<HTMLElement>(`[name="${wrong}"]`)?.focus();
      return;
    }
    if (waiting) {
      toast('Finish the security check, then send again');
      return;
    }

    busy.current = true;
    setSending(true);
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, botcheck: Boolean(data.botcheck), token }),
        signal: AbortSignal.timeout(30_000),
      });
      const reply: Reply = await res.json().catch(() => ({}));
      if (!res.ok || !reply.ok) {
        if (reply.error?.fields) setErrors(reply.error.fields);
        toast.error(reply.error?.message ?? `Message not sent. Please email ${EMAIL}`);
        return;
      }
      toast.success('Message sent. Thank you, I will reply by email.');
      track('event', 'Message sent');
      form.reset();
    } catch {
      // No answer at all: the connection dropped or took too long.
      toast.error(`No reply from the server, so the message may not have been sent. Check your connection, or email ${EMAIL}`);
    } finally {
      busy.current = false;
      setToken('');
      setAttempt(n => n + 1);
      setSending(false);
    }
  };

  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_1.35fr] lg:items-start">
      <div>
        <p className="text-2xl md:text-3xl">Hiring, or have something to build?</p>
        <p className="mt-2 text-lg text-muted">Send a message, or reach me directly.</p>
        <ul className="mt-8 space-y-3">
          {LINKS.map(l => (
            <li key={l.symbol}>
              <a href={l.href} className="contact-element group" {...(l.href.startsWith('http') && { target: '_blank', rel: 'noopener noreferrer' })}>
                <b aria-hidden="true">{l.symbol}</b>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-muted">{l.name}</span>
                  <span className="block font-semibold break-all">{l.value}</span>
                </span>
                <span aria-hidden="true" className="text-xl text-muted transition-transform group-hover:translate-x-1 group-hover:-translate-y-1 group-hover:text-accent">↗</span>
              </a>
            </li>
          ))}
        </ul>
        <div className="mt-4"><CopyEmail email={EMAIL} /></div>
      </div>

      <form
        noValidate
        onSubmit={submit}
        // Editing a field clears its message.
        onChange={e => { const field = (e.target as unknown as HTMLInputElement).name as keyof Errors; if (errors[field]) setErrors(current => ({ ...current, [field]: undefined })); }}
        onReset={() => { setName(''); setTopic(''); setLength(0); setErrors({}); }}
        aria-busy={sending}
        className="panel overflow-hidden"
      >
        {/* The message as a reaction, filled in as the form is */}
        <p className="reaction" aria-hidden="true">
          <span data-on={Boolean(first)}>{first || 'You'}</span><i>+</i>
          <span data-on={Boolean(chosen)}>{chosen?.label ?? 'Your idea'}</span><i>→</i>
          <span data-on={Boolean(first && chosen && length)}>A reply from Krina</span>
        </p>

        <div className="space-y-5 p-6 md:p-8">
          {/* Honeypot: people never see it, and the Worker drops anything that ticks it */}
          <input type="checkbox" name="botcheck" className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" />

          <fieldset aria-describedby={errors.topic ? 'topic-error' : undefined}>
            <legend className="text-sm font-semibold">What is it about?</legend>
            <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {TOPICS.map(t => (
                <label key={t.symbol} className="topic">
                  <input type="radio" name="topic" value={t.label} required className="sr-only" checked={topic === t.label} onChange={() => setTopic(t.label)} />
                  <b aria-hidden="true">{t.symbol}</b>
                  <span className="text-sm font-semibold">{t.label}</span>
                  <small>{t.hint}</small>
                </label>
              ))}
            </div>
            <Problem id="topic-error" text={errors.topic} />
          </fieldset>

          <div className="grid items-start gap-4 sm:grid-cols-2">
            <label className="block text-sm font-semibold">Full name<input className="field mt-1 font-normal" name="name" autoComplete="name" maxLength={LIMITS.name} required value={name} onChange={e => setName(e.target.value)} {...invalid('name')} /><Problem id="name-error" text={errors.name} /></label>
            <label className="block text-sm font-semibold">Email address<input className="field mt-1 font-normal" type="email" name="email" autoComplete="email" maxLength={LIMITS.email} required {...invalid('email')} /><Problem id="email-error" text={errors.email} /></label>
          </div>

          <label className="block text-sm font-semibold">Subject<input className="field mt-1 font-normal" name="subject" maxLength={LIMITS.subject} required {...invalid('subject')} /><Problem id="subject-error" text={errors.subject} /></label>

          <label className="block text-sm font-semibold">
            <span className="flex justify-between">Message<span className="font-normal text-muted" aria-hidden="true">{length} / {LIMITS.message}</span></span>
            <textarea className="field mt-1 font-normal" name="message" rows={5} maxLength={LIMITS.message} required placeholder={chosen?.label === 'Job opportunity' ? 'The role, the company and how to reach you' : 'What do you have in mind?'} onChange={e => setLength(e.target.value.length)} {...invalid('message')} />
            <Problem id="message-error" text={errors.message} />
          </label>

          {SITE_KEY && <Turnstile key={attempt} siteKey={SITE_KEY} onToken={setToken} />}
          <button type="submit" disabled={sending || waiting} className="btn btn-primary w-full disabled:opacity-60">{sending ? 'Sending…' : 'Send message'}</button>
          <p className="text-center text-sm text-muted empty:hidden" role="status">{waiting && !sending ? 'The button unlocks when the security check is done.' : ''}</p>
        </div>
      </form>
    </div>
  );
};

export default Contact;
