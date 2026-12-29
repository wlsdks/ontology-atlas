import { useLocale } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import styles from './app-picture.module.css';
import { pictureFile, pictureSize, type PictureName } from './pictures';

/** The width under which a phone's own cut stands in for the wide picture; `app-picture.module.css` folds at the same one. */
const PHONE = '(width < 48rem)';

interface AppPictureProps {
  /** The picture on a wide window; without one it shows on a phone only. */
  wide?: PictureName;
  /** A phone's own cut, for a picture whose words would be too small there. */
  phone?: PictureName;
  alt: string;
  /** Without the frame, for a cut that brings its own shape. */
  bare?: boolean;
  /** The first screen's picture: fetched at once, before the others. */
  first?: boolean;
  className?: string;
}

/** One picture of the app, at its own size and with its place kept while it comes. */
export function AppPicture({ wide, phone, alt, bare = false, first = false, className }: AppPictureProps) {
  const locale = useLocale();
  const shown = wide ?? phone;
  if (!shown) return null;
  return (
    <picture className={cn(styles.picture, bare || styles.piece, wide || styles.phoneOnly, className)}>
      {wide && phone ? <source media={PHONE} srcSet={pictureFile(phone, locale)} {...pictureSize(phone)} /> : null}
      <img src={pictureFile(shown, locale)} {...pictureSize(shown)} alt={alt} {...(first ? { fetchPriority: 'high' } : { loading: 'lazy', decoding: 'async' })} />
    </picture>
  );
}
