import { Link } from 'react-router-dom'
import {
  ArrowRight, Dumbbell, Zap, Camera, Activity, LineChart, ScanEye, Repeat2, ShieldCheck, Lock, BarChart3, Trophy,
  HeartPulse, UtensilsCrossed, MessageCircle, Check,
} from 'lucide-react'
import { SectionLabel, SectionTitle, Watermark, CountUp, Reveal, Accordion, GlowEdge } from '../ui/Kit'
import Logo from '../brand/Logo'

const Container = ({ children, className = '' }) => (
  <div className={['relative max-w-7xl mx-auto px-5 sm:px-8', className].join(' ')}>{children}</div>
)

const ArrowLink = ({ href, to, children, variant = 'primary' }) => {
  const cls = variant === 'primary'
    ? 'bg-mf-lime text-black hover:bg-mf-lime-hover hover:shadow-glow-sm'
    : 'glass text-white hover:border-mf-lime/40'
  const inner = (
    <>
      <span className="pt-[2px]">{children}</span>
      <span className={['w-8 h-8 rounded-full flex items-center justify-center transition-transform duration-300 group-hover:-rotate-45',
        variant === 'primary' ? 'bg-black text-white' : 'bg-mf-lime text-black'].join(' ')}>
        <ArrowRight size={15} strokeWidth={2.5} />
      </span>
    </>
  )
  const className = ['group inline-flex h-12 items-center gap-4 pl-6 pr-2 rounded-full font-display text-lg tracking-wide uppercase transition-all mf-focus', cls].join(' ')
  return to ? <Link to={to} className={className}>{inner}</Link> : <a href={href} className={className}>{inner}</a>
}

// ── About ─────────────────────────────────────────────────────────────────────────────────
export const About = () => (
  <section id="about" className="relative py-24 sm:py-32 overflow-hidden">
    <Watermark className="top-10 left-[-3%] text-[26vw] lg:text-[20vw]" drift={40}>Form</Watermark>
    <Container>
      <div className="grid lg:grid-cols-[1fr_2.6fr] gap-10 lg:gap-16">
        <Reveal><SectionLabel>About</SectionLabel></Reveal>
        <Reveal delay={0.05}><SectionTitle>Where consistency<br />creates change</SectionTitle></Reveal>
      </div>

      <div className="mt-14 grid lg:grid-cols-[1fr_2.6fr] gap-10 lg:gap-16 items-end">
        <Reveal className="order-2 lg:order-1">
          <p className="mf-display text-white text-8xl leading-none"><CountUp to={5} /></p>
          <p className="mt-3 text-sm font-semibold uppercase tracking-wider text-white">Exercises · Real-time AI feedback</p>
          <p className="mt-2 text-sm text-mf-muted">Squat · Bicep curl · Push-up · Side bend · Shoulder press, plus posture analysis.</p>
        </Reveal>

        <div className="order-1 lg:order-2 grid sm:grid-cols-[1fr_1fr_1.1fr] gap-4 items-end">
          {[['/landing/about-pullup.webp', 'Athlete doing a pull-up in a gym, seen from behind', 'aspect-[3/4]'],
            ['/landing/about-barbell.webp', 'Close-up of a hand gripping a loaded barbell', 'aspect-[3/4]']].map(([src, alt, ratio], i) => (
            <Reveal key={src} delay={0.08 * i} className={['relative rounded-3xl overflow-hidden border border-white/10 group', ratio].join(' ')}>
              <img src={src} alt={alt} loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 ease-mf group-hover:scale-105" />
              <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
            </Reveal>
          ))}
          <Reveal delay={0.16} className="sm:pl-4">
            <p className="text-mf-muted leading-relaxed">
              MotionForge checks every frame, not just the top and bottom of a rep. A rep counts only when
              it reaches full range with stable form, and when it doesn&apos;t, you see exactly why.
            </p>
            <div className="mt-8"><ArrowLink href="#how">How it works</ArrowLink></div>
          </Reveal>
        </div>
      </div>
    </Container>
  </section>
)

// ── Modes ─────────────────────────────────────────────────────────────────────────────────
const MODES = [
  {
    key: 'gym', name: 'Gym', icon: Dumbbell, badge: 'Strength · Control', tone: 'lime',
    text: 'Controlled dumbbell and bodyweight work with more sets and longer rest between them.',
    points: ['Squat · bicep curl · shoulder press · side bend · push-up', 'Upper / lower & core plan days', 'Rest 90–120 s between sets'],
  },
  {
    key: 'athlete', name: 'Athlete', icon: Zap, badge: 'Speed · Conditioning', tone: 'athlete',
    text: 'Bodyweight conditioning with more reps, short rest and performance stats after every set.',
    points: ['Max reps in 60 seconds challenge', 'Reps per minute, consistency and fatigue check', 'Rest 20–45 s between sets'],
  },
]

