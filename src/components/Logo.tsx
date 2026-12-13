// The site's mark: the face from the SxS Overlay app's bubble (also the browser and Home Screen icon).
// It sleeps while your timers run and opens its eyes when one is due: App sets html[data-awake], and
// CSS shows the matching picture, so every copy of the logo follows without passing anything down.
export function Logo({ size = 34, className = "brand-mark" }: { size?: number; className?: string }) {
  return (
    <span className={`logo ${className}`} style={{ width: size, height: size }}>
      <img className="logo-sleep" src="/icons/face-96.png" width={size} height={size} alt="" />
      <img className="logo-awake" src="/art/ui/face-awake.png" width={size} height={size} alt="" />
    </span>
  );
}
