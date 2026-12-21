import Card from '../../components/ui/Card'
import { SectionLabel } from '../../components/ui/Kit'

const TEAM = [
  {
    name: 'Syed Hamza',
    id: 'SP23-BDS-050',
    role: 'AR Feedback System, Analytics, Privacy & Security',
    initials: 'SH',
    color: 'bg-mf-lime/10 text-mf-lime',
  },
  {
    name: 'Abdullah Sheikh',
    id: 'SP23-BDS-003',
    role: 'User Management, 3D Pose Estimation, Gamification System',
    initials: 'AS',
    color: 'bg-white/[0.06] text-mf-lime',
  },
  {
    name: 'Muhammad Zain Ul Haq',
    id: 'SP23-BDS-037',
    role: 'Mode Selection, Exercise Recognition, Form Correction, Deployment',
    initials: 'MZ',
    color: 'bg-mf-lime/10 text-mf-lime',
  },
]

const TECH = [
  'React 18', 'MediaPipe', 'Three.js', 'FastAPI',
  'PostgreSQL', 'Supabase', 'TailwindCSS', 'Python', 'Vite', 'PWA',
]

const AboutPage = () => (
  <div className="page-enter">
    <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-3xl mx-auto pb-12">

      <div className="pt-8 pb-6 md:pt-10 text-center">
        <div className="w-16 h-16 bg-mf-lime/10 rounded-2xl flex items-center justify-center mx-auto mb-3">
          <span className="text-2xl font-bold text-mf-lime">M</span>
        </div>
        <SectionLabel>Project</SectionLabel>
        <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">MotionForge 3D</h1>
        <p className="text-mf-muted mt-3">Version 1.0 — 2025</p>
      </div>

      {/* Description */}
      <Card className="mb-6">
        <h2 className="mf-display text-white text-3xl mb-3">About the Project</h2>
        <p className="text-white/80 text-sm leading-relaxed">
          MotionForge 3D is an AI-powered web application developed as a Final Year Project at COMSATS University Islamabad.
          It uses real-time 3D pose estimation and augmented reality to correct exercise form during workouts, using only a webcam
          and a browser. All AI processing runs entirely in the browser — your camera feed never leaves your device.
        </p>
      </Card>

      {/* Team */}
      <Card className="mb-6">
        <h2 className="mf-display text-white text-3xl mb-4">Development Team</h2>
        <div className="space-y-4">
          {TEAM.map(({ name, id, role, initials, color }) => (
            <div key={id} className="flex items-start gap-4">
              <div className={['w-11 h-11 rounded-xl flex items-center justify-center text-sm font-bold shrink-0', color].join(' ')}>
                {initials}
              </div>
              <div>
                <p className="text-white font-semibold">{name}</p>
                <p className="text-mf-muted text-xs mb-1">{id}</p>
                <p className="text-mf-muted text-sm">{role}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-6 pt-4 border-t border-white/10">
          <p className="text-xs text-mf-muted uppercase tracking-wider mb-2">Supervisor</p>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-white/[0.08] rounded-lg flex items-center justify-center text-xs font-bold text-white">NS</div>
            <div>
              <p className="text-white font-medium">Mam Nusrat Shaheen</p>
              <p className="text-mf-muted text-xs">COMSATS University Islamabad</p>
            </div>
          </div>
        </div>
      </Card>

      {/* Tech stack */}
      <Card className="mb-6">
        <h2 className="mf-display text-white text-3xl mb-4">Built With</h2>
        <div className="flex flex-wrap gap-2">
          {TECH.map((t) => (
            <span key={t} className="bg-white/[0.05] border border-white/10 text-white/80 text-xs px-3 py-1.5 rounded-full">
              {t}
            </span>
          ))}
        </div>
      </Card>

      <p className="text-center text-xs text-mf-muted">
        Bachelor of Science in Computer Science · 2023–2027<br />
        COMSATS University Islamabad
      </p>
    </main>
  </div>
)

export default AboutPage
