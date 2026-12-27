import { Image, Text, type ImageProps } from '@mantine/core';
import { useEffect, useState, type ImgHTMLAttributes } from 'react';

export function SafeImage({ src, alt, fallback, ...props }: ImageProps & Pick<ImgHTMLAttributes<HTMLImageElement>, 'loading' | 'decoding'> & { alt: string; fallback?: string }) {
  const [failures, setFailures] = useState(0);
  useEffect(() => { setFailures(0); }, [src, fallback]);
  const current = failures ? fallback : src;
  if (!current || failures > 1 || (failures && fallback === src)) return <Text c="dimmed" ta="center" role="img" aria-label={alt || 'תמונה לא זמינה'}>התמונה אינה זמינה כרגע</Text>;
  return <Image {...props} src={current} alt={alt} onError={() => setFailures(tries => tries + 1)} />;
}
