"use client";

import { useState } from "react";
import { Send } from "lucide-react";
import { CONTACT_EMAIL } from "./SiteChrome";

// Opens the visitor's mail app with the message filled in. The old form had no
// action, so Submit only reloaded the page. Replace with a form backend
// (e.g. an API route that sends email) when one is available.
export default function ContactForm() {
  const [name, setName] = useState("");
  const [org, setOrg] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const subject = `Enquiry from ${name}${org ? ` (${org})` : ""}`;
    const body = `${message}\n\n— ${name}${org ? `, ${org}` : ""}\n${email}`;
    window.location.href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  const field = "w-full rounded-xl px-4 py-3 text-sm ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-primary outline-none transition";

  return (
    <form onSubmit={submit} className="glass rounded-2xl p-6 md:p-8 space-y-4">
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="c-name" className="block text-xs text-slate-500 mb-1.5">Name</label>
          <input id="c-name" required value={name} onChange={e => setName(e.target.value)} className={field} autoComplete="name" />
        </div>
        <div>
          <label htmlFor="c-org" className="block text-xs text-slate-500 mb-1.5">Organisation / DISCOM</label>
          <input id="c-org" value={org} onChange={e => setOrg(e.target.value)} className={field} autoComplete="organization" />
        </div>
      </div>
      <div>
        <label htmlFor="c-email" className="block text-xs text-slate-500 mb-1.5">Email</label>
        <input id="c-email" type="email" required value={email} onChange={e => setEmail(e.target.value)} className={field} autoComplete="email" />
      </div>
      <div>
        <label htmlFor="c-msg" className="block text-xs text-slate-500 mb-1.5">What would you like to discuss?</label>
        <textarea id="c-msg" required rows={4} value={message} onChange={e => setMessage(e.target.value)} className={`${field} resize-y`} placeholder="Feeder size, number of transformers, pilot timeline…" />
      </div>
      <button type="submit" className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-primary text-white text-sm font-semibold hover:brightness-110 transition glow-primary cursor-pointer">
        Send enquiry <Send size={15} aria-hidden="true" />
      </button>
    </form>
  );
}
