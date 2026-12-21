const LoadingSpinner = ({ message = 'Loading...', fullScreen = false }) => {
  return (
    <div
      className={[
        'flex flex-col items-center justify-center gap-4',
        fullScreen ? 'min-h-screen bg-mf-bg' : 'py-12',
      ].join(' ')}
    >
      <div className="w-10 h-10 border-4 border-white/10 border-t-brand rounded-full animate-spin" />
      {message && <p className="text-mf-muted text-sm">{message}</p>}
    </div>
  )
}

export default LoadingSpinner