export const Modes = () => (
  <section id="modes" className="relative py-24 sm:py-32 overflow-hidden scroll-mt-16">
    <Watermark className="top-16 right-[-6%] text-[24vw] lg:text-[18vw]" drift={50}>Strength</Watermark>
    <Container>
      <Reveal className="text-center max-w-3xl mx-auto">
        <SectionLabel>Training modes</SectionLabel>
        <SectionTitle className="mt-4">Training modes for every level</SectionTitle>
      </Reveal>
      <div className="mt-14 grid md:grid-cols-2 gap-5">
        {MODES.map((m, i) => (
          <Reveal key={m.key} delay={i * 0.1} className={[m.tone === 'lime' ? 'glass-lime' : 'glass', 'glass-hover rounded-3xl p-7 sm:p-10'].join(' ')}>
            <div className="flex items-start justify-between gap-4">
              <span className={['w-14 h-14 rounded-2xl flex items-center justify-center', m.tone === 'lime' ? 'bg-mf-lime text-black' : 'bg-mf-athlete text-black'].join(' ')}>
                <m.icon size={24} />
              </span>
              <span className={['text-xs font-semibold uppercase tracking-wider px-3 py-1.5 rounded-full border',
                m.tone === 'lime' ? 'text-mf-lime border-mf-lime/30 bg-mf-lime/10' : 'text-mf-athlete border-mf-athlete/35 bg-mf-athlete/10'].join(' ')}>{m.badge}</span>
            </div>
            <h3 className="mt-8 mf-display text-white text-6xl">{m.name}</h3>
            <p className="mt-3 text-mf-muted leading-relaxed max-w-md">{m.text}</p>
            <ul className="mt-6 space-y-3">
              {m.points.map((p) => (
                <li key={p} className="flex items-start gap-3 text-sm text-white/90">
                  <span className={['mt-1.5 w-1.5 h-1.5 rounded-full shrink-0', m.tone === 'lime' ? 'bg-mf-lime' : 'bg-mf-athlete'].join(' ')} />{p}
                </li>
              ))}
            </ul>
          </Reveal>
        ))}
      </div>
    </Container>
  </section>
)

// ── Two ways to use it (onboarding step 4: Workout only / Workout + Nutrition; switchable in Profile) ─────────────
const USAGE = [
  { key: 'workout', name: 'Workout only', icon: Dumbbell, tone: 'glass',
    points: ['AI form coaching on every rep', 'Your weekly plan', 'Joint Health', 'XP, badges and challenges'] },
  { key: 'nutrition', name: 'Workout + Nutrition', icon: UtensilsCrossed, tone: 'glass-lime',
    points: ['Everything in Workout only', 'Meal log by photo or text', 'Daily calorie and protein targets',
      'A meal plan for your cuisine and diet', 'Journey: weight and calories over time', 'A weekly Coach review you approve'] },
]

export const Usage = () => (
  <section id="usage" className="relative py-24 sm:py-32 scroll-mt-16">
    <Container>
      <Reveal className="text-center max-w-3xl mx-auto">
        <SectionLabel>Your choice</SectionLabel>
        <SectionTitle className="mt-4">Two ways to use MotionForge</SectionTitle>
        <p className="mt-5 text-mf-muted leading-relaxed">Pick one when you sign up. You can switch at any time in Profile.</p>
      </Reveal>
      <div className="mt-14 grid md:grid-cols-2 gap-5">
        {USAGE.map((u, i) => (
          <Reveal key={u.key} delay={i * 0.1} className={[u.tone, 'glass-hover rounded-3xl p-7 sm:p-10'].join(' ')}>
            <span className="w-14 h-14 rounded-2xl bg-mf-lime text-black flex items-center justify-center"><u.icon size={24} /></span>
            <h3 className="mt-8 mf-display text-white text-5xl">{u.name}</h3>
            <ul className="mt-6 space-y-3">
              {u.points.map((p) => (
                <li key={p} className="flex items-start gap-3 text-sm text-white/90">
                  <Check size={16} className="mt-0.5 text-mf-lime shrink-0" />{p}
                </li>
              ))}
            </ul>
          </Reveal>
        ))}
      </div>
    </Container>
  </section>
)

