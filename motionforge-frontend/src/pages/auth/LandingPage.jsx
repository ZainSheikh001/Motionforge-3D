import { MotionConfig } from 'framer-motion'
import LandingNav from '../../components/landing/LandingNav'
import Hero from '../../components/landing/Hero'
import { About, Modes, Usage, HowItWorks, Features, Faq, Footer } from '../../components/landing/Sections'

/** Public landing page (route "/" when logged out — AuthRoute sends logged-in users to the Dashboard). */
const LandingPage = () => (
  <MotionConfig reducedMotion="user">
    <div className="mf-root relative min-h-screen bg-mf-bg text-white font-sans overflow-x-clip">
      <div className="mf-blobs" aria-hidden="true"><span /></div>
      <LandingNav />
      <main className="relative z-10">
        <Hero />
        <About />
        <HowItWorks />
        <Modes />
        <Usage />
        <Features />
        <Faq />
      </main>
      <div className="relative z-10"><Footer /></div>
    </div>
  </MotionConfig>
)

export default LandingPage
