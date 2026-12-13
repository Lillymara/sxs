// The site's mark: the sleepy face from the SxS Overlay app's bubble (also the browser and Home Screen icon).
export function Logo({ size = 34, className = "brand-mark" }: { size?: number; className?: string }) {
  return <img className={`logo ${className}`} src="/icons/face-96.png" width={size} height={size} alt="" />;
}