// ── How it works ──────────────────────────────────────────────────────────────────────────
const STEPS = [
  { icon: Camera, title: 'Set up your camera', text: 'Open MotionForge on a laptop or desktop, stand 1.5 to 2.5 metres away and keep your whole body in frame.' },
  { icon: Activity, title: 'Train with live feedback', text: 'Joints turn green, amber or red as you move, and a short cue tells you what to fix in the moment.' },
  { icon: LineChart, title: 'Review and progress', text: 'Every set ends with a summary. Track accuracy over time, follow your weekly plan, watch your joint health and earn XP and badges.' },
]

export const HowItWorks = () => (
  <section id="how" className="relative py-24 sm:py-32 scroll-mt-16">
    <Container>
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <Reveal>
          <SectionLabel>How it works</SectionLabel>
          <SectionTitle className="mt-4">Three steps to<br />better form</SectionTitle>
        </Reveal>
        <Reveal delay={0.05}><p className="text-mf-muted max-w-sm leading-relaxed">No wearables and no extra hardware. A webcam and a modern browser are all you need.</p></Reveal>
      </div>
      <div className="mt-14 grid md:grid-cols-3 gap-5">
        {STEPS.map((s, i) => (
          <Reveal key={s.title} delay={i * 0.1} className="glass glass-hover rounded-3xl p-7 sm:p-8">
            <div className="flex items-center justify-between">
              <span className="mf-display text-mf-lime text-6xl">{String(i + 1).padStart(2, '0')}</span>
              <span className="w-11 h-11 rounded-full bg-white/[0.06] border border-white/10 text-white flex items-center justify-center"><s.icon size={18} /></span>
            </div>
            <h3 className="mt-10 mf-display text-white text-3xl">{s.title}</h3>
            <p className="mt-3 text-sm text-mf-muted leading-relaxed">{s.text}</p>
          </Reveal>
        ))}
      </div>
    </Container>
  </section>
)

// ── Features ──────────────────────────────────────────────────────────────────────────────
const FEATURES = [
  { icon: ScanEye, title: 'Real-time 3D pose', text: '33 body landmarks with depth on every frame, so joint angles are measured in 3D.' },
  { icon: Repeat2, title: 'Honest rep counting', text: 'Only full-range, stable reps count. Rejected reps are shown with the reason, with a rep-speed target (2–4 s) and a guided warm-up.' },
  { icon: ShieldCheck, title: 'Wrong-exercise detection', text: 'Switch to a different movement mid-set and MotionForge notices and pauses the count.' },
  { icon: Lock, title: 'Private by design', text: 'Pose estimation runs in your browser. Only scores and rep counts are saved, never video.' },
  { icon: BarChart3, title: 'Analytics & history', text: 'Accuracy, valid reps, common errors and joint-angle progress by day, week and month.' },
  { icon: Trophy, title: 'XP, levels & badges', text: 'Earn XP for valid reps and clean sets, unlock badges and take on weekly challenges.' },
  { icon: HeartPulse, title: 'Joint Health', text: 'Form risk for your knee, back and shoulder from your saved workouts, plus quick pain check-ins. On a risky day, today’s sets get lighter or a safer exercise is suggested.' },
  { icon: UtensilsCrossed, title: 'Nutrition & Journey', text: 'Log a meal with a photo or text. See calories against your daily target, and your weight trend over time.' },
  { icon: MessageCircle, title: 'AI Chatbot', text: 'Ask about your form, progress or plan. It answers from your own workout data.' },
]

export const Features = () => (
  <section id="features" className="relative py-24 sm:py-32 overflow-hidden scroll-mt-16">
    <Watermark className="bottom-6 left-[-4%] text-[24vw] lg:text-[18vw]" drift={45}>Move</Watermark>
    <Container>
      <Reveal className="text-center max-w-3xl mx-auto">
        <SectionLabel>Features</SectionLabel>
        <SectionTitle className="mt-4">Everything you need<br />to train right</SectionTitle>
      </Reveal>
      <div className="mt-14 grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {FEATURES.map((f, i) => (
          <Reveal key={f.title} delay={(i % 3) * 0.08} className="glass glass-hover rounded-3xl p-7">
            <span className="w-12 h-12 rounded-2xl bg-mf-lime/10 border border-mf-lime/25 text-mf-lime flex items-center justify-center"><f.icon size={20} /></span>
            <h3 className="mt-6 mf-display text-white text-3xl">{f.title}</h3>
            <p className="mt-2 text-sm text-mf-muted leading-relaxed">{f.text}</p>
          </Reveal>
        ))}
      </div>
    </Container>
  </section>
)

