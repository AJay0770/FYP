import { useState } from 'react'
import { Icon } from '../../components/ui'
import { Link } from '../../router'
import SiteLayout, { PageHero } from './SiteLayout'
import { CONTACT_EMAIL } from './siteContent'

const TOPICS = ['Book a demo', 'Pricing and plans', 'Technical question', 'Something else']
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * There is no contact endpoint on the API, so the form composes an email in
 * the visitor's own mail app (mailto:) rather than pretending to submit. The
 * page says so plainly; nothing is sent until the visitor presses Send there.
 */
export default function ContactPage() {
  const [form, setForm] = useState({ name: '', email: '', company: '', topic: TOPICS[0], message: '' })
  const [errors, setErrors] = useState({})
  const [opened, setOpened] = useState(false)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const submit = (e) => {
    e.preventDefault()
    const next = {}
    if (!form.name.trim()) next.name = 'Please tell us your name.'
    if (!EMAIL_PATTERN.test(form.email.trim())) next.email = 'Enter a valid email address.'
    if (form.message.trim().length < 10) next.message = 'A few more words, please (at least 10 characters).'
    setErrors(next)
    if (Object.keys(next).length) return
    const body = [form.message.trim(), '', `Name: ${form.name.trim()}`, `Email: ${form.email.trim()}`, form.company.trim() && `Company: ${form.company.trim()}`].filter(Boolean).join('\n')
    window.location.href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(`[BuildSite 360] ${form.topic}`)}&body=${encodeURIComponent(body)}`
    setOpened(true)
  }

  const field = (key, label, props = {}) => (
    <div className={`contact-field${errors[key] ? ' has-error' : ''}`}>
      <label htmlFor={`c-${key}`}>{label}{props.required && <span aria-hidden="true"> *</span>}</label>
      {props.as === 'textarea'
        ? <textarea id={`c-${key}`} rows={6} value={form[key]} onChange={set(key)} aria-invalid={!!errors[key]} aria-describedby={errors[key] ? `c-${key}-err` : undefined} placeholder={props.placeholder} />
        : <input id={`c-${key}`} type={props.type || 'text'} value={form[key]} onChange={set(key)} aria-invalid={!!errors[key]} aria-describedby={errors[key] ? `c-${key}-err` : undefined} autoComplete={props.autoComplete} placeholder={props.placeholder} />}
      {errors[key] && <p id={`c-${key}-err`} className="contact-field__error"><Icon name="circle-alert" size={14} />{errors[key]}</p>}
    </div>
  )

  return (
    <SiteLayout>
      <PageHero
        eyebrow="Contact"
        title="Let's talk about your sites"
        text="Want a walkthrough, have a question about the AI, or want to try it on a real project? Send us a note."
        image="/media/site-4.jpg"
        crumbs={[{ label: 'Contact' }]}
      />

      <section className="site-section">
        <div className="site-container contact-grid">
          <form className="contact-form reveal reveal--left" onSubmit={submit} noValidate>
            <h2>Send us a message</h2>
            <div className="contact-row">
              {field('name', 'Your name', { required: true, autoComplete: 'name' })}
              {field('email', 'Email', { required: true, type: 'email', autoComplete: 'email' })}
            </div>
            <div className="contact-row">
              {field('company', 'Company (optional)', { autoComplete: 'organization' })}
              <div className="contact-field">
                <label htmlFor="c-topic">Topic</label>
                <select id="c-topic" value={form.topic} onChange={set('topic')}>{TOPICS.map((t) => <option key={t}>{t}</option>)}</select>
              </div>
            </div>
            {field('message', 'Message', { required: true, as: 'textarea', placeholder: 'Tell us about your company and sites…' })}
            <button type="submit" className="site-btn site-btn--gold site-btn--lg"><Icon name="send" size={17} />Open in my email app</button>
            <p className="contact-form__note">
              {opened
                ? <><Icon name="circle-check" size={15} />Your email app should now be open with the message ready. Press Send there to reach us.</>
                : <>This opens your own email app with the message filled in. Nothing is sent until you press Send there.</>}
            </p>
          </form>

          <aside className="contact-side">
            <a className="contact-card reveal" href={`mailto:${CONTACT_EMAIL}`}>
              <span className="site-fcard__icon" aria-hidden="true"><Icon name="mail" size={20} /></span>
              <span><strong>Email</strong>{CONTACT_EMAIL}</span>
            </a>
            <div className="contact-card reveal" style={{ '--d': '80ms' }}>
              <span className="site-fcard__icon" aria-hidden="true"><Icon name="map-pin" size={20} /></span>
              <span><strong>Where we are</strong>Department of Computer Science, Air University, E-9, Islamabad</span>
            </div>
            <div className="contact-card reveal" style={{ '--d': '160ms' }}>
              <span className="site-fcard__icon" aria-hidden="true"><Icon name="clock" size={20} /></span>
              <span><strong>Response time</strong>Usually within two working days</span>
            </div>
            <div className="contact-help reveal" style={{ '--d': '240ms' }}>
              <h3>Looking for something quicker?</h3>
              <Link to="/features" className="site-link-arrow">Browse all features <Icon name="arrow-right" size={15} /></Link>
              <Link to="/pricing" className="site-link-arrow">See plans and pricing <Icon name="arrow-right" size={15} /></Link>
              <Link to="/register" className="site-link-arrow">Create a free account <Icon name="arrow-right" size={15} /></Link>
            </div>
          </aside>
        </div>
      </section>
    </SiteLayout>
  )
}
