export function Avatar({ src, name, className = "" }: { src: string | null; name: string; className?: string }) {
  if (src) return <img src={src} alt="" className={`avatar ${className}`} width={40} height={40} />;
  return (
    <span className={`avatar ${className}`} aria-hidden="true">
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}
