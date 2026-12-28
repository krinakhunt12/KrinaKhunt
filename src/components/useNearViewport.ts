import { useEffect, useState, type RefObject } from 'react';

/** Turns true, once, when the element is about to scroll into view. For things too heavy to load up front. */
export function useNearViewport(ref: RefObject<HTMLElement | null>, margin = '400px') {
  const [near, setNear] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setNear(true);
      observer.disconnect();
    }, { rootMargin: margin });
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, margin]);

  return near;
}
