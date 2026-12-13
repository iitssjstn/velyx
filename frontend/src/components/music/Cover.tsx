import { useEffect, useState } from 'react';
import { Disc3 } from 'lucide-react';

/** A square album cover; a disc when there is no picture or it did not load. */
export function Cover({ src, title, className = '' }: { src: string | null | undefined; title: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return (
    <div className={`relative aspect-square overflow-hidden rounded-lg bg-raised ${className}`}>
      {src && !failed ? (
        <img src={src} alt={title} loading="lazy" decoding="async" onError={() => setFailed(true)} className="size-full object-cover" />
      ) : (
        <div className="grid size-full place-items-center text-faint" role="img" aria-label={title}>
          <Disc3 className="size-1/3" strokeWidth={1.4} />
        </div>
      )}
    </div>
  );
}
