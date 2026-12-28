'use client';

import dynamic from 'next/dynamic';
import Image from 'next/image';
import { useState, useSyncExternalStore } from 'react';

// WebGL code and a second copy of the portrait, so nothing is fetched until someone reaches for it.
const RippleDistortion = dynamic(() => import('./RippleDistortion'), { ssr: false });

let supported: boolean | undefined;
const hasWebGL = () => (supported ??= Boolean(document.createElement('canvas').getContext('webgl')));
const subscribe = () => () => {};

/** The portrait ripples under the pointer. The plain image stays underneath for search engines and older devices. */
export default function RipplePortrait() {
  const supports = useSyncExternalStore(subscribe, hasWebGL, () => false);
  const [wanted, setWanted] = useState(false);
  const start = () => setWanted(true);

  return (
    <div className="relative aspect-[2/3] h-full max-w-full overflow-hidden" onPointerEnter={start} onPointerDown={start}>
      <Image src="/girl.png" alt="Illustrated portrait of Krina Khunt" fill preload sizes="(max-width: 768px) 90vw, 400px" className="object-cover" />
      {supports && wanted && (
        <div className="ripple-layer" aria-hidden="true">
          <RippleDistortion src="/_next/image?url=%2Fgirl.png&w=828&q=90" brushSize={150} strength={0.08} swirl={1} rings={4} spread={5} fade={3} spacing={15}
            dispersion={0} glint={0} tintAmount={0} grayscale={false} trigger="both" clickStrength={1.5} quality="low" />
        </div>
      )}
    </div>
  );
}