// ── FAQ ───────────────────────────────────────────────────────────────────────────────────
const FAQ = [
  { q: 'Is my camera video uploaded anywhere?', a: 'No. Pose estimation runs entirely in your browser. The video never leaves your device; only scores, errors, rep counts and, if you use them, your meals and check-ins are saved to your account.' },
  { q: 'Do I have to track food?', a: 'No. Choose Workout only, or Workout + Nutrition when you sign up. You can change it later in Profile.' },
  { q: 'What is Joint Health?', a: 'It shows your form risk for the knee, back and shoulder, from the faults in your saved workouts, plus how they feel in quick 0–10 pain check-ins. When the risk is high, today’s workout gets lighter or a safer exercise is suggested. It is guidance, not medical advice.' },
  { q: 'Which exercises are supported?', a: 'Squat, dumbbell bicep curl, push-up, dumbbell side bend and dumbbell shoulder press, each with its own form checks, plus a posture analysis mode.' },
  { q: 'What equipment do I need?', a: 'A laptop or desktop with a webcam and a modern browser such as Chrome. Squats and push-ups need no equipment; curls, shoulder presses and side bends use a dumbbell.' },
  { q: 'How are reps counted?', a: 'Each rep must start from a steady position, reach full range and come back with stable form. Reps that fall short are not counted, and the summary shows why.' },
  { q: 'Where should I place the camera?', a: 'About 1.5 to 2.5 metres away with your whole body in frame. Side-on or at 45° works best for most exercises; face the camera for side bends, and face it or stand at 45° for shoulder presses.' },
  { q: 'Does it work without internet?', a: 'A workout keeps running if your connection drops, and the session syncs when you are back online. Logging in and saving need an internet connection.' },
]

export const Faq = () => (
  <section id="faq" className="relative py-24 sm:py-32 scroll-mt-16">
    <Container className="grid lg:grid-cols-[1fr_1.6fr] gap-10 lg:gap-16">
      <Reveal>
        <SectionLabel>FAQ</SectionLabel>
        <SectionTitle className="mt-4">Questions,<br />answered</SectionTitle>
        <p className="mt-6 text-mf-muted max-w-sm leading-relaxed">Still unsure? Visit the help page or start a free account and try a set.</p>
        <div className="mt-8"><ArrowLink to="/support" variant="secondary">Help center</ArrowLink></div>
      </Reveal>
      <Reveal delay={0.05}><Accordion items={FAQ} /></Reveal>
    </Container>
  </section>
)

// ── Footer ────────────────────────────────────────────────────────────────────────────────
const COLUMNS = [
  ['Explore', [['How it Works', '#how'], ['Training Modes', '#modes'], ['Features', '#features'], ['FAQ', '#faq']]],
  ['Account', [['Get Started', '/register'], ['Log In', '/login'], ['Reset Password', '/forgot-password']]],
  ['Project', [['About', '/about'], ['Help Center', '/support']]],
]

export const Footer = () => (
  <footer className="relative mt-8 rounded-t-[48px] bg-mf-surface overflow-hidden">
    <GlowEdge position="top" />
    <Container className="pt-16 sm:pt-20">
      <div className="flex flex-col lg:flex-row justify-between gap-12">
        <div className="max-w-xs">
          <Logo />
          <p className="mt-5 text-sm text-mf-muted leading-relaxed">Real-time AI form correction, joint health and nutrition tracking, using only a webcam and a browser.</p>
          <div className="mt-7"><ArrowLink to="/register">Start training</ArrowLink></div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-10 sm:gap-16">
          {COLUMNS.map(([title, links]) => (
            <div key={title}>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mf-muted">{title}</p>
              <ul className="mt-5 space-y-3">
                {links.map(([label, href]) => (
                  <li key={label}>
                    {href.startsWith('#')
                      ? <a href={href} className="mf-display text-xl text-white hover:text-mf-lime transition-colors mf-focus rounded">{label}</a>
                      : <Link to={href} className="mf-display text-xl text-white hover:text-mf-lime transition-colors mf-focus rounded">{label}</Link>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-16 pt-6 border-t border-white/[0.08] flex flex-col sm:flex-row justify-between gap-2 text-xs text-mf-muted">
        <span>© {new Date().getFullYear()} MotionForge 3D · Final Year Project, COMSATS University Islamabad</span>
        <span>No video ever leaves your browser.</span>
      </div>
    </Container>
    <p aria-hidden="true" className="mf-display text-white text-center text-[19vw] leading-[0.8] mt-8 -mb-[2.5vw] select-none tracking-tight">MotionForge</p>
  </footer>
)
