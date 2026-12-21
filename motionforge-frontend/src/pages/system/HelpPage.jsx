import { useState } from 'react'
import { ChevronDown, ChevronUp, HelpCircle } from 'lucide-react'
import Card from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import Input from '../../components/ui/Input'
import { SectionLabel } from '../../components/ui/Kit'

const FAQS = [
  { q: 'How do I start a workout?', a: 'Go to the Dashboard and click "Start Workout". You will be taken to the Setup page where you can choose your exercise and configure your session, then click "Start Session" to activate the camera.' },
  { q: 'Why is my skeleton not appearing?', a: 'Ensure your full body is visible in the camera frame and you have adequate lighting (at least 50 lux). Position yourself 1.5–2.5 metres from the camera. Check that no other apps are using the camera.' },
  { q: 'How does rep counting work?', a: 'The system detects complete movement cycles using joint angle analysis. For squats, a rep is counted when your knee angle crosses below 100° and returns to standing. Partial reps that do not reach the bottom threshold are not counted.' },
  { q: 'What exercises are supported?', a: 'Five exercises are supported: Squat, Dumbbell Bicep Curl, Push-up, Dumbbell Side Bend and Dumbbell Shoulder Press. More are planned.' },
  { q: 'Is my camera data stored?', a: 'No. Your camera feed never leaves your browser. All AI processing (pose estimation, angle calculation, error detection) happens entirely client-side using MediaPipe. This is architecturally enforced — no video is ever transmitted to our servers.' },
  { q: 'How is accuracy score calculated?', a: 'Starting at 100%, deductions are made for each error detected: 10 points for medium severity, 15 points for high severity errors like back rounding or knee valgus. A shallow rep (not reaching full depth) deducts an additional 15 points.' },
  { q: 'What does the 3D skeleton panel show?', a: 'A rotatable three-dimensional view of your body built with Three.js, using the depth (z) coordinates from MediaPipe Pose. Joints turn red when errors are detected, green when alignment is correct.' },
  { q: 'How do I earn XP?', a: 'XP is awarded at session end. Base XP: 50. Rep XP: 5 XP per rep above 90% accuracy. Perfect set bonus: 20 XP per set with zero errors. Perfect session bonus: 100 XP if overall accuracy exceeds 90%.' },
  { q: 'Can I use it on mobile?', a: 'Yes, via a mobile browser. However, desktop is recommended for best performance. The minimum device requirement is 4GB RAM and Chrome 90+. Ensure your camera is working in your mobile browser.' },
  { q: 'How do I delete my account?', a: 'Go to Settings → Privacy → Delete Account. You will be asked to confirm before any data is deleted. This action is permanent and cannot be undone.' },
]

const FaqItem = ({ q, a }) => {
  const [open, setOpen] = useState(false)

  return (
    <div className="border-b border-white/10 last:border-0">
      <button
        className="w-full flex items-center justify-between py-4 text-left gap-4"
        onClick={() => setOpen((o) => !o)}
      >
        <p className="text-white text-sm font-medium">{q}</p>
        {open
          ? <ChevronUp size={16} className="text-mf-muted shrink-0" />
          : <ChevronDown size={16} className="text-mf-muted shrink-0" />}
      </button>
      {open && (
        <p className="text-mf-muted text-sm leading-relaxed pb-4">{a}</p>
      )}
    </div>
  )
}

const HelpPage = () => (
  <div className="page-enter">
    <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-3xl mx-auto pb-12">

      <div className="pt-8 pb-6 md:pt-10 text-center">
        <div className="w-12 h-12 bg-mf-lime/10 rounded-xl flex items-center justify-center mx-auto mb-3">
          <HelpCircle size={24} className="text-mf-lime" />
        </div>
        <SectionLabel>Support</SectionLabel>
        <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">Help & Support</h1>
        <p className="text-mf-muted mt-3">Answers to common questions</p>
      </div>

      <Card className="mb-8">
        <h2 className="mf-display text-white text-3xl mb-2">Frequently Asked Questions</h2>
        <div>
          {FAQS.map(({ q, a }) => (
            <FaqItem key={q} q={q} a={a} />
          ))}
        </div>
      </Card>

      {/* Contact */}
      <Card>
        <h2 className="mf-display text-white text-3xl mb-4">Still need help?</h2>
        <div className="space-y-4">
          <Input label="Name"    placeholder="Your name" />
          <Input label="Email"   type="email" placeholder="you@example.com" />
          <div>
            <label htmlFor="help-message" className="block text-sm font-medium text-white/80 mb-1.5">Message</label>
            <textarea
              id="help-message"
              rows={4}
              placeholder="Describe your issue or question..."
              className="w-full bg-white/[0.05] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-white placeholder:text-mf-muted focus:outline-none focus:border-mf-lime resize-none transition-colors"
            />
          </div>
          <Button>Send Message</Button>
        </div>
      </Card>
    </main>
  </div>
)

export default HelpPage
