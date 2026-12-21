import { Link } from 'react-router-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowRight } from 'lucide-react'
import { Watermark, GlowEdge } from '../ui/Kit'
import LivePreviewCard from './LivePreviewCard'
import { EASE } from '../../theme/motion'

const LINES = ['Built for every', 'perfect rep']

const Hero = () => {
  const reduce = useReducedMotion()
  return (
    <section id="home" className="relative min-h-[640px] h-[100svh] max-h-[920px] rounded-b-[48px] overflow-hidden bg-black">
      {/* photo: slow zoom 1.08 → 1 */}
      <motion.img src="/landing/hero.webp" alt="Athlete gripping a barbell in a dark gym"
        className="absolute inset-0 w-full h-full object-cover object-[62%_center] sm:object-[70%_center] brightness-[1.35] contrast-[1.05]"
        fetchPriority="high" width="1920" height="1280"
        initial={reduce ? false : { scale: 1.08 }} animate={{ scale: 1 }} transition={{ duration: 2.6, ease: EASE }} />
      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-black via-black/55 to-transparent" />
      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-black/50" />

      <Watermark className="top-[14%] right-[-4%] text-[22vw] lg:text-[17vw]">Move Better</Watermark>

      <div className="relative h-full max-w-7xl mx-auto px-5 sm:px-8 flex flex-col justify-between pt-28 sm:pt-32 pb-14 sm:pb-16">
        <motion.p className="max-w-sm text-sm sm:text-base text-white/80 leading-relaxed"
          initial={reduce ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.3, ease: EASE }}>
          Your webcam becomes a coach. MotionForge checks every rep in 3D, keeps an eye on your joint
          health and, if you want, tracks what you eat. Your camera feed never leaves your browser.
        </motion.p>

        <div className="flex items-end justify-between gap-8">
          <div>
            <h1 className="mf-display text-white text-[3.4rem] sm:text-7xl lg:text-[7.5rem]">
              {LINES.map((line, i) => (
                <span key={line} className="block overflow-hidden pb-1">
                  <motion.span className="block" initial={reduce ? false : { y: '105%' }} animate={{ y: 0 }}
                    transition={{ duration: 0.9, delay: 0.15 + i * 0.12, ease: EASE }}>
                    {i === 1 ? <span className="text-mf-lime">{line}</span> : line}
                  </motion.span>
                </span>
              ))}
            </h1>
            <motion.div className="mt-8 flex flex-wrap items-center gap-3"
              initial={reduce ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.5, ease: EASE }}>
              <Link to="/register"
                className="group inline-flex h-14 items-center gap-4 pl-7 pr-2 rounded-full bg-mf-lime text-black font-display text-xl tracking-wide uppercase hover:bg-mf-lime-hover hover:shadow-glow-sm transition-all mf-focus">
                <span className="pt-[3px]">Get Started</span>
                <span className="w-10 h-10 rounded-full bg-black text-white flex items-center justify-center transition-transform duration-300 group-hover:-rotate-45">
                  <ArrowRight size={18} strokeWidth={2.5} />
                </span>
              </Link>
              <Link to="/login"
                className="inline-flex h-14 items-center px-8 rounded-full glass text-white font-display text-xl tracking-wide uppercase hover:border-mf-lime/40 transition-all mf-focus">
                <span className="pt-[3px]">Log In</span>
              </Link>
            </motion.div>
          </div>

          <motion.div className="hidden md:block shrink-0 mb-2"
            initial={reduce ? false : { opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, delay: 0.7, ease: EASE }}>
            <LivePreviewCard />
          </motion.div>
        </div>
      </div>
      <GlowEdge />
    </section>
  )
}

export default Hero
