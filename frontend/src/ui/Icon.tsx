import { iconPaths, strokeFor, type IconName, type IconSize } from './icons';

interface IconProps {
  name: IconName;
  /** 16 no meio do texto e em listas, 20 em botões e cards, 24 em destaque. */
  size?: IconSize;
  className?: string;
}

/** Ícone decorativo (aria-hidden): quem dá o nome é o texto ou o aria-label do botão em volta. */
export function Icon({ name, size = 20, className }: IconProps) {
  return (
    <svg
      className={className ? `icon ${className}` : 'icon'}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeFor(size)}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      // Os traços são constantes deste repositório (icons.ts), nunca texto de fora.
      dangerouslySetInnerHTML={{ __html: iconPaths(name) }}
    />
  );
}
