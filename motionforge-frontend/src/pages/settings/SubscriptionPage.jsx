import { CheckCircle, XCircle } from 'lucide-react'
import Card from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import { SectionLabel } from '../../components/ui/Kit'

const FREE_FEATURES  = ['7 exercises', 'Real-time feedback', 'Basic analytics', 'Gamification', 'AI Chatbot (10 messages/day)']
const FREE_MISSING   = ['Advanced analytics', 'Unlimited chatbot', 'Priority support']
const PRO_FEATURES   = ['Everything in Free', 'All 10+ exercises', 'Advanced analytics', 'Unlimited AI chatbot', 'Session replay', 'Priority support', 'Export reports']

const SubscriptionPage = () => (
  <div className="page-enter">
    <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto pb-12">

      <div className="pt-8 pb-6 md:pt-10 text-center">
        <SectionLabel>Settings</SectionLabel>
        <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl mb-2">Subscription Plans</h1>
        <p className="text-mf-muted">Choose the plan that fits your needs</p>
        <div className="mt-3">
          <Badge variant="success">FREE PLAN · Currently Active</Badge>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-6 max-w-2xl mx-auto mb-8">
        {/* Free plan */}
        <Card className="border-mf-lime/40 flex flex-col">
          <div className="flex items-center justify-between mb-2">
            <h2 className="mf-display text-white text-4xl">Free</h2>
            <Badge variant="success">Current</Badge>
          </div>
          <p className="text-4xl font-bold text-white mb-1">$0</p>
          <p className="text-mf-muted text-sm mb-6">/ month</p>
          <div className="space-y-2.5 flex-1 mb-6">
            {FREE_FEATURES.map((f) => (
              <div key={f} className="flex items-center gap-2 text-sm">
                <CheckCircle size={15} className="text-mf-lime shrink-0" />
                <span className="text-white/80">{f}</span>
              </div>
            ))}
            {FREE_MISSING.map((f) => (
              <div key={f} className="flex items-center gap-2 text-sm">
                <XCircle size={15} className="text-mf-muted shrink-0" />
                <span className="text-mf-muted">{f}</span>
              </div>
            ))}
          </div>
          <Button disabled fullWidth variant="outline">Current Plan</Button>
        </Card>

        {/* Pro plan */}
        <div className="relative">
          <Card className="border-white/15 flex flex-col h-full">
            <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-white text-white text-xs font-bold px-4 py-1 rounded-full">
              COMING SOON
            </div>
            <div className="flex items-center justify-between mb-2">
              <h2 className="mf-display text-white text-4xl">Pro</h2>
              <Badge variant="info">Soon</Badge>
            </div>
            <p className="text-4xl font-bold text-white mb-1">$9.99</p>
            <p className="text-mf-muted text-sm mb-6">/ month</p>
            <div className="space-y-2.5 flex-1 mb-6">
              {PRO_FEATURES.map((f) => (
                <div key={f} className="flex items-center gap-2 text-sm">
                  <CheckCircle size={15} className="text-mf-lime shrink-0" />
                  <span className="text-white/80">{f}</span>
                </div>
              ))}
            </div>
            <Button disabled fullWidth className="bg-white hover:bg-white opacity-60">Coming Soon</Button>
          </Card>
        </div>
      </div>

      <p className="text-center text-sm text-mf-muted">
        Payment integration coming in a future update. MotionForge 3D is currently free to use.
      </p>
    </main>
  </div>
)

export default SubscriptionPage
