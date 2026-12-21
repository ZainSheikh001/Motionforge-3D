import { useNavigate } from 'react-router-dom'
import Button from '../../components/ui/Button'

const ErrorPage = () => {
  const navigate = useNavigate()

  return (
    <div className="mf-root relative min-h-screen bg-mf-bg flex flex-col items-center justify-center px-4 text-center page-enter overflow-hidden">
      <div className="mf-blobs" aria-hidden="true"><span /></div>
      <span aria-hidden="true" className="mf-watermark absolute text-[40vw] leading-none">Lost</span>
      <div className="relative z-10">
        <p className="mf-display text-[9rem] sm:text-[12rem] text-mf-lime leading-[0.8]">404</p>
        <h1 className="mf-display text-white text-4xl sm:text-5xl mt-4 mb-3">Page Not Found</h1>
        <p className="text-mf-muted mb-8 max-w-sm mx-auto leading-relaxed">
          The page you are looking for does not exist or has been moved.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Button arrow onClick={() => navigate('/dashboard')}>Go to Dashboard</Button>
          <Button variant="secondary" onClick={() => navigate(-1)}>Go Back</Button>
        </div>
      </div>
    </div>
  )
}

export default ErrorPage
